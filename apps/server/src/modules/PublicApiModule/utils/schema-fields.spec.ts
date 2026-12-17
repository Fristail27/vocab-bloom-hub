import type { SchemaFieldT } from '../../../../types/dictionary-schema';
import { datasetLayout } from '../../SchemasModule/dataset-layout';
import { readTableRecords } from '../../SchemasModule/record-values';
import { publicFields, publicValues } from './schema-fields';
import type { EntityManager } from 'typeorm';

const field = (id: string, type: SchemaFieldT['type'], extra: Partial<SchemaFieldT> = {}): SchemaFieldT => ({
  id,
  label: id,
  type,
  required: false,
  many: false,
  searchable: false,
  ...extra,
});
const fields = [
  field('lemma', 'text'),
  field('forms', 'object', {
    many: true,
    fields: [
      field('spelling', 'text'),
      field('case', 'choice', { options: [{ id: 'gen', label: 'Genitive' }] }),
      field('forms-generated', 'boolean', { label: 'Renamed editorial field' }),
      field('reference', 'relation', { target: 'lexemes' }),
    ],
  }),
  field('tags', 'integer', { many: true }),
  field('extra', 'object', { fields: [field('flag', 'boolean')] }),
];

it('preserves ordered typed values and removes editorial descriptors and values at every depth', () => {
  const descriptor = publicFields([...fields, field('version', 'text')], 'lexemes', new Set(['lemma']));
  const input = {
    lemma: 'tara',
    forms: [{ spelling: 'taras', case: 'gen', 'forms-generated': false, reference: 12 }],
    tags: [2, 0],
    extra: { flag: false },
    version: 'secret',
  };
  expect(publicValues(descriptor, input, false)).toEqual({
    lemma: 'tara',
    forms: [{ spelling: 'taras', case: 'gen', reference: 12 }],
    tags: [2, 0],
    extra: { flag: false },
  });
  const children = descriptor.find((f) => f.id === 'forms')!.fields!;
  expect(children.map((f) => f.id)).toEqual(['spelling', 'case', 'reference']);
  expect(children[1].options).toEqual([{ id: 'gen', label: 'Genitive' }]);
  expect(children[2].target).toBe('lexemes');
});

it('retains the declared spelling even when its schema ID coincides with an editorial name', () => {
  const descriptor = publicFields([field('version', 'text')], 'lexemes', new Set(['version']));
  expect(publicValues(descriptor, { version: 'tara' }, false)).toEqual({ version: 'tara' });
});

it('assembles homographs and their children with one read per table, including empty collections', async () => {
  const [root] = datasetLayout(
    1,
    { name: 'Fixture', entities: [{ id: 'lexemes', label: 'Words', fields }] },
    { headword: 'lemma', form: 'spelling' },
  );
  const query = jest
    .fn()
    .mockResolvedValueOnce([
      { id: 1, word_id: 11, word: 'test' },
      { id: 2, word_id: 12, word: 'test' },
    ])
    .mockResolvedValueOnce([{ id: 3, parent_id: 2, word_id: 13, word: 'tests', f2: 'gen', f3: false, f4: 1 }])
    .mockResolvedValueOnce([
      { id: 4, parent_id: 1, value: 0 },
      { id: 5, parent_id: 1, value: 2 },
    ])
    .mockResolvedValueOnce([]);
  const rows = await readTableRecords({ query } as unknown as EntityManager, root, 'word_id', [11, 12]);
  expect(rows.map((r) => r.values)).toEqual([
    { lemma: 'test', forms: [], tags: [0, 2], extra: null },
    {
      lemma: 'test',
      forms: [{ spelling: 'tests', case: 'gen', 'forms-generated': false, reference: 1 }],
      tags: [],
      extra: null,
    },
  ]);
  expect(query).toHaveBeenCalledTimes(4);
  expect(query.mock.calls[0][1]).toEqual([[11, 12]]);
  expect(query.mock.calls[1][1]).toEqual([[1, 2]]);
});
