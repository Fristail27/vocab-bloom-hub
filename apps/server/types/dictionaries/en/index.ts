import type { AdminPronunciationT } from './pronunciations';
export type { AdminPronunciationT, PronunciationAudioT, PronunciationT } from './pronunciations';
import type { MeaningQuoteT } from './quotes';
export type { MeaningQuoteT } from './quotes';
import { EnWord } from '../../../src/modules/EnModule/entities/en_word.entity';
import { EnMeaning } from '../../../src/modules/EnModule/entities/en_meaning.entity';
import { EnShortTranslation } from '../../../src/modules/EnModule/entities/en_short_translation.entity';
import { EnMeaningTranslation } from '../../../src/modules/EnModule/entities/en_meaning_translation.entity';

export enum EnEntryTypesE {
  word = 'word',
  grammar_pattern = 'grammar_pattern',
  phrase = 'phrase',
}

export enum EnPartOfSpeechE {
  unclassified = 'unclassified',
  noun = 'noun',
  verb = 'verb',
  modal_verb = 'modal_verb',
  adjective = 'adjective',
  adverb = 'adverb',
  pronoun = 'pronoun',
  numeral = 'numeral',
  numeral_fractional = 'numeral_fractional',
  determiner = 'determiner',
  interjection = 'interjection',
  article = 'article',
  preposition = 'preposition',
  conjunction = 'conjunction',
  letter = 'letter',
  phrase = 'phrase',
  grammar_pattern = 'grammar_pattern',
}

export enum EnAreaVariantsE {
  common = 'common',
  british = 'british',
  american = 'american',
  australian = 'australian',
}

export enum EnWordFormsE {
  inflected_form = 'inflected_form',
  base_form = 'base_form',
  plural_form = 'plural_form',
  possessive_singular_form = 'possessive_singular_form',
  possessive_plural_form = 'possessive_plural_form',
  past_simple = 'past_simple',
  past_participle = 'past_participle',
  present_participle = 'present_participle',
  third_person_singular = 'third_person_singular',
  comparative_form = 'comparative_form',
  superlative_form = 'superlative_form',
  object = 'object', // me
  possessive_adjective = 'possessive_adjective', // my
  possessive_pronoun = 'possessive_pronoun', // mine
  reflexive = 'reflexive', // myself
  ordinal = 'ordinal', // first
  multiplicative = 'multiplicative', // once
}

export enum EnPhrasalObjectPatternE {
  no_object = 'no_object', // wake up
  inseparable = 'inseparable', // look after sb
  separable = 'separable', // turn off the light / turn the light off
  separable_pronoun_only = 'separable_pronoun_only', // turn it off ONLY
}

export enum EnVerbTransitivityE {
  transitive = 'transitive',
  intransitive = 'intransitive',
  both = 'both',
}

export type EnMeaningTranslationT = Omit<EnMeaningTranslation, 'updateAt' | 'createdAt' | 'meaning'>;
// `synonyms` and `antonyms` are stored as links to `en_entries`, but travel
// through the API as the plain headwords (sorted, lowercase)
export type EnMeaningT = Omit<
  EnMeaning,
  'updateAt' | 'createdAt' | 'translations' | 'word' | 'synonyms' | 'antonyms' | 'etymology' | 'quotes'
> & {
  etymology_number?: number | null;
  quotes?: MeaningQuoteT[];
  translations: EnMeaningTranslationT[];
  synonyms: string[];
  antonyms: string[];
};
export type EnShortTranslationT = Omit<EnShortTranslation, 'updateAt' | 'createdAt' | 'word_entry' | 'word'>;

// Picked from the entity, not from EnWordT: the two types reference each
// other and schema generators (openapi:generate, #305) cannot follow a
// circular Pick<Omit<…>>. The shape is the same as before
export type EnWordFormT = Pick<EnWord, 'id' | 'transcription' | 'form_of_word' | 'is_obsolete'> & {
  pronunciations?: AdminPronunciationT[];
  word: string;
  alternatives?: string[];
  // required on the write path (AddWordReqFormDTO), so never null on a form
  area_variant: EnAreaVariantsE;
};

export type EnWordT = Omit<
  EnWord,
  | 'pronunciations'
  | 'etymologies'
  | 'createdAt'
  | 'updateAt'
  | 'meanings'
  | 'short_translations'
  | 'forms'
  | 'base_phrasal'
  | 'word'
  | 'base_form'
  | 'phrasal_variants'
> & {
  word: string;
  pronunciations?: AdminPronunciationT[];
  etymologies?: { id?: number; number: number; text: string }[];
  meanings: EnMeaningT[];
  short_translations: EnShortTranslationT[];
  forms: EnWordFormT[];
  alternatives?: string[];
  phrasal_variants?: string[] | undefined;
  base_phrasal: string | undefined;
  base_form?: Omit<EnWordT, 'base_form'> | undefined;
  // Trigram similarity (0–1) to the search term, present only on the items
  // of a fuzzy search answer (issue #278): the "did you mean" signal
  similarity?: number | undefined;
  // The instance admin edited this entry (issue #328): a dictionary update
  // keeps it instead of replacing it with the published dataset
  user_modified?: boolean | undefined;
  licenses?: import('../../provenance').WordLicenseT[];
};

export const CustomVersionDictionaryOfWord = 'custom_version';
