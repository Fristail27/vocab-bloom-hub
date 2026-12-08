import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { App } from 'antd';
import { DATASET_CATALOG } from 'server/core/constants/dataset_catalog';
import { EnDictionaryImportPhasesE } from 'server/src/modules/EnModule/modules/EnImportDictionary/constants';
import { DatasetT, DatasetsListT, ForkProgressT, ImportDictionaryChunkT } from 'server/types';

jest.mock('next-intl', () => {
  const translate = (key: string, values?: Record<string, unknown>) =>
    values ? `${key} ${JSON.stringify(values)}` : key;
  return { useTranslations: () => translate, useLocale: () => 'en' };
});

// rc-util uses the same title id for all modals in tests; nested dialogs need unique ids.
jest.mock('@rc-component/util/lib/hooks/useId', () => ({
  ...jest.requireActual('@rc-component/util/lib/hooks/useId'),
  __esModule: true,
  default: (id?: string) => {
    const generated = jest.requireActual('react').useId();
    return id ?? generated;
  },
}));

const push = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: jest.fn(), refresh: jest.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

jest.mock('@/core/api/EnApi', () => ({
  EnApi: {
    getDatasets: jest.fn(),
    getDatasetUpdates: jest.fn(),
    installDataset: jest.fn(),
    downloadDataset: jest.fn(),
    activateDataset: jest.fn(),
    setDatasetVisibility: jest.fn(),
    deleteDataset: jest.fn(),
    createDataset: jest.fn(),
    updateDataset: jest.fn(),
    forkDataset: jest.fn(),
    forkStatus: jest.fn(),
    getImportSources: jest.fn(),
    getImportStatus: jest.fn(async () => ({ running: false })),
    getDatasetManifest: jest.fn(),
  },
}));

jest.mock('@/core/api/SchemasApi', () => ({ SchemasApi: { list: jest.fn(), read: jest.fn() } }));
import { SchemasApi } from '@/core/api/SchemasApi';
import { EnApi } from '@/core/api/EnApi';
import { DatasetsSection } from '../index';

// what the API says about the datasets of the catalog: the default one installed and active
const listOf = (over: Record<string, Partial<DatasetT>> = {}, supported = true): DatasetsListT => {
  const datasets = DATASET_CATALOG.map((entry) => ({
    name: entry.name,
    title: entry.title,
    own: false,
    installed: entry.name === 'default',
    is_public: entry.name === 'default',
    source: entry.source,
    language: entry.language,
    version: null,
    license: entry.license.spdx,
    license_url: entry.license.url,
    attribution: entry.attribution,
    attribution_url: entry.attribution_url,
    notice: entry.notice || null,
    license_text: null,
    active: entry.name === 'default',
    is_default: entry.name === 'default',
    created_at: entry.name === 'default' ? '2026-09-27T10:00:00.000Z' : null,
    imported_at: null,
    ...over[entry.name],
  }));
  return { supported, active: datasets.find((dataset) => dataset.active)?.name ?? 'default', datasets };
};

const INSTALLED = {
  installed: true,
  is_public: true,
  version: '2026.09.27',
  imported_at: '2026-09-27T10:05:00.000Z',
};

const renderSection = (list: DatasetsListT) =>
  render(
    <App>
      <DatasetsSection initial={list} />
    </App>,
  );

const cardOf = (name: string) => within(screen.getByTestId(`dataset-${name}`));

const manualUpload = () => fireEvent.click(screen.getByRole('radio', { name: 'source_upload' }));

const attach = (field: string, name: string): File => {
  manualUpload();
  const file = new File(['x'], name);
  const input = screen.getByTestId(`source-${field}`).querySelector('input[type="file"]') as HTMLInputElement;
  fireEvent.change(input, { target: { files: [file] } });
  return file;
};

type HandleChunkT = (chunk: ImportDictionaryChunkT) => void;

const mockInstall = (chunks: ImportDictionaryChunkT[], result: unknown = { success: true }) => {
  (EnApi.installDataset as jest.Mock).mockImplementation(
    async (_name: string, _files: unknown, handleChunk: HandleChunkT) => {
      chunks.forEach(handleChunk);
      return result;
    },
  );
};

