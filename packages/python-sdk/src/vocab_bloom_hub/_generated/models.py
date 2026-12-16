# Generated from apps/server/openapi/public-v1.json by scripts/generate_models.py — do not edit.
# ruff: noqa
# mypy: ignore-errors

from __future__ import annotations

from enum import Enum
from pydantic import BaseModel, Field, RootModel
from typing import Any


class TargetType(Enum):
    word = "word"
    meaning = "meaning"
    meaning_translation = "meaning_translation"
    short_translation = "short_translation"


class SuggestionEditV1DTO(BaseModel):
    target_type: TargetType
    target_id: float = Field(..., description="Id of the targeted row, from the word answers")
    changes: dict[str, Any] = Field(
        ...,
        description='The proposed field values, e.g. { "definition": "…" }. The accepted fields depend on target_type; unknown fields, empty values and values equal to the current ones are rejected',
    )


class Kind(Enum):
    report = "report"
    edit = "edit"


class CreateSuggestionV1ReqDTO(BaseModel):
    dataset: str = Field(
        ...,
        description="Installed, publicly open dataset containing the headword and all supplied IDs.",
        max_length=40,
        pattern="^(default|[a-z][a-z0-9_]{1,39})$",
    )
    headword: str = Field(..., description="The headword the report is about; must exist in the dictionary")
    word_id: dict[str, Any] | None = Field(
        None, description="Id of the entry (part of speech) the report points at, from the word answers"
    )
    kind: Kind = "report"
    message: dict[str, Any] | None = Field(
        None,
        description="What is wrong and, ideally, what would be right. Required for a report; an optional comment on an edit",
    )
    edits: list[SuggestionEditV1DTO] | None = Field(
        None, description="Edit flow: every touched target of the word form with its proposed values"
    )
    author_name: dict[str, Any] | None = Field(
        None,
        description="The name the sender wants to be credited by (issue #531). Kept only together with `author_consent: true`: once the correction is applied the name is shown next to it and travels with the copies of the data",
    )
    author_consent: dict[str, Any] | None = Field(
        None,
        description="The sender agrees that `author_name` is shown and exported; required when a name is given",
    )


class WordsBatchV1ReqDTO(BaseModel):
    words: list[str] = Field(
        ...,
        description="Headword spellings, 50 at most, each matched like GET /words/{word} (case-insensitively; an inflected form resolves to its base entry)",
        examples=[["run", "ran", "put up with"]],
        max_length=50,
        min_length=1,
    )


class Scope(Enum):
    word = "word"
    form = "form"


class Type(Enum):
    text = "text"
    integer = "integer"
    number = "number"
    boolean = "boolean"
    choice = "choice"


class Option(BaseModel):
    id: str
    label: str


class PublicSearchFieldV1T(BaseModel):
    entity: str
    scope: Scope
    filterable: bool
    id: str
    label: str
    type: Type
    options: list[Option] | None = None


class PublicSearchSchemaV1T(BaseModel):
    id: int | None = Field(...)
    revision: int | None = Field(...)
    fields: list[PublicSearchFieldV1T]


class Form(BaseModel):
    id: int
    word: str
    fields: dict[str, Any]


class PublicSearchMatchV1T(BaseModel):
    """
    Values use stable field IDs and choice IDs from the search metadata.
    """

    entity: str
    fields: dict[str, Any]
    form: Form | None = None


class PublicSearchV1MetaT(BaseModel):
    search_schema: PublicSearchSchemaV1T | None = None
    dataset: str | None = Field(None, description="Present only for an explicitly selected dataset.")
    count: int
    fuzzy: bool
    short_term: bool


class LicenseRelation(Enum):
    """
    All obligations apply, or the source explicitly offers a choice.
    """

    all = "all"
    any = "any"


class Scope1(Enum):
    """
    Dataset means that distribution between individual words is unknown.
    """

    word = "word"
    dataset = "dataset"


class Method(Enum):
    dataset = "dataset"
    manual = "manual"


class OriginLicenseT(BaseModel):
    """
    A durable statement of terms, not a pointer to a mutable dataset registry.
    """

    spdx: str | None = None
    name: str
    url: str
    text: str | None = Field(
        None, description="Required for custom licenses; preserved verbatim when supplied."
    )


class Method1(Enum):
    copy = "copy"
    fork = "fork"


class Via(BaseModel):
    """
    The intermediate dataset the material passed through; this adds no license obligations.
    """

    name: str
    version: str | None = Field(...)
    url: str | None = None


class OriginAcquisitionT(BaseModel):
    """
    An acquisition of a source snapshot, without repeating its license terms.
    """

    id: str
    method: Method1
    recorded_at: str | None = Field(...)
    revision: str | None = None
    via: Via | None = Field(
        None,
        description="The intermediate dataset the material passed through; this adds no license obligations.",
    )


