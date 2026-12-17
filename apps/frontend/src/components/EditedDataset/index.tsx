'use client';

import React from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { DatasetT, DatasetsListT } from 'server/types';
import { EnApi } from '@/core/api/EnApi';
import { usesDictionary, datasetHref, switchDataset } from './navigation';
import { writeEditedDataset } from './cookie';

export type EditedDatasetContextT = {
  /** The datasets the instance holds; empty until the list is read, or without a session */
  datasets: DatasetT[];
  /** false on SQLite: the one dataset */
  supported: boolean;
  /** The dataset everything the admin does with the dictionary works on */
  edited: DatasetT | undefined;
  choose: (name: string) => void;
  /** Reads the datasets again: one was created, opened, closed, deleted, its terms changed */
  reload: () => Promise<void>;
};

const EditedDatasetContext = React.createContext<EditedDatasetContextT>({
  datasets: [],
  supported: false,
  edited: undefined,
  choose: () => {},
  reload: async () => {},
});

export const useEditedDataset = (): EditedDatasetContextT => React.useContext(EditedDatasetContext);

type EditedDatasetProviderP = {
  /** The datasets as the page was rendered with them; absent without a session */
  initialChoice?: string | undefined;
  initial?: DatasetsListT | undefined;
  children: React.ReactNode;
};

export const EditedDatasetProvider: React.FC<EditedDatasetProviderP> = ({
  initial,
  initialChoice,
  children,
}) => {
  const router = useRouter();
  const searchParams = useSearchParams();
  const path = usePathname();
  const scoped = usesDictionary(path);
  const urlDataset = scoped ? searchParams.get('dataset') : null;
  const [list, setList] = React.useState<DatasetsListT | undefined>(initial);
  const [chosen, setChosen] = React.useState<string | undefined>(initialChoice);

  React.useEffect(() => {
    setList(initial);
  }, [initial]);

  const datasets = React.useMemo(() => (list?.datasets ?? []).filter((dataset) => dataset.installed), [list]);

  // Subsequent navigations keep this tab's selection even when the shared cookie changes.
  React.useEffect(() => {
    if (urlDataset !== null) setChosen(urlDataset);
  }, [urlDataset]);

  const selection = urlDataset ?? chosen ?? (datasets.length === 1 ? datasets[0].name : undefined);
  const edited = datasets.find((dataset) => dataset.name === selection);

  React.useEffect(() => {
    if (!scoped || urlDataset !== null || !edited) return;
    const url = datasetHref(path + window.location.search, edited.name);
    router.replace(url + window.location.hash, { scroll: false });
  }, [scoped, urlDataset, edited, path, router]);

  const choose = React.useCallback(
    (name: string) => {
      if (!datasets.some((dataset) => dataset.name === name)) return;
      writeEditedDataset(name);
      if (!scoped) setChosen(name);
      else if (name !== urlDataset) router.push(switchDataset(path, searchParams.toString(), name));
    },
    [datasets, path, router, scoped, searchParams, urlDataset],
  );

  const reload = React.useCallback(async () => {
    const res = await EnApi.getDatasets();
    if (!('error' in res)) setList(res);
  }, []);

  const value = React.useMemo(
    () => ({ datasets, supported: list?.supported ?? false, edited, choose, reload }),
    [datasets, list, edited, choose, reload],
  );

  return <EditedDatasetContext.Provider value={value}>{children}</EditedDatasetContext.Provider>;
};
