import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DataSource } from 'typeorm';
import { ImportTriggerE } from '../types';
import { EnImportDictionaryService } from '../src/modules/EnModule/modules/EnImportDictionary/enImportDictionary.service';
import { DATASET_FILE_NAMES } from '../src/modules/EnModule/modules/EnImportDictionary/constants';
import { ValidationPipe } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/modules/AppModule/app.module';
import { AllExceptionsFilter } from '../src/core/filters/all-exceptions.filter';
import { DatasetsService } from '../src/modules/DatasetsModule/datasets.service';
import { checkIsPostgres } from '../configuration';

it('starts with an empty registry, requires a selector and can return to zero dictionaries', async () => {
  process.env.DICTIONARY_AUTO_IMPORT = 'false';
  const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = module.createNestApplication();
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.useGlobalFilters(new AllExceptionsFilter(app.get(HttpAdapterHost).httpAdapter));
  await app.listen(0, '127.0.0.1');
  try {
    const api = request(app.getHttpServer());
    const registry = app.get(DatasetsService);
    await api.get('/api/ready').expect(200);
    expect(await registry.installed()).toHaveLength(0);
    expect((await registry.list()).datasets.every((d) => !d.installed)).toBe(true);
    expect((await api.get('/api/v1/datasets').expect(200)).body.data).toEqual([]);
    await api.get('/api/v1/meta?dataset=default').expect(404);
    await registry.install('default');
    for (const url of [
      'words',
      'words/test',
      'words/id/1',
      'words/test/forms',
      'random',
      'meta',
      'search?search=test',
      'search/semantic?query=test',
    ])
      await api.get('/api/v1/' + url).expect(400);
    await api
      .post('/api/v1/words/batch')
      .send({ words: ['test'] })
      .expect(400);
    await api.get('/api/v1/meta?dataset=default&dataset=default').expect(400);
    await api.get('/api/v1/meta?dataset=default').expect(200);
    if (checkIsPostgres()) {
      await registry.setVisibility('default', false);
      await api.get('/api/v1/meta?dataset=default').expect(404);
      await registry.remove('default');
      await registry.onModuleInit();
      expect(await registry.installed()).toHaveLength(0);
    }
  } finally {
    await app.close();
  }
});

it('rolls back first installation on source mismatch or late failure and permits an automatic retry', async () => {
  process.env.DICTIONARY_AUTO_IMPORT = 'false';
  const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = module.createNestApplication();
  const dir = await mkdtemp(join(tmpdir(), 'first-import-'));
  try {
    await app.init();
    const registry = app.get(DatasetsService);
    const db = app.get(DataSource);
    const importer = app.get(EnImportDictionaryService);
    const file = join(dir, DATASET_FILE_NAMES.words);
    await writeFile(
      file,
      JSON.stringify({
        word: 'lantern',
        part_of_speech: 'noun',
        forms: [],
        description: 'light',
        is_obsolete: false,
      }) + '\n',
    );
    const run = (source = 'vocab-bloom-hub') =>
      importer.importFrom(
        {
          readManifest: async () => ({
            source,
            version: '1.0',
            files: { [DATASET_FILE_NAMES.words]: { lines: 1 } },
          }),
          acquireFile: async (name) => ({
            path: name === DATASET_FILE_NAMES.words ? file : '',
            temporary: false,
          }),
          dispose: async () => {},
        },
        'first install',
        { start() {}, write() {}, end() {} },
        ImportTriggerE.auto,
        { dataset: 'default' },
      );
    const expectEmpty = async () => {
      expect(await registry.installed()).toEqual([]);
      expect(await registry.publiclyReadable()).toEqual([]);
      if (checkIsPostgres()) {
        expect(
          await db.query(
            "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename LIKE 'vbh_ds_%'",
          ),
        ).toEqual([]);
        expect(await db.query('SELECT * FROM public.dataset_schema_bindings')).toEqual([]);
      }
    };
    await expect(run('wordnet')).rejects.toThrow('dataset_source_mismatch');
    await expectEmpty();
    const record = jest.spyOn(registry, 'recordImport').mockRejectedValueOnce(new Error('version failed'));
    await expect(run()).rejects.toThrow('version failed');
    record.mockRestore();
    await expectEmpty();
    await run();
    expect(await registry.selectPublic(['default'])).toMatchObject([{ name: 'default', version: '1.0' }]);
    await expect(run('wordnet')).rejects.toThrow('dataset_source_mismatch');
    expect((await registry.find('default')).version).toBe('1.0');
  } finally {
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
});