class WordLicenseT(BaseModel):
    """
    One license can occur more than once; origin_id refers to origins or contributions.
    """

    origin_id: str
    spdx: str | None = None
    name: str
    url: str
    text: str | None = Field(
        None, description="Required for custom licenses; preserved verbatim when supplied."
    )


class EnPartOfSpeechE(Enum):
    unclassified = "unclassified"
    noun = "noun"
    verb = "verb"
    modal_verb = "modal_verb"
    adjective = "adjective"
    adverb = "adverb"
    pronoun = "pronoun"
    numeral = "numeral"
    numeral_fractional = "numeral_fractional"
    determiner = "determiner"
    interjection = "interjection"
    article = "article"
    preposition = "preposition"
    conjunction = "conjunction"
    letter = "letter"
    phrase = "phrase"
    grammar_pattern = "grammar_pattern"


class EnWordFormsE(Enum):
    inflected_form = "inflected_form"
    base_form = "base_form"
    plural_form = "plural_form"
    possessive_singular_form = "possessive_singular_form"
    possessive_plural_form = "possessive_plural_form"
    past_simple = "past_simple"
    past_participle = "past_participle"
    present_participle = "present_participle"
    third_person_singular = "third_person_singular"
    comparative_form = "comparative_form"
    superlative_form = "superlative_form"
    object = "object"
    possessive_adjective = "possessive_adjective"
    possessive_pronoun = "possessive_pronoun"
    reflexive = "reflexive"
    ordinal = "ordinal"
    multiplicative = "multiplicative"


class WordLevelE(Enum):
    A1 = "A1"
    A2 = "A2"
    B1 = "B1"
    B2 = "B2"
    C1 = "C1"
    C2 = "C2"


class EnAreaVariantsE(Enum):
    common = "common"
    british = "british"
    american = "american"
    australian = "australian"


class CategoryE(Enum):
    scientific = "scientific"
    technical = "technical"
    medical = "medical"
    legal = "legal"
    business = "business"
    IT = "IT"
    art = "art"
    political = "political"
    sport = "sport"
    culinary = "culinary"


class LanguageRegisterE(Enum):
    formal = "formal"
    informal = "informal"
    slang = "slang"


class Type1(Enum):
    ipa = "ipa"
    enpr = "enpr"


class PronunciationAudioT(BaseModel):
    """
    External recordings only; missing license metadata is an empty list, never the text license.
    """

    url: str
    source_url: str | None = None
    attribution: str | None = None
    licenses: list[OriginLicenseT]
    sort_order: int


class EnVerbTransitivityE(Enum):
    transitive = "transitive"
    intransitive = "intransitive"
    both = "both"


class EnPhrasalObjectPatternE(Enum):
    no_object = "no_object"
    inseparable = "inseparable"
    separable = "separable"
    separable_pronoun_only = "separable_pronoun_only"


class PublicSearchDetailedV1MetaT(BaseModel):
    search_schema: PublicSearchSchemaV1T | None = None
    dataset: str | None = Field(None, description="Present only for an explicitly selected dataset.")
    page: int
    limit: int
    has_more: bool
    fuzzy: bool
    short_term: bool


class Etymology(BaseModel):
    number: int
    text: str


class MeaningQuoteT(BaseModel):
    """
    A sourced quotation, in authored array order. Missing attribution is explicit.
    """

    text: str
    reference: str | None = Field(...)
    source_url: str | None = None


class AvailableTranslationLanguagesE(Enum):
    ru = "ru"
    es = "es"
    fr = "fr"
    de = "de"
    pt = "pt"
    zh = "zh"
    ar = "ar"


class PublicWordV1ShortTranslationT(BaseModel):
    id: int
    language: AvailableTranslationLanguagesE
    description: str
    variants_of_words: list[str]


class PublicHeadwordV1MetaT(BaseModel):
    word: str
    count: int
    variants: list[str] | None = None


class ChangeEntityE(Enum):
    """
    What was edited
    """

    word = "word"
    word_form = "word_form"
    meaning = "meaning"
    meaning_translation = "meaning_translation"
    short_translation = "short_translation"


class ChangeActionE(Enum):
    create = "create"
    update = "update"
    delete = "delete"


class ChangeFormRecordT(BaseModel):
    word: str
    form_of_word: str


class ChangeMeaningRecordT(BaseModel):
    title: str
    sort_order: int


class ChangeTranslationRecordT(BaseModel):
    meaning: ChangeMeaningRecordT
    language: str
    title: str


class ChangeShortTranslationRecordT(BaseModel):
    language: str
    description: str


