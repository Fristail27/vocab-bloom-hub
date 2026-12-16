import { dictionarySql } from '../dataset-storage/relations';
import { DataSource, type QueryRunner } from 'typeorm';
import { currentDataset, currentDatasetScope } from '../../core/utils/dataset-scope';

const owners = new WeakMap<QueryRunner, number>();

/** Pin the logical repository names of this runner to a physical table set. */
export async function selectDictionary(runner: QueryRunner, datasetId: number): Promise<void> {
  if (!Number.isSafeInteger(datasetId) || datasetId < 1) throw new Error('Invalid dictionary owner');
  owners.set(runner, datasetId);
}

export function selectedDictionary(runner?: QueryRunner) {
  return runner ? (owners.get(runner) ?? currentDataset().id) : currentDataset().id;
}

function scopeRunner(runner: QueryRunner, id: number): QueryRunner {
  owners.set(runner, id);
  const raw = runner.query.bind(runner);
  runner.query = (sql: string, params?: unknown[], structured?: boolean) => {
    const statement = dictionarySql(sql, owners.get(runner)!);
    return structured ? raw(statement, params, true) : raw(statement, params);
  };
  return runner;
}

function createRunner(source: DataSource, id: number, mode?: 'master' | 'slave') {
  const runner = source.driver.createQueryRunner(mode ?? 'master');
  Object.assign(runner, { manager: source.createEntityManager(runner) });
  return scopeRunner(runner, id);
}

/** Install on the initialized root. Migration connections deliberately operate on physical tables. */
export function enableDictionaryScope(source: DataSource): DataSource {
  if (source.options.type === 'postgres')
    source.createQueryRunner = (mode) => createRunner(source, currentDatasetScope()?.dataset.id ?? 0, mode);
  return source;
}

/** A named reader/writer has its own manager and immutable owner but borrows the root's driver. */
export function dictionaryConnection(pool: DataSource, id: number): DataSource {
  if (pool.options.type !== 'postgres') return pool;
  const source: DataSource = Object.create(pool);
  Object.assign(source, { manager: source.createEntityManager() });
  source.createQueryRunner = (mode) => createRunner(source, id, mode);
  return source;
}

/** Two owners in one atomic operation (merge, staged import). Interleaved queries
 * share a single transaction, including when the configured pool has one slot.
 * Serialize each owner selection and its query on the borrowed connection.
 */
export function transactionDictionaries(runner: QueryRunner) {
  if (!runner.isTransactionActive) throw new Error('Dictionary transfer requires a transaction');
  let owner: number | undefined;
  let idle = Promise.resolve();
  return (id: number) => {
    const borrowed: QueryRunner = Object.create(runner);
    borrowed.query = (sql: string, params?: unknown[], structured?: boolean) => {
      const work = idle.then(async () => {
        if (owner !== id) {
          await selectDictionary(runner, id);
          owner = id;
        }
        return structured ? runner.query(sql, params, true) : runner.query(sql, params);
      });
      idle = work.then(
        () => undefined,
        () => undefined,
      );
      return work;
    };
    // TypeORM tracks the savepoint depth on the actual runner. Inheriting
    // its methods would split that state between the owner facades.
    borrowed.startTransaction = (level) => runner.startTransaction(level);
    borrowed.commitTransaction = () => runner.commitTransaction();
    borrowed.rollbackTransaction = async () => {
      await runner.rollbackTransaction();
      owner = undefined;
    };
    owners.set(borrowed, id);
    const manager = runner.connection.createEntityManager(borrowed);
    Object.assign(borrowed, { manager });
    return manager;
  };
}
