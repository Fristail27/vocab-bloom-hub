import { meaningOwner, meaningPart } from './record-meaning';
import { lexemePart, recordOwner } from './record-index';
import type { OriginT } from '../../../types';
import { BadRequestException } from '@nestjs/common';
import { createReadStream } from 'node:fs';
import { open } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { isDeepStrictEqual } from 'node:util';
import type { EntityManager } from 'typeorm';
import type { SchemaDefinitionT, SchemaFieldT, SchemaSpellingsT } from '../../../types/dictionary-schema';
import type { ReconciliationValueT } from '../../../types/reconciliation';
import { selectedDictionary } from '../../db/shared-dictionary/connection';
import { assertCompatibleOrigins, assertOrigins } from '../../core/utils/provenance';
import { datasetLayout, type PhysicalTable } from './dataset-layout';
import { invalidRecord, normalizeRecord, readRecord, replaceRecord, type RecordValues } from './record-values';
import { pinnedRecordSchema } from './dataset-storage';
import { DatasetSchemaBinding } from './entities';

type Header = { format: 1; definition: SchemaDefinitionT; spellings: SchemaSpellingsT };
type RecordRef = {
  entity: string;
  id: number;
  existing: boolean;
  word_id?: number;
  word?: string;
  part_of_speech?: string;
};
type PortableRecord = { headword: string; content: ReconciliationValueT };
const uuid = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
const object = (value: unknown): value is RecordValues =>
  !!value && typeof value === 'object' && !Array.isArray(value);

async function mapRelations(
  fields: SchemaFieldT[],
  input: unknown,
  resolve: (entity: string, value: unknown) => Promise<unknown>,
): Promise<RecordValues> {
  if (!object(input)) throw invalidRecord();
  const result = { ...input };
  for (const field of fields) {
    const raw = input[field.id];
    if (raw == null || !['object', 'relation'].includes(field.type)) continue;
    const one = (value: unknown) =>
      field.type === 'relation' ? resolve(field.target!, value) : mapRelations(field.fields!, value, resolve);
    if (field.many) {
      if (!Array.isArray(raw)) throw invalidRecord();
      const items = [];
      for (const value of raw) items.push(await one(value));
      result[field.id] = items;
    } else result[field.id] = await one(raw);
  }
  return result;
}

/** One pinned definition used for both native archives and three-way reconciliation.
 * Relations in portable documents always refer to root UUIDs, including inside arrays. */
export class SchemaRecords {
  readonly roots: Map<string, PhysicalTable>;
  private constructor(
    private readonly em: EntityManager,
    readonly header: Header,
    id: number,
    readonly schemaId: number,
    readonly revision: number,
  ) {
    this.roots = new Map(
      datasetLayout(id, header.definition, header.spellings)
        .filter((t) => !t.parent)
        .map((t) => [t.key, t]),
    );
  }

  static async on(em: EntityManager, datasetId?: number) {
    if (em.connection.options.type !== 'postgres' || !em.connection.hasMetadata(DatasetSchemaBinding))
      return null;
    const id = em.queryRunner ? selectedDictionary(em.queryRunner) : (datasetId ?? selectedDictionary());
    const row = await pinnedRecordSchema(em, id, true);
    return row
      ? new SchemaRecords(
          em,
          { format: 1, definition: row.definition, spellings: row.spellings },
          id,
          row.schema_id,
          row.revision,
        )
      : null;
  }

  async hasRecords() {
    for (const table of this.roots.values())
      if ((await this.em.query('SELECT 1 FROM ' + table.name + ' LIMIT 1')).length) return true;
    return false;
  }

  async portableValues(key: string, values: RecordValues) {
    const entity = this.header.definition.entities.find((entity) => entity.id === key);
    if (!entity) throw invalidRecord();
    return mapRelations(entity.fields, values, async (target, value) => {
      const [ref] = await this.em.query(
        'SELECT sync_id FROM ' + this.roots.get(target)!.name + ' WHERE id=$1',
        [value],
      );
      if (!ref) throw invalidRecord();
      return ref.sync_id;
    });
  }

  async localValues(key: string, values: RecordValues) {
    const entity = this.header.definition.entities.find((e) => e.id === key);
    if (!entity) throw invalidRecord();
    return mapRelations(entity.fields, values, async (target, value) => {
      if (!uuid(value)) throw invalidRecord();
      const [ref] = await this.em.query(
        'SELECT id FROM ' + this.roots.get(target)!.name + ' WHERE sync_id=$1',
        [value],
      );
      if (!ref) throw invalidRecord();
      return ref.id;
    });
  }

