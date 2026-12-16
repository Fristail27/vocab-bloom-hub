import type { EntityManager } from 'typeorm';
import { isDeepStrictEqual } from 'node:util';
import { ChangeActionE, ChangeEntityE } from '../../../types';
import { recordChange } from '../EnModule/utils/changes/recordChange';
import type { SchemaRecords } from './record-transfer';
import type { PhysicalTable } from './dataset-layout';
import { normalizeRecord, replaceRecord, type RecordValues } from './record-values';
import { recordOwner } from './record-index';

export async function writeRecord(
  em: EntityManager,
  schema: SchemaRecords,
  table: PhysicalTable,
  action: ChangeActionE,
  id: number | undefined,
  before: RecordValues | null,
  values?: RecordValues,
) {
  const after = action === ChangeActionE.delete ? null : normalizeRecord(table, values);
  if (isDeepStrictEqual(before, after)) return { id, values: before };
  const portableBefore = before && (await schema.portableValues(table.key, before));
  const previous = id === undefined ? undefined : await recordOwner(em, table, id);
  const identity = async (recordId: number) =>
    (await em.query('SELECT sync_id FROM ' + table.name + ' WHERE id=$1', [recordId]))[0].sync_id as string;
  let syncId = id === undefined ? undefined : await identity(id);
  id = await replaceRecord(em, table, after, id);
  const portableAfter = after && (await schema.portableValues(table.key, after));
  const word = after ? await recordOwner(em, table, id!) : previous;
  syncId ??= await identity(id!);
  await recordChange(em, {
    headword: word?.headword ?? syncId!,
    part_of_speech: word?.part_of_speech ?? null,
    entity: ChangeEntityE.word,
    action,
    diff: {
      schema_record_id: { before: syncId, after: syncId },
      schema_record: { before: portableBefore, after: portableAfter },
    },
  });
  return { id, values: after };
}
