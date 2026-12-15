import { DATASET_CATALOG } from 'server/core/constants/dataset_catalog';
import type { PublicWordDatasetV1T } from 'server/types';

import { OWN_DATASET_SOURCE } from './datasetTerms';

import { panelOfGroup, WordPanelT } from './wordPanel';

// A word page shows a headword as every dataset of the instance has it, a
// tab per dataset (issue #538). The datasets are never merged: a tab is one
// dataset with its own spelling, entries and terms

export const datasetTitle = (name: string): string =>
  DATASET_CATALOG.find((entry) => entry.name === name)?.title ?? name;

/**
 * The name of the tab of a group: the title the instance gives the dataset
 * (issue #540) — a dataset of the instance's own is in no catalog — else
 * the one of the catalog, for an instance of 1.1 that sends none
 */
export const groupTitle = (group: Pick<PublicWordDatasetV1T, 'dataset' | 'title'>): string =>
  group.title || datasetTitle(group.dataset);

/** The same by what the public API calls the data: the instance that did not name its datasets still names the source */
export const sourceTitle = (source: string): string =>
  DATASET_CATALOG.find((entry) => entry.source === source)?.title ?? source;

const TAB_ORDER: readonly string[] = [OWN_DATASET_SOURCE, 'wiktionary'];

export const wordPanels = ({ groups }: { groups: readonly PublicWordDatasetV1T[] }): WordPanelT[] => {
  const panels = groups
    .filter((group) => group.entries.length > 0)
    .map((group) => panelOfGroup(group, groupTitle(group)));
  const place = (panel: WordPanelT): number => {
    const index = TAB_ORDER.indexOf(panel.terms.source);
    return index === -1 ? TAB_ORDER.length : index;
  };

  // a stable sort: the datasets the order does not name keep the order of the instance
  return [...panels].sort((a, b) => place(a) - place(b));
};

/**
 * The panel a page opens without an explicit dataset selector: the first tab.
 * The dataset of the project where it holds the headword, whichever
 * dataset the instance serves. A selector can open any publicly available
 * panel without changing this ordering
 */
export const defaultPanel = (panels: readonly WordPanelT[]): WordPanelT | undefined => panels[0];