class ChangeDiffT1(BaseModel):
    before: Any
    after: Any


class ChangeOriginE(Enum):
    """
    Where an edit came from
    """

    admin = "admin"
    suggestion = "suggestion"
    revert = "revert"


class PublicHeadwordHistoryV1MetaT(BaseModel):
    word: str
    count: int
    variants: list[str] | None = None


class Type2(Enum):
    text = "text"
    integer = "integer"
    number = "number"
    boolean = "boolean"
    choice = "choice"
    object = "object"
    relation = "relation"


class PublicSchemaFieldV1T(BaseModel):
    """
    Public descriptors use stable IDs from the dataset's immutable revision.
    """

    id: str
    label: str
    type: Type2
    many: bool
    options: list[Option] | None = None
    fields: list[PublicSchemaFieldV1T] | None = None
    target: str | None = None


class PublicWordSchemaEntityV1T(BaseModel):
    id: str
    label: str
    headword_field: str
    form_field: str | None = None
    fields: list[PublicSchemaFieldV1T]


class PublicWordSchemaV1T(BaseModel):
    template: str | None = Field(
        None, description="Catalog key when the dataset uses a built-in schema directly."
    )
    id: int | None = Field(
        ..., description="SQLite's built-in development dictionary has no pinned revision."
    )
    revision: int | None = Field(...)
    name: str
    entities: list[PublicWordSchemaEntityV1T]


class PublicWordDatasetsV1MetaT(BaseModel):
    word: str
    datasets: int
    found: int


class PublicWordsBatchV1MetaT(BaseModel):
    count: int
    not_found: list[str]


class PublicWordsV1MetaT(BaseModel):
    limit: int
    has_more: bool
    next_cursor: str | None = Field(...)


class PublicDatasetCountsV1T(BaseModel):
    entries: int
    words: int
    phrases: int
    grammar_patterns: int
    word_forms: int
    meanings: int
    meaning_translations: int
    short_translations: int


class PublicAvailableLanguagesV1T(BaseModel):
    source: list[str]
    translations: list[AvailableTranslationLanguagesE]


class PublicSuggestionCreatedV1T(BaseModel):
    id: int
    status: str


class PublicSuggestionCreatedV1ResT(BaseModel):
    data: PublicSuggestionCreatedV1T


class PublicApiErrorT(BaseModel):
    statusCode: float
    message: str
    error: bool


class Status(Enum):
    number_200 = 200


class Status1(Enum):
    number_404 = 404


class Meta(BaseModel):
    """
    found counts datasets with entries, including for adapters whose misses are HTTP 200.
    """

    language: str
    word: str
    datasets: int
    found: int


class DictionaryApiDefinitionT(BaseModel):
    definition: str
    example: str | None = None
    synonyms: list[str]
    antonyms: list[str]


class VocabBloom1(BaseModel):
    """
    Lossless recording terms; the upstream singular license cannot express all of these.
    """

    attribution: str | None = Field(...)
    licenses: list[OriginLicenseT]


class DictionaryApiLicenseT(BaseModel):
    name: str
    url: str


class DictionaryApiErrorT(BaseModel):
    title: str
    message: str
    resolution: str


class Status2(Enum):
    number_200 = 200


class Status3(Enum):
    number_404 = 404


class DictionaryApiMeaningT(BaseModel):
    partOfSpeech: str
    definitions: list[DictionaryApiDefinitionT]
    synonyms: list[str]
    antonyms: list[str]


class Status4(Enum):
    number_200 = 200


class Source(BaseModel):
    url: str
    license: DictionaryApiLicenseT


class Type3(Enum):
    ipa = "ipa"
    enpr = "enpr"


class Pronunciation(BaseModel):
    type: Type3
    text: str
    tags: list[str]


class Form1(BaseModel):
    word: str
    tags: list[str]


class FreeDictionaryLanguageT(BaseModel):
    code: str
    name: str


class Quote(BaseModel):
    text: str
    reference: str


class Translation(BaseModel):
    language: FreeDictionaryLanguageT
    word: str


class FreeDictionarySenseT(BaseModel):
    definition: str
    tags: list[str]
    examples: list[str]
    quotes: list[Quote]
    synonyms: list[str]
    antonyms: list[str]
    translations: list[Translation] | None = None
    subsenses: list[FreeDictionarySenseT]


class FreeDictionaryErrorT(RootModel[str]):
    root: str = Field(
        ..., description="Upstream parameter errors are plain text, not the native error envelope."
    )


class FreeDictionaryLanguagesResTItem(BaseModel):
    words: int
    code: str
    name: str


