import {
  formDetails,
  grammar,
  lexicalDetails,
  meanings,
  meaningTranslations,
  phrasalVerbs,
  phrases,
  pronunciations,
  senseDetails,
  shortTranslations,
  usage,
  words,
} from './vocab-bloom';

const entry = { ...usage, ...lexicalDetails, transcription: 'text' } as const;

export const wiktionary = [
  words({ ...entry, ...grammar }, { ...formDetails, pronunciations }),
  phrases(entry),
  phrasalVerbs,
  meanings({ ...usage, ...senseDetails }),
  meaningTranslations({}),
  shortTranslations,
];
