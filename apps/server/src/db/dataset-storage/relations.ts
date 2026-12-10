import { dictionaryKeys, type DictionaryTable } from '../shared-dictionary/tables';

export function datasetRelation(datasetId: number, table: DictionaryTable): string {
  if (!Number.isSafeInteger(datasetId) || datasetId <= 0) throw new RangeError('datasetId');
  return 'public."vbh_ds_' + datasetId + '_' + table.replace(/^en_/, '') + '"';
}

// Repository queries use logical relations on both drivers. Rewrite table positions only.
// PostgreSQL literals, quoted identifiers and comments are single tokens.
const tokens =
  /--[^\n]*|\/\*[\s\S]*?\*\/|(\$(?:[a-zA-Z_]\w*)?\$)[\s\S]*?\1|'(?:''|[^'])*'|"(?:""|[^"])*"|[a-zA-Z_][\w$]*|\s+|./gs;
const relationAfter = /^(?:from|join|using|update|into|truncate|analyze)$/i;
const clauseAfter =
  /^(?:where|join|inner|left|right|full|cross|natural|on|set|order|group|union|having|offset|limit|returning|using|for|window|values|do|except|intersect|fetch)$/i;

function logicalName(token?: string): DictionaryTable | undefined {
  if (!token) return;
  const name = token.startsWith('"') ? token.slice(1, -1) : token.toLowerCase();
  return Object.hasOwn(dictionaryKeys, name) ? (name as DictionaryTable) : undefined;
}

export function dictionarySql(sql: string, datasetId: number): string {
  if (!/\b(?:en_\w+|reconciliation_\w+|suggestions)\b/i.test(sql)) return sql;
  const parts = sql.match(tokens) ?? [];
  const significant = parts
    .map((value, i) => ({ value, i }))
    .filter(({ value }) => !/^\s|^--|^\/\*/.test(value));
  for (let at = 1; at < significant.length; at++) {
    const prev = significant[at - 1]!.value;
    if (!relationAfter.test(prev)) continue;
    if (/^from$/i.test(prev) && /^distinct$/i.test(significant[at - 2]?.value ?? '')) continue;
    let token = significant[at]!;
    if (/^only$/i.test(token.value) || (/^truncate$/i.test(prev) && /^table$/i.test(token.value))) {
      if (!significant[at + 1]) continue;
      token = significant[++at]!;
    }
    if (/^(?:"public"|public)$/i.test(token.value) && significant[at + 1]?.value === '.') {
      const qualified = significant[at + 2];
      if (!logicalName(qualified?.value)) continue;
      parts[token.i] = '';
      parts[significant[at + 1]!.i] = '';
      at += 2;
      token = qualified!;
    }
    const name = logicalName(token.value);
    if (!name) continue;
    const next = significant[at + 1]?.value;
    const implicit = !next || clauseAfter.test(next) || ['(', ')', ',', ';'].includes(next);
    const alias = implicit && !/^(?:analyze|truncate)$/i.test(prev) ? ' AS "' + name + '"' : '';
    parts[token.i] = datasetRelation(datasetId, name) + alias;
  }
  return parts.join('');
}
