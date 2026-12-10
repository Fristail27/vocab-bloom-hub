import { randomUUID } from 'node:crypto';
import { readMeaning, saveMeaning } from './record-meaning';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { SchemaFieldT } from '../../../types/dictionary-schema';
import { previousLexeme, saveLexeme } from './record-index';
import { meaningColumn, lexicalColumn, type PhysicalTable } from './dataset-layout';

export type RecordValues = Record<string, unknown>;
export const invalidRecord = () => new BadRequestException('dataset_record_invalid');
const isObject = (value: unknown): value is RecordValues =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const own = (values: RecordValues, key: string) => (Object.hasOwn(values, key) ? values[key] : undefined);

function scalar(field: SchemaFieldT, value: unknown): unknown {
  if (value == null && !field.required && !field.many) return null;
  switch (field.type) {
    case 'boolean':
      if (typeof value === 'boolean') return value;
      break;
    case 'text':
      if (typeof value === 'string') return value;
      break;
    case 'number':
      if (typeof value === 'number' && Number.isFinite(value)) return value;
      break;
    case 'integer':
    case 'relation':
      if (
        typeof value === 'number' &&
        Number.isInteger(value) &&
        value >= (field.type === 'relation' ? 1 : -2147483648) &&
        value <= 2147483647
      )
        return value;
      break;
    case 'choice':
      if (field.options!.some((option) => option.id === value)) return value;
      break;
  }
  throw invalidRecord();
}

export async function readRecord(em: EntityManager, table: PhysicalTable, id: number): Promise<RecordValues> {
  const [row] = await readTableRecords(em, table, 'id', [id]);
  if (!row) throw new NotFoundException();
  return row.values;
}

type StoredRecord = { id: number; parent_id?: number; word_id?: number; values: RecordValues };

/** Fetch all selected records and forms in one query per table of the revision.
 * Only schema columns enter values. Link keys are used to assemble the tree. */
export async function readTableRecords(
  em: EntityManager,
  table: PhysicalTable,
  key: 'id' | 'word_id' | 'parent_id',
  ids: number[],
): Promise<StoredRecord[]> {
  const join = table.spelling ? ' JOIN en_words w ON w.id=t.word_id' : '';
  const lexical = table.spelling ? ',w.word,w.description,w.transcription' : '';
  const order = table.parent ? ' ORDER BY t.parent_id,t.position' : '';
  const rows = await em.query(
    `SELECT t.*${lexical} FROM ${table.name} t${join} WHERE t.${key}=ANY($1::int[])${order}`,
    [ids],
  );
  if (!rows.length) return [];
  const records = new Map<number, StoredRecord>();
  for (const row of rows) {
    const meaning = table.meaning ? await readMeaning(em, row) : undefined;
    const values = Object.fromEntries(
      table.columns.map(({ name, field }) => {
        const semantic = meaningColumn(table, field);
        return [field.id, semantic && meaning ? meaning[semantic] : row[lexicalColumn(table, field) ?? name]];
      }),
    );
    records.set(row.id, { id: row.id, parent_id: row.parent_id, word_id: row.word_id, values });
  }
  for (const child of table.children) {
    const field = child.container!;
    for (const record of records.values())
      Object.defineProperty(record.values, field.id, {
        value: field.many ? [] : null,
        enumerable: true,
        writable: true,
      });
    const nested = await readTableRecords(em, child, 'parent_id', [...records.keys()]);
    for (const item of nested) {
      const parent = records.get(item.parent_id!)!.values;
      const value = field.type === 'object' ? item.values : item.values[field.id];
      if (field.many) (parent[field.id] as unknown[]).push(value);
      else parent[field.id] = value;
    }
  }
  return [...records.values()];
}

export function normalizeRecord(table: PhysicalTable, input: unknown): RecordValues {
  if (!isObject(input)) throw invalidRecord();
  const allowed = new Set([...table.columns.map((c) => c.field.id), ...table.children.map((c) => c.key)]);
  if (Object.keys(input).some((key) => !allowed.has(key))) throw invalidRecord();
  const entries: [string, unknown][] = table.columns.map(({ field }) => [
    field.id,
    scalar(field, own(input, field.id)),
  ]);
  for (const child of table.children) {
    const field = child.container!;
    const raw = own(input, field.id);
    const items: unknown = raw == null ? [] : field.many ? raw : [raw];
    if (!Array.isArray(items) || (field.required && !items.length)) throw invalidRecord();
    const normalized = items.map((value) =>
      field.type === 'object' ? normalizeRecord(child, value) : scalar(field, value),
    );
    entries.push([field.id, field.many ? normalized : (normalized[0] ?? null)]);
  }
  return Object.fromEntries(entries);
}

