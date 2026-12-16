import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { PhysicalTable } from './dataset-layout';
import { optionLabel } from './record-index';
import type { RecordValues } from './record-values';

export function meaningPart(table: PhysicalTable, values: RecordValues) {
  const field = table.meaning?.part_of_speech;
  return field ? (optionLabel(table, values, field) ?? null) : null;
}

export async function meaningOwner(
  em: EntityManager,
  table: PhysicalTable,
  values: RecordValues,
  excluded?: number[],
): Promise<number> {
  const params: unknown[] = [values[table.meaning!.word], meaningPart(table, values)];
  if (excluded?.length) params.push(excluded);
  const words = await em.query(
    'SELECT id FROM en_words WHERE word=$1 AND "baseFormId" IS NULL AND ($2::text IS NULL OR part_of_speech::text=$2)' +
      (excluded?.length ? ' AND id <> ALL($3::integer[])' : '') +
      ' ORDER BY id LIMIT 2',
    params,
  );
  if (words.length !== 1) throw new BadRequestException('dataset_record_invalid');
  return words[0].id;
}

/** A compatible sense uses the same physical meaning and UUID as the embedding API.
 * Presence flags retain optional nulls where the standard lexical projection uses defaults. */
export async function saveMeaning(
  em: EntityManager,
  table: PhysicalTable,
  values: RecordValues,
  sync: string,
  existing?: number,
  excluded?: number[],
) {
  const owner = await meaningOwner(em, table, values, excluded);
  const columns = ['title', 'definition', 'sort_order'] as const;
  const value = (key: (typeof columns)[number]) => {
    const field = table.meaning![key];
    return field ? values[field] : null;
  };
  const missing = columns.filter((key) => value(key) == null);
  const fields = [owner, value('title') ?? '', value('definition') ?? '', value('sort_order') ?? 1];
  if (existing !== undefined) {
    await em.query(
      'UPDATE en_meanings SET word=$1,title=$2,definition=$3,sort_order=$4,"updateAt"=now() WHERE id=$5',
      [...fields, existing],
    );
    return { id: existing, missing };
  }
  const [row] = await em.query(
    'INSERT INTO en_meanings(word,title,definition,sort_order,sync_id) VALUES ($1,$2,$3,$4,$5) RETURNING id',
    [...fields, sync],
  );
  return { id: row.id, missing };
}

export async function readMeaning(em: EntityManager, row: RecordValues) {
  const [meaning] = await em.query(
    'SELECT w.word,m.title,m.definition,m.sort_order FROM en_meanings m JOIN en_words w ON w.id=m.word WHERE m.id=$1',
    [row.meaning_id],
  );
  for (const column of row.missing_fields as string[]) meaning[column] = null;
  return meaning as RecordValues;
}