class FreeDictionaryLanguagesResT(RootModel[list[FreeDictionaryLanguagesResTItem]]):
    root: list[FreeDictionaryLanguagesResTItem]


class Meta3(BaseModel):
    max_search_datasets: int


class Status5(Enum):
    ok = "ok"


class Status6(Enum):
    unavailable = "unavailable"


class Error(Enum):
    dataset_unavailable = "dataset_unavailable"


class Meta4(BaseModel):
    datasets: int
    partial: bool


class Data4(BaseModel):
    enabled: bool
    dataset: str | None = Field(None, description="Present when the caller supplied a dataset.")
    available: bool | None = None
    reason: str | None = None
    profile_id: str | None = None


class PublicSemanticStatusV1ResT(BaseModel):
    data: Data4


class OriginT(BaseModel):
    id: str
    name: str
    version: str | None = Field(...)
    url: str | None = None
    record_url: str | None = None
    licenses: list[OriginLicenseT]
    license_relation: LicenseRelation = Field(
        ..., description="All obligations apply, or the source explicitly offers a choice."
    )
    attribution: str
    notices: list[str]
    scope: Scope1 = Field(
        ..., description="Dataset means that distribution between individual words is unknown."
    )
    method: Method
    recorded_at: str | None = Field(...)
    acquisitions: list[OriginAcquisitionT] | None = Field(
        None, description="Copy/fork events belonging to this source snapshot; absent before any acquisition."
    )
    inherited: bool = Field(
        ..., description="Automatically inherited terms cannot be removed by ordinary editing."
    )


class PronunciationT(BaseModel):
    """
    Portable pronunciation; database IDs never travel in datasets or public responses.
    """

    audio: list[PronunciationAudioT] | None = Field(
        None, description="Recordings carry their own terms, independent of the word's text."
    )
    type: Type1
    text: str | None = Field(...)
    area_variant: EnAreaVariantsE
    sort_order: int


class PublicWordV1FormT(BaseModel):
    alternatives: list[str] | None = None
    id: int
    word: str
    form_of_word: EnWordFormsE
    area_variant: EnAreaVariantsE
    transcription: str | None = Field(...)
    pronunciations: list[PronunciationT] | None = Field(
        None, description="Ordered pronunciations, with legacy transcription and base-form fallback."
    )


class PublicWordV1MeaningTranslationT(BaseModel):
    id: int
    language: AvailableTranslationLanguagesE
    title: str
    definition: str
    variants_of_words: list[str]


class PublicMeaningV1T(BaseModel):
    origins: list[OriginT] | None = None
    contributions: list[OriginT] | None = None
    licenses: list[WordLicenseT] | None = None
    word_id: int
    part_of_speech: EnPartOfSpeechE
    source: str | None = None
    modified: bool | None = None
    etymology_number: int | None = Field(
        None, description="Local number of the owning word etymology; null when unknown."
    )
    id: int
    sort_order: int
    title: str
    definition: str
    is_obsolete: bool
    examples: list[str]
    quotes: list[MeaningQuoteT] | None = None
    categories: list[CategoryE]
    meaning_level: WordLevelE | None = Field(...)
    area_variant: EnAreaVariantsE
    language_register: LanguageRegisterE | None = Field(...)
    translations: list[PublicWordV1MeaningTranslationT]
    synonyms: list[str]
    antonyms: list[str]


class PublicHeadwordMeaningsV1ResT(BaseModel):
    data: list[PublicMeaningV1T]
    meta: PublicHeadwordV1MetaT


class PublicWordFormV1T(BaseModel):
    origins: list[OriginT] | None = None
    contributions: list[OriginT] | None = None
    licenses: list[WordLicenseT] | None = None
    word_id: int
    part_of_speech: EnPartOfSpeechE
    source: str | None = None
    modified: bool | None = None
    alternatives: list[str] | None = None
    id: int
    word: str
    form_of_word: EnWordFormsE
    area_variant: EnAreaVariantsE
    transcription: str | None = Field(...)
    pronunciations: list[PronunciationT] | None = Field(
        None, description="Ordered pronunciations, with legacy transcription and base-form fallback."
    )


class PublicHeadwordFormsV1ResT(BaseModel):
    data: list[PublicWordFormV1T]
    meta: PublicHeadwordV1MetaT


class PublicShortTranslationV1T(BaseModel):
    origins: list[OriginT] | None = None
    contributions: list[OriginT] | None = None
    licenses: list[WordLicenseT] | None = None
    word_id: int
    part_of_speech: EnPartOfSpeechE
    source: str | None = None
    modified: bool | None = None
    id: int
    language: AvailableTranslationLanguagesE
    description: str
    variants_of_words: list[str]