/** All callers have pinned and locked the registry row in this transaction. */
async function writeRecord(
  em: EntityManager,
  table: PhysicalTable,
  values: RecordValues,
  existing?: number,
  parent?: { id: number; position: number; wordId?: number },
  identity?: { id: number; sync_id: string },
  forms?: Map<string, number[]>,
  excludedOwners?: number[],
): Promise<number> {
  const stored = table.columns.filter((c) => !lexicalColumn(table, c.field) && !meaningColumn(table, c.field));
  const columns = stored.map((c) => c.name);
  const params = stored.map((c) => values[c.field.id]);
  let wordId = parent?.wordId;
  if (table.meaning) {
    const sync = identity?.sync_id ?? randomUUID();
    const [prior] =
      existing === undefined
        ? []
        : await em.query('SELECT meaning_id FROM ' + table.name + ' WHERE id=$1', [existing]);
    const meaning = await saveMeaning(em, table, values, sync, prior?.meaning_id, excludedOwners);
    columns.push('meaning_id', 'missing_fields');
    params.push(meaning.id, meaning.missing);
    if (!identity && existing === undefined) {
      columns.push('sync_id');
      params.push(sync);
    }
  }
  if (table.spelling) {
    const previous = existing === undefined ? undefined : await previousLexeme(em, table, existing);
    const formId = parent?.wordId ? forms?.get(String(values[table.spelling]))?.pop() : undefined;
    wordId = await saveLexeme(em, table, values, previous?.id ?? formId, parent?.wordId);
    columns.push('word_id');
    params.push(wordId);
  }
  if (parent) {
    columns.push('parent_id', 'position');
    params.push(parent.id, parent.position);
  }
  if (identity && existing === undefined) {
    columns.push('id', 'sync_id');
    params.push(identity.id, identity.sync_id);
  }
  const slots = params.map((_, i) => '$' + (i + 1));
  let id = existing;
  if (id === undefined) {
    const clause = columns.length
      ? '(' + columns.join(',') + ') VALUES (' + slots.join(',') + ')'
      : 'DEFAULT VALUES';
    const [row] = await em.query('INSERT INTO ' + table.name + ' ' + clause + ' RETURNING id', params);
    id = Number(row.id);
  } else if (columns.length) {
    await em.query(
      'UPDATE ' +
        table.name +
        ' SET ' +
        columns.map((c, i) => c + '=' + slots[i]).join(',') +
        ' WHERE id=$' +
        (params.length + 1),
      [...params, id],
    );
  }
  for (const child of table.children) {
    if (existing !== undefined) await em.query('DELETE FROM ' + child.name + ' WHERE parent_id=$1', [id]);
    const field = child.container!;
    const raw = values[field.id];
    const items: unknown[] = field.many ? (raw as unknown[]) : raw === null ? [] : [raw];
    for (const [position, value] of items.entries()) {
      await writeRecord(
        em,
        child,
        field.type === 'object' ? (value as RecordValues) : { [field.id]: value },
        undefined,
        {
          id,
          position,
          ...(wordId !== undefined && { wordId }),
        },
        undefined,
        forms,
      );
    }
  }
  return id;
}

export async function replaceRecord(
  em: EntityManager,
  table: PhysicalTable,
  values: RecordValues | null,
  id?: number,
  identity?: { id: number; sync_id: string },
  excludedOwners?: number[],
) {
  const previous = id === undefined ? undefined : await previousLexeme(em, table, id);
  const oldWords: { id: number; word: string }[] = previous
    ? await em.query('SELECT id,word FROM en_words WHERE id=$1 OR "baseFormId"=$1 ORDER BY id DESC', [
        previous.id,
      ])
    : [];
  const forms = new Map<string, number[]>();
  for (const row of oldWords) {
    if (row.id === previous?.id) continue;
    const ids = forms.get(row.word) ?? [];
    ids.push(row.id);
    forms.set(row.word, ids);
  }
  if (values) id = await writeRecord(em, table, values, id, undefined, identity, forms, excludedOwners);
  else if (id !== undefined) {
    if (table.meaning)
      await em.query(
        'DELETE FROM en_meanings m USING ' + table.name + ' t WHERE t.id=$1 AND m.id=t.meaning_id',
        [id],
      );
    else await em.query('DELETE FROM ' + table.name + ' WHERE id=$1', [id]);
    if (previous) await em.query('DELETE FROM en_words WHERE id=$1', [previous.id]);
  }
  const removed = [...forms.values()].flat();
  if (removed.length) await em.query('DELETE FROM en_words WHERE id=ANY($1::integer[])', [removed]);
  if (oldWords.length)
    await em.query(
      'DELETE FROM en_entries e WHERE e.word=ANY($1::text[]) AND NOT EXISTS (SELECT 1 FROM en_words w WHERE w.word=e.word)',
      [oldWords.map((row) => row.word)],
    );
  return id;
}
