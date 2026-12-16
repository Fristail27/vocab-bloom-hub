import { encodeWordCursor, wordListFingerprint } from '../modules/PublicApiModule/utils/cursor';
import { WordLevelE } from '../../types';

export type ScenarioT = {
  name: string;
  group: 'search' | 'word' | 'list' | 'random' | 'meta' | 'admin';
  method: 'GET' | 'POST';
  path: string;
  body?: unknown;
  admin?: boolean;
};

export type ScenarioContextT = {
  // the id of the verb "run": the most-loaded entry of the dataset (four
  // meanings, four forms, phrasal variants), the worst case of a detail read
  runVerbId: number;
};

// Fifty everyday headwords, the worst case of the batch lookup (#397)
const BATCH_50_WORDS = [
  'time',
  'year',
  'people',
  'way',
  'day',
  'man',
  'thing',
  'woman',
  'life',
  'child',
  'world',
  'school',
  'state',
  'family',
  'student',
  'group',
  'country',
  'problem',
  'hand',
  'part',
  'place',
  'case',
  'week',
  'company',
  'system',
  'program',
  'question',
  'work',
  'government',
  'number',
  'night',
  'point',
  'home',
  'water',
  'room',
  'mother',
  'area',
  'money',
  'story',
  'fact',
  'month',
  'lot',
  'right',
  'study',
  'book',
  'eye',
  'job',
  'word',
  'business',
  'issue',
];

/**
 * The hot reads of the API on the full dictionary (issue #279): every
 * search tier, the headword and id lookups, the filtered list at
 * different selectivities, the random draw, the meta endpoint and the
 * admin listings. Paths are relative to the server root.
 */