class PublicMeaningTranslationV1T(BaseModel):
    meaning_id: int
    origins: list[OriginT] | None = None
    contributions: list[OriginT] | None = None
    licenses: list[WordLicenseT] | None = None
    word_id: int
    part_of_speech: EnPartOfSpeechE
    source: str | None = None
    modified: bool | None = None
    id: int
    language: AvailableTranslationLanguagesE
    title: str
    definition: str
    variants_of_words: list[str]


class PublicWordLinkV1T(BaseModel):
    meaning_id: int
    word: str
    origins: list[OriginT] | None = None
    contributions: list[OriginT] | None = None
    licenses: list[WordLicenseT] | None = None
    word_id: int
    part_of_speech: EnPartOfSpeechE
    source: str | None = None
    modified: bool | None = None


class PublicHeadwordLinksV1ResT(BaseModel):
    data: list[PublicWordLinkV1T]
    meta: PublicHeadwordV1MetaT


class PublicDatasetTermsV1T(BaseModel):
    origins: list[OriginT] | None = None
    licenses: list[WordLicenseT] | None = None
    description: str | None = None
    dataset: str
    title: str | None = None
    source: str
    dataset_version: str | None = Field(...)
    license: str
    license_url: str
    attribution: str
    attribution_url: str | None = Field(...)
    notice: str
    license_text: str


class PublicSchemaEntryV1T(BaseModel):
    word: str
    entity: str | None = Field(
        ..., description="Null for a lexical entry without a corresponding schema record."
    )
    values: dict[str, Any] = Field(
        ..., description="Typed values keyed by field ID, recursively for objects and ordered lists."
    )
    origins: list[OriginT] | None = None
    contributions: list[OriginT] | None = None
    licenses: list[WordLicenseT] | None = None
    word_id: int
    part_of_speech: EnPartOfSpeechE
    source: str | None = None
    modified: bool | None = None


class PublicWordFieldsMetaV1T(BaseModel):
    variants: list[str]
    schema_: PublicWordSchemaV1T = Field(..., alias="schema")
    origins: list[OriginT] | None = None
    licenses: list[WordLicenseT] | None = None
    description: str | None = None
    dataset: str
    title: str | None = None
    source: str
    dataset_version: str | None = Field(...)
    license: str
    license_url: str
    attribution: str
    attribution_url: str | None = Field(...)
    notice: str
    license_text: str


class PublicWordFieldsV1ResT(BaseModel):
    data: list[PublicSchemaEntryV1T]
    meta: PublicWordFieldsMetaV1T


class PublicHeadwordTranslationsV1T(BaseModel):
    short_translations: list[PublicShortTranslationV1T]
    meaning_translations: list[PublicMeaningTranslationV1T]


class PublicHeadwordTranslationsV1ResT(BaseModel):
    meta: PublicHeadwordV1MetaT
    data: PublicHeadwordTranslationsV1T


class PublicMetaV1T(BaseModel):
    origins: list[OriginT] | None = None
    licenses: list[WordLicenseT] | None = None
    description: str | None = None
    api_version: str
    app_version: str
    dataset_version: str | None = Field(...)
    license: str
    license_url: str
    attribution: str
    notice: str
    dataset: str | None = None
    title: str | None = None
    source: str | None = None
    attribution_url: str | None = None
    license_text: str | None = None
    modified_entries: int | None = None
    counts: PublicDatasetCountsV1T
    available_languages: PublicAvailableLanguagesV1T


class PublicMetaV1ResT(BaseModel):
    data: PublicMetaV1T


class Data1(BaseModel):
    """
    Each response is scoped to the dataset whose terms surround it; entries are never merged.
    """

    status: Status1
    response: DictionaryApiErrorT
    origins: list[OriginT] | None = None
    licenses: list[WordLicenseT] | None = None
    description: str | None = None
    dataset: str
    title: str | None = None
    source: str
    dataset_version: str | None = Field(...)
    license: str
    license_url: str
    attribution: str
    attribution_url: str | None = Field(...)
    notice: str
    license_text: str


class VocabBloom(BaseModel):
    """
    Complete terms and modification indication, additive to the upstream shape.
    """

    dataset: str
    source: str
    modified: bool
    origins: list[OriginT]
    contributions: list[OriginT]
    licenses: list[WordLicenseT]


class DictionaryApiPhoneticT(BaseModel):
    text: str | None = None
    audio: str
    sourceUrl: str | None = None
    license: DictionaryApiLicenseT | None = None
    vocabBloom: VocabBloom1 | None = Field(
        None,
        description="Lossless recording terms; the upstream singular license cannot express all of these.",
    )


