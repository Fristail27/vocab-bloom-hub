import type { DataSource, EntityManager } from 'typeorm';
import { ChangeOriginE, SuggestionTargetE } from '../../../types';
import type { DatasetsService } from '../DatasetsModule/datasets.service';
import type { Suggestion } from '../SuggestionsModule/entities/suggestion.entity';
import { DatasetRecordsService } from './dataset-records.service';
import { DatasetRecordsController } from './dataset-records.controller';
import { SchemaRecords } from './record-transfer';
import { applyRecordSuggestion, projectedField } from './record-suggestion';
import { describeHistory } from './record-activity';
import { recordView } from './record-list';

const pinned = { schema_id: 9, revision: 3 };
const sync_id = '5a14f097-0540-420c-9280-5d0386bc4f38';
const word = 'lexeme';
const values = { lemma: 'tara', proper: false, 'lexeme-description': null };
const fields = ['lemma', 'proper', 'lexeme-description'].map((id) => ({
  id,
  label: id,
  type: id === 'proper' ? 'boolean' : 'text',
  required: id !== 'lexeme-description',
}));
const definition = {
  name: 'Tal',
  entities: [
    { id: word, fields },
    { id: 'category', fields: [{ id: 'name', type: 'text' }] },
  ],
};

function setup() {
  const changes: unknown[] = [];
  const calls: { sql: string; params: unknown[] }[] = [];
  const em = {
    connection: { options: { type: 'postgres' }, hasMetadata: () => true },
    queryRunner: {},
    findOne: async (_: unknown, options: { where: { name: string } }) =>
      options.where.name === 'tal' ? { id: 7, name: 'tal', own: true } : null,
    getRepository: () => ({
      update: async () => {},
      create: (change: unknown) => change,
      save: async (change: unknown) => changes.push(change),
    }),
    findOneOrFail: async () => ({
      name: 'tal',
      source: 'tal',
      own: true,
      license: 'CC0-1.0',
      attribution: 'Tal',
    }),
    query: async (sql: string, params: unknown[] = []) => {
      calls.push({ sql, params });
      if (sql.includes('dataset_schema_bindings'))
        return [{ ...pinned, definition, spellings: { headword: 'lemma' } }];
      if (sql.includes('count(*)')) return [{ total: 3, f0: 0, f1: 0, f2: 2 }];
      if (sql.includes('AS label'))
        return Array.from({ length: 51 }, (_, i) => ({ id: i + 1, label: 'word ' + i }));
      if (sql.includes('FROM en_changes'))
        return [{ id: 8, before: { ...values, proper: true }, after: values }];
      if (sql.includes('FROM en_content_reviews')) return [];
      if (sql.startsWith('SELECT t.*')) return [{ id: 1, word: 'tara', description: null, f2: false, sync_id }];
      if (sql.startsWith('SELECT')) return [{ id: 1, sync_id, headword: 'tara' }];
      return [];
    },
  } as unknown as EntityManager;
  const db = { transaction: (fn: (manager: EntityManager) => unknown) => fn(em) } as DataSource;
  let invalidated = 0;
  const datasets = { supported: true, contentChanged: () => invalidated++ } as unknown as DatasetsService;
  const api = new DatasetRecordsController(new DatasetRecordsService(db, datasets));
  return { api, calls, em, changes, invalidated: () => invalidated };
}

