import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, QueryFailedError } from 'typeorm';
import { listRecords, recordStats } from './record-list';
import { ChangeActionE } from '../../../types';
import { ErrorCodes } from '../../../core/constants/error_codes';
import { selectDictionary } from '../../db/shared-dictionary/connection';
import { withDatasetScope } from '../../core/utils/dataset-scope';
import { Dataset } from '../DatasetsModule/entities/dataset.entity';
import { DatasetsService } from '../DatasetsModule/datasets.service';
import { writeRecord } from './record-write';
import { SchemaRecords } from './record-transfer';
import { invalidRecord, readTableRecords, readRecord, type RecordValues } from './record-values';
import { recordActivity, reviewRecord, revertRecord, type RecordContext } from './record-activity';
import type { RecordBulkT, RecordRequestT, RecordSelectionT } from '../../../types/dictionary-schema';

@Injectable()
export class DatasetRecordsService {
  constructor(
    private readonly db: DataSource,
    private readonly datasets: DatasetsService,
  ) {}

  async word(name: string, wordId: number) {
    if (!this.datasets.supported) throw new ConflictException(ErrorCodes.datasets_not_supported);
    return this.db.transaction(async (em) => {
      const dataset = await em.findOne(Dataset, { where: { name }, lock: { mode: 'pessimistic_read' } });
      if (!dataset) throw new NotFoundException(ErrorCodes.dataset_not_found);
      await selectDictionary(em.queryRunner!, dataset.id);
      const schema = await SchemaRecords.on(em);
      if (!schema) throw new NotFoundException('dataset_schema_invalid');
      for (const table of schema.roots.values()) {
        if (!table.spelling) continue;
        const [row] = await em.query(
          'SELECT t.id FROM ' +
            table.name +
            ' t JOIN en_words w ON COALESCE(w."baseFormId",w.id)=t.word_id WHERE w.id=$1',
          [wordId],
        );
        if (row) return { entity: table.key, id: row.id, values: await readRecord(em, table, row.id) };
      }
      throw new NotFoundException();
    });
  }

  list(name: string, key: string, after: number, q?: string, missing?: string) {
    return this.run(name, key, 'read', ({ em, table }) => listRecords(em, table, after, q, missing));
  }
  stats(name: string, key: string) {
    return this.run(name, key, 'read', ({ em, table }) => recordStats(em, table));
  }
  record(name: string, key: string, action: 'read' | ChangeActionE, id?: number, values?: RecordValues) {
    return this.run(name, key, action === 'read' ? 'read' : 'write', async ({ em, schema, table }) => {
      const before = id === undefined ? null : await readRecord(em, table, id);
      if (action === 'read') return { id, values: before };
      return writeRecord(em, schema, table, action, id, before, values);
    });
  }
  private checkRevision(schema: SchemaRecords, body: RecordSelectionT) {
    if (schema.schemaId !== body.schema_id || schema.revision !== body.revision) throw invalidRecord();
  }
  selection(name: string, key: string, body: RecordRequestT) {
    return this.run(name, key, 'read', async (ctx) => {
      this.checkRevision(ctx.schema, body);
      const { em, table } = ctx;
      const keys = new Set([...table.columns.map((c) => c.field.id), ...table.children.map((c) => c.key)]);
      if (body.fields.some((field) => !keys.has(field))) throw invalidRecord();
      const rows = await readTableRecords(em, table, 'id', body.ids);
      if (rows.length !== body.ids.length) throw new NotFoundException();
      return rows.map(({ id, values }) => ({
        id,
        values: Object.fromEntries(body.fields.map((field) => [field, values[field]])),
      }));
    });
  }
  bulk(name: string, key: string, body: RecordBulkT) {
    return this.run(name, key, 'write', async ({ em, schema, table }) => {
      this.checkRevision(schema, body);
      if (!table.columns.some((c) => c.field.id === body.field) || body.value === undefined)
        throw invalidRecord();
      for (const id of body.ids) {
        const before = await readRecord(em, table, id);
        await writeRecord(em, schema, table, ChangeActionE.update, id, before, {
          ...before,
          [body.field]: body.value,
        });
      }
      return { success: true };
    });
  }
  activity(name: string, key: string, id: number) {
    return this.run(name, key, 'read', (ctx) => recordActivity(ctx, id));
  }
  review(name: string, key: string, id: number, token: string, checked: boolean) {
    return this.run(name, key, 'review', (ctx) => reviewRecord(ctx, id, token, checked));
  }
  revert(name: string, key: string, id: number, change: number) {
    return this.run(name, key, 'write', (ctx) => revertRecord(ctx, id, change));
  }
  private async run<T>(
    name: string,
    key: string,
    mode: 'read' | 'write' | 'review',
    work: (ctx: RecordContext) => Promise<T>,
  ) {
    if (!this.datasets.supported) throw new ConflictException(ErrorCodes.datasets_not_supported);
    try {
      const result = await this.db.transaction(async (em) => {
        const dataset = await em.findOne(Dataset, {
          where: { name },
          lock: { mode: mode === 'read' ? 'pessimistic_read' : 'pessimistic_write' },
        });
        if (!dataset) throw new NotFoundException(ErrorCodes.dataset_not_found);
        if (mode !== 'read') await em.query('SELECT pg_advisory_xact_lock(691,$1)', [dataset.id]);
        await selectDictionary(em.queryRunner!, dataset.id);
        const schema = await SchemaRecords.on(em);
        const table = schema?.roots.get(key);
        if (!schema || !table) throw new NotFoundException('dataset_schema_invalid');
        const record = await withDatasetScope({ dataset, dataSource: this.db, manager: em }, () =>
          work({ em, schema, table }),
        );
        return { dataset, record };
      });
      if (mode === 'write') this.datasets.contentChanged(result.dataset);
      return result.record;
    } catch (error) {
      if (
        error instanceof QueryFailedError &&
        ['23503', '23505', '23514', '22001'].includes(error.driverError.code)
      )
        throw new BadRequestException('dataset_record_invalid');
      throw error;
    }
  }
}