class Data3(BaseModel):
    """
    Each response is scoped to the dataset whose terms surround it; entries are never merged.
    """

    status: Status3
    response: DictionaryApiErrorT
    origins: list[OriginT] | None = None
    licenses: list[WordLicenseT] | None = None
    description: str | None = None
    dataset: str
    title: str | None = None
    source: str
    dataset_version: str | None = Field(...)
    license: str
    license_url: str
    attribution: str
    attribution_url: str | None = Field(...)
    notice: str
    license_text: str


class DictionaryApiV2ResTItem(BaseModel):
    meanings: list[DictionaryApiMeaningT]
    word: str
    phonetic: str | None = None
    phonetics: list[DictionaryApiPhoneticT]
    origin: str | None = None
    license: DictionaryApiLicenseT | None = None
    sourceUrls: list[str]
    vocabBloom: VocabBloom = Field(
        ..., description="Complete terms and modification indication, additive to the upstream shape."
    )


class VocabBloom3(BaseModel):
    """
    Native entry identity and lossless terms; additive to the upstream format.
    """

    word: str
    dataset: str
    source: str
    modified: bool
    origins: list[OriginT]
    contributions: list[OriginT]
    licenses: list[WordLicenseT]


class FreeDictionaryEntryT(BaseModel):
    language: FreeDictionaryLanguageT
    partOfSpeech: str
    pronunciations: list[Pronunciation]
    forms: list[Form1]
    senses: list[FreeDictionarySenseT]
    synonyms: list[str]
    antonyms: list[str]
    vocabBloom: VocabBloom3 = Field(
        ..., description="Native entry identity and lossless terms; additive to the upstream format."
    )


class PublicDatasetsV1ResT(BaseModel):
    """
    Public selector inventory, in installation order; no dictionary connections or counts.
    """

    data: list[PublicDatasetTermsV1T]
    meta: Meta3


class PublicSearchDatasetUnavailableV1T(BaseModel):
    """
    A failed reader has no result list or paging metadata; it is not an empty match.
    """

    status: Status6
    error: Error
    origins: list[OriginT] | None = None
    licenses: list[WordLicenseT] | None = None
    description: str | None = None
    dataset: str
    title: str | None = None
    source: str
    dataset_version: str | None = Field(...)
    license: str
    license_url: str
    attribution: str
    attribution_url: str | None = Field(...)
    notice: str
    license_text: str


class Meaning(BaseModel):
    source: str
    modified: bool
    etymology_number: int | None = Field(
        None, description="Local number of the owning word etymology; null when unknown."
    )
    id: int
    sort_order: int
    title: str
    definition: str
    is_obsolete: bool
    examples: list[str]
    quotes: list[MeaningQuoteT] | None = None
    categories: list[CategoryE]
    meaning_level: WordLevelE | None = Field(...)
    area_variant: EnAreaVariantsE
    language_register: LanguageRegisterE | None = Field(...)
    translations: list[PublicWordV1MeaningTranslationT]
    synonyms: list[str]
    antonyms: list[str]


class Meta5(BaseModel):
    count: int
    limit: int
    dataset: PublicDatasetTermsV1T
    profile_id: str


class PublicSearchWordV1T(BaseModel):
    schema_match: PublicSearchMatchV1T | None = None
    alternatives: list[str] | None = Field(
        None, description="Alternative spellings of this headword, shared by all its parts of speech."
    )
    origins: list[OriginT] | None = None
    contributions: list[OriginT] | None = Field(
        None, description="Terms of the datasets whose edits still contribute to this word."
    )
    licenses: list[WordLicenseT] | None = None
    id: int
    word: str
    part_of_speech: EnPartOfSpeechE
    form_of_word: EnWordFormsE
    is_obsolete: bool
    is_abbreviation: bool
    word_level: WordLevelE | None = Field(...)
    area_variant: EnAreaVariantsE | None = Field(...)
    categories: list[CategoryE]
    language_register: LanguageRegisterE | None = Field(...)
    description: str | None = Field(...)
    transcription: str | None = Field(...)
    pronunciations: list[PronunciationT] | None = Field(
        None, description="Ordered pronunciations, with legacy transcription and base-form fallback."
    )
    pattern: list[str] | None = Field(...)
    noun___irregular_plural: bool | None = Field(...)
    noun___uncountable: bool | None = Field(...)
    noun___is_proper: bool | None = Field(...)
    noun___always_plural: bool | None = Field(...)
    verb___is_irregular: bool | None = Field(...)
    verb___transitivity: EnVerbTransitivityE | None = Field(...)
    verb___is_phrasal: bool | None = Field(...)
    verb___phrasal_object_pattern: EnPhrasalObjectPatternE | None = Field(...)
    base_phrasal: str | None = Field(...)
    forms: list[PublicWordV1FormT]
    similarity: float | None = None
    source: str | None = None
    modified: bool | None = None