it('bounds pagination and interpolates only generated names, including for coverage filters', async () => {
  const { api, calls } = setup();
  const result = await api.list('tal', word, 0, "ta'ra", 'proper');
  expect(result.next).toBe(50);
  expect(result.records).toHaveLength(50);
  const statement = calls.at(-1)!;
  expect(statement.sql).toContain('t.f2 IS NULL');
  expect(statement.sql).not.toContain("ta'ra");
  expect(statement.params).toEqual([0, "ta'ra"]);
  expect(await api.stats('tal', word)).toEqual({
    total: 3,
    fields: [
      { id: 'lemma', empty: 0 },
      { id: 'proper', empty: 0 },
      { id: 'lexeme-description', empty: 2 },
    ],
  });
  await expect(api.list('tal', word, -1)).rejects.toThrow('dataset_record_invalid');
  await expect(api.list('tal', word, 0, '', 'word_level')).rejects.toThrow('dataset_record_invalid');
  await expect(api.stats('gone', word)).rejects.toThrow();
  await expect(api.stats('tal', 'removed')).rejects.toThrow();
});
it('maps lexical IDs back to typed records, selecting only the fields of the pinned request', async () => {
  const { api } = setup();
  expect(await api.word('tal', 12)).toEqual({ entity: word, id: 1, values });
  expect(await api.read('tal', word, 1)).toEqual({ id: 1, values });
  const body = { ...pinned, fields: ['proper'], ids: [1] };
  expect(await api.selection('tal', word, body)).toEqual([{ id: 1, values: { proper: false } }]);
  for (const patch of [{ revision: 4 }, { schema_id: 8 }, { fields: ['made-up'] }, { ids: [1, 2] }])
    await expect(api.selection('tal', word, { ...body, ...patch })).rejects.toThrow();
});
it('tracks the UUID and the current value for local checks and reverses the latest live edit', async () => {
  const { api, calls, changes, invalidated } = setup();
  const { token, history } = await api.activity('tal', word, 1);
  expect(history[0].canRevert).toBe(true);
  await expect(api.review('tal', word, 1, { token: 'old', checked: true })).rejects.toThrow(
    'review_content_changed',
  );
  await api.review('tal', word, 1, { token, checked: true });
  expect(calls.at(-1)?.params).toEqual([sync_id, token]);
  await api.review('tal', word, 1, { token, checked: false });
  expect(calls.at(-1)?.params).toEqual([sync_id]);
  expect(invalidated()).toBe(0);
  await expect(api.revert('tal', word, 1, 7)).rejects.toThrow('change_outdated');
  await api.revert('tal', word, 1, 8);
  expect(changes).toMatchObject([
    {
      origin: ChangeOriginE.revert,
      diff: { schema_record: { before: values, after: { ...values, proper: true } } },
    },
  ]);
  expect(invalidated()).toBe(1);
});
it('rejects stale changes and ignores superseded edits', () => {
  const edit = { id: 1, created_at: 'today', superseded_at: null, before: {}, after: values };
  expect(describeHistory([edit], { ...values, proper: true })[0].canRevert).toBe(false);
  expect(
    describeHistory([{ ...edit, id: 2, superseded_at: 'today' }, edit], values).map((row) => row.canRevert),
  ).toEqual([false, true]);
});
it('validates bulk changes before writing normal history and ignores no-op edits', async () => {
  const { api, changes } = setup();
  const body = { ...pinned, ids: [1], field: 'proper', value: false };
  for (const patch of [{ field: 'unknown' }, { value: 1 }, { revision: 2 }])
    await expect(api.bulk('tal', word, { ...body, ...patch })).rejects.toThrow('dataset_record_invalid');
  await api.bulk('tal', word, body);
  expect(changes).toEqual([]);
  await api.bulk('tal', word, { ...body, value: true });
  expect(changes).toMatchObject([
    { headword: 'tara', diff: { schema_record: { before: values, after: { ...values, proper: true } } } },
  ]);
});
it('refuses suggestions on unbound fields, stale text and unrelated words', async () => {
  const { api, em } = setup();
  await api.read('tal', word, 1);
  const schema = (await SchemaRecords.on(em))!;
  const table = schema.roots.get(word)!;
  expect(projectedField(table, 'description')).toBe('lexeme-description');
  expect(projectedField(table, 'transcription')).toBeUndefined();
  expect(recordView(schema.roots.get('category')!).label).toContain('t.f1');
  for (const [key, headword, before] of [
    ['description', 'tara', 'stale'],
    ['description', 'another', null],
    ['transcription', 'tara', null],
  ]) {
    const suggestion = {
      headword,
      edits: [
        {
          target_type: SuggestionTargetE.word,
          target_id: 1,
          changes: { [key!]: { before, after: 'correction' } },
        },
      ],
    } as Suggestion;
    await expect(applyRecordSuggestion(em, schema, suggestion)).rejects.toThrow('suggestion_not_applicable');
  }
});
