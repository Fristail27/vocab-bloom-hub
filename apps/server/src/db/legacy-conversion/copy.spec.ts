import type { EntityManager } from 'typeorm';
import { copyTable, quote, restoreSequence } from './copy';
import { sourceLayout } from './layout';

function replies(...results: unknown[]) {
  const query = jest.fn(async () => {
    if (!results.length) throw new Error('Unexpected SQL');
    return results.shift();
  });
  return { db: { query } as unknown as EntityManager, query };
}
const columns = (...names: string[]) => names.map((name) => ({ name }));

it('transfers database payloads in batches without rounding or re-encoding JSON values', async () => {
  const first = '{"id":1,"data":{"number":9007199254740993},"array":"[0:0]={v}"}';
  const second = '{"id":2,"data":null,"array":null}';
  const from = replies(
    columns('id', 'data', 'array', 'dataset_id'),
    [],
    [{ payload: first }],
    [{ payload: second }],
    [],
    [],
  );
  const to = replies(
    columns('id', 'data', 'array'),
    columns('array'),
    [{ matches: true }],
    [{ matches: true }],
    [{ count: '2' }],
  );
  await expect(copyTable(from.db, to.db, [{ relation: 'old', owner: 17 }], 'new_table')).resolves.toBe(2);
  expect(from.query).toHaveBeenCalledWith(expect.stringContaining('WHERE dataset_id=$1'), [17]);
  expect(to.query).toHaveBeenCalledWith(expect.stringContaining('json_populate_recordset'), [
    '[' + first + ']',
  ]);
  expect(to.query).toHaveBeenCalledWith(expect.stringContaining('json_populate_recordset'), [
    '[' + second + ']',
  ]);
});

it('rejects mismatched copied values or a destination count that disagrees with the verified batches', async () => {
  const source = () => replies(columns('id'), [], [{ payload: '{"id":1}' }], [], []).db;
  const destination = (matches: boolean, count: number) =>
    replies(columns('id'), [], [{ matches }], [{ count }]).db;
  await expect(copyTable(source(), destination(false, 1), [{ relation: 'old' }], 'target')).rejects.toThrow(
    'values differ',
  );
  await expect(copyTable(source(), destination(true, 0), [{ relation: 'old' }], 'target')).rejects.toThrow(
    'count differs',
  );
});

it('rejects an unmapped field in either copy of the old reviews table', async () => {
  const to = () => replies(columns('scope', 'identity'), []).db;
  const sources = [{ relation: 'original' }, { relation: 'shared', owner: 3 }];
  await expect(copyTable(replies(columns('future')).db, to(), sources, 'target')).rejects.toThrow('future');
  await expect(
    copyTable(
      replies(columns('scope', 'identity'), columns('scope', 'future', 'dataset_id')).db,
      to(),
      sources,
      'target',
    ),
  ).rejects.toThrow('shared');
  expect(quote('ds_"quoted')).toBe('"ds_""quoted"');
});

it('keeps new sequences uncalled for empty sources and restores a reserved high-water mark', async () => {
  const empty = replies([{ high: null }]);
  await restoreSequence(empty.db, 'target', null);
  expect(empty.query).toHaveBeenCalledTimes(1);
  const used = replies([{ high: '1002' }], []);
  await restoreSequence(used.db, 'target', '1002');
  expect(used.query).toHaveBeenCalledWith(expect.stringContaining('setval'), ['target', '1002']);
});

it('refuses mixed layouts, missing owners and dangling active settings before copying', async () => {
  const registry = columns('id', 'name', 'own', 'schema');
  const root = { id: 1, name: 'default', own: false, schema: 'public' };
  await expect(sourceLayout(replies(registry, [{ present: true }]).db)).rejects.toThrow('Expected a v1');
  await expect(sourceLayout(replies(registry, [{ present: false }], []).db)).rejects.toThrow('Invalid source');
  await expect(
    sourceLayout(replies(registry, [{ present: false }], [root], [{ value: 'lost' }]).db),
  ).rejects.toThrow('lost');
  await expect(
    sourceLayout(replies(registry, [{ present: false }], [root], [], [{ relation: 'ds_extra.en_words' }]).db),
  ).rejects.toThrow('ds_extra.en_words');
});
