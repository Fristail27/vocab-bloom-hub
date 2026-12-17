import type { SchemaEntityT } from 'server/types/dictionary-schema';
import { listPlaceholders } from './renderTemplate';

// Schema IDs may contain punctuation. Aliases use immutable field positions.
export function alias(index: number) {
  return 'field_' + (index + 1);
}
export function schemaVariables(entity: SchemaEntityT, values: Record<string, unknown>) {
  return Object.fromEntries(
    entity.fields.flatMap((field, i) => {
      if (!Object.hasOwn(values, field.id)) return [];
      const value = values[field.id];
      return [[alias(i), value != null && typeof value === 'object' ? JSON.stringify(value) : value]];
    }),
  );
}
export function validMapping(prompt: string, body: string, variables: string[]) {
  const valid = (text: string, allowed: string[]) =>
    listPlaceholders(text).every((v) => allowed.includes(v)) &&
    !text.replace(/\{\{\s*[a-zA-Z0-9_]+\s*\}\}/g, '').includes('{{');
  return valid(prompt, variables) && valid(body, [...variables, 'prompt']);
}
