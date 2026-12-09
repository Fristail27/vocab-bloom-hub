import { DataSource, MigrationExecutor, type EntityManager } from 'typeorm';
import { datasetRelation } from '../dataset-storage/relations';
import { serialTables, type DictionaryTable } from '../shared-dictionary/tables';
import { bindTemplate } from '../../modules/SchemasModule/dataset-storage';
import { findCatalogEntry } from '../../../core/constants/dataset_catalog';
import { datasetSources, sourceLayout, tableExists } from './layout';
import { copyTable, quote, restoreSequence, sequenceValue } from './copy';

type Progress = (message: string) => void;

async function migrate(from: EntityManager, to: EntityManager, report: Progress) {
  await to.query("SELECT pg_advisory_xact_lock(hashtext('vocab-bloom-hub:migrations'))");
  const [existing] =
    await to.query(`SELECT c.oid::regclass::text AS relation FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE NOT starts_with(n.nspname,'pg_') AND n.nspname <> 'information_schema'
    AND c.relkind IN ('r','p','v','m','S','f') AND NOT EXISTS
    (SELECT 1 FROM pg_depend d WHERE d.classid='pg_class'::regclass AND d.objid=c.oid AND d.deptype='e') LIMIT 1`);
  if (existing) throw new Error('Destination must be an empty PostgreSQL database; found ' + existing.relation);
  const { owners, shared, sharedReviews, activeDataset } = await sourceLayout(from);
  const layout = shared ? 'shared' : 'namespaces';
  report('Source layout: ' + layout + ', datasets: ' + owners.length);
  await new MigrationExecutor(to.connection, to.queryRunner).executePendingMigrations();
  await to.query('SET CONSTRAINTS ALL IMMEDIATE');
  const registry: Record<string, number> = {};
  for (const name of ['datasets', 'settings', 'audit_log', 'dataset_schemas', 'dataset_schema_revisions']) {
    const relation = 'public.' + name;
    if (name.startsWith('dataset_schema') && !(await tableExists(from, relation))) continue;
    const rows = await copyTable(
      from,
      to,
      [{ relation, omit: name === 'datasets' && !shared ? ['schema'] : [] }],
      relation,
    );
    if (['datasets', 'audit_log', 'dataset_schemas'].includes(name))
      await restoreSequence(to, relation, await sequenceValue(from, relation));
    registry[name] = rows;
    report(name + ': ' + rows);
  }
  const datasets = [];
  for (const owner of owners) {
    const template = owner.own ? 'default' : findCatalogEntry(owner.name)?.name;
    if (!template) throw new Error('Unknown catalog dataset: ' + owner.name);
    const schema = await bindTemplate(to, owner.id, template);
    const tables: Partial<Record<DictionaryTable, number>> = {};
    for (const [table, sources] of await datasetSources(from, owner, sharedReviews)) {
      const target = datasetRelation(owner.id, table);
      if (!sources.length) {
        tables[table] = 0;
        continue;
      }
      try {
        // A form or phrasal verb can precede its target in a different batch.
        const selfKeys: { name: string; definition: string }[] =
          table === 'en_words'
            ? await to.query(
                "SELECT conname AS name, pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conrelid=$1::regclass AND confrelid=conrelid AND contype='f'",
                [target],
              )
            : [];
        for (const key of selfKeys)
          await to.query('ALTER TABLE ' + target + ' DROP CONSTRAINT ' + quote(key.name));
        tables[table] = await copyTable(from, to, sources, target);
        for (const key of selfKeys)
          await to.query('ALTER TABLE ' + target + ' ADD CONSTRAINT ' + quote(key.name) + ' ' + key.definition);
        // The API may serve a full dictionary as soon as the copy commits.
        if (tables[table]) await to.query('ANALYZE ' + target);
        if (serialTables.has(table)) {
          const last = shared
            ? (
                await from.query(
                  'SELECT last_id FROM public.dataset_counters WHERE dataset_id=$1 AND table_name=$2',
                  [owner.id, table],
                )
              )[0]?.last_id
            : await sequenceValue(from, sources[0].relation);
          await restoreSequence(to, target, last ?? null);
        }
        report(owner.name + '.' + table + ': ' + tables[table]);
      } catch (error) {
        throw new Error(
          owner.name + '.' + table + ': ' + (error instanceof Error ? error.message : String(error)),
          { cause: error },
        );
      }
    }
    datasets.push({
      id: owner.id,
      name: owner.name,
      schema: schema!.id,
      revision: schema!.revision,
      template,
      tables,
    });
  }
  return { layout, activeDataset, registry, datasets };
}

export async function convertLegacyDatabase(
  source: DataSource,
  target: DataSource,
  report: Progress = () => {},
) {
  return source.transaction('REPEATABLE READ', async (from) => {
    await from.query('SET TRANSACTION READ ONLY');
    await from.query("SET LOCAL TIME ZONE 'UTC'");
    await from.query('SET LOCAL row_security=off');
    await from.query('SET LOCAL extra_float_digits=3');
    await from.query('SET LOCAL search_path TO pg_catalog');
    return target.transaction(async (to) => {
      await to.query("SET LOCAL TIME ZONE 'UTC'");
      await to.query('SET LOCAL extra_float_digits=3');
      await to.query('SET LOCAL search_path TO public');
      return migrate(from, to, report);
    });
  });
}
