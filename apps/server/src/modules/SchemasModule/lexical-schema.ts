import type { EntityManager } from 'typeorm';
import { DEFAULT_DATASET_NAME } from '../../../core/constants/datasets';
import { defaultSpellings } from '../../../core/utils/schema-spellings';
import { pinnedRecordSchema } from './dataset-storage';
import { schemaTemplates } from './templates';

export async function schemaOf(em: EntityManager, datasetId: number) {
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
