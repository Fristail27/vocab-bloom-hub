// Historical migrations used to exercise legacy fixtures. They are never registered by v2.
import { AddSchemaSpellings1795900000000 } from './1795900000000-AddSchemaSpellings';
import { AddDictionarySchemas1795800000000 } from './1795800000000-AddDictionarySchemas';
import { ShareDictionaryTables1795600000000 } from './1795600000000-ShareDictionaryTables';
import { IndexDictionaryUpdatedAt1795700000000 } from './1795700000000-IndexDictionaryUpdatedAt';
import { AddDatasetVisibility1792000000000 } from './1792000000000-AddDatasetVisibility';
import { AddDatasetOrigins1790200000000 } from './1790200000000-AddDatasetOrigins';
import { AddDatasetTermsUpdatedAt1790200002000 } from './1790200002000-AddDatasetTermsUpdatedAt';
import { Baseline1786903614082 } from './1786903614082-Baseline';
import { AddMeaningSynonyms1787504717645 } from './1787504717645-AddMeaningSynonyms';
import { AddMeaningAntonyms1787850000000 } from './1787850000000-AddMeaningAntonyms';
import { AddEntryWordCollateCIndex1788200000000 } from './1788200000000-AddEntryWordCollateCIndex';
import { AddWordFilterIndexes1788300000000 } from './1788300000000-AddWordFilterIndexes';
import { AddEntryWordTrigramIndex1788400000000 } from './1788400000000-AddEntryWordTrigramIndex';
import { AddAuditLog1788500000000 } from './1788500000000-AddAuditLog';
import { AddEntryUserModifiedFlag1788600000000 } from './1788600000000-AddEntryUserModifiedFlag';
import { AddSuggestions1788700000000 } from './1788700000000-AddSuggestions';
import { AddSuggestionEditPayload1788800000000 } from './1788800000000-AddSuggestionEditPayload';
import { AddSpanishTranslationLanguage1788900000000 } from './1788900000000-AddSpanishTranslationLanguage';
import { AddFrenchTranslationLanguage1789000000000 } from './1789000000000-AddFrenchTranslationLanguage';
import { AddGermanAndPortugueseTranslationLanguages1789100000000 } from './1789100000000-AddGermanAndPortugueseTranslationLanguages';
import { AddCaseFoldedWordIndexes1789200000000 } from './1789200000000-AddCaseFoldedWordIndexes';
import { AddChineseTranslationLanguage1789300000000 } from './1789300000000-AddChineseTranslationLanguage';
import { AddArabicTranslationLanguage1789400000000 } from './1789400000000-AddArabicTranslationLanguage';
import { AddDatasets1789600000000 } from './1789600000000-AddDatasets';
import { AddOwnDatasets1790000000000 } from './1790000000000-AddOwnDatasets';
import { AddOwnDatasetMark1790100000000 } from './1790100000000-AddOwnDatasetMark';

// Every migration class must be listed here: both the CLI DataSource and the
// runtime TypeORM options read this array. An explicit list (instead of a
// path glob) resolves identically from ts-node and from the compiled dist.
//
// All structural changes, including dictionary tables, run once per installation.
export const migrations = [
  Baseline1786903614082,
  AddMeaningSynonyms1787504717645,
  AddMeaningAntonyms1787850000000,
  AddEntryWordCollateCIndex1788200000000,
  AddWordFilterIndexes1788300000000,
  AddEntryWordTrigramIndex1788400000000,
  AddAuditLog1788500000000,
  AddEntryUserModifiedFlag1788600000000,
  AddSuggestions1788700000000,
  AddSuggestionEditPayload1788800000000,
  AddSpanishTranslationLanguage1788900000000,
  AddFrenchTranslationLanguage1789000000000,
  AddGermanAndPortugueseTranslationLanguages1789100000000,
  AddCaseFoldedWordIndexes1789200000000,
  AddChineseTranslationLanguage1789300000000,
  AddArabicTranslationLanguage1789400000000,
  AddDatasets1789600000000,
  AddOwnDatasets1790000000000,
  AddOwnDatasetMark1790100000000,
  AddDatasetOrigins1790200000000,
  AddDatasetTermsUpdatedAt1790200002000,
  AddDatasetVisibility1792000000000,
  ShareDictionaryTables1795600000000,
  IndexDictionaryUpdatedAt1795700000000,
  AddDictionarySchemas1795800000000,
  AddSchemaSpellings1795900000000,
];
