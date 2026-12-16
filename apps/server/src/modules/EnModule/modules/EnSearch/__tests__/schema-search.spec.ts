import { describe, expect, it, jest } from '@jest/globals';
import { BadRequestException } from '@nestjs/common';
import type { DataSource, SelectQueryBuilder } from 'typeorm';
import type { PublicSearchWordV1T } from '../../../../../../types';
import type { SchemaFieldT } from '../../../../../../types/dictionary-schema';
import { withDatasetScope } from '../../../../../core/utils/dataset-scope';
import type { EnWord } from '../../../entities/en_word.entity';
import { SchemaSearch } from '../schema-search';

const scalar = (id: string, type: SchemaFieldT['type'], extra: Partial<SchemaFieldT> = {}): SchemaFieldT => ({
  id,
  label: id,
  type,
  searchable: true,
  many: false,
  required: true,
  ...extra,
});
const pinned = {
  schema_id: 7,
  revision: 3,
  template_key: null,
  spellings: { headword: 'lemma', form: 'written' },
  definition: {
    name: 'Example',
    entities: [
      {
        id: 'root',
        label: 'Root',
        fields: [
          scalar('lemma', 'text'),
          scalar('proper', 'boolean'),
          scalar('count', 'integer'),
          scalar('weight', 'number'),
          scalar('dialect', 'text', { label: 'Display label only' }),
          scalar('root-generated', 'text'),
          scalar('parent', 'relation', { target: 'root' }),
          scalar('note', 'text', { searchable: false }),
          scalar('forms', 'object', {
            many: true,
            fields: [
              scalar('written', 'text'),
              scalar('case', 'choice', { options: [{ id: 'gen', label: 'Genitive' }] }),
              scalar('plural', 'boolean'),
            ],
          }),
        ],
      },
    ],
  },
};
function fixture(builtin = false) {
  const query = jest.fn<(...args: unknown[]) => Promise<unknown[]>>().mockResolvedValueOnce([pinned]);
  const dataSource = {
    manager: { connection: { options: { type: builtin ? 'sqlite' : 'postgres' } }, query },
  } as unknown as DataSource;
  const dataset = { id: 12, name: 'example', source: 'example', own: !builtin };
  const prepare = (filter?: string[], include_schema?: boolean) =>
    withDatasetScope({ dataset, dataSource }, () => SchemaSearch.prepare({ filter, include_schema }));
  return { query, prepare };
}
function conditions(plan: SchemaSearch) {
  const andWhere = jest.fn();
  plan.constrain({ andWhere } as unknown as SelectQueryBuilder<EnWord>);
  return andWhere.mock.calls;
}

describe('schema-aware search (#712)', () => {
  it('binds typed values and tests both form fields against one matching row', async () => {
    const input = "West' OR true --";
    const plan = await fixture().prepare([
      'proper=false',
      'count=-2',
      'weight=1.5e2',
      'dialect=' + input,
      'case=gen',
      'plural=true',
    ]);
    expect(plan!.filtered).toBe(true);
    const calls = conditions(plan!);
    expect(calls).toHaveLength(2);
    expect(calls[0][0]).toContain('public.vbh_ds_12_t1');
    expect(calls[0][0]).not.toContain('Display label');
    expect(calls[0][0]).not.toContain(input);
    expect(calls[0][1]).toEqual({ grammar0: false, grammar1: -2, grammar2: 150, grammar3: input });
    expect(calls[1][0]).toContain('attr.word_id = w.id');
    expect(calls[1][1]).toEqual({ grammar4: 'gen', grammar5: true });
  });

  it.each([
    '',
    'missing=x',
    'proper=1',
    'count=1.5',
    'count=-2147483649',
    'weight=Infinity',
    'weight=1e400',
    'case=Genitive',
    'case=',
    'note=hidden',
    'root-generated=true',
    'parent=2',
    'forms=x',
    'dialect=' + 'x'.repeat(257),
  ])('rejects invalid filters (%s)', async (value) => {
    await expect(fixture().prepare([value])).rejects.toThrow(BadRequestException);
  });

  it('batches a page by table and keeps the first matching form after deduplication', async () => {
    const { query, prepare } = fixture();
    const plan = await prepare();
    expect(plan!.metadata).toMatchObject({ id: 7, revision: 3 });
    expect(plan!.metadata.fields.map((f) => f.id)).toEqual([
      'proper',
      'count',
      'weight',
      'dialect',
      'case',
      'plural',
    ]);
    plan!.remember(1, 3);
    plan!.remember(1, 2);
    plan!.remember(4, 4);
    query
      .mockResolvedValueOnce([
        { word_id: 1, f2: false },
        { word_id: 4, f2: true },
      ])
      .mockResolvedValueOnce([{ word_id: 3, f2: 'gen', f3: true }]);
    const words = [
      {
        id: 1,
        forms: [
          { id: 2, word: { word: 'doru' } },
          { id: 3, word: { word: 'taras' } },
        ],
      },
      { id: 4 },
    ] as EnWord[];
    const items = [{}, {}] as PublicSearchWordV1T[];
    await plan!.project(words, items);
    expect(query).toHaveBeenCalledTimes(3);
    expect(query.mock.calls[1][1]).toEqual([[1, 4]]);
    expect(query.mock.calls[2][1]).toEqual([[3]]);
    expect(items[0].schema_match).toMatchObject({
      fields: { proper: false },
      form: { id: 3, word: 'taras', fields: { case: 'gen', plural: true } },
    });
    expect(items[1].schema_match).not.toHaveProperty('form');
  });

  it('leaves plain native search alone and maps choice IDs in both directions', async () => {
    const { query, prepare } = fixture(true);
    expect(await prepare()).toBeUndefined();
    const id = 'words-part_of_speech';
    const value = id + '-verb';
    const plan = await prepare([id + '=' + value]);
    expect(conditions(plan!)[0][1]).toMatchObject({ grammar0: 'verb' });
    const items = [{}] as PublicSearchWordV1T[];
    await plan!.project([{ id: 1, part_of_speech: 'verb' } as EnWord], items);
    expect(items[0].schema_match?.fields[id]).toBe(value);
    expect(query).not.toHaveBeenCalled();
  });
});
