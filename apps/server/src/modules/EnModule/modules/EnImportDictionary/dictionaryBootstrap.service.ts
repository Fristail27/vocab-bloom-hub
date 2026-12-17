import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ImportTriggerE } from '../../../../../types';
import { DEFAULT_DATASET_NAME } from '../../../../../core/constants/datasets';
import { DatasetsService } from '../../../DatasetsModule/datasets.service';
import { EnImportDictionaryService } from './enImportDictionary.service';
import { ImportStatusService } from './importStatus.service';
import { LogImportProgressSink } from './progress';
import { HuggingFaceDatasetSource, listImportDir, openImportDirSource } from './sources';

/** DICTIONARY_AUTO_IMPORT: load the published dictionary on first start (issue #268) */
export const isAutoImportEnabled = (env: NodeJS.ProcessEnv = process.env): boolean =>
  ['1', 'true', 'yes', 'on'].includes((env.DICTIONARY_AUTO_IMPORT ?? '').trim().toLowerCase());

/**
 * Fills an empty instance with the dictionary on first start, so that
 * `docker compose up` yields a usable service without a visit to the admin
 * UI (issue #268). Runs after the modules are up, in the background: the
 * HTTP listener opens meanwhile and the readiness probe reports
 * `importing` until the import is done.
 *
 * Only the project dictionary is bootstrapped. An interrupted import is retried
 * until its registry row records a completed import or a version.
 *
 * The source is a dataset in DICTIONARY_IMPORT_DIR when there is one (the
 * newest, for installations without internet access), otherwise the
 * published dataset on HuggingFace.
 */
@Injectable()
export class DictionaryBootstrapService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(DictionaryBootstrapService.name);
  private stopped = false;

  constructor(
    private readonly importService: EnImportDictionaryService,
    private readonly importStatus: ImportStatusService,
    private readonly datasets: DatasetsService,
  ) {}

  onApplicationBootstrap(): void {
    if (!isAutoImportEnabled()) return;
    // not awaited: the application start must not wait for a ten-minute import
    setImmediate(() => {
      this.run().catch((error) => {
        this.logger.error(
          `Automatic dictionary import crashed: ${error instanceof Error ? error.message : String(error)}`,
        );
      });
    });
  }

  onModuleDestroy(): void {
    this.stopped = true;
  }

  /** Decides whether an import is due and runs it; exposed for the tests */
  async run(): Promise<'skipped' | 'completed' | 'failed'> {
    const installed = (await this.datasets.installed()).find((d) => d.name === DEFAULT_DATASET_NAME);
    if (installed?.imported_at || installed?.version) return 'skipped';
    if (this.importStatus.running) {
      this.logger.log('Automatic dictionary import: an import is already running, nothing to do');
      return 'skipped';
    }
    if (this.stopped) return 'skipped';

    const { source, label } = await this.chooseSource();
    const progress = new LogImportProgressSink(
      this.logger,
      `Automatic dictionary import from ${label}`,
      (chunk) => this.importStatus.progress(chunk),
    );
    try {
      await this.importService.importFrom(source, label, progress, ImportTriggerE.auto, {
        dataset: DEFAULT_DATASET_NAME,
      });
      return 'completed';
    } catch (error) {
      this.logger.error(
        `Automatic dictionary import from ${label} failed: ${error instanceof Error ? error.message : String(error)}. ` +
          'It runs again on the next start; the admin UI can import from a file meanwhile.',
      );
      return 'failed';
    }
  }

  private async chooseSource() {
    const files = await listImportDir();
    if (files.length > 0) {
      // the newest dataset in the import directory wins
      const newest = [...files].sort((a, b) => (b.modified_at ?? '').localeCompare(a.modified_at ?? ''))[0];
      return {
        source: await openImportDirSource(newest.path, this.logger),
        label: `file "${newest.path}"`,
      };
    }
    // DICTIONARY_DATASET_VERSION pins the first-start import to one revision
    // of the dataset repo (a version tag, issue #322); unset means `main`
    const revision = (process.env.DICTIONARY_DATASET_VERSION ?? '').trim() || undefined;
    return {
      source: new HuggingFaceDatasetSource(this.logger, { revision }),
      label: `HuggingFace${revision ? ` @ ${revision}` : ''}`,
    };
  }
}
