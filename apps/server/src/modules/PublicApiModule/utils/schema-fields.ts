import type { SchemaFieldT } from '../../../../types/dictionary-schema';
import type { PublicSchemaFieldV1T } from '../../../../types';

const editorial = new Set([
  'generated',
  'generated_by_model',
  'version',
  'user_modified',
  'schema_record',
  'schema_record_id',
]);

/** Template IDs are qualified by the parent. IDs, unlike display labels, survive renames. */
export function publicFields(
  fields: SchemaFieldT[],
  parent: string,
  spellingIds: ReadonlySet<string>,
): PublicSchemaFieldV1T[] {
  return fields
    .filter(
      ({ id }) =>
        spellingIds.has(id) ||
        (!editorial.has(id) && !(id.startsWith(parent + '-') && editorial.has(id.slice(parent.length + 1)))),
    )
    .map(({ id, label, type, many, options, fields: children, target }) => ({
      id,
      label,
      type,
      many,
      ...(options && { options: options.map(({ id, label }) => ({ id, label })) }),
      ...(children && { fields: publicFields(children, id, spellingIds) }),
      ...(target && { target }),
    }));
}

/** Custom rows already use stable IDs. Built-in templates describe the public
 * lexical values by their standard names and declare choices by their enum labels. */
export function publicValues(
  fields: PublicSchemaFieldV1T[],
  record: Record<string, unknown>,
  builtin: boolean,
): Record<string, unknown> {
  return Object.fromEntries(
    fields.map((field) => {
      const key = builtin ? field.label : field.id;
      const value = Object.hasOwn(record, key) ? record[key] : null;
      const one = (item: unknown): unknown => {
        if (item == null) return null;
        if (field.type === 'object')
          return publicValues(field.fields!, item as Record<string, unknown>, builtin);
        if (builtin && field.type === 'choice')
          return field.options?.find((option) => option.label === item)?.id ?? null;
        return item;
      };
      return [field.id, field.many ? (Array.isArray(value) ? value.map(one) : []) : one(value)];
    }),
  );
}