  async *records(defaultOrigins?: OriginT[]): AsyncGenerator<PortableRecord> {
    for (const entity of this.header.definition.entities) {
      const table = this.roots.get(entity.id)!;
      let cursor = 0;
      for (;;) {
        const rows = await this.em.query('SELECT * FROM ' + table.name + ' WHERE id>$1 ORDER BY id LIMIT 100', [
          cursor,
        ]);
        if (!rows.length) break;
        for (const row of rows) {
          const values = await this.portableValues(entity.id, await readRecord(this.em, table, row.id));
          const [word] = table.spelling
            ? await this.em.query('SELECT origins,version FROM en_words WHERE id=$1', [row.word_id])
            : [];
          yield {
            headword: row.sync_id,
            content: {
              entity: entity.id,
              values: values as ReconciliationValueT,
              ...(word && {
                origins: word.origins ? JSON.parse(word.origins) : (defaultOrigins ?? null),
                version: word.version,
              }),
            },
          };
          cursor = row.id;
        }
      }
    }
  }

  private document(content: unknown) {
    if (!object(content) || typeof content.entity !== 'string' || !object(content.values))
      throw invalidRecord();
    const entity = this.header.definition.entities.find((e) => e.id === content.entity);
    if (
      !entity ||
      Object.keys(content).some((key) => !['entity', 'values', 'origins', 'version'].includes(key))
    )
      throw invalidRecord();
    if (content.origins != null) assertOrigins(content.origins);
    if (content.version != null && (typeof content.version !== 'string' || content.version.length > 128))
      throw invalidRecord();
    return {
      entity,
      table: this.roots.get(entity.id)!,
      values: content.values,
      origins: content.origins,
      version: content.version,
    };
  }

  lexeme(content: ReconciliationValueT) {
    const { table, values } = this.document(content);
    if (table.spelling)
      return { kind: 'word' as const, word: String(values[table.spelling]), part: lexemePart(table, values) };
    if (table.meaning)
      return {
        kind: 'meaning' as const,
        word: String(values[table.meaning.word]),
        part: meaningPart(table, values),
      };
  }

  references(content: ReconciliationValueT) {
    const doc = this.document(content);
    const refs: { entity: string; id: string }[] = [];
    function visit(fields: SchemaFieldT[], values: RecordValues) {
      for (const field of fields) {
        const raw = values[field.id];
        if (raw == null) continue;
        const items = field.many ? raw : [raw];
        if (!Array.isArray(items)) throw invalidRecord();
        for (const item of items) {
          if (field.type === 'object' && object(item)) visit(field.fields!, item);
          if (field.type === 'relation') {
            if (!uuid(item)) throw invalidRecord();
            refs.push({ entity: field.target!, id: item });
          }
        }
      }
    }
    visit(doc.entity.fields, doc.values);
    return refs;
  }

  async validate(content: unknown, license: string) {
    const doc = this.document(content);
    if (doc.origins) assertCompatibleOrigins(doc.origins, license);
    normalizeRecord(
      doc.table,
      await mapRelations(doc.entity.fields, doc.values, async (_target, value) => {
        if (!uuid(value)) throw invalidRecord();
        return 1;
      }),
    );
  }

