import type { EntityManager } from 'typeorm';
import { SchemaRecords } from './record-transfer';
import type { SchemaDefinitionT, SchemaFieldT } from '../../../types/dictionary-schema';
import { ReconciliationDependencies } from '../EnModule/modules/EnReconciliation/dependencies';
import { present } from '../EnModule/modules/EnReconciliation/compare';

const field = (id: string, type: SchemaFieldT['type'], extra: Partial<SchemaFieldT> = {}): SchemaFieldT => ({
  id,
  label: id,
  type,
  many: false,
  required: true,
  searchable: false,
  ...extra,
});
const definition: SchemaDefinitionT = {
  name: 'Paradigms',
  entities: [
    {
      id: 'word',
      label: 'Word',
      fields: [
        field('lemma', 'text'),
        field('forms', 'object', {
          many: true,
          fields: [field('spelling', 'text'), field('classes', 'relation', { many: true, target: 'class' })],
        }),
      ],
    },
    { id: 'class', label: 'Class', fields: [field('label', 'text')] },
    {
      id: 'meanings',
      label: 'Senses',
      fields: [
        field('meanings-word', 'text'),
        field('meanings-title', 'text'),
        field('meanings-definition', 'text'),
        field('meanings-sort_order', 'integer'),
      ],
    },
  ],
};
const wordId = 'f11e7026-5443-4110-a2a5-75b23dafcee4';
const classId = '3fc03221-0540-420c-9280-5d0386bc4f38';
const word = { entity: 'word', values: { lemma: 'tara', forms: [{ spelling: 'taras', classes: [classId] }] } };
async function adapter() {
  const manager = {
    connection: { options: { type: 'postgres' }, hasMetadata: () => true },
    query: async () => [{ definition, spellings: { headword: 'lemma', form: 'spelling' } }],
  } as unknown as EntityManager;
  return (await SchemaRecords.on(manager, 7))!;
}
it('resolves portable references inside repeated objects against the final entity graph', async () => {
  const schema = await adapter();
  await expect(schema.validate(word, 'CC0-1.0')).resolves.toBeUndefined();
  expect(schema.references(word)).toEqual([{ entity: 'class', id: classId }]);
  const article = { headword: wordId, result: present(word) };
  async function* results(entity: string) {
    yield article;
    yield { headword: classId, result: present({ entity, values: { label: 'noun' } }) };
  }
  expect((await ReconciliationDependencies.read(results('class'), schema)).problems(article)).toEqual([]);
  expect((await ReconciliationDependencies.read(results('word'), schema)).problems(article)).toEqual([classId]);
});
it('rejects local IDs and unknown fields in a portable record', async () => {
  const schema = await adapter();
  await expect(
    schema.validate(
      { entity: 'word', values: { lemma: 'tara', forms: [{ spelling: 'taras', classes: [42] }] } },
      'CC0-1.0',
    ),
  ).rejects.toThrow('dataset_record_invalid');
  await expect(
    schema.validate({ ...word, values: { ...word.values, extra: true } }, 'CC0-1.0'),
  ).rejects.toThrow('dataset_record_invalid');
});

it('requires exactly one surviving base word for each compatible sense', async () => {
  const schema = await adapter();
  const sense = {
    headword: 'sense',
    result: present({ entity: 'meanings', values: { 'meanings-word': 'tara' } }),
  };
  async function* results(count: number) {
    yield sense;
    for (let i = 0; i < count; i++) yield { headword: String(i), result: present(word) };
  }
  for (const count of [0, 1, 2])
    expect((await ReconciliationDependencies.read(results(count), schema)).problems(sense)).toEqual(
      count === 1 ? [] : ['tara'],
    );
});
