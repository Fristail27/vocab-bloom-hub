/** Stable keys identify an entity, field or option across revisions. Labels are editable. */
export type SchemaLabelT = { id: string; label: string };
export const schemaFieldTypes = [
  'text',
  'integer',
  'number',
  'boolean',
  'choice',
  'object',
  'relation',
] as const;
export type SchemaFieldTypeT = (typeof schemaFieldTypes)[number];
export type SchemaFieldT = SchemaLabelT & {
  type: SchemaFieldTypeT;
  many: boolean;
  required: boolean;
  searchable: boolean;
  options?: SchemaLabelT[];
  fields?: SchemaFieldT[];
  target?: string;
};
export type SchemaEntityT = SchemaLabelT & { fields: SchemaFieldT[] };
/** Scalar field IDs on one sense entity. The record's sync_id is its portable identity. */
export type SchemaMeaningT = {
  entity: string;
  word: string;
  part_of_speech?: string;
  title?: string;
  definition?: string;
  sort_order?: string;
};
export type SchemaDefinitionT = { name: string; entities: SchemaEntityT[]; meaning?: SchemaMeaningT };
export type SchemaRevisionT = { schema_id: number; revision: number; definition: SchemaDefinitionT };
export type SchemaSummaryT = {
  id: number;
  name: string;
  revision: number;
  datasets: { name: string; revision: number }[];
};

export type SchemaTemplateSummaryT = {
  key: string;
  language: string;
  name: string;
  entities: string[];
};

export type SchemaSpellingsT = { headword: string; form?: string };
export type DatasetSchemaSelectionT = ({ id: number; revision: number } | { definition: SchemaDefinitionT }) & {
  spellings?: SchemaSpellingsT;
};

export type DatasetSchemaInfoT = {
  template?: string;
  id: number;
  revision: number;
  name: string;
  spellings?: SchemaSpellingsT;
};

export type RecordSelectionT = { schema_id: number; revision: number; ids: number[] };
export type RecordBulkT = RecordSelectionT & { field: string; value: unknown };
export type RecordRequestT = RecordSelectionT & { fields: string[] };
export type RecordStatsT = { total: number; fields: { id: string; empty: number }[] };
export type RecordActivityT = {
  values: Record<string, unknown>;
  token: string;
  checked: boolean;
  history: {
    id: number;
    created_at: string;
    before: Record<string, unknown> | null;
    after: Record<string, unknown> | null;
    canRevert: boolean;
  }[];
};
