import type { PublicSearchFieldV1T, PublicSearchSchemaV1T } from 'server/types';

export const MAX_FILTERS = 8;
export type FilterT = { id: string; value: string };

export function readFilters(params: URLSearchParams): FilterT[] {
  return params.getAll('filter').map((raw) => {
    const split = raw.indexOf('=');
    return split < 0 ? { id: raw, value: '' } : { id: raw.slice(0, split), value: raw.slice(split + 1) };
  });
}

export function appendFilters(params: URLSearchParams, filters: FilterT[]) {
  for (const { id, value } of filters) params.append('filter', `${id}=${value}`);
}

export function validFilters(filters: FilterT[]) {
  return (
    filters.length <= MAX_FILTERS &&
    new Set(filters.map(({ id }) => id)).size === filters.length &&
    filters.every(({ id, value }) => id && value && value.length <= 256 && !value.includes('\0'))
  );
}

// Labels belong to the author of each dictionary. Only IDs travel on the wire.
export function sharedFields(schemas: (PublicSearchSchemaV1T | undefined)[]): PublicSearchFieldV1T[] {
  const [first, ...others] = schemas;
  if (!first || others.includes(undefined)) return [];
  const result: PublicSearchFieldV1T[] = [];
  for (const field of first.fields) {
    if (!field.filterable) continue;
    const matches = others.map((schema) =>
      schema?.fields.find(
        (other) =>
          other.filterable && other.id === field.id && other.scope === field.scope && other.type === field.type,
      ),
    );
    if (matches.includes(undefined)) continue;
    if (field.type !== 'choice') {
      result.push(field);
      continue;
    }
    const options = field.options?.filter(({ id }) =>
      matches.every((other) => other?.options?.some((o) => o.id === id)),
    );
    if (options?.length) result.push({ ...field, options });
  }
  return result;
}

export function acceptsFilter(fields: PublicSearchFieldV1T[], { id, value }: FilterT) {
  const field = fields.find((candidate) => candidate.id === id);
  switch (field?.type) {
    case 'choice':
      return field.options?.some((option) => option.id === value);
    case 'boolean':
      return value === 'true' || value === 'false';
    case 'integer':
      return /^-?\d+$/.test(value) && Number(value) >= -2147483648 && Number(value) <= 2147483647;
    case 'number':
      return /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(value) && Number.isFinite(Number(value));
    case 'text':
      return true;
    default:
      return false;
  }
}
