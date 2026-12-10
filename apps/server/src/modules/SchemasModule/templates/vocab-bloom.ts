import {
  AvailableTranslationLanguagesE,
  CategoryE,
  EnAreaVariantsE,
  EnPartOfSpeechE,
  EnPhrasalObjectPatternE,
  EnVerbTransitivityE,
  EnWordFormsE,
  LanguageRegisterE,
  WordLevelE,
} from '../../../../types/dictionaries';
import { choice, entity, keyText, list, object, searchableText, type Fields } from './fields';

// The English collection format uses the same natural word/phrase keys in all sources.
const entryKey = {
  word: keyText,
  part_of_speech: choice(Object.values(EnPartOfSpeechE).filter((pos) => pos !== EnPartOfSpeechE.unclassified)),
};
const wordKey = {
  ...entryKey,
  part_of_speech: choice(
    Object.values(EnPartOfSpeechE)
      .filter((pos) => pos !== EnPartOfSpeechE.unclassified)
      .filter((pos) => pos !== EnPartOfSpeechE.phrase && pos !== EnPartOfSpeechE.grammar_pattern),
  ),
};
const level = choice(Object.values(WordLevelE));
const area = choice(Object.values(EnAreaVariantsE));
export const usage = {
  area_variant: area,
  language_register: choice(Object.values(LanguageRegisterE)),
  categories: list(choice(Object.values(CategoryE))),
  is_obsolete: 'boolean',
} satisfies Fields;
export const generation = { generated: 'boolean', generated_by_model: 'text' } satisfies Fields;
const nounAndVerb = {
  noun___is_proper: 'boolean',
  noun___irregular_plural: 'boolean',
  verb___is_irregular: 'boolean',
  verb___is_phrasal: 'boolean',
  base_phrasal: 'text',
  phrasal_variants: list('text'),
} satisfies Fields;
export const grammar = {
  is_abbreviation: 'boolean',
  noun___uncountable: 'boolean',
  noun___always_plural: 'boolean',
  verb___transitivity: choice(Object.values(EnVerbTransitivityE)),
} satisfies Fields;
const form = {
  word: keyText,
  form_of_word: choice(
    Object.values(EnWordFormsE).filter(
      (type) => type !== EnWordFormsE.base_form && type !== EnWordFormsE.inflected_form,
    ),
  ),
};
export const formDetails = {
  transcription: 'text',
  area_variant: area,
  is_obsolete: 'boolean',
} satisfies Fields;

export const pronunciations = list(
  object({
    type: choice(['ipa', 'enpr']),
    text: 'text',
    area_variant: usage.area_variant,
    sort_order: 'integer',
    audio: list(
      object({
        url: 'text',
        source_url: 'text',
        attribution: 'text',
        sort_order: 'integer',
        licenses: list(object({ spdx: 'text', name: 'text', url: 'text', text: 'text' })),
      }),
    ),
  }),
);
export const lexicalDetails = {
  pronunciations,
  alternatives: list('text'),
  etymologies: list(object({ number: 'integer', text: 'text' })),
} satisfies Fields;

export const senseDetails = {
  etymology_number: 'integer',
  quotes: list(object({ text: 'text', reference: 'text', source_url: 'text' })),
} satisfies Fields;

export function words(extra: Fields, formExtras: Fields = {}) {
  return entity('words', {
    ...wordKey,
    description: searchableText,
    ...nounAndVerb,
    ...extra,
    forms: list(object({ ...form, ...formExtras })),
  });
}
export function phrases(extra: Fields) {
  return entity('phrases', { phrase: keyText, description: searchableText, ...extra });
}
export function meanings(extra: Fields) {
  return entity('meanings', {
    ...entryKey,
    title: searchableText,
    definition: searchableText,
    sort_order: 'integer',
    examples: list('text'),
    synonyms: list(object(entryKey)),
    antonyms: list(object(entryKey)),
    ...extra,
  });
}
export const phrasalVerbs = entity('phrasal_verbs', { word: keyText, phrasal_variants: list('text') });
const translation = {
  ...entryKey,
  language: choice(Object.values(AvailableTranslationLanguagesE)),
  variants_of_words: list('text'),
};
export function meaningTranslations(extra: Fields) {
  return entity('meaning_translations', {
    ...translation,
    meaning_sort_order: 'integer',
    meaning_title: 'text',
    title: 'text',
    ...extra,
  });
}
export const shortTranslations = entity('short_translations', { ...translation, description: 'text' });

const ownEntry = { ...usage, ...generation, version: 'text' } satisfies Fields;
export const vocabBloom = [
  words(
    {
      ...ownEntry,
      ...lexicalDetails,
      ...grammar,
      transcription: 'text',
      word_level: level,
      verb___phrasal_object_pattern: choice(Object.values(EnPhrasalObjectPatternE)),
    },
    { ...formDetails, pronunciations },
  ),
  phrases({ ...ownEntry, ...lexicalDetails, level, transcription: 'text' }),
  entity('grammar_patterns', {
    phrase: keyText,
    description: searchableText,
    level,
    ...ownEntry,
    pattern: list('text'),
  }),
  phrasalVerbs,
  meanings({ ...usage, ...senseDetails, meaning_level: level }),
  meaningTranslations({ definition: 'text' }),
  shortTranslations,
  entity('meaning_embeddings', {
    ...entryKey,
    sort_order: 'integer',
    profile_id: 'text',
    input_hash: 'text',
    embedding: list('number'),
  }),
];
