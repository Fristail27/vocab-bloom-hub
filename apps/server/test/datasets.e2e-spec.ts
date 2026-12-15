import { DatasetsService } from '../src/modules/DatasetsModule/datasets.service';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';

import { AppModule } from '../src/modules/AppModule/app.module';
import { checkIsPostgres } from '../configuration';
import { createJwt } from '../core/utils/auth';
import { hashLoginString } from '../core/utils/crypto';
import { DatasetsListT } from '../types';

const E2E_USERNAME = 'e2e-admin';
const E2E_PASSWORD = 'e2e-password';

/**
 * The datasets of an instance (issue #527) as the admin API shows them: the
 * catalog the code ships, with what is installed. The suite runs on both
 * drivers: on SQLite there is the default dataset and the structural routes
 * answer 409 `datasets_not_supported`; what a schema does on Postgres is the
 * subject of datasets.pg-spec.ts, an installation of dataset-install.e2e-spec.ts.
 */
describe('Datasets (e2e, issue #527)', () => {
  let app: INestApplication<App>;
  const auth = { Authorization: '' };
  const server = () => app.getHttpServer();
  const supported = checkIsPostgres();

  beforeAll(async () => {
    process.env.ADMIN_USERNAME = E2E_USERNAME;
    process.env.ADMIN_PASSWORD = E2E_PASSWORD;
    const hashByEnv = await hashLoginString(E2E_USERNAME, E2E_PASSWORD);
    const secretHash = await hashLoginString(E2E_USERNAME, hashByEnv);
    auth.Authorization = `Bearer ${createJwt({ role: 'admin' }, secretHash + hashByEnv)}`;

    const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.listen(0, '127.0.0.1');
    await app.get(DatasetsService).install('default');
  });

  afterAll(async () => {
    await app.close();
  });

  it('is an admin route', async () => {
    await request(server()).get('/api/en/datasets').expect(401);
    await request(server()).post('/api/en/datasets/default/activate').expect(404);
    await request(server()).patch('/api/en/datasets/default/visibility').send({ is_public: false }).expect(401);
    await request(server())
      .patch('/api/en/datasets/default/visibility')
      .set(auth)
      .send({ is_public: 'false' })
      .expect(400);
    await request(server()).delete('/api/en/datasets/default').expect(401);
  });

  // issue #530: the sources of the installed datasets are asked for newer files; the
  // project's own dataset has no source to ask, and nothing is asked when the check is off
  it('asks no source about the dataset the instance was born with', async () => {
    const realFetch = global.fetch;
    const fetchMock = jest.fn();
    const flag = process.env.UPDATE_CHECK;
    global.fetch = fetchMock as unknown as typeof fetch;
    try {
      await request(server()).get('/api/en/datasets/updates').expect(401);

      delete process.env.UPDATE_CHECK;
      const asked = await request(server()).get('/api/en/datasets/updates').set(auth).expect(200);
      expect(asked.body).toEqual({ enabled: true, datasets: [] });

      process.env.UPDATE_CHECK = 'false';
      const silent = await request(server()).get('/api/en/datasets/updates').set(auth).expect(200);
      expect(silent.body).toEqual({ enabled: false, datasets: [] });
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      global.fetch = realFetch;
      if (flag === undefined) delete process.env.UPDATE_CHECK;
      else process.env.UPDATE_CHECK = flag;
    }
  });

  it('lists the catalog: the dataset the instance was born with, active, and the ones it could hold', async () => {
    const res = await request(server()).get('/api/en/datasets').set(auth).expect(200);
    const list = res.body as DatasetsListT;

    expect(list.supported).toBe(supported);
    expect(list).not.toHaveProperty('active');
    expect(list.datasets.map((dataset) => [dataset.name, dataset.installed, dataset.license])).toEqual([
      ['default', true, 'CC-BY-4.0'],
      ['wiktionary', false, 'CC-BY-SA-4.0'],
      ['wordnet', false, 'CC-BY-4.0'],
      ['wordnet_princeton', false, 'WordNet'],
      ['opengloss', false, 'CC-BY-4.0'],
    ]);
    expect(list.datasets[0]).toEqual(
      expect.objectContaining({
        name: 'default',
        title: 'Vocab Bloom Hub English dataset',
        source: 'vocab-bloom-hub',
        language: 'en',
        license: 'CC-BY-4.0',
        license_url: 'https://creativecommons.org/licenses/by/4.0/',

        is_default: true,
      }),
    );
  });

  it('is not swallowed by GET /api/en/:id', async () => {
    const res = await request(server()).get('/api/en/datasets').set(auth).expect(200);
    expect(res.body).toHaveProperty('datasets');
  });

  it.each([42, {}, ['1.0.0'], 'v'.repeat(65)])(
    'rejects an invalid own version %p in create, fork and update requests',
    async (version) => {
      const body = {
        name: 'invalid_version',
        title: 'Invalid',
        license: { spdx: 'CC-BY-4.0' },
        attribution: 'Editors',
        version,
      };
      await request(server()).post('/api/en/datasets').set(auth).send(body).expect(400);
      await request(server()).post('/api/en/datasets/default/fork').set(auth).send(body).expect(400);
      await request(server()).patch('/api/en/datasets/default').set(auth).send({ version }).expect(400);
    },
  );

  it("edits nothing about a dataset of the catalog, and takes none of its names for a dataset of the owner's", async () => {
    // A notice is editable on own datasets; catalog terms remain fixed.
    await request(server())
      .patch('/api/en/datasets/default')
      .set(auth)
      .send({ notice: 'Reviewed by hand.' })
      .expect(409);
    const edit = await request(server()).patch('/api/en/datasets/default').set(auth).send({ title: 'Mine' });
    expect(edit.status).toBe(409);
    expect(edit.body.message).toBe(supported ? 'dataset_terms_fixed' : 'datasets_not_supported');
    await request(server()).patch('/api/en/datasets/default').set(auth).send({ version: '1.0.0' }).expect(409);
    const create = await request(server())
      .post('/api/en/datasets')
      .set(auth)
      .send({ name: 'wiktionary', title: 'Mine', license: { spdx: 'CC0-1.0' }, attribution: 'Me' });
    expect(create.status).toBe(409);
    expect(create.body.message).toBe(supported ? 'dataset_name_reserved' : 'datasets_not_supported');

    const meta = await request(server()).get('/api/v1/meta?dataset=default').expect(200);
    expect(meta.body.data.notice).toContain('Generated by language models');
    expect(meta.body.data.title).toBe('Vocab Bloom Hub English dataset');
  });

  // what follows the last chunk of an import's stream (the slot, the journal row) lands a moment later
  const waitFor = async (assertion: () => Promise<void>, attempts = 20): Promise<void> => {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await assertion();
      } catch (error) {
        if (attempt >= attempts) throw error;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    }
  };

  const wordLine = (word: string) =>
    JSON.stringify({
      word,
      part_of_speech: 'noun',
      area_variant: '',
      generated_by_model: '',
      generated: false,
      verb___phrasal_object_pattern: '',
      verb___transitivity: '',
      language_register: '',
      categories: [],
      verb___is_phrasal: false,
      verb___is_irregular: false,
      noun___is_proper: false,
      word_level: '',
      description: `the word ${word}`,
      transcription: '',
      is_obsolete: false,
      version: '1.0.0',
      is_abbreviation: false,
      noun___uncountable: false,
      noun___irregular_plural: false,
      noun___always_plural: false,
      base_phrasal: '',
      phrasal_variants: [],
      forms: [],
      short_translations: [],
      meanings: [],
    }) + '\n';

  it('refuses data that names another source, into an empty dictionary too', async () => {
    const manifest = {
      version: '3.1.0',
      files: { 'vocab-bloom-hub-en-words.jsonl': { lines: 1 } },
      source: 'wordnet',
      license: 'CC-BY-4.0',
      attribution: 'Open English WordNet, https://en-word.net',
    };
    const res = await request(server())
      .post('/api/en/dictionary/import/upload')
      .field('dataset', 'default')
      .set(auth)
      .attach('words', Buffer.from(wordLine('lantern')), 'words.jsonl')
      .attach('manifest', Buffer.from(JSON.stringify(manifest)), 'manifest.json')
      .expect(409);
    expect(res.body.message).toBe('dataset_source_mismatch');

    await waitFor(async () => {
      const status = await request(server()).get('/api/en/dictionary/import/status').set(auth).expect(200);
      expect(status.body.running).toBe(false);
    });
    await request(server()).get('/api/v1/words/lantern?dataset=default').expect(404);
  });

  it("records on the dataset what an import left, the version; the terms stay the catalog's", async () => {
    const manifest = {
      version: '3.1.0',
      files: { 'vocab-bloom-hub-en-words.jsonl': { lines: 1 } },
      source: 'vocab-bloom-hub',
      // an export edited by hand: what it says about the terms is not what the instance says
      license: 'CC0-1.0',
      attribution: 'Somebody else',
      notice: '',
    };
    const res = await request(server())
      .post('/api/en/dictionary/import/upload')
      .field('dataset', 'default')
      .set(auth)
      .attach('words', Buffer.from(wordLine('lantern')), 'words.jsonl')
      .attach('manifest', Buffer.from(JSON.stringify(manifest)), 'manifest.json')
      .expect(201);
    expect(res.text).toContain('"datasetVersion":"3.1.0"');

    // the slot is released right after the last chunk of the stream
    await waitFor(async () => {
      const status = await request(server()).get('/api/en/dictionary/import/status').set(auth).expect(200);
      expect(status.body).toEqual(expect.objectContaining({ running: false, dataset: 'default' }));
    });

    const list = (await request(server()).get('/api/en/datasets').set(auth).expect(200)).body as DatasetsListT;
    expect(list.datasets[0]).toEqual(
      expect.objectContaining({
        name: 'default',
        version: '3.1.0',
        source: 'vocab-bloom-hub',
        license: 'CC-BY-4.0',
        license_url: 'https://creativecommons.org/licenses/by/4.0/',
        attribution: expect.stringContaining('Vocab Bloom Hub English dataset'),
        imported_at: expect.any(String),
      }),
    );

    // the journal names the dataset the import wrote into
    await waitFor(async () => {
      const journal = await request(server()).get('/api/en/audit?action=import').set(auth).expect(200);
      expect(journal.body.items[0].diff).toEqual(
        expect.objectContaining({ dataset: { before: null, after: 'default' } }),
      );
    });
  });

  it('says on every entry and in /meta where the data comes from', async () => {
    const word = await request(server()).get('/api/v1/words/lantern?dataset=default').expect(200);
    expect(word.body.data[0]).toEqual(expect.objectContaining({ word: 'lantern', source: 'vocab-bloom-hub' }));
    const detailed = await request(server())
      .get('/api/v1/search/detailed?search=lantern&dataset=default')
      .expect(200);
    expect(detailed.body.data[0].source).toBe('vocab-bloom-hub');

    const meta = await request(server()).get('/api/v1/meta?dataset=default').expect(200);
    expect(meta.body.data).toEqual(
      expect.objectContaining({
        dataset: 'default',
        source: 'vocab-bloom-hub',
        dataset_version: '3.1.0',
        license: 'CC-BY-4.0',
        attribution_url: 'https://huggingface.co/datasets/Fristail27/vocab-bloom-hub-en',
        notice: expect.stringContaining('Generated by language models'),
      }),
    );

    // the journal names the dataset a change was made in
    const journal = await request(server()).get('/api/en/audit').set(auth).expect(200);
    expect(journal.body.items.every((row: { dataset: string | null }) => row.dataset === 'default')).toBe(true);
  });

  it('validates the dataset an import names', async () => {
    await request(server())
      .post('/api/en/dictionary/import')
      .set(auth)
      .send({ dataset: 'Not A Name' })
      .expect(400);
    await request(server())
      .post('/api/en/dictionary/import/upload')
      .set(auth)
      .field('dataset', 'Not A Name')
      .attach('words', Buffer.from(wordLine('candle')), 'words.jsonl')
      .expect(400);
  });

  if (supported) {
    it('takes no dataset an import names but the ones of the catalog', async () => {
      const res = await request(server())
        .post('/api/en/dictionary/import/upload')
        .set(auth)
        .field('dataset', 'wiktionary_en')
        .attach('words', Buffer.from(wordLine('harbor')), 'words.jsonl')
        .expect(400);
      expect(res.body.message).toBe('dataset_name_invalid');
      const list = (await request(server()).get('/api/en/datasets').set(auth).expect(200))
        .body as DatasetsListT;
      expect(list.datasets.filter((dataset) => dataset.installed)).toHaveLength(1);
    });
  }

  if (!supported) {
    it('imports into the one dataset only on SQLite: another target answers 409 before anything is written', async () => {
      const res = await request(server())
        .post('/api/en/dictionary/import/upload')
        .set(auth)
        .field('dataset', 'wiktionary')
        .attach('words', Buffer.from(wordLine('harbor')), 'words.jsonl')
        .expect(409);
      expect(res.body.message).toBe('datasets_not_supported');

      const check = await request(server())
        .get('/api/en/check-word/harbor?partOfSpeech=noun&dataset=default')
        .set(auth)
        .expect(200);
      expect(check.body.hasWord).toBe(false);
      const status = await request(server()).get('/api/en/dictionary/import/status').set(auth).expect(200);
      expect(status.body.running).toBe(false);
    });

    it('has no schemas on SQLite: creating, editing, activating and deleting answer 409 datasets_not_supported', async () => {
      await request(server()).post('/api/en/datasets/default/activate').set(auth).expect(404);
      const remove = await request(server()).delete('/api/en/datasets/default').set(auth);
      // a dataset of the instance's own (issue #540)
      const create = await request(server())
        .post('/api/en/datasets')
        .set(auth)
        .send({ name: 'my_words', title: 'My words', license: { spdx: 'CC0-1.0' }, attribution: 'Me' });
      const edit = await request(server()).patch('/api/en/datasets/default').set(auth).send({ title: 'Mine' });

      for (const res of [remove, create, edit]) {
        expect(res.status).toBe(409);
        expect(res.body.message).toBe('datasets_not_supported');
      }
      const list = (await request(server()).get('/api/en/datasets').set(auth).expect(200))
        .body as DatasetsListT;
      expect(list.datasets.filter((dataset) => dataset.installed)).toHaveLength(1);
    });
  }

  it('validates the request of a dataset of the owner’s before anything else (issue #540)', async () => {
    const bad = [
      { name: 'My-Words', title: 'My words', license: { spdx: 'CC0-1.0' }, attribution: 'Me' },
      { name: 'my_words', title: '', license: { spdx: 'CC0-1.0' }, attribution: 'Me' },
      { name: 'my_words', title: 'My words', attribution: 'Me' },
      { name: 'my_words', title: 'My words', license: { spdx: 'CC0-1.0' }, attribution: 'Me', extra: 1 },
      {
        name: 'my_words',
        title: 'My words',
        license: { name: 'Mine', url: 'not a link', text: 'Text' },
        attribution: 'Me',
      },
    ];
    for (const body of bad) {
      await request(server()).post('/api/en/datasets').set(auth).send(body).expect(400);
    }
    await request(server())
      .post('/api/en/datasets')
      .send({ name: 'my_words', title: 'My words', license: { spdx: 'CC0-1.0' }, attribution: 'Me' })
      .expect(401);
  });

  // issue #540: the admin routes of the dictionary work on the dataset a request names
  it('works on the dataset a request names: the active one by its name, a dataset it does not hold refused', async () => {
    await request(server()).get('/api/en/words?limit=5').set(auth).expect(400);
    // the parameter is taken out before the DTO of the route sees it
    const named = await request(server()).get('/api/en/words?limit=5&dataset=default').set(auth).expect(200);
    expect(named.body).toBeDefined();
    await request(server()).get('/api/en/statistics?dataset=default').set(auth).expect(200);
    await request(server()).get('/api/en/search?search=a&limit=5&dataset=default').set(auth).expect(200);

    const missing = await request(server()).get('/api/en/words?dataset=nope').set(auth).expect(404);
    expect(missing.body.message).toBe('dataset_not_found');
    const bad = await request(server()).get('/api/en/words?dataset=No_Such').set(auth).expect(400);
    expect(bad.body.message).toBe('dataset_name_invalid');
    // without the token the guard of the route answers, and nothing is looked up
    await request(server()).get('/api/en/words?dataset=nope').expect(401);
    // the routes of the datasets themselves are no part of one dataset: the parameter changes nothing there
    const list = await request(server()).get('/api/en/datasets?dataset=nope').set(auth).expect(200);
    expect(list.body).not.toHaveProperty('active');
  });
});
