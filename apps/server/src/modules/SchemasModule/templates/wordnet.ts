import { meanings, phrasalVerbs, phrases, usage, words } from './vocab-bloom';

// The converter reads each lemma's synsets into its meanings and lexical links.
// Exception lists supply forms. Optional CMUdict data supplies word transcription.
export const wordnet = [
  words({ categories: usage.categories, is_obsolete: 'boolean', transcription: 'text' }),
  phrases({}),
  phrasalVerbs,
  meanings(usage),
];