  /** Reserve new local IDs first so forward and cyclic references survive a round trip.
   * The live data remains typed; only the identity map is held in memory. */
  async apply(
    records: () => AsyncIterable<PortableRecord>,
    license: string,
    onWrite?: (word: string, part: string | null) => void,
    finalRecords?: () => AsyncIterable<PortableRecord>,
  ) {
    const identities = new Map<string, RecordRef>();
    const changed = new Set<string>();
    const removed: RecordRef[] = [];
    const excluded = new Map<string, number[]>();
    const affected = new Set<string>();
    for (const table of this.roots.values()) {
      const sql = table.spelling
        ? 'SELECT t.sync_id,t.id,t.word_id,w.word,w.part_of_speech FROM ' +
          table.name +
          ' t JOIN en_words w ON w.id=t.word_id'
        : 'SELECT sync_id,id FROM ' + table.name;
      for (const row of await this.em.query(sql))
        identities.set(row.sync_id, { ...row, entity: table.key, existing: true });
    }
    for await (const row of records()) {
      if (!uuid(row.headword) || changed.has(row.headword)) throw invalidRecord();
      changed.add(row.headword);
      const ref = identities.get(row.headword);
      if (row.content === null) {
        if (ref) removed.push(ref);
        if (ref?.word && ref.word_id) {
          affected.add(ref.word);
          const ids = excluded.get(ref.word) ?? [];
          ids.push(ref.word_id);
          excluded.set(ref.word, ids);
        }
        continue;
      }
      const doc = this.document(row.content);
      if (
        ref?.word &&
        doc.table.spelling &&
        (doc.values[doc.table.spelling] !== ref.word ||
          lexemePart(doc.table, doc.values) !== ref.part_of_speech)
      )
        affected.add(ref.word);
      if (ref && ref.entity !== doc.entity.id) throw invalidRecord();
      if (!ref) {
        const [reserved] = await this.em.query(
          "SELECT nextval(pg_get_serial_sequence($1,'id'))::integer AS id",
          [doc.table.name],
        );
        identities.set(row.headword, { id: reserved.id, entity: doc.entity.id, existing: false });
      }
    }
    const passes = Array.from(this.roots.values()).some((t) => t.meaning) ? [false, true] : [false];
    for (const meanings of passes)
      for await (const row of records()) {
        const ref = identities.get(row.headword);
        if (!ref || row.content === null) continue;
        const table = this.roots.get(ref.entity)!;
        if (Boolean(table.meaning) !== meanings) continue;
        const doc = this.document(row.content);
        if (doc.origins) assertCompatibleOrigins(doc.origins, license);
        const values = normalizeRecord(
          table,
          await mapRelations(doc.entity.fields, doc.values, async (target, value) => {
            const linked = uuid(value) && identities.get(value);
            if (!linked || linked.entity !== target) throw invalidRecord();
            return linked.id;
          }),
        );
        await replaceRecord(
          this.em,
          table,
          values,
          ref.existing ? ref.id : undefined,
          {
            id: ref.id,
            sync_id: row.headword,
          },
          table.meaning ? excluded.get(String(values[table.meaning.word])) : undefined,
        );
        if (table.spelling) {
          const [word] = await this.em.query(
            'UPDATE en_words w SET origins=$1,version=COALESCE($2,w.version) FROM ' +
              table.name +
              ' t WHERE w.id=t.word_id AND t.id=$3 RETURNING w.word,w.part_of_speech',
            [doc.origins ? JSON.stringify(doc.origins) : null, doc.version ?? null, ref.id],
          );
          onWrite?.(word.word, word.part_of_speech);
        } else if (onWrite) {
          const word = await recordOwner(this.em, table, ref.id);
          onWrite(word?.headword ?? row.headword, word?.part_of_speech ?? null);
        }
      }
    // A sense can retain its spelling while its original word is replaced by another UUID.
    if (finalRecords && affected.size && passes.length > 1) {
      for await (const row of finalRecords()) {
        if (row.content === null || changed.has(row.headword)) continue;
        const { table, values } = this.document(row.content);
        if (!table.meaning) continue;
        const spelling = String(values[table.meaning.word]);
        if (!affected.has(spelling)) continue;
        const owner = await meaningOwner(this.em, table, values, excluded.get(spelling));
        await this.em.query(
          'UPDATE en_meanings m SET word=$1 FROM ' +
            table.name +
            ' t WHERE t.sync_id=$2 AND m.id=t.meaning_id AND m.word IS DISTINCT FROM $1',
          [owner, row.headword],
        );
      }
    }
    // Move surviving senses before the foreign key can cascade from a removed word.
    for (const ref of removed) await replaceRecord(this.em, this.roots.get(ref.entity)!, null, ref.id);
  }

  async exportFile(path: string, origins?: OriginT[]) {
    const file = await open(path, 'wx');
    let lines = 1;
    try {
      await file.writeFile(JSON.stringify(this.header) + '\n');
      for await (const row of this.records(origins)) {
        await file.writeFile(JSON.stringify(row) + '\n');
        lines++;
      }
      return lines;
    } finally {
      await file.close();
    }
  }

  async importFile(path: string, license: string, onWrite: (word: string, part: string | null) => void) {
    const header = this.header;
    async function* records() {
      const stream = createReadStream(path);
      let first = true;
      try {
        for await (const line of createInterface({ input: stream, crlfDelay: Infinity })) {
          if (!line.trim()) continue;
          let parsed;
          try {
            parsed = JSON.parse(line);
          } catch {
            throw invalidRecord();
          }
          if (first) {
            first = false;
            if (!isDeepStrictEqual(parsed, header))
              throw new BadRequestException('dataset_schema_incompatible');
          } else {
            if (!object(parsed) || !uuid(parsed.headword) || !object(parsed.content)) throw invalidRecord();
            yield parsed as PortableRecord;
          }
        }
        if (first) throw invalidRecord();
      } finally {
        stream.destroy();
      }
    }
    await this.apply(records, license, onWrite);
  }
}
