import { generation, meanings, phrasalVerbs, phrases, words } from './vocab-bloom';

// Lexemes provide spellings and morphology. Senses contribute definitions, examples and links.
export const openGloss = [
  words({ ...generation, is_abbreviation: 'boolean' }),
  phrases(generation),
  phrasalVerbs,
  meanings({}),
];
