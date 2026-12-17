import type { SchemaEntityT, SchemaFieldT } from '../../../../types/dictionary-schema';

type Primitive = 'text' | 'boolean' | 'integer' | 'number';
type Field =
  | Primitive
  | ({
      many?: boolean;
      required?: boolean;
      searchable?: boolean;
    } & ({ type: Primitive } | { type: 'object'; fields: Fields } | { type: 'choice'; values: string[] }));
export type Fields = { [name: string]: Field };

export const keyText = { type: 'text', required: true, searchable: true } as const;
export const searchableText = { type: 'text', searchable: true } as const;
export const list = (field: Field): Field =>
  typeof field === 'string' ? { type: field, many: true } : { ...field, many: true };
export const object = (fields: Fields): Field => ({ type: 'object', fields });
export const choice = (values: string[]): Field => ({ type: 'choice', values });

// Dictionary names form stable, schema-local identifiers, including for nested fields and enum values.
function buildFields(parent: string, fields: Fields): SchemaFieldT[] {
  return Object.entries(fields).map(([label, spec]) => {
    const field = typeof spec === 'string' ? { type: spec } : spec;
    const id = parent + '-' + label;
    const result: SchemaFieldT = {
      id,
      label,
      type: field.type,
      many: field.many ?? false,
      required: field.required ?? false,
      searchable: field.searchable ?? false,
    };
    if (field.type === 'choice')
      result.options = field.values.map((value) => ({ id: id + '-' + value, label: value }));
    if (field.type === 'object') result.fields = buildFields(id, field.fields);
    return result;
  });
}
export function entity(id: string, fields: Fields): SchemaEntityT {
  return { id, label: id, fields: buildFields(id, fields) };
}
