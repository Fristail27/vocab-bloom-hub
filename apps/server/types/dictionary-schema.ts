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
export type SchemaDefinitionT = { name: string; entities: SchemaEntityT[] };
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
