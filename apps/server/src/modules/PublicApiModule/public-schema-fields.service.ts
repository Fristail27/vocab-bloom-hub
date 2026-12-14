import { Injectable, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { ErrorCodes } from '../../../core/constants/error_codes';
import { DEFAULT_DATASET_NAME } from '../../../core/constants/datasets';
import { defaultSpellings } from '../../../core/utils/schema-spellings';
import { EnPartOfSpeechE, type PublicWordFieldsV1ResT, type PublicWordSchemaEntityV1T } from '../../../types';
import { currentDatasetScope } from '../../core/utils/dataset-scope';
import { DatasetsService } from '../DatasetsModule/datasets.service';
import { WordRowsService } from '../EnModule/word-rows.service';
import { SEARCH_ITEM_RELATIONS } from '../EnModule/utils/wordRelations';
import { datasetLayout } from '../SchemasModule/dataset-layout';
import { pinnedRecordSchema } from '../SchemasModule/dataset-storage';
import { readTableRecords, type RecordValues } from '../SchemasModule/record-values';
import { schemaTemplates } from '../SchemasModule/templates';
import { PublicMetaService } from './public-meta.service';
import { HeadwordReader, sortRelations } from './utils/headword-reader';
import { toPublicWord } from './utils/projection';
import { publicFields, publicValues } from './utils/schema-fields';

async function schemaOf(em: EntityManager, datasetId: number) {
  if (em.connection.options.type === 'postgres') {
    const pinned = await pinnedRecordSchema(em, datasetId);
    if (!pinned) throw new Error('Missing pinned schema for dataset ' + datasetId);
    return pinned;
  }
  const { definition } = schemaTemplates.find((template) => template.key === DEFAULT_DATASET_NAME)!;
  return {
    schema_id: null,
    revision: null,
    definition,
    spellings: defaultSpellings(definition)!,
    template_key: DEFAULT_DATASET_NAME,
  };
}

@Injectable()
export class PublicSchemaFieldsService {
  constructor(
    private readonly datasets: DatasetsService,
    private readonly meta: PublicMetaService,
  ) {}

  read(raw: string, name: string): Promise<PublicWordFieldsV1ResT> {
    return this.datasets.withPublicRead(name, async (dataset) => {
      const { manager, dataSource } = currentDatasetScope()!;
      const em = manager!;
      const resolved = await HeadwordReader.on(dataSource, dataset.source, em).resolve(raw);
      if (!resolved) throw new NotFoundException(ErrorCodes.word_doesnt_found);
      const schema = await schemaOf(em, dataset.id);
      const builtin = schema.template_key !== null;
      const wordRows = WordRowsService.on(em);
      const words = await wordRows.load(
        resolved.ids,
        builtin ? { ...SEARCH_ITEM_RELATIONS, etymologies: true, phrasal_variants: { word: true } } : {},
      );
      const modified = await wordRows.modifiedWords(words);
      const entities = new Map<string, PublicWordSchemaEntityV1T>();
      const records = new Map<number, { entity: string; values: RecordValues }>();
      for (const table of datasetLayout(dataset.id, schema.definition, schema.spellings)) {
        if (table.parent || !table.spelling) continue;
        const entity = schema.definition.entities.find((entity) => entity.id === table.key)!;
        const forms = table.children.find((child) => child.spelling);
        const spellingIds = new Set([table.spelling]);
        if (forms?.spelling) {
          spellingIds.add(forms.key);
          spellingIds.add(forms.spelling);
        }
        entities.set(entity.id, {
          id: entity.id,
          label: entity.label,
          headword_field: table.spelling,
          ...(forms?.spelling && { form_field: forms.spelling }),
          fields: publicFields(entity.fields, entity.id, spellingIds),
        });
        if (!builtin)
          for (const record of await readTableRecords(em, table, 'word_id', resolved.ids))
            records.set(record.word_id!, { entity: entity.id, values: record.values });
      }
      const data = words.map((row) => {
        const word = toPublicWord(sortRelations(row), {
          source: dataset.source,
          modified: modified.has(row),
          with_phrasal_variants: builtin,
        });
        let record = records.get(row.id);
        if (builtin) {
          const key =
            row.part_of_speech === EnPartOfSpeechE.phrase
              ? 'phrases'
              : row.part_of_speech === EnPartOfSpeechE.grammar_pattern
                ? 'grammar_patterns'
                : 'words';
          record = {
            entity: key,
            values: {
              ...word,
              phrase: word.word,
              level: word.word_level,
              forms: word.forms.map((form, i) => ({ ...form, is_obsolete: row.forms[i].is_obsolete })),
            },
          };
        }
        const entity = record && entities.get(record.entity);
        return {
          word_id: word.id,
          word: word.word,
          part_of_speech: word.part_of_speech,
          source: dataset.source,
          modified: modified.has(row),
          origins: word.origins,
          contributions: word.contributions,
          licenses: word.licenses,
          entity: entity?.id ?? null,
          values: entity && record ? publicValues(entity.fields, record.values, builtin) : {},
        };
      });
      return {
        data,
        meta: {
          ...(await this.meta.termsOf(dataset)),
          variants: resolved.variants,
          schema: {
            ...(schema.template_key && { template: schema.template_key }),
            id: schema.schema_id,
            revision: schema.revision,
            name: schema.definition.name,
            entities: [...entities.values()].filter((entity) =>
              data.some((entry) => entry.entity === entity.id),
            ),
          },
        },
      };
    });
  }
}
