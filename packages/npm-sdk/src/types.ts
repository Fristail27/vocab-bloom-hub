/**
 * The public contract, under readable names. Everything here is derived
 * from the generated OpenAPI types (`src/generated/openapi.ts`, produced
 * from the server's `openapi/public-v1.json`), so it cannot drift from the
 * API. The generated module stays importable for anything not aliased.
 */
import type { components, operations } from './generated/openapi';

type Schemas = components['schemas'];

// ------------------------------------------------------------- entities
export type Word = Schemas['PublicWordV1T'];
export type SearchWord = Schemas['PublicSearchWordV1T'];
export type SearchField = Schemas['PublicSearchFieldV1T'];
export type SearchSchema = Schemas['PublicSearchSchemaV1T'];
export type SearchMatch = Schemas['PublicSearchMatchV1T'];
export type Meaning = Schemas['PublicMeaningV1T'];
export type WordForm = Schemas['PublicWordFormV1T'];
export type ShortTranslation = Schemas['PublicShortTranslationV1T'];
export type MeaningTranslation = Schemas['PublicMeaningTranslationV1T'];
export type HeadwordTranslations = Schemas['PublicHeadwordTranslationsV1T'];
export type WordLink = Schemas['PublicWordLinkV1T'];
/** One edit made on the instance, with the values before and after */
export type Change = Schemas['PublicChangeV1T'];
/** What one dataset of the instance says about a headword, under the terms of that dataset */
export type WordDataset = Schemas['PublicWordDatasetV1T'];
export type WordsBatchItem = Schemas['PublicWordsBatchItemV1T'];
export type Meta = Schemas['PublicMetaV1T'];
export type DatasetCounts = Schemas['PublicDatasetCountsV1T'];
export type AvailableLanguages = Schemas['PublicAvailableLanguagesV1T'];
export type ApiError = Schemas['PublicApiErrorT'];

// ----------------------------------------------------------------- enums
export type PartOfSpeech = Schemas['EnPartOfSpeechE'];
export type WordLevel = Schemas['WordLevelE'];
export type LanguageRegister = Schemas['LanguageRegisterE'];
export type Category = Schemas['CategoryE'];
export type AreaVariant = Schemas['EnAreaVariantsE'];
export type WordFormKind = Schemas['EnWordFormsE'];
export type VerbTransitivity = Schemas['EnVerbTransitivityE'];
export type PhrasalObjectPattern = Schemas['EnPhrasalObjectPatternE'];
export type TranslationLanguage = Schemas['AvailableTranslationLanguagesE'];

// -------------------------------------------------------------- requests
// the searches are GET reads (issue #396): their request types are the query strings
// The client or per-call options may supply the dataset instead.
type WithDataset<T> = Omit<T, 'dataset'> & { dataset?: string };
export type SearchRequest = WithDataset<
  NonNullable<operations['PublicSearchController_searchGet']['parameters']['query']>
>;
export type DetailedSearchRequest = WithDataset<
  NonNullable<operations['PublicSearchController_searchDetailedGet']['parameters']['query']>
>;
export type WordFilters = WithDataset<
  NonNullable<operations['PublicDictionaryController_random']['parameters']['query']>
>;
export type ListWordsQuery = WithDataset<
  NonNullable<operations['PublicWordsController_list']['parameters']['query']>
>;
export type TranslationsQuery = WithDataset<
  NonNullable<operations['PublicWordsController_translations']['parameters']['query']>
>;
export type SuggestionRequest = WithDataset<Schemas['CreateSuggestionV1ReqDTO']>;
export type WordsBatchRequest = Schemas['WordsBatchV1ReqDTO'];

// ------------------------------------------------------------- responses
export type SearchResponse = Schemas['PublicSearchV1ResT'];
export type DetailedSearchResponse = Schemas['PublicSearchDetailedV1ResT'];
export type WordResponse = Schemas['PublicWordV1ResT'];
export type HeadwordResponse = Schemas['PublicHeadwordV1ResT'];
export type MeaningsResponse = Schemas['PublicHeadwordMeaningsV1ResT'];
export type TranslationsResponse = Schemas['PublicHeadwordTranslationsV1ResT'];
export type FormsResponse = Schemas['PublicHeadwordFormsV1ResT'];
export type LinksResponse = Schemas['PublicHeadwordLinksV1ResT'];
export type HistoryResponse = Schemas['PublicHeadwordHistoryV1ResT'];
export type WordFieldsResponse = Schemas['PublicWordFieldsV1ResT'];
export type WordDatasetsResponse = Schemas['PublicWordDatasetsV1ResT'];
export type WordsResponse = Schemas['PublicWordsV1ResT'];
export type WordsBatchResponse = Schemas['PublicWordsBatchV1ResT'];
export type MetaResponse = Schemas['PublicMetaV1ResT'];
export type SuggestionCreatedResponse = Schemas['PublicSuggestionCreatedV1ResT'];

/** Grouped detailed search in 1–5 public datasets; repeated dataset query keys. */
export type SearchDatasetsRequest = NonNullable<
  operations['PublicSearchController_searchDatasetsGet']['parameters']['query']
>;
export type SearchDatasetsResponse = Schemas['PublicSearchDatasetsV1ResT'];
export type SearchDataset = Schemas['PublicSearchDatasetV1T'];
export type DatasetsResponse = Schemas['PublicDatasetsV1ResT'];
export type DatasetTerms = Schemas['PublicDatasetTermsV1T'];

export type SemanticSearchRequest = WithDataset<
  NonNullable<operations['PublicSemanticController_search']['parameters']['query']>
>;
export type SemanticSearchResponse = Schemas['PublicSemanticSearchV1ResT'];
export type SemanticStatusResponse = Schemas['PublicSemanticStatusV1ResT'];
