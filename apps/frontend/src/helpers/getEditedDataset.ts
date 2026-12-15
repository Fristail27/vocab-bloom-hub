import { DatasetT, GetDatasetsResT } from 'server/types';

export type DatasetPageProps = { searchParams: Promise<{ dataset?: string | string[] }> };

export function getEditedDataset(datasets: GetDatasetsResT, name?: string | string[]): DatasetT | undefined {
  if ('error' in datasets) return undefined;
  const chosen = Array.isArray(name) ? name[0] : name;
  return datasets.datasets.find((dataset) => dataset.installed && dataset.name === chosen);
}
