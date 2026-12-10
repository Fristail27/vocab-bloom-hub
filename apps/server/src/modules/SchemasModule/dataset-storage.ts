import { createDictionary, dropDictionary } from '../../db/dataset-storage/provision';
import { schemaTemplates } from './templates';
import { defaultSpellings, spellingFields } from '../../../core/utils/schema-spellings';
import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type {
  DatasetSchemaInfoT,
  DatasetSchemaSelectionT,
  SchemaRevisionT,
  SchemaSpellingsT,
} from '../../../types/dictionary-schema';
import { DatasetSchemaBinding, DictionarySchemaRevision, DictionarySchema } from './entities';
import { publishRevision } from './schemas.service';
import { createTables, datasetLayout } from './dataset-layout';

const registryId = (value: number) => Number.isInteger(value) && value > 0 && value <= 2147483647;

/** Published once and shared by every installation using this built-in definition. */
export async function bindTemplate(em: EntityManager, datasetId: number, key: string) {
  if (em.connection.options.type !== 'postgres') return undefined;
  const definition = schemaTemplates.find((template) => template.key === key)?.definition;
  if (!definition) throw new Error('Missing built-in schema: ' + key);
  await em.query(
    'INSERT INTO public.dataset_schemas(template_key,name,revision) VALUES ($1,$2,1) ON CONFLICT (template_key) DO NOTHING',
    [key, definition.name],
  );
  const schema = await em.findOneByOrFail(DictionarySchema, { template_key: key });
  await em
    .createQueryBuilder()
    .insert()
    .into(DictionarySchemaRevision)
    .values({ schema_id: schema.id, revision: 1, definition })
    .orIgnore()
    .execute();
  return bindSchema(em, datasetId, { id: schema.id, revision: 1 });
}

export async function bindSchema(
  em: EntityManager,
  datasetId: number,
  selection: DatasetSchemaSelectionT,
): Promise<DatasetSchemaInfoT> {
  const keys = Object.keys(selection)
    .filter((key) => key !== 'spellings')
    .sort()
    .join(',');
  let saved: SchemaRevisionT | null = null;
  if (keys === 'definition' && 'definition' in selection) {
    saved = await publishRevision(em, selection.definition);
  } else if (
    keys === 'id,revision' &&
    'id' in selection &&
    registryId(selection.id) &&
    registryId(selection.revision)
  ) {
    saved = await em.findOne(DictionarySchemaRevision, {
      where: { schema_id: selection.id, revision: selection.revision },
      lock: { mode: 'pessimistic_read' },
    });
  }
  if (!saved) throw new BadRequestException('dataset_schema_invalid');
  const spellings =
    selection.spellings === undefined ? defaultSpellings(saved.definition) : selection.spellings;
  const { headwords, forms } = spellingFields(saved.definition, spellings?.headword);
  if (
    !spellings ||
    !headwords.some((f) => f.id === spellings.headword) ||
    (spellings.form !== undefined && !forms.some((f) => f.id === spellings.form)) ||
    Object.keys(spellings).some((key) => key !== 'headword' && key !== 'form')
  ) {
    throw new BadRequestException('dataset_schema_invalid');
  }
  await em.insert(DatasetSchemaBinding, {
    dataset_id: datasetId,
    schema_id: saved.schema_id,
    revision: saved.revision,
    spellings: spellings ?? null,
  });
  await createDictionary(em, datasetId);
  const registry = await em.findOneByOrFail(DictionarySchema, { id: saved.schema_id });
  if (!registry.template_key) await createTables(em, datasetLayout(datasetId, saved.definition, spellings));
  return {
    id: saved.schema_id,
    revision: saved.revision,
    name: saved.definition.name,
    spellings,
    ...(registry.template_key && { template: registry.template_key }),
  };
}

/** Read the definition and spelling mapping from the same pinned revision. */
export async function pinnedRecordSchema(em: EntityManager, datasetId: number, customOnly = false) {
  const [row]: (SchemaRevisionT & { spellings: SchemaSpellingsT; template_key: string | null })[] =
    await em.query(
      `SELECT b.schema_id,b.revision,r.definition,b.spellings,s.template_key FROM public.dataset_schema_bindings b
      JOIN public.dataset_schema_revisions r ON r.schema_id=b.schema_id AND r.revision=b.revision
      JOIN public.dataset_schemas s ON s.id=b.schema_id WHERE b.dataset_id=$1` +
        (customOnly ? ' AND s.template_key IS NULL' : ''),
      [datasetId],
    );
  return row;
}

export async function boundRevision(em: EntityManager, datasetId: number) {
  const binding = await em.findOneBy(DatasetSchemaBinding, { dataset_id: datasetId });
  if (!binding) return null;
  return em.findOneByOrFail(DictionarySchemaRevision, {
    schema_id: binding.schema_id,
    revision: binding.revision,
  });
}

export async function dropDatasetTables(em: EntityManager, datasetId: number) {
  const saved = await boundRevision(em, datasetId);
  if (!saved) return;
  const registry = await em.findOneByOrFail(DictionarySchema, { id: saved.schema_id });
  if (registry.template_key) return dropDictionary(em, datasetId);
  await em.query(
    'DROP TABLE IF EXISTS ' +
      datasetLayout(datasetId, saved.definition)
        .map((table) => table.name)
        .join(', '),
  );
  await dropDictionary(em, datasetId);
}

export async function copyDatasetTables(em: EntityManager, source: number, target: number) {
  const saved = await boundRevision(em, source);
  if (!saved) return;
  const binding = await em.findOneByOrFail(DatasetSchemaBinding, { dataset_id: source });
  const info = await bindSchema(em, target, {
    id: saved.schema_id,
    revision: saved.revision,
    ...(binding.spellings && { spellings: binding.spellings }),
  });
  if (info.template) return;
  const from = datasetLayout(source, saved.definition);
  const to = datasetLayout(target, saved.definition);
  for (const [i, table] of to.entries()) {
    await em.query('INSERT INTO ' + table.name + ' SELECT * FROM ' + from[i]!.name);
    await em.query(
      "SELECT setval(pg_get_serial_sequence($1, 'id'), COALESCE(max(id), 1), max(id) IS NOT NULL) FROM " +
        table.name,
      [table.name],
    );
  }
}

/** Read pinned metadata without loading potentially large revision documents into the admin list. */
export async function datasetSchemas(
  em: EntityManager,
  datasetId?: number,
): Promise<Map<number, DatasetSchemaInfoT>> {
  if (!em.connection.hasMetadata(DatasetSchemaBinding)) return new Map();
  const query = em
    .createQueryBuilder(DatasetSchemaBinding, 'b')
    .innerJoin(DictionarySchemaRevision, 'r', 'r.schema_id=b.schema_id AND r.revision=b.revision')
    .innerJoin(DictionarySchema, 's', 's.id=b.schema_id')
    .select('b.dataset_id', 'dataset_id')
    .addSelect('s.template_key', 'template')
    .addSelect('b.schema_id', 'id')
    .addSelect('b.revision', 'revision')
    .addSelect("r.definition ->> 'name'", 'name')
    .addSelect('b.spellings', 'spellings');
  if (datasetId !== undefined) query.where('b.dataset_id=:datasetId', { datasetId });
  const rows = await query.getRawMany<DatasetSchemaInfoT & { dataset_id: number }>();
  return new Map(
    rows.map(({ dataset_id, spellings, template, ...info }) => [
      dataset_id,
      { ...info, ...(spellings && { spellings }), ...(template && { template }) },
    ]),
  );
}