class PublicWordV1MeaningT(BaseModel):
    etymology_number: int | None = Field(
        None, description="Local number of the owning word etymology; null when unknown."
    )
    id: int
    sort_order: int
    title: str
    definition: str
    is_obsolete: bool
    examples: list[str]
    quotes: list[MeaningQuoteT] | None = None
    categories: list[CategoryE]
    meaning_level: WordLevelE | None = Field(...)
    area_variant: EnAreaVariantsE
    language_register: LanguageRegisterE | None = Field(...)
    translations: list[PublicWordV1MeaningTranslationT]
    synonyms: list[str]
    antonyms: list[str]


class PublicChangeV1T(BaseModel):
    inherited_from: OriginT | None = None
    contribution: OriginT | None = Field(
        None, description="Terms captured when this edit was made, independent of later dataset changes."
    )
    reason: str | None = None
    created_at: str
    word: str
    part_of_speech: str | None = Field(...)
    entity: ChangeEntityE
    action: ChangeActionE
    record: (
        ChangeFormRecordT
        | ChangeMeaningRecordT
        | ChangeTranslationRecordT
        | ChangeShortTranslationRecordT
        | None
    ) = Field(
        ...,
        description="The record of an entry an edit is about, by what it says rather than by its id: ids change when a dataset is updated and differ between instances. Null for the word itself — the headword and the part of speech name it.",
    )
    diff: dict[str, ChangeDiffT1]
    origin: ChangeOriginE
    author: str | None = Field(...)
    source: str | None = None


class PublicHeadwordHistoryV1ResT(BaseModel):
    data: list[PublicChangeV1T]
    meta: PublicHeadwordHistoryV1MetaT


class DictionaryApiV1ResTItem(BaseModel):
    meaning: dict[str, list[DictionaryApiDefinitionT]]
    word: str
    phonetic: str | None = None
    phonetics: list[DictionaryApiPhoneticT]
    origin: str | None = None
    license: DictionaryApiLicenseT | None = None
    sourceUrls: list[str]
    vocabBloom: VocabBloom = Field(
        ..., description="Complete terms and modification indication, additive to the upstream shape."
    )


class Data2(BaseModel):
    """
    Each response is scoped to the dataset whose terms surround it; entries are never merged.
    """

    status: Status2
    response: list[DictionaryApiV2ResTItem]
    origins: list[OriginT] | None = None
    licenses: list[WordLicenseT] | None = None
    description: str | None = None
    dataset: str
    title: str | None = None
    source: str
    dataset_version: str | None = Field(...)
    license: str
    license_url: str
    attribution: str
    attribution_url: str | None = Field(...)
    notice: str
    license_text: str


class DictionaryApiV2DatasetsResT(BaseModel):
    data: list[Data2 | Data3]
    meta: Meta = Field(
        ...,
        description="found counts datasets with entries, including for adapters whose misses are HTTP 200.",
    )


class FreeDictionaryEntriesResT(BaseModel):
    word: str
    entries: list[FreeDictionaryEntryT]
    source: Source
    vocabBloom: PublicDatasetTermsV1T = Field(
        ..., description="Terms of the dataset read. Word-specific origins are retained on each entry."
    )


class PublicSemanticMatchV1T(BaseModel):
    """
    A matching existing sense, with cosine similarity (not a confidence probability).
    """

    word: PublicSearchWordV1T
    meaning: Meaning
    score: float = Field(
        ..., description="Cosine similarity from -1 to 1; no calibrated no-answer threshold."
    )


class PublicSemanticSearchV1ResT(BaseModel):
    data: list[PublicSemanticMatchV1T]
    meta: Meta5


class PublicSearchV1ResT(BaseModel):
    data: list[PublicSearchWordV1T]
    meta: PublicSearchV1MetaT