export const buildScenarios = ({ runVerbId }: ScenarioContextT): ScenarioT[] => [
  // ---- search (GET /api/v1/search): every tier runs on each call, the
  // term decides how many rows each LIKE touches
  {
    name: 'search exact "run" (+ phrasal, prefix tiers)',
    group: 'search',
    method: 'GET',
    path: '/api/v1/search?search=run',
  },
  {
    name: 'search exact "run" (verb filter, #712)',
    group: 'search',
    method: 'GET',
    path: '/api/v1/search?search=run&filter=words-part_of_speech%3Dwords-part_of_speech-verb',
  },
  {
    name: 'search one letter "a" (short-term flow)',
    group: 'search',
    method: 'GET',
    path: '/api/v1/search?search=a',
  },
  {
    name: 'search broad prefix "ab" (short-term flow)',
    group: 'search',
    method: 'GET',
    path: '/api/v1/search?search=ab',
  },
  {
    name: 'search rare "xylo"',
    group: 'search',
    method: 'GET',
    path: '/api/v1/search?search=xylo',
  },
  {
    name: 'search phrase "put up"',
    group: 'search',
    method: 'GET',
    path: '/api/v1/search?search=put%20up',
  },
  {
    name: 'search typo "recieve" (fuzzy tier)',
    group: 'search',
    method: 'GET',
    path: '/api/v1/search?search=recieve',
  },
  {
    name: 'search no match "qzxvj" (fuzzy tier, empty)',
    group: 'search',
    method: 'GET',
    path: '/api/v1/search?search=qzxvj',
  },
  {
    name: 'search detailed "run" + meanings + translations',
    group: 'search',
    method: 'GET',
    path: '/api/v1/search/detailed?search=run&with_meanings=true&with_translations=true',
  },
  // ---- headword / id lookups
  { name: 'word "run" (noun + verb, full)', group: 'word', method: 'GET', path: '/api/v1/words/run' },
  { name: 'word "ran" (form → base entry)', group: 'word', method: 'GET', path: '/api/v1/words/ran' },
  { name: 'word by id (run, verb)', group: 'word', method: 'GET', path: `/api/v1/words/id/${runVerbId}` },
  { name: 'word "run" translations', group: 'word', method: 'GET', path: '/api/v1/words/run/translations' },
  {
    name: 'words batch (run, ran, abandon + 2 unknown)',
    group: 'word',
    method: 'POST',
    path: '/api/v1/words/batch',
    body: { words: ['run', 'ran', 'abandon', 'qzxvj', 'xylo'] },
  },
  {
    // the largest batch the endpoint accepts, all of them common headwords
    name: 'words batch, 50 headwords (the cap)',
    group: 'word',
    method: 'POST',
    path: '/api/v1/words/batch',
    body: { words: BATCH_50_WORDS },
  },
  // ---- filtered list: unselective, selective, array column, deep cursor, joins
  { name: 'list first page (no filter)', group: 'list', method: 'GET', path: '/api/v1/words' },
  { name: 'list word_level=B1', group: 'list', method: 'GET', path: '/api/v1/words?word_level=B1' },
  {
    name: 'list noun + C2',
    group: 'list',
    method: 'GET',
    path: '/api/v1/words?part_of_speech=noun&word_level=C2',
  },
  { name: 'list category=IT (rare)', group: 'list', method: 'GET', path: '/api/v1/words?category=IT' },
  { name: 'list search=ab (prefix, #403)', group: 'list', method: 'GET', path: '/api/v1/words?search=ab' },
  {
    name: 'list is_obsolete=false (#403)',
    group: 'list',
    method: 'GET',
    path: '/api/v1/words?is_obsolete=false',
  },
  { name: 'word "run" synonyms (#403)', group: 'word', method: 'GET', path: '/api/v1/words/run/synonyms' },
  {
    name: 'list language_register=slang',
    group: 'list',
    method: 'GET',
    path: '/api/v1/words?language_register=slang',
  },
  {
    name: 'list form_of_word=past_simple',
    group: 'list',
    method: 'GET',
    path: '/api/v1/words?form_of_word=past_simple',
  },
  {
    name: 'list cursor at "m" (deep page)',
    group: 'list',
    method: 'GET',
    path: `/api/v1/words?cursor=${encodeURIComponent(encodeWordCursor({ word: 'm', id: 1, filters: wordListFingerprint({}) }))}`,
  },
  {
    name: 'list cursor at "m" + word_level=C1',
    group: 'list',
    method: 'GET',
    path: `/api/v1/words?word_level=C1&cursor=${encodeURIComponent(
      encodeWordCursor({ word: 'm', id: 1, filters: wordListFingerprint({ word_level: [WordLevelE.C1] }) }),
    )}`,
  },
  {
    name: 'list 50 + meanings + translations',
    group: 'list',
    method: 'GET',
    path: '/api/v1/words?limit=50&with_meanings=true&with_translations=true',
  },
  // ---- random
  { name: 'random (no filter)', group: 'random', method: 'GET', path: '/api/v1/random' },
  {
    name: 'random A1 noun',
    group: 'random',
    method: 'GET',
    path: '/api/v1/random?word_level=A1&part_of_speech=noun',
  },
  { name: 'random category=medical', group: 'random', method: 'GET', path: '/api/v1/random?category=medical' },
  // ---- meta (counts cached for a minute)
  { name: 'meta', group: 'meta', method: 'GET', path: '/api/v1/meta' },
  // ---- admin listings (offset paging + total count) and the detail read
  {
    name: 'admin words word_level=B1 (page 1 + total)',
    group: 'admin',
    method: 'GET',
    path: '/api/en/words?word_level=B1',
    admin: true,
  },
  {
    name: 'admin words search=un (prefix)',
    group: 'admin',
    method: 'GET',
    path: '/api/en/words?search=un',
    admin: true,
  },
  {
    name: 'admin meanings part_of_speech=verb',
    group: 'admin',
    method: 'GET',
    path: '/api/en/meanings?part_of_speech=verb',
    admin: true,
  },
  { name: 'admin word by id', group: 'admin', method: 'GET', path: `/api/en/${runVerbId}`, admin: true },
  { name: 'admin statistics', group: 'admin', method: 'GET', path: '/api/en/statistics', admin: true },
];
