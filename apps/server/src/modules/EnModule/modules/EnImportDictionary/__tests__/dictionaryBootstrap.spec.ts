import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { ImportTriggerE } from '../../../../../../types';
import { DictionaryBootstrapService, isAutoImportEnabled } from '../dictionaryBootstrap.service';
import { ImportStatusService } from '../importStatus.service';
import * as sources from '../sources';

jest.mock('../sources', () => ({
  ...(jest.requireActual('../sources') as object),
  listImportDir: jest.fn(),
  openImportDirSource: jest.fn(),
}));

const listImportDir = sources.listImportDir as jest.MockedFunction<typeof sources.listImportDir>;
const openImportDirSource = sources.openImportDirSource as jest.MockedFunction<
  typeof sources.openImportDirSource
>;

describe('DICTIONARY_AUTO_IMPORT (issue #268)', () => {
  it('is off unless the variable says otherwise', () => {
    expect(isAutoImportEnabled({})).toBe(false);
    expect(isAutoImportEnabled({ DICTIONARY_AUTO_IMPORT: 'false' })).toBe(false);
    for (const on of ['1', 'true', 'yes', 'on', ' TRUE ']) {
      expect(isAutoImportEnabled({ DICTIONARY_AUTO_IMPORT: on })).toBe(true);
    }
  });
});

describe('DictionaryBootstrapService (issue #268)', () => {
  const importFrom = jest.fn<(...args: unknown[]) => Promise<void>>();
  const installed = jest.fn<() => Promise<{ name: string; version?: string }[]>>();
  let status: ImportStatusService;
  let service: DictionaryBootstrapService;

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    importFrom.mockReset();
    installed.mockReset();
    listImportDir.mockReset();
    openImportDirSource.mockReset();
    listImportDir.mockResolvedValue([]);
    status = new ImportStatusService();
    service = new DictionaryBootstrapService({ importFrom } as never, status, { installed } as never);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('imports from HuggingFace when no dataset version is recorded', async () => {
    installed.mockResolvedValue([]);
    importFrom.mockResolvedValue(undefined);
    await expect(service.run()).resolves.toBe('completed');
    expect(importFrom).toHaveBeenCalledTimes(1);
    const [source, label, , trigger] = importFrom.mock.calls[0];
    expect(source).toBeInstanceOf(sources.HuggingFaceDatasetSource);
    expect(label).toBe('HuggingFace');
    expect(trigger).toBe(ImportTriggerE.auto);
  });

  it('does nothing when a dataset version is already installed', async () => {
    installed.mockResolvedValue([{ name: 'default', version: '1.0.0' }]);
    await expect(service.run()).resolves.toBe('skipped');
    expect(importFrom).not.toHaveBeenCalled();
  });

  it('targets only the project dictionary even when another dictionary exists', async () => {
    installed.mockResolvedValue([{ name: 'wiktionary' }]);
    await expect(service.run()).resolves.toBe('completed');
    expect(importFrom.mock.calls[0][4]).toEqual({ dataset: 'default' });
  });

  it('does nothing while another import holds the slot', async () => {
    installed.mockResolvedValue([]);
    status.begin(ImportTriggerE.manual, 'upload');
    await expect(service.run()).resolves.toBe('skipped');
    expect(importFrom).not.toHaveBeenCalled();
  });

  it('prefers the newest dataset in DICTIONARY_IMPORT_DIR over HuggingFace', async () => {
    installed.mockResolvedValue([]);
    listImportDir.mockResolvedValue([
      { path: 'old.zip', kind: 'zip', size: 1, modified_at: '2026-01-01T00:00:00.000Z' },
      { path: 'new', kind: 'directory', size: 0, modified_at: '2026-06-01T00:00:00.000Z' },
    ]);
    const local = {
      readManifest: async () => null,
      acquireFile: async () => ({ path: '', temporary: false }),
      dispose: async () => {},
    };
    openImportDirSource.mockResolvedValue(local);
    importFrom.mockResolvedValue(undefined);
    await expect(service.run()).resolves.toBe('completed');
    expect(openImportDirSource).toHaveBeenCalledWith('new', expect.anything());
    expect(importFrom.mock.calls[0][0]).toBe(local);
    expect(importFrom.mock.calls[0][1]).toBe('file "new"');
  });

  it('reports a failed import and leaves the next start to retry', async () => {
    installed.mockResolvedValue([]);
    importFrom.mockRejectedValue(new Error('HTTP 502'));
    await expect(service.run()).resolves.toBe('failed');
    expect(Logger.prototype.error).toHaveBeenCalledWith(expect.stringContaining('HTTP 502'));
  });

  it('does not start an import when the application is stopping', async () => {
    installed.mockResolvedValue([]);
    service.onModuleDestroy();
    await expect(service.run()).resolves.toBe('skipped');
    expect(importFrom).not.toHaveBeenCalled();
  });
});