// The datasets page of the admin UI (issue #527): the catalog, and the
// instruction that installs a dataset from the file of its source
describe('DatasetsSection', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(SchemasApi.list).mockResolvedValue([]);
    (EnApi.getDatasets as jest.Mock).mockResolvedValue(listOf());
    (EnApi.getDatasetUpdates as jest.Mock).mockResolvedValue({ enabled: true, datasets: [] });
  });

  it('shows every dataset of the catalog with its terms, installed or not', () => {
    renderSection(listOf());

    expect(DATASET_CATALOG.map((entry) => screen.getByTestId(`dataset-${entry.name}`))).toHaveLength(
      DATASET_CATALOG.length,
    );
    const own = cardOf('default');
    expect(own.getByText('status_active')).toBeInTheDocument();
    expect(own.getByText('about_default')).toBeInTheDocument();
    expect(own.getByRole('link', { name: /CC-BY-4\.0/ })).toHaveAttribute(
      'href',
      'https://creativecommons.org/licenses/by/4.0/',
    );
    // only the data of the project carries a notice for its readers
    expect(own.getByText(/Generated by language models/)).toBeInTheDocument();

    const wiktionary = cardOf('wiktionary');
    expect(wiktionary.getByText('English Wiktionary')).toBeInTheDocument();
    expect(wiktionary.getByText('status_not_installed')).toBeInTheDocument();
    expect(wiktionary.getByText('share_alike')).toBeInTheDocument();
    expect(wiktionary.getByRole('link', { name: /CC-BY-SA-4\.0/ })).toHaveAttribute(
      'href',
      'https://creativecommons.org/licenses/by-sa/4.0/',
    );
    expect(wiktionary.getByText(/Wiktionary contributors/)).toBeInTheDocument();
    expect(wiktionary.getByText('feature_translations')).toBeInTheDocument();
    expect(wiktionary.queryByText('feature_levels')).not.toBeInTheDocument();
    expect(wiktionary.getByText(/^size /)).toHaveTextContent('"entries":"787,000"');
    expect(wiktionary.getByText(/^size /)).toHaveTextContent('"size":"1.4 GB"');
    expect(cardOf('wordnet').queryByText('share_alike')).not.toBeInTheDocument();
  });

  it('has nothing to type the terms of the catalog in', () => {
    renderSection(listOf({ wiktionary: INSTALLED }));

    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    for (const entry of DATASET_CATALOG) {
      expect(cardOf(entry.name).queryByRole('button', { name: 'own_edit' })).not.toBeInTheDocument();
    }
  });

  it('offers the instruction for a dataset that is not installed, the import and the export for the one of the project', () => {
    renderSection(listOf());

    expect(cardOf('wiktionary').getByRole('button', { name: 'how_to_install' })).toBeInTheDocument();
    expect(cardOf('wiktionary').queryByRole('button', { name: 'activate' })).not.toBeInTheDocument();
    expect(cardOf('wiktionary').queryByRole('button', { name: 'delete' })).not.toBeInTheDocument();
    // nothing to export or edit in a dataset that is not there
    expect(cardOf('wiktionary').queryByRole('button', { name: 'export' })).not.toBeInTheDocument();
    expect(cardOf('wiktionary').queryByRole('button', { name: 'edit_words' })).not.toBeInTheDocument();
    expect(cardOf('default').getByRole('button', { name: 'import' })).toBeInTheDocument();
    expect(cardOf('default').getByRole('button', { name: 'export' })).toBeInTheDocument();
    expect(cardOf('default').queryByRole('button', { name: 'how_to_install' })).not.toBeInTheDocument();
    // the project's dataset is never deleted
    expect(cardOf('default').queryByRole('button', { name: 'delete' })).not.toBeInTheDocument();
  });

  // issue #540: everything done with a dataset starts on its card
  it('imports into a dataset and exports it from its card, in a dialog named after it', async () => {
    (EnApi.getImportSources as jest.Mock).mockResolvedValue({ import_dir_configured: false, files: [] });
    (EnApi.getDatasetManifest as jest.Mock).mockResolvedValue({ version: '1.0.0' });
    renderSection(listOf());

    fireEvent.click(cardOf('default').getByRole('button', { name: 'import' }));
    const importing = within(screen.getByRole('dialog'));
    expect(importing.getByText(/^import_title /)).toHaveTextContent('Vocab Bloom Hub English dataset');
    expect(importing.getByText('start_importing')).toBeInTheDocument();
    fireEvent.click(importing.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    fireEvent.click(cardOf('default').getByRole('button', { name: 'export' }));
    const exporting = within(screen.getByRole('dialog'));
    expect(exporting.getByText(/^export_title /)).toHaveTextContent('Vocab Bloom Hub English dataset');
    expect(exporting.getByText('start_exporting')).toBeInTheDocument();
  });

  it('opens the words of a dataset for editing: chosen in the switch, the managing page', () => {
    renderSection(listOf());
    fireEvent.click(cardOf('default').getByRole('button', { name: 'edit_words' }));
    expect(push).toHaveBeenCalledWith('/en/managing');
  });

  it('says where to download the file, under which terms the data comes and what to know', () => {
    renderSection(listOf());
    fireEvent.click(cardOf('wiktionary').getByRole('button', { name: 'how_to_install' }));

    const dialog = within(screen.getByRole('dialog'));
    manualUpload();
    expect(dialog.getByText(/^install_title /)).toHaveTextContent('English Wiktionary');
    expect(dialog.getByText('kaikki.org-dictionary-English.jsonl.gz')).toBeInTheDocument();
    expect(dialog.getByRole('link', { name: 'link_direct' })).toHaveAttribute(
      'href',
      'https://kaikki.org/dictionary/English/kaikki.org-dictionary-English.jsonl.gz',
    );
    expect(dialog.getByRole('link', { name: 'link_page' })).toHaveAttribute(
      'href',
      'https://kaikki.org/dictionary/English/',
    );
    expect(dialog.getByRole('link', { name: /CC-BY-SA-4\.0/ })).toHaveAttribute(
      'href',
      'https://creativecommons.org/licenses/by-sa/4.0/',
    );
    expect(dialog.getByText(/Wiktionary contributors/)).toBeInTheDocument();
    expect(dialog.getByTestId('share-alike')).toHaveTextContent('terms_share_alike');
    for (const key of ['step_attach', 'step_activate', 'warn_not_mixed', 'warn_content', 'warn_proxy']) {
      expect(dialog.getByText(key)).toBeInTheDocument();
    }
    expect(dialog.getByText(/^warn_edits /)).toHaveTextContent('CC-BY-SA-4.0');
    expect(dialog.getByText(/^warn_disk /)).toHaveTextContent('1.4 GB');
    // a first installation replaces nothing
    expect(dialog.queryByText('warn_update')).not.toBeInTheDocument();
    // nothing to start with before the file is attached
    expect(dialog.getByRole('button', { name: 'start' })).toBeDisabled();
  });

  it('names the second file of WordNet as optional, under a license of its own', () => {
    renderSection(listOf());
    fireEvent.click(cardOf('wordnet').getByRole('button', { name: 'how_to_install' }));

    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByText('english-wordnet-2025.zip')).toBeInTheDocument();
    expect(dialog.getByText('step_optional_pronunciations')).toBeInTheDocument();
    expect(dialog.getByText('cmudict.dict')).toBeInTheDocument();
    expect(dialog.getByRole('link', { name: 'BSD 2-Clause License' })).toBeInTheDocument();
    expect(dialog.queryByTestId('share-alike')).not.toBeInTheDocument();
    expect(dialog.getByRole('checkbox', { name: /download_optional/ })).not.toBeChecked();
    // the notices the sources want on every copy can be read before anything is installed
    fireEvent.click(dialog.getByText('terms_full_text'));
    const notices = dialog.getAllByTestId('license-notice');
    expect(notices).toHaveLength(2);
    expect(notices[0]).toHaveTextContent('Open English Wordnet 2023 Copyright 2023');
    expect(notices[1]).toHaveTextContent('Carnegie Mellon University');

    // the required file is enough to start
    attach('file', 'english-wordnet-2025.zip');
    expect(dialog.getByRole('button', { name: 'start' })).toBeEnabled();
  });

  it('installs from the attached files and follows the conversion and the import', async () => {
    mockInstall([
      { percent: 0, stage: EnDictionaryImportPhasesE.converting_source },
      { percent: 100, stage: EnDictionaryImportPhasesE.converting_source },
      { percent: 40, stage: EnDictionaryImportPhasesE.saving_words },
      { percent: 100, stage: EnDictionaryImportPhasesE.completed, datasetVersion: '2026.09.27' },
    ]);
    (EnApi.getDatasets as jest.Mock).mockResolvedValue(listOf({ wordnet: INSTALLED }));
    renderSection(listOf());
    fireEvent.click(cardOf('wordnet').getByRole('button', { name: 'how_to_install' }));

    const release = attach('file', 'english-wordnet-2025.zip');
    const pronunciations = attach('pronunciations', 'cmudict.dict');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'start' }));

    const done = await screen.findByTestId('install-done');
    expect(EnApi.installDataset).toHaveBeenCalledWith(
      'wordnet',
      { file: release, pronunciations },
      expect.any(Function),
      expect.any(Function),
    );
    // the card behind the dialog knows the dataset is there now
    await waitFor(() => expect(cardOf('wordnet').getByText('status_installed')).toBeInTheDocument());
    expect(cardOf('wordnet').getByText('2026.09.27')).toBeInTheDocument();
    expect(cardOf('wordnet').getByRole('button', { name: 'activate' })).toBeInTheDocument();
    // …and the dialog still reports the installation it was opened for
    expect(done).toHaveTextContent(/^done$/);
    expect(within(screen.getByRole('dialog')).getByText(/^install_title /)).toBeInTheDocument();
  });

  it('requires all six OpenGloss shards and sends identically named files in distinct table slots', async () => {
    mockInstall([{ percent: 100, stage: EnDictionaryImportPhasesE.completed, datasetVersion: '2.4' }]);
    renderSection(listOf());
    fireEvent.click(cardOf('opengloss').getByRole('button', { name: 'how_to_install' }));
    const dialog = within(screen.getByRole('dialog'));
    manualUpload();
    for (const group of ['senses', 'lexicon']) {
      const section = within(dialog.getByTestId(`source-group-${group}`));
      expect(section.getByRole('heading', { name: `group_${group}` })).toBeInTheDocument();
      expect(section.getAllByRole('link', { name: 'link_direct' })).toHaveLength(3);
      expect(section.getAllByRole('button', { name: /choose_file/ })).toHaveLength(3);
    }
    expect(dialog.getAllByRole('link', { name: 'link_direct' })).toHaveLength(6);
    expect(dialog.getByText(/OpenGloss contains model-generated/)).toBeInTheDocument();
    fireEvent.click(dialog.getByText('terms_full_text'));
    expect(dialog.getByTestId('license-notice')).toHaveTextContent('WordNet 3.0 Copyright 2006');
    const files: Record<string, File> = {};
    for (const [index, field] of [
      'file',
      'senses_1',
      'senses_2',
      'lexicon',
      'lexicon_1',
      'lexicon_2',
    ].entries()) {
      expect(dialog.getByRole('button', { name: 'start' })).toBeDisabled();
      files[field] = attach(field, `train-0000${index % 3}.parquet`);
    }
    expect(dialog.getByRole('button', { name: 'start' })).toBeEnabled();
    fireEvent.click(dialog.getByRole('button', { name: 'start' }));
    await screen.findByTestId('install-done');
    expect(EnApi.installDataset).toHaveBeenCalledWith(
      'opengloss',
      files,
      expect.any(Function),
      expect.any(Function),
    );
  });

  it('downloads by default, shows progress, and waits for import completion', async () => {
    let emit: HandleChunkT = () => {};
    let finish: (result: unknown) => void = () => {};
    (EnApi.downloadDataset as jest.Mock).mockImplementation((_name, _body, handleChunk) => {
      emit = handleChunk;
      return new Promise((resolve) => {
        finish = resolve;
      });
    });
    renderSection(listOf());
    fireEvent.click(cardOf('opengloss').getByRole('button', { name: 'how_to_install' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByRole('radio', { name: 'source_download' })).toBeChecked();
    expect(dialog.queryByTestId('source-file')).not.toBeInTheDocument();
    expect(dialog.queryByText('warn_proxy')).not.toBeInTheDocument();
    fireEvent.click(dialog.getByRole('button', { name: 'start' }));
    expect(EnApi.downloadDataset).toHaveBeenCalledWith(
      'opengloss',
      { pronunciations: false },
      expect.any(Function),
      expect.any(Function),
    );
    expect(dialog.getByTestId('install-progress')).toHaveTextContent('downloading');
    expect(dialog.getByRole('radio', { name: 'source_upload' })).toBeDisabled();
    act(() => emit({ percent: 100, stage: EnDictionaryImportPhasesE.downloading_database }));
    expect(dialog.queryByTestId('install-done')).not.toBeInTheDocument();
    act(() => emit({ percent: 0, stage: EnDictionaryImportPhasesE.converting_source }));
    expect(dialog.getByTestId('install-progress')).toHaveTextContent('converting');
    await act(async () => {
      emit({ percent: 100, stage: EnDictionaryImportPhasesE.completed });
      finish({ success: true });
    });
    expect(dialog.getByTestId('install-done')).toBeInTheDocument();
  });

  it('offers manual upload after a failed download and keeps optional downloads explicit', async () => {
    (EnApi.downloadDataset as jest.Mock).mockResolvedValue({ success: true }); // interrupted stream
    mockInstall([{ percent: 100, stage: EnDictionaryImportPhasesE.completed }]);
    renderSection(listOf());
    fireEvent.click(cardOf('wordnet').getByRole('button', { name: 'how_to_install' }));
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.click(dialog.getByRole('checkbox', { name: /download_optional/ }));
    fireEvent.click(dialog.getByRole('button', { name: 'start' }));
    expect(await screen.findByTestId('install-error')).toHaveTextContent('download_fallback');
    expect(EnApi.downloadDataset).toHaveBeenCalledWith(
      'wordnet',
      { pronunciations: true },
      expect.any(Function),
      expect.any(Function),
    );
    manualUpload();
    expect(dialog.queryByTestId('install-error')).not.toBeInTheDocument();
    expect(dialog.getByRole('button', { name: 'start' })).toBeDisabled();
    const file = attach('file', 'release.zip');
    fireEvent.click(dialog.getByRole('button', { name: 'start' }));
    await screen.findByTestId('install-done');
    expect(EnApi.installDataset).toHaveBeenCalledWith(
      'wordnet',
      { file },
      expect.any(Function),
      expect.any(Function),
    );
  });

  // a click outside the dialog closes it, like its cross and Escape; an installation that runs is not left that way
  describe('a click outside the instruction', () => {
    const clickOutside = () => {
      const outside = document.querySelector('.ant-modal-wrap') as HTMLElement;
      fireEvent.mouseDown(outside);
      fireEvent.mouseUp(outside);
      fireEvent.click(outside);
    };

    it('closes the dialog', async () => {
      renderSection(listOf());
      fireEvent.click(cardOf('wiktionary').getByRole('button', { name: 'how_to_install' }));
      expect(screen.getByRole('dialog')).toBeInTheDocument();

      clickOutside();

      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    });

    it('does not close it while the installation runs', async () => {
      let finish: (result: unknown) => void = () => undefined;
      (EnApi.installDataset as jest.Mock).mockImplementation(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      );
      renderSection(listOf());
      fireEvent.click(cardOf('wordnet').getByRole('button', { name: 'how_to_install' }));
      attach('file', 'english-wordnet-2025.zip');
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'start' }));
      await waitFor(() => expect(EnApi.installDataset).toHaveBeenCalled());

      clickOutside();
      expect(screen.getByRole('dialog')).toBeInTheDocument();

      // once it is over the dialog closes like before
      finish({ success: true });
      await waitFor(() =>
        expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'close' })).toBeEnabled(),
      );
      clickOutside();
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    });
  });

  it('says what the server refused, and lets the admin try again', async () => {
    mockInstall([], { error: true, message: 'dataset_source_invalid', statusCode: 400 });
    renderSection(listOf());
    fireEvent.click(cardOf('wiktionary').getByRole('button', { name: 'how_to_install' }));
    attach('file', 'something-else.zip');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'start' }));

    expect(await screen.findByTestId('install-error')).toHaveTextContent('dataset_source_invalid');
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'retry' })).toBeEnabled();

    // a file the server does not take for its size, and an answer it has no code for
    mockInstall([], { error: true, message: 'File too large', statusCode: 413 });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'retry' }));
    await waitFor(() => expect(screen.getByTestId('install-error')).toHaveTextContent('too_large'));

    mockInstall([], { error: true, message: 'Bad Gateway', statusCode: 502 });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'retry' }));
    await waitFor(() => expect(screen.getByTestId('install-error')).toHaveTextContent('unknown_error'));
  });

  it('takes a stream that ends before the last chunk for an installation that broke', async () => {
    mockInstall([{ percent: 30, stage: EnDictionaryImportPhasesE.converting_source }]);
    renderSection(listOf());
    fireEvent.click(cardOf('wiktionary').getByRole('button', { name: 'how_to_install' }));
    attach('file', 'kaikki.org-dictionary-English.jsonl.gz');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'start' }));

    expect(await screen.findByTestId('install-error')).toHaveTextContent('unknown_error');
    expect(screen.queryByTestId('install-done')).not.toBeInTheDocument();
  });

  it('updates an installed dataset from a newer file and reports what was replaced', async () => {
    mockInstall([
      {
        percent: 100,
        stage: EnDictionaryImportPhasesE.completed,
        updated_entries: 120,
        added_entries: 7,
        kept_user_modified: 3,
      },
    ]);
    (EnApi.getDatasets as jest.Mock).mockResolvedValue(listOf({ wiktionary: INSTALLED }));
    renderSection(listOf({ wiktionary: INSTALLED }));
    fireEvent.click(cardOf('wiktionary').getByRole('button', { name: 'update' }));

    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByText(/^update_title /)).toBeInTheDocument();
    expect(dialog.getByText('warn_update')).toBeInTheDocument();
    attach('file', 'kaikki.org-dictionary-English.jsonl.gz');
    fireEvent.click(dialog.getByRole('button', { name: 'start_update' }));

    const done = await screen.findByTestId('install-done');
    expect(done).toHaveTextContent('done_update');
    expect(done).toHaveTextContent('"updated":120');
    expect(done).toHaveTextContent('"kept":3');
  });

  it.each([true, false])('changes visibility from %s and reloads the cards', async (is_public) => {
    const dataset = { ...INSTALLED, is_public };
    (EnApi.setDatasetVisibility as jest.Mock).mockResolvedValue({ name: 'wiktionary', is_public: !is_public });
    (EnApi.getDatasets as jest.Mock).mockResolvedValue(
      listOf({ wiktionary: { ...dataset, is_public: !is_public } }),
    );
    renderSection(listOf({ wiktionary: dataset }));
    expect(cardOf('default').getByTestId('dataset-visibility-default')).toBeDisabled();
    expect(cardOf('wiktionary').getByRole('button', { name: 'edit_words' })).toBeEnabled();
    expect(cardOf('wiktionary').getByRole('button', { name: 'export' })).toBeEnabled();
    if (!is_public)
      expect(cardOf('wiktionary').queryByRole('button', { name: 'activate' })).not.toBeInTheDocument();
    const action = is_public ? 'visibility_close' : 'visibility_open';
    fireEvent.click(cardOf('wiktionary').getByRole('button', { name: action }));
    fireEvent.click((await screen.findAllByRole('button', { name: action })).at(-1) as HTMLElement);
    await waitFor(() => expect(EnApi.setDatasetVisibility).toHaveBeenCalledWith('wiktionary', !is_public));
    await waitFor(() =>
      expect(cardOf('wiktionary').getByText(is_public ? 'status_closed' : 'status_public')).toBeInTheDocument(),
    );
  });

  it('activates an installed dataset and deletes one that is not active', async () => {
    (EnApi.activateDataset as jest.Mock).mockResolvedValue({ name: 'wiktionary' });
    (EnApi.deleteDataset as jest.Mock).mockResolvedValue({ success: true });
    (EnApi.getDatasets as jest.Mock).mockResolvedValue(listOf({ wiktionary: INSTALLED }));
    renderSection(listOf({ wiktionary: INSTALLED }));

    // neither the active dataset nor the one of the project can be deleted
    expect(cardOf('default').queryByRole('button', { name: 'delete' })).not.toBeInTheDocument();
    expect(cardOf('default').queryByRole('button', { name: 'activate' })).not.toBeInTheDocument();

    fireEvent.click(cardOf('wiktionary').getByRole('button', { name: 'activate' }));
    // the button of the card, then the one of the confirmation
    fireEvent.click((await screen.findAllByRole('button', { name: 'activate' })).at(-1) as HTMLElement);
    await waitFor(() => expect(EnApi.activateDataset).toHaveBeenCalledWith('wiktionary'));

    fireEvent.click(cardOf('wiktionary').getByRole('button', { name: 'delete' }));
    const confirm = (await screen.findAllByRole('button', { name: 'delete' })).at(-1) as HTMLElement;
    fireEvent.click(confirm);
    await waitFor(() => expect(EnApi.deleteDataset).toHaveBeenCalledWith('wiktionary'));
    expect(EnApi.getDatasets).toHaveBeenCalled();
  });

  it.each(['completed', 'failed'] as const)(
    'waits for the server after every fork table is copied, then shows %s',
    async (state) => {
      const copying: ForkProgressT = {
        name: 'copy_progress',
        parent: 'default',
        state: 'copying',
        completed_tables: 0,
        total_tables: 20,
      };
      const finalizing = { ...copying, completed_tables: copying.total_tables };
      let finish!: (progress: ForkProgressT) => void;
      const terminal = new Promise<ForkProgressT>((resolve) => {
        finish = resolve;
      });
      (EnApi.forkDataset as jest.Mock).mockResolvedValue(copying);
      (EnApi.forkStatus as jest.Mock).mockResolvedValueOnce(finalizing).mockReturnValue(terminal);
      renderSection(listOf());
      fireEvent.click(cardOf('default').getByRole('button', { name: 'fork_button' }));
      fireEvent.change(screen.getByTestId('own-dataset-name'), { target: { value: copying.name } });
      expect(screen.getByTestId('own-dataset-version')).toHaveValue('');
      fireEvent.change(screen.getByTestId('own-dataset-version'), { target: { value: 'fork-1' } });
      fireEvent.click(screen.getByRole('button', { name: 'own_create' }));
      await screen.findByText('fork_progress');
      expect(EnApi.forkDataset).toHaveBeenCalledWith('default', expect.objectContaining({ version: 'fork-1' }));
      await screen.findByText('fork_finalizing', {}, { timeout: 2500 });
      expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '99');
      expect(screen.getByRole('progressbar')).toHaveClass('ant-progress-status-active');
      expect(screen.queryByText('fork_done')).not.toBeInTheDocument();
      expect(EnApi.getDatasets).not.toHaveBeenCalled();
      await act(async () => {
        finish({ ...finalizing, state, ...(state === 'failed' && { failure: 'internal_server_error' }) });
      });
      await waitFor(
        () =>
          expect(screen.getByRole('progressbar')).toHaveClass(
            state === 'completed' ? 'ant-progress-status-success' : 'ant-progress-status-exception',
          ),
        { timeout: 2500 },
      );
      if (state === 'completed') {
        expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
        expect(screen.getAllByText('fork_done').length).toBeGreaterThan(0);
        expect(EnApi.getDatasets).toHaveBeenCalled();
      } else {
        expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '99');
        expect(screen.getByText('internal_server_error')).toBeInTheDocument();
        expect(screen.queryByText('fork_done')).not.toBeInTheDocument();
        expect(EnApi.getDatasets).not.toHaveBeenCalled();
      }
    },
  );

  // issue #530: what the source of an installed dataset has now
  describe('a newer file of the source', () => {
    const checked_at = '2026-11-01T12:00:00.000Z';
    const installed = listOf({
      wiktionary: { ...INSTALLED, version: '2026.09.25' },
      wordnet: { ...INSTALLED, version: '2025' },
    });

    it('is told on the card of the dataset, with the page it is downloaded from', async () => {
      (EnApi.getDatasetUpdates as jest.Mock).mockResolvedValue({
        enabled: true,
        datasets: [
          {
            name: 'wiktionary',
            installed: '2026.09.25',
            latest: '2026.10.30',
            url: 'https://kaikki.org/dictionary/English/',
            comparable: true,
            update_available: true,
            checked_at,
          },
          {
            name: 'wordnet',
            installed: '2025',
            latest: '2025',
            url: null,
            comparable: true,
            update_available: false,
            checked_at,
          },
        ],
      });
      renderSection(installed);

      const notice = within(await screen.findByTestId('dataset-update-wiktionary'));
      expect(
        notice.getByText('update_available {"latest":"2026.10.30","installed":"2026.09.25"}'),
      ).toBeInTheDocument();
      expect(notice.getByText(/update_hint/)).toBeInTheDocument();
      expect(notice.getByRole('link', { name: 'update_open' })).toHaveAttribute(
        'href',
        'https://kaikki.org/dictionary/English/',
      );
      expect(screen.getByTestId('dataset-source-version-wiktionary')).toHaveTextContent('2026.10.30');

      // the edition that is installed is the latest: what the source has is shown, nothing is told
      expect(screen.getByTestId('dataset-source-version-wordnet')).toHaveTextContent('2025');
      expect(screen.queryByTestId('dataset-update-wordnet')).not.toBeInTheDocument();
      // the datasets nothing is asked about say nothing of a source
      for (const name of ['default', 'wordnet_princeton']) {
        expect(screen.queryByTestId(`dataset-source-version-${name}`)).not.toBeInTheDocument();
      }
    });

    it('says when the source could not be asked, and stays silent when the check is off or fails', async () => {
      (EnApi.getDatasetUpdates as jest.Mock).mockResolvedValue({
        enabled: true,
        datasets: [
          {
            name: 'wiktionary',
            installed: '2026.09.25',
            latest: null,
            url: null,
            comparable: true,
            update_available: false,
            checked_at,
          },
        ],
      });
      const { unmount } = renderSection(installed);
      expect(await screen.findByTestId('dataset-source-version-wiktionary')).toHaveTextContent(
        'source_unknown',
      );
      expect(screen.queryByTestId('dataset-update-wiktionary')).not.toBeInTheDocument();
      unmount();

      for (const answer of [
        { enabled: false, datasets: [] },
        { error: true, message: 'unknown_error' },
      ]) {
        (EnApi.getDatasetUpdates as jest.Mock).mockResolvedValue(answer);
        const view = renderSection(installed);
        await waitFor(() => expect(EnApi.getDatasetUpdates).toHaveBeenCalled());
        expect(screen.queryByTestId('dataset-source-version-wiktionary')).not.toBeInTheDocument();
        expect(screen.queryByText(/unknown_error/)).not.toBeInTheDocument();
        view.unmount();
      }
    });

    it('says of a dataset recorded by the day of its installation that its edition is not known', async () => {
      (EnApi.getDatasetUpdates as jest.Mock).mockResolvedValue({
        enabled: true,
        datasets: [
          {
            name: 'wordnet',
            installed: '2026.09.27',
            latest: '2025',
            url: null,
            comparable: false,
            update_available: false,
            checked_at,
          },
        ],
      });
      renderSection(listOf({ wordnet: INSTALLED }));

      expect(await screen.findByTestId('dataset-version-unknown-wordnet')).toHaveTextContent('version_unknown');
      expect(screen.queryByTestId('dataset-update-wordnet')).not.toBeInTheDocument();
    });

    it('is not told of a dataset the instance does not hold', async () => {
      (EnApi.getDatasetUpdates as jest.Mock).mockResolvedValue({
        enabled: true,
        datasets: [
          {
            name: 'wiktionary',
            installed: null,
            latest: '2026.10.30',
            url: null,
            comparable: true,
            update_available: true,
            checked_at,
          },
        ],
      });
      renderSection(listOf());
      await waitFor(() => expect(EnApi.getDatasetUpdates).toHaveBeenCalled());
      expect(screen.queryByTestId('dataset-update-wiktionary')).not.toBeInTheDocument();
    });
  });

  it('shows the catalog on SQLite, says why nothing can be installed and offers no upload', () => {
    renderSection(listOf({}, false));

    expect(screen.getByTestId('datasets-unsupported')).toHaveTextContent('not_supported');
    expect(screen.getAllByTestId(/^dataset-[a-z_]+$/)).toHaveLength(DATASET_CATALOG.length);
    expect(screen.queryByRole('button', { name: 'activate' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'delete' })).not.toBeInTheDocument();

    // the instruction can be read; the files cannot be attached
    fireEvent.click(cardOf('wiktionary').getByRole('button', { name: 'how_to_install' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByTestId('install-unsupported')).toBeInTheDocument();
    expect(dialog.getByRole('button', { name: 'start' })).toBeDisabled();
    manualUpload();
    expect(dialog.getByRole('link', { name: 'link_direct' })).toBeInTheDocument();
    expect(dialog.getByRole('button', { name: /choose_file/ })).toBeDisabled();
    expect(dialog.getByRole('button', { name: 'start' })).toBeDisabled();
  });

  it('loads the list by itself when the page could not', async () => {
    (EnApi.getDatasets as jest.Mock).mockResolvedValue(listOf({ wordnet: INSTALLED }));
    render(
      <App>
        <DatasetsSection />
      </App>,
    );

    await waitFor(() => expect(cardOf('wordnet').getByText('status_installed')).toBeInTheDocument());
  });

  // issue #540: the datasets of the instance's own, under the cards of the catalog
  describe('the datasets of the instance’s own', () => {
    const MINE: DatasetT = {
      name: 'my_words',
      title: 'My words',
      own: true,
      installed: true,
      is_public: true,
      source: 'my_words',
      language: 'en',
      version: null,
      license: 'CC-BY-4.0',
      license_url: 'https://creativecommons.org/licenses/by/4.0/',
      attribution: 'The words of the owner',
      attribution_url: null,
      description: null,
      notice: null,
      origins: [],
      license_text: null,
      active: false,
      is_default: false,
      created_at: '2026-09-30T10:00:00.000Z',
      imported_at: null,
    };
    const withOwn = (...own: DatasetT[]): DatasetsListT => {
      const list = listOf();
      return { ...list, datasets: [...list.datasets, ...own] };
    };
    const type = (testId: string, value: string) => {
      const field = screen.getByTestId(testId);
      fireEvent.change(field, { target: { value } });
    };
    const pickLicense = async (label: string) => {
      const select = screen.getByTestId('own-dataset-license');
      fireEvent.mouseDown(select.querySelector('.ant-select-selector') ?? select);
      fireEvent.click(await screen.findByTitle(label));
    };

    it('lists them under the catalog with the terms their owner stated', () => {
      renderSection(
        withOwn(MINE, {
          ...MINE,
          name: 'house',
          title: 'House rules',
          source: 'house',
          license: 'House License 1.0',
          license_url: 'https://example.org/license',
          license_text: 'Read it aloud.',
        }),
      );

      const mine = cardOf('my_words');
      expect(mine.getByText('status_own')).toBeInTheDocument();
      expect(mine.getByRole('link', { name: /CC-BY-4\.0/ })).toHaveAttribute(
        'href',
        'https://creativecommons.org/licenses/by/4.0/',
      );
      expect(mine.getByRole('button', { name: 'activate' })).toBeInTheDocument();
      expect(mine.getByRole('button', { name: 'delete' })).toBeInTheDocument();
      const house = cardOf('house');
      expect(house.getByRole('link', { name: 'House License 1.0' })).toHaveAttribute(
        'href',
        'https://example.org/license',
      );
      expect(house.getByText('own_license_tag')).toBeInTheDocument();
      expect(house.getByText('own_license_text')).toBeInTheDocument();
    });

    it('creates an empty dataset under a license of the list', async () => {
      (EnApi.createDataset as jest.Mock).mockResolvedValue(MINE);
      renderSection(withOwn());
      expect(screen.getByText('own_empty')).toBeInTheDocument();

      fireEvent.click(screen.getByTestId('own-dataset-create'));
      type('own-dataset-name', 'my_words');
      type('own-dataset-title', 'My words');
      type('own-dataset-version', ' 1.0.0 ');
      type('own-dataset-attribution', 'The words of the owner');
      fireEvent.click(screen.getByRole('button', { name: 'own_create' }));

      await waitFor(() =>
        expect(EnApi.createDataset).toHaveBeenCalledWith({
          name: 'my_words',
          title: 'My words',
          version: '1.0.0',
          license: { spdx: 'CC-BY-4.0' },
          attribution: 'The words of the owner',
          attribution_url: null,
          description: null,
          notice: null,
          origins: [],
        }),
      );
      await waitFor(() => expect(EnApi.getDatasets).toHaveBeenCalled());
    });

    it('keeps entered terms while switching between an inline draft and a pinned revision', async () => {
      jest
        .mocked(SchemasApi.list)
        .mockResolvedValue([{ id: 4, name: 'Tal grammar', revision: 2, datasets: [] }]);
      jest.mocked(SchemasApi.read).mockResolvedValue({
        schema_id: 4,
        revision: 2,
        definition: {
          name: 'Tal grammar',
          entities: [
            {
              id: 'lexeme',
              label: 'Word',
              fields: [
                { id: 'lemma', label: 'Lemma', type: 'text', required: true, searchable: true, many: false },
              ],
            },
          ],
        },
      });
      jest.mocked(EnApi.createDataset).mockResolvedValue(MINE);
      renderSection(withOwn());
      fireEvent.click(screen.getByTestId('own-dataset-create'));
      type('own-dataset-name', 'tal_words');
      type('own-dataset-title', 'Tal words');
      type('own-dataset-attribution', 'Tal author');
      const choose = async (label: string) => {
        fireEvent.mouseDown(screen.getByRole('combobox', { name: 'schema_label' }));
        fireEvent.click(await screen.findByTitle(label));
      };
      await choose('create');
      fireEvent.change(screen.getByLabelText('name', { selector: 'input' }), { target: { value: 'My draft' } });
      await choose('Tal grammar');
      await waitFor(() => expect(SchemasApi.read).toHaveBeenCalledWith(4, 2));
      await choose('create');
      expect(screen.getByLabelText('name', { selector: 'input' })).toHaveValue('My draft');
      await choose('Tal grammar');
      fireEvent.click(screen.getByRole('button', { name: 'own_create' }));
      await waitFor(() =>
        expect(EnApi.createDataset).toHaveBeenCalledWith(
          expect.objectContaining({
            name: 'tal_words',
            title: 'Tal words',
            attribution: 'Tal author',
            schema: { id: 4, revision: 2 },
          }),
        ),
      );
    });

    it.each([' 2.0.0 ', ''])(
      'edits or clears an own version without a license warning (%p)',
      async (version) => {
        (EnApi.updateDataset as jest.Mock).mockResolvedValue(MINE);
        renderSection(withOwn({ ...MINE, version: '1.0.0' }));
        fireEvent.click(screen.getByTestId('dataset-edit-my_words'));
        expect(screen.getByTestId('own-dataset-version')).toHaveValue('1.0.0');
        type('own-dataset-version', version);
        expect(screen.queryByTestId('own-dataset-license-warning')).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'own_save' }));
        await waitFor(() =>
          expect(EnApi.updateDataset).toHaveBeenCalledWith(
            'my_words',
            expect.objectContaining({ version: version.trim() || null }),
          ),
        );
      },
    );

    it.each([false, true])('adds a source for the whole dataset (editing: %s)', async (editing) => {
      (EnApi.createDataset as jest.Mock).mockResolvedValue(MINE);
      (EnApi.updateDataset as jest.Mock).mockResolvedValue(MINE);
      renderSection(editing ? withOwn(MINE) : withOwn());
      fireEvent.click(screen.getByTestId(editing ? 'dataset-edit-my_words' : 'own-dataset-create'));
      const dataset = within(screen.getByRole('dialog'));
      if (!editing) {
        type('own-dataset-name', 'my_words');
        type('own-dataset-title', 'My words');
        type('own-dataset-attribution', 'The owner');
      }
      fireEvent.click(dataset.getByRole('button', { name: 'add_source' }));
      const sourceElement = screen.getByRole('dialog', { name: 'add_source' });
      const source = within(sourceElement);
      // Label queries avoid repeatedly computing roles/styles for the nested forms in jsdom.
      expect(source.queryByLabelText('record_link')).not.toBeInTheDocument();
      expect(source.queryByLabelText('scope')).not.toBeInTheDocument();
      fireEvent.change(source.getByLabelText('source_name'), { target: { value: 'Glossary' } });
      fireEvent.change(source.getByLabelText('version'), { target: { value: '2026' } });
      fireEvent.change(source.getByLabelText('source_link'), {
        target: { value: 'https://example.org/glossary' },
      });
      fireEvent.change(source.getByLabelText('attribution'), {
        target: { value: 'Contributors' },
      });
      fireEvent.click(source.getByRole('button', { name: 'save' }));
      await waitFor(() => expect(sourceElement).not.toBeInTheDocument());
      fireEvent.click(dataset.getByRole('button', { name: editing ? 'own_save' : 'own_create' }));
      const api = (editing ? EnApi.updateDataset : EnApi.createDataset) as jest.Mock;
      await waitFor(() => expect(api).toHaveBeenCalled());
      const saved = api.mock.calls[0][editing ? 1 : 0].origins;
      expect(saved).toHaveLength(1);
      expect(saved[0]).toMatchObject({
        name: 'Glossary',
        version: '2026',
        url: 'https://example.org/glossary',
        scope: 'dataset',
      });
      expect(saved[0]).not.toHaveProperty('record_url');
    });

    it('creates a dataset under a license of the owner’s own, and refuses a name of the catalog', async () => {
      (EnApi.createDataset as jest.Mock).mockResolvedValue(MINE);
      renderSection(withOwn());

      fireEvent.click(screen.getByTestId('own-dataset-create'));
      type('own-dataset-name', 'wiktionary');
      type('own-dataset-title', 'House rules');
      type('own-dataset-attribution', 'The house');
      await pickLicense('own_license_own');
      await screen.findByTestId('own-dataset-license-name');
      type('own-dataset-license-name', 'House License 1.0');
      type('own-dataset-license-url', 'https://example.org/license');
      type('own-dataset-license-text', 'Read it aloud.');
      fireEvent.click(screen.getByRole('button', { name: 'own_create' }));

      expect(await screen.findByText('own_name_reserved')).toBeInTheDocument();
      expect(EnApi.createDataset).not.toHaveBeenCalled();

      type('own-dataset-name', 'house');
      fireEvent.click(screen.getByRole('button', { name: 'own_create' }));
      await waitFor(() =>
        expect(EnApi.createDataset).toHaveBeenCalledWith(
          expect.objectContaining({
            name: 'house',
            license: { name: 'House License 1.0', url: 'https://example.org/license', text: 'Read it aloud.' },
          }),
        ),
      );
    });

    it('corrects the title freely, and changes the license only once the warning is confirmed', async () => {
      (EnApi.updateDataset as jest.Mock).mockResolvedValue(MINE);
      renderSection(withOwn(MINE));

      fireEvent.click(screen.getByTestId('dataset-edit-my_words'));
      type('own-dataset-title', 'My own words');
      expect(screen.queryByTestId('own-dataset-license-warning')).not.toBeInTheDocument();

      await pickLicense('Creative Commons Zero v1.0 Universal (CC0-1.0)');
      expect(await screen.findByTestId('own-dataset-license-warning')).toHaveTextContent(
        'own_license_change_given',
      );
      const save = screen.getByRole('button', { name: 'own_save' });
      expect(save).toBeDisabled();

      fireEvent.click(screen.getByTestId('own-dataset-license-confirm'));
      expect(save).toBeEnabled();
      fireEvent.click(save);
      await waitFor(() =>
        expect(EnApi.updateDataset).toHaveBeenCalledWith('my_words', {
          title: 'My own words',
          version: null,
          attribution: 'The words of the owner',
          attribution_url: null,
          description: null,
          notice: null,
          origins: [],
          license: { spdx: 'CC0-1.0' },
        }),
      );
    });

    it('creates nothing on SQLite', () => {
      renderSection({ ...withOwn(), supported: false });
      expect(screen.getByTestId('own-dataset-create')).toBeDisabled();
    });
  });
});
