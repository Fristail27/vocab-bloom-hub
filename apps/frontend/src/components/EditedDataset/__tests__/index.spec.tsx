import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { App } from 'antd';
import { DatasetT, DatasetsListT } from 'server/types';

const replace = jest.fn();
const push = jest.fn();
let query = new URLSearchParams();
let pathname = '/en/statistics/issues';
jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace, push }),
  useSearchParams: () => query,
  usePathname: () => pathname,
}));

jest.mock('next-intl', () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key} ${JSON.stringify(values)}` : key,
  useLocale: () => 'en',
}));

jest.mock('@/core/api/EnApi', () => ({
  EnApi: { getStatistics: jest.fn(), getDatasets: jest.fn() },
}));

import { EnApi } from '@/core/api/EnApi';
import { EditedDatasetProvider } from '../index';
import { DatasetSwitch } from '../DatasetSwitch';
import { EditedDatasetBlock } from '../EditedDatasetBlock';

const dataset = (over: Partial<DatasetT>): DatasetT => ({
  name: 'default',
  title: 'Vocab Bloom Hub English dataset',
  own: false,
  is_public: true,
  installed: true,
  source: 'vocab-bloom-hub',
  language: 'en',
  version: null,
  license: 'CC-BY-4.0',
  license_url: 'https://creativecommons.org/licenses/by/4.0/',
  attribution: 'The project',
  attribution_url: null,
  notice: null,
  license_text: null,

  is_default: true,
  created_at: '2026-09-30T10:00:00.000Z',
  imported_at: null,
  ...over,
});

const LIST: DatasetsListT = {
  supported: true,
  datasets: [
    dataset({}),
    dataset({
      name: 'wiktionary',
      title: 'English Wiktionary',
      source: 'wiktionary',
      license: 'CC-BY-SA-4.0',
      license_url: 'https://creativecommons.org/licenses/by-sa/4.0/',

      is_default: false,
    }),
    dataset({ name: 'wordnet', installed: false, is_default: false }),
    dataset({
      name: 'my_words',
      title: 'My words',
      own: true,
      source: 'my_words',
      license: 'House License',
      license_url: 'https://example.org/license',

      is_default: false,
    }),
  ],
};

const switchView = (list: DatasetsListT | null = LIST, initialChoice?: string) => (
  <App>
    <EditedDatasetProvider initialChoice={initialChoice} initial={list ?? undefined}>
      <DatasetSwitch />
      <EditedDatasetBlock />
    </EditedDatasetProvider>
  </App>
);

const choose = async (title: string) => {
  const select = screen.getByTestId('dataset-switch');
  fireEvent.mouseDown(select.querySelector('.ant-select-selector') ?? select);
  const options = await screen.findAllByRole('option');
  const option = options.find((item) => item.textContent?.includes(title));
  // antd renders the options of its virtual list twice: the visible item is not the one of the role
  fireEvent.click(screen.getAllByText(title).find((item) => item.closest('.ant-select-item')) ?? option!);
};

const renderSwitch = (list: DatasetsListT | null = LIST, initialChoice?: string) =>
  render(switchView(list, initialChoice));

// The dataset that is edited (issue #540): one switch in the header, the block under it
describe('the switch of the dataset that is edited', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    pathname = '/en/statistics/issues';
    query = new URLSearchParams();
    document.cookie = 'edited_dataset=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT';
    (EnApi.getStatistics as jest.Mock).mockResolvedValue({ totals: { entries: 1234 } });
  });

  it('shows the dataset pinned by a quality link even if another tab changed the cookie', async () => {
    document.cookie = 'edited_dataset=wiktionary; path=/';
    query = new URLSearchParams('dataset=my_words&category=words_without_level&page=2');
    renderSwitch();
    expect(within(screen.getByTestId('edited-dataset')).getByText('My words')).toBeInTheDocument();
    expect(
      within(screen.getByTestId('edited-dataset')).queryByText('English Wiktionary'),
    ).not.toBeInTheDocument();
  });

  it('pins an initial choice and discards local word IDs when switching', async () => {
    pathname = '/en/managing/edit-word/42';
    renderSwitch(LIST, 'default');
    expect(replace).toHaveBeenCalledWith('/en/managing/edit-word/42?dataset=default', { scroll: false });
    await choose('My words');
    expect(push).toHaveBeenCalledWith('/en/managing?dataset=my_words');
  });

  it('does not fall back when a link names a deleted dictionary', () => {
    query = new URLSearchParams('dataset=gone');
    renderSwitch(LIST, 'default');
    expect(screen.getByText('select_dictionary')).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it('shows the explicitly chosen project dictionary', async () => {
    renderSwitch(LIST, 'default');

    const block = within(screen.getByTestId('edited-dataset'));
    expect(block.getByText('Vocab Bloom Hub English dataset')).toBeInTheDocument();
    expect(block.getByText('catalog')).toBeInTheDocument();
    expect(block.getByRole('link', { name: 'CC-BY-4.0' })).toHaveAttribute(
      'href',
      'https://creativecommons.org/licenses/by/4.0/',
    );
    expect(await block.findByText('1,234')).toBeInTheDocument();
    // the project's dataset is no public source: nothing to remind of
    expect(screen.queryByTestId('edited-dataset-modified-note')).not.toBeInTheDocument();
  });

  it('offers the installed datasets only, and keeps the choice in a cookie', async () => {
    const view = renderSwitch(LIST, 'default');

    const select = screen.getByTestId('dataset-switch');
    fireEvent.mouseDown(select.querySelector('.ant-select-selector') ?? select);
    const titles = (await screen.findAllByRole('option')).map((option) => option.textContent);
    expect(titles.join(' ')).not.toContain('wordnet');

    await choose('My words');
    expect(document.cookie).toContain('edited_dataset=my_words');
    expect(push).toHaveBeenCalledWith('/en/statistics/issues?dataset=my_words');
    query = new URLSearchParams('dataset=my_words');
    view.rerender(switchView(LIST, 'default'));
    const block = within(screen.getByTestId('edited-dataset'));
    await waitFor(() => expect(block.getByText('own')).toBeInTheDocument());
    expect(block.getByRole('link', { name: 'House License' })).toBeInTheDocument();
    // the counts are read again, for the dataset that is chosen now
    await waitFor(() => expect(EnApi.getStatistics).toHaveBeenCalledTimes(2));

    await choose('Vocab Bloom Hub English dataset');
    expect(document.cookie).toContain('edited_dataset=default');
  });

  it('reminds that an edit of a dataset of a public source marks the entry as modified', async () => {
    renderSwitch(LIST, 'wiktionary');

    expect(await screen.findByTestId('edited-dataset-modified-note')).toHaveTextContent('English Wiktionary');
  });

  it('refuses a stale selection without picking another dictionary', async () => {
    renderSwitch(LIST, 'deleted_one');
    expect(replace).not.toHaveBeenCalled();
    expect(screen.queryByTestId('edited-dataset')).not.toBeInTheDocument();
    expect(screen.getByText('select_dictionary')).toBeInTheDocument();
  });

  it('shows nothing without a session', () => {
    renderSwitch(null);
    expect(screen.queryByTestId('dataset-switch')).not.toBeInTheDocument();
    expect(screen.queryByTestId('edited-dataset')).not.toBeInTheDocument();
  });
});

it('keeps the all-datasets overview independent of the edited dataset block', () => {
  pathname = '/en/statistics/datasets';
  try {
    renderSwitch();
    expect(screen.queryByTestId('edited-dataset')).not.toBeInTheDocument();
    expect(EnApi.getStatistics).not.toHaveBeenCalled();
  } finally {
    pathname = '/en/statistics/issues';
  }
});
