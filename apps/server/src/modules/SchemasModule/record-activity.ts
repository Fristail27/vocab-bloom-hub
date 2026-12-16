import { ConflictException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { EntityManager } from 'typeorm';
import { ErrorCodes } from '../../../core/constants/error_codes';
import { ChangeActionE, ChangeOriginE } from '../../../types';
import { withChangeSource } from '../EnModule/utils/changes/context';
import type { PhysicalTable } from './dataset-layout';
import type { SchemaRecords } from './record-transfer';
import { readRecord, type RecordValues } from './record-values';
import { writeRecord } from './record-write';

export type RecordContext = { em: EntityManager; schema: SchemaRecords; table: PhysicalTable };

async function snapshot({ em, schema, table }: RecordContext, id: number) {
  const values = await readRecord(em, table, id);
  const [{ sync_id }] = await em.query('SELECT sync_id FROM ' + table.name + ' WHERE id=$1', [id]);
  const portable = await schema.portableValues(table.key, values);
  const token = createHash('sha256')
    .update(JSON.stringify([table.datasetId, table.key, sync_id, portable]))
    .digest('hex');
  return { values, portable, token, sync_id };
}

export async function reviewRecord(ctx: RecordContext, id: number, token: string, checked: boolean) {
  const current = await snapshot(ctx, id);
  if (current.token !== token) throw new ConflictException(ErrorCodes.review_content_changed);
  if (checked)
    await ctx.em.query(
      `INSERT INTO en_content_reviews(scope,identity,content,checked_at)
    VALUES ('schema_record',$1,$2,now()) ON CONFLICT(scope,identity)
    DO UPDATE SET content=excluded.content,checked_at=excluded.checked_at`,
      [current.sync_id, token],
    );
  else
    await ctx.em.query("DELETE FROM en_content_reviews WHERE scope='schema_record' AND identity=$1", [
      current.sync_id,
    ]);
  return { success: true };
}

type Edit = {
  id: number;
  created_at: string;
  superseded_at: string | null;
  before: RecordValues | null;
  after: RecordValues | null;
};

export function describeHistory(edits: Edit[], current: RecordValues) {
  const latest = edits.find((edit) => !edit.superseded_at);
  return edits.map(({ id, created_at, before, after }) => ({
    id,
    created_at,
    before,
    after,
    canRevert: latest?.id === id && !!before && isDeepStrictEqual(after, current),
  }));
}

export async function recordActivity(ctx: RecordContext, id: number) {
  const { sync_id, values, portable, token } = await snapshot(ctx, id);
  const [review] = await ctx.em.query(
    "SELECT content FROM en_content_reviews WHERE scope='schema_record' AND identity=$1",
    [sync_id],
  );
  const edits = await ctx.em.query(
    `SELECT id, created_at, superseded_at,
    diff->'schema_record'->'before' AS before, diff->'schema_record'->'after' AS after
    FROM en_changes WHERE diff->'schema_record_id'->>'after'=$1 ORDER BY id DESC LIMIT 20`,
    [sync_id],
  );
  return { token, values, checked: review?.content === token, history: describeHistory(edits, portable) };
}

export async function revertRecord(ctx: RecordContext, id: number, change: number) {
  const { em, schema, table } = ctx;
  const { values, history } = await recordActivity(ctx, id);
  const edit = history.find((row) => row.id === change && row.canRevert);
  if (!edit?.before) throw new ConflictException(ErrorCodes.change_outdated);
  const previous = await schema.localValues(table.key, edit.before);
  await withChangeSource({ origin: ChangeOriginE.revert, superseded: true }, () =>
    writeRecord(em, schema, table, ChangeActionE.update, id, values, previous),
  );
  await em.query('UPDATE en_changes SET superseded_at=now() WHERE id=$1', [change]);
  return { success: true };
}
