import {
  AvailableTranslationLanguagesE,
  EnMeaningListItemT,
  EnMeaningTranslationListItemT,
  EnShortTranslationListItemT,
  EnWordListItemT,
  ListMeaningsQueryT,
  ListMeaningTranslationsQueryT,
  ListShortTranslationsQueryT,
  ListWordsQueryT,
} from 'server/types';

/** Which dictionary table a run walks: each row of it becomes one request */
export enum SourceKindE {
  words = 'words',
  meanings = 'meanings',
  translations = 'translations',
  short_translations = 'short_translations',
}

export type SchemaItemT = {
  id: number;
  schemaValues: Record<string, unknown>;
  identity: RunIdentityT;
};
export type BulkItemT =
  | SchemaItemT
  | EnWordListItemT
  | EnMeaningListItemT
  | EnMeaningTranslationListItemT
  | EnShortTranslationListItemT;

export type WordsFilterT = Omit<ListWordsQueryT, 'page' | 'limit'>;
export type MeaningsFilterT = Omit<ListMeaningsQueryT, 'page' | 'limit'>;
export type TranslationsFilterT = Omit<ListMeaningTranslationsQueryT, 'page' | 'limit'>;
export type ShortTranslationsFilterT = Omit<ListShortTranslationsQueryT, 'page' | 'limit'>;

/** The chosen table together with the filter applied to it */
export type SourceStateT =
  | { kind: SourceKindE.words; filter: WordsFilterT }
  | { kind: SourceKindE.meanings; filter: MeaningsFilterT }
  | { kind: SourceKindE.translations; filter: TranslationsFilterT }
  | { kind: SourceKindE.short_translations; filter: ShortTranslationsFilterT };

/**
 * A ready-made prompt template of a source table. The first preset of a table
 * is its default; the same id in two tables means the same task, so switching
 * the table keeps the chosen task (e.g. the short translation into a language).
 */
export type PromptPresetT = {
  id: string;
  // the i18n key of the button label under bulk_request
  labelKey:
    | 'preset_synonyms'
    | 'preset_synonyms_antonyms'
    | 'preset_check'
    | 'preset_short_translation'
    | 'preset_meaning_translation';
  // the target language of a per-language preset; goes into the label
  language?: AvailableTranslationLanguagesE;
  template: string;
};

export enum AuthHeaderModeE {
  bearer = 'bearer',
  x_api_key = 'x_api_key',
  custom = 'custom',
}

export enum ResponseMapperIdE {
  json_in_text = 'json_in_text',
  json_body = 'json_body',
  text = 'text',
}

export enum RunStatusE {
  idle = 'idle',
  loading_words = 'loading_words',
  running = 'running',
  cancelled = 'cancelled',
  done = 'done',
}

export enum RunScopeE {
  selected = 'selected',
  filtered = 'filtered',
}

/**
 * Everything the run needs. The API key lives only in this object in component
 * state: it is never persisted, never sent to our own API and never logged.
 */
export type BulkRequestConfigT = {
  url: string;
  apiKey: string;
  authHeaderMode: AuthHeaderModeE;
  customAuthHeaderName: string;
  // one "Header-Name: value" per line
  extraHeaders: string;
  promptTemplate: string;
  // JSON text; placeholders are substituted JSON-escaped so it stays valid JSON
  bodyTemplate: string;
  mapper: ResponseMapperIdE;
  // dotted / bracket path to the part of the response the mapper works on; empty = auto-detect
  responsePath: string;
  concurrency: number;
  maxRetries: number;
};

/** The fields that open every output line and identify the source row */
export type RunIdentityT = (
  | { word: string; part_of_speech: string }
  | { dataset: string; schema_id: number; revision: number; entity: string; id: number }
) &
  Record<string, unknown>;

export type RunResultLineT = RunIdentityT;

export type RunFailureT = {
  identity: RunIdentityT;
  // what the row is, for the failures table: the word, a meaning title, a translation title
  label: string;
  reason: string;
  status?: number | undefined;
  item: BulkItemT;
};

export type RunProgressT = {
  processed: number;
  total: number;
  succeeded: number;
  failed: number;
};
