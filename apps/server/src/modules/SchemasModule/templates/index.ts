import { DATASET_CATALOG } from '../../../../core/constants/dataset_catalog';
import type { SchemaDefinitionT } from '../../../../types/dictionary-schema';
import { openGloss } from './opengloss';
import { vocabBloom } from './vocab-bloom';
import { wiktionary } from './wiktionary';
import { wordnet } from './wordnet';

const sources = new Map<string, SchemaDefinitionT['entities']>([
  ['default', vocabBloom],
  ['wiktionary', wiktionary],
  ['wordnet', wordnet],
  ['wordnet_princeton', wordnet],
  ['opengloss', openGloss],
]);

export const schemaTemplates = DATASET_CATALOG.flatMap(({ name, title, language }) => {
  const entities = sources.get(name);
  return entities ? [{ key: name, language, definition: { name: title, entities } }] : [];
});