class PublicWordV1T(BaseModel):
    etymologies: list[Etymology] | None = None
    meanings: list[PublicWordV1MeaningT]
    short_translations: list[PublicWordV1ShortTranslationT]
    phrasal_variants: list[str] | None = None
    schema_match: PublicSearchMatchV1T | None = None
    alternatives: list[str] | None = Field(
        None, description="Alternative spellings of this headword, shared by all its parts of speech."
    )
    origins: list[OriginT] | None = None
    contributions: list[OriginT] | None = Field(
        None, description="Terms of the datasets whose edits still contribute to this word."
    )
    licenses: list[WordLicenseT] | None = None
    id: int
    word: str
    part_of_speech: EnPartOfSpeechE
    form_of_word: EnWordFormsE
    is_obsolete: bool
    is_abbreviation: bool
    word_level: WordLevelE | None = Field(...)
    area_variant: EnAreaVariantsE | None = Field(...)
    categories: list[CategoryE]
    language_register: LanguageRegisterE | None = Field(...)
    description: str | None = Field(...)
    transcription: str | None = Field(...)
    pronunciations: list[PronunciationT] | None = Field(
        None, description="Ordered pronunciations, with legacy transcription and base-form fallback."
    )
    pattern: list[str] | None = Field(...)
    noun___irregular_plural: bool | None = Field(...)
    noun___uncountable: bool | None = Field(...)
    noun___is_proper: bool | None = Field(...)
    noun___always_plural: bool | None = Field(...)
    verb___is_irregular: bool | None = Field(...)
    verb___transitivity: EnVerbTransitivityE | None = Field(...)
    verb___is_phrasal: bool | None = Field(...)
    verb___phrasal_object_pattern: EnPhrasalObjectPatternE | None = Field(...)
    base_phrasal: str | None = Field(...)
    forms: list[PublicWordV1FormT]
    similarity: float | None = None
    source: str | None = None
    modified: bool | None = None


class PublicWordV1ResT(BaseModel):
    data: PublicWordV1T


class PublicHeadwordV1ResT(BaseModel):
    data: list[PublicWordV1T]
    meta: PublicHeadwordV1MetaT


class PublicWordDatasetV1T(BaseModel):
    word: str
    variants: list[str]
    count: int
    entries: list[PublicWordV1T]
    origins: list[OriginT] | None = None
    licenses: list[WordLicenseT] | None = None
    description: str | None = None
    dataset: str
    title: str | None = None
    source: str
    dataset_version: str | None = Field(...)
    license: str
    license_url: str
    attribution: str
    attribution_url: str | None = Field(...)
    notice: str
    license_text: str


class PublicWordDatasetsV1ResT(BaseModel):
    data: list[PublicWordDatasetV1T]
    meta: PublicWordDatasetsV1MetaT


class PublicWordsBatchItemV1T(BaseModel):
    word: str
    count: int
    entries: list[PublicWordV1T]


class PublicWordsBatchV1ResT(BaseModel):
    data: list[PublicWordsBatchItemV1T]
    meta: PublicWordsBatchV1MetaT


class PublicWordsV1ResT(BaseModel):
    data: list[PublicWordV1T]
    meta: PublicWordsV1MetaT


class Data(BaseModel):
    """
    Each response is scoped to the dataset whose terms surround it; entries are never merged.
    """

    status: Status
    response: list[DictionaryApiV1ResTItem]
    origins: list[OriginT] | None = None
    licenses: list[WordLicenseT] | None = None
    description: str | None = None
    dataset: str
    title: str | None = None
    source: str
    dataset_version: str | None = Field(...)
    license: str
    license_url: str
    attribution: str
    attribution_url: str | None = Field(...)
    notice: str
    license_text: str


class DictionaryApiV1DatasetsResT(BaseModel):
    data: list[Data | Data1]
    meta: Meta = Field(
        ...,
        description="found counts datasets with entries, including for adapters whose misses are HTTP 200.",
    )


class Datum(BaseModel):
    status: Status4
    response: FreeDictionaryEntriesResT
    origins: list[OriginT] | None = None
    licenses: list[WordLicenseT] | None = None
    description: str | None = None
    dataset: str
    title: str | None = None
    source: str
    dataset_version: str | None = Field(...)
    license: str
    license_url: str
    attribution: str
    attribution_url: str | None = Field(...)
    notice: str
    license_text: str


class FreeDictionaryDatasetsResT(BaseModel):
    data: list[Datum]
    meta: Meta = Field(
        ...,
        description="found counts datasets with entries, including for adapters whose misses are HTTP 200.",
    )


class PublicSearchDatasetResultV1T(BaseModel):
    status: Status5
    data: list[PublicWordV1T]
    meta: PublicSearchDetailedV1MetaT
    origins: list[OriginT] | None = None
    licenses: list[WordLicenseT] | None = None
    description: str | None = None
    dataset: str
    title: str | None = None
    source: str
    dataset_version: str | None = Field(...)
    license: str
    license_url: str
    attribution: str
    attribution_url: str | None = Field(...)
    notice: str
    license_text: str


class PublicSearchDatasetsV1ResT(BaseModel):
    data: list[PublicSearchDatasetResultV1T | PublicSearchDatasetUnavailableV1T]
    meta: Meta4


class PublicSearchDetailedV1ResT(BaseModel):
    data: list[PublicWordV1T]
    meta: PublicSearchDetailedV1MetaT


PublicSchemaFieldV1T.model_rebuild()
FreeDictionarySenseT.model_rebuild()
