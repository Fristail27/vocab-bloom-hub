import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, QueryFailedError } from 'typeorm';
import { isDeepStrictEqual } from 'node:util';
import { ChangeActionE, ChangeEntityE } from '../../../types';
import { ErrorCodes } from '../../../core/constants/error_codes';
import { selectDictionary } from '../../db/shared-dictionary/connection';
import { withDatasetScope } from '../../core/utils/dataset-scope';
import { Dataset } from '../DatasetsModule/entities/dataset.entity';
import { DatasetsService } from '../DatasetsModule/datasets.service';
import { recordChange } from '../EnModule/utils/changes/recordChange';
import { SchemaRecords } from './record-transfer';
import { normalizeRecord, readRecord, replaceRecord, type RecordValues } from './record-values';
import { recordOwner } from './record-index';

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

  async list(name: string, key: string, after: number) {
    if (!this.datasets.supported) throw new ConflictException(ErrorCodes.datasets_not_supported);
    if (!Number.isSafeInteger(after) || after < 0) throw new BadRequestException('dataset_record_invalid');
    return this.db.transaction(async (em) => {
      const dataset = await em.findOne(Dataset, { where: { name }, lock: { mode: 'pessimistic_read' } });
      if (!dataset) throw new NotFoundException(ErrorCodes.dataset_not_found);
      await selectDictionary(em.queryRunner!, dataset.id);
      const table = (await SchemaRecords.on(em))?.roots.get(key);
      if (!table) throw new NotFoundException('dataset_schema_invalid');
      const sql = table.spelling
        ? 'SELECT t.id,w.word AS label FROM ' + table.name + ' t JOIN en_words w ON w.id=t.word_id'
        : 'SELECT t.id,t.id::text AS label FROM ' + table.name + ' t';
      const rows = await em.query(sql + ' WHERE t.id>$1 ORDER BY t.id LIMIT 51', [after]);
      return { records: rows.slice(0, 50), next: rows.length > 50 ? rows[49].id : null };
    });
  }

  async record(name: string, key: string, action: 'read' | ChangeActionE, id?: number, values?: RecordValues) {
    if (!this.datasets.supported) throw new ConflictException(ErrorCodes.datasets_not_supported);
    try {
      const result = await this.db.transaction(async (em) => {
        const dataset = await em.findOne(Dataset, {
          where: { name },
          lock: { mode: action === 'read' ? 'pessimistic_read' : 'pessimistic_write' },
        });
        if (!dataset) throw new NotFoundException(ErrorCodes.dataset_not_found);
        if (action !== 'read') await em.query('SELECT pg_advisory_xact_lock(691,$1)', [dataset.id]);
        await selectDictionary(em.queryRunner!, dataset.id);
        const schema = await SchemaRecords.on(em);
        const table = schema?.roots.get(key);
        if (!schema || !table) throw new NotFoundException('dataset_schema_invalid');
        const before = id === undefined ? null : await readRecord(em, table, id);
        if (action === 'read') return { dataset, record: { id, values: before } };
        const after = action === ChangeActionE.delete ? null : normalizeRecord(table, values);
        if (isDeepStrictEqual(before, after)) return { dataset, record: { id, values: before } };
        const portableBefore = before && (await schema.portableValues(table.key, before));
        const previous = id === undefined ? undefined : await recordOwner(em, table, id);
        const identity = async (recordId: number) =>
          (await em.query('SELECT sync_id FROM ' + table.name + ' WHERE id=$1', [recordId]))[0]
            .sync_id as string;
        let syncId = id === undefined ? undefined : await identity(id);
        id = await replaceRecord(em, table, after, id);
        const portableAfter = after && (await schema.portableValues(table.key, after));
        const word = after ? await recordOwner(em, table, id!) : previous;
        syncId ??= await identity(id!);
        await withDatasetScope({ dataset, dataSource: this.db, manager: em }, () =>
          recordChange(em, {
            headword: word?.headword ?? syncId!,
            part_of_speech: word?.part_of_speech ?? null,
            entity: ChangeEntityE.word,
            action,
            diff: {
              schema_record_id: { before: syncId, after: syncId },
              schema_record: { before: portableBefore, after: portableAfter },
            },
          }),
        );
        return { dataset, record: { id, values: after } };
      });
      if (action !== 'read') this.datasets.contentChanged(result.dataset);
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
