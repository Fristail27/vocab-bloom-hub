import { AsyncLocalStorage } from 'node:async_hooks';
import type { DataSource, EntityManager, ObjectLiteral, Repository } from 'typeorm';
import type { Dataset } from '../../modules/DatasetsModule/entities/dataset.entity';
import { BadRequestException } from '@nestjs/common';
import { ErrorCodes } from '../../../core/constants/error_codes';

// Named requests and pinned operations carry the registry identity through async work.
export type DatasetScopeT = {
  /** The dataset of the registry, as DatasetsService found it */
  dataset: Pick<Dataset, 'id' | 'name' | 'source' | 'own'>;
  /** Dataset-scoped access to the application pool */
  dataSource: DataSource;
  /** A pinned connection/transaction, when the entire operation must use one */
  manager?: EntityManager;
};

const storage = new AsyncLocalStorage<DatasetScopeT>();

export const withDatasetScope = <T>(scope: DatasetScopeT, work: () => T): T => storage.run(scope, work);

export const currentDatasetScope = (): DatasetScopeT | null => storage.getStore() ?? null;

export const currentDataset = () => {
  const dataset = storage.getStore()?.dataset;
  if (!dataset) throw new BadRequestException(ErrorCodes.dataset_name_invalid);
  return dataset;
};

export const currentDatasetName = (): string => currentDataset().name;

/** What the data of the dataset the request works on is called in the API: its `source` */
export const currentDatasetSource = (): string => currentDataset().source;

/** The repository of the dataset the request works on: the one given is the active dataset's */
export const scoped = <T extends ObjectLiteral>(repository: Repository<T>): Repository<T> => {
  const scope = storage.getStore();
  return scope ? (scope.manager ?? scope.dataSource).getRepository<T>(repository.target) : repository;
};

/** The connection of the dataset the request works on: the one given is the active dataset's */
export const scopedDataSource = (dataSource: DataSource): DataSource =>
  storage.getStore()?.dataSource ?? dataSource;

/** The manager of the dataset the request works on */
export const scopedManager = (manager: EntityManager): EntityManager =>
  storage.getStore()?.manager ?? storage.getStore()?.dataSource.manager ?? manager;
