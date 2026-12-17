import { DatasetsService } from '../src/modules/DatasetsModule/datasets.service';
import { ImportStatusService } from '../src/modules/EnModule/modules/EnImportDictionary/importStatus.service';
import { EnDatasetsStatisticsT, ImportTriggerE } from '../types';
import { parseManifest } from '../src/modules/EnModule/modules/EnImportDictionary/utils/parseManifest';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import * as yauzl from 'yauzl';

import { AppModule } from '../src/modules/AppModule/app.module';
import { createJwt } from '../core/utils/auth';
import { hashLoginString } from '../core/utils/crypto';
import {
  DatasetManifestT,
  DatasetT,
  DatasetsListT,
  EnAreaVariantsE,
  EnPartOfSpeechE,
  EnWordFormsE,
  PublicWordDatasetsV1ResT,
} from '../types';

/**
 * The datasets of the instance's own (issue #540) on Postgres: created
 * empty under the license the owner chose, public before they are active,
 * their license changed and journaled. The suite never writes to the
 * default dataset; it creates its datasets, works in them and removes them,
 * and refuses to start on an instance that holds one of their names.
 */
const MINE = 'pgspec_mine';
const HOUSE = 'pgspec_house';
const EMPTY = 'pgspec_statistics_empty';
const HEADWORD = `zzpgown${Date.now().toString(36)}`;
const HOUSE_TEXT = 'Whoever reads these words may read them aloud, and nothing else.';
// a word written through the switch of the admin UI into a dataset that is not served
const EDITED = `${HEADWORD}ed`;

/** One file of an archive, as text */
const fileOfZip = (zip: Buffer, name: string): Promise<string> =>
  new Promise((resolve, reject) => {
    yauzl.fromBuffer(zip, { lazyEntries: true }, (error, archive) => {
      if (error || !archive) return reject(error ?? new Error('no archive'));
      archive.on('entry', (entry: yauzl.Entry) => {
        if (entry.fileName !== name) return archive.readEntry();
        archive.openReadStream(entry, (streamError, stream) => {
          if (streamError || !stream) return reject(streamError ?? new Error('no stream'));
          const parts: Buffer[] = [];
          stream.on('data', (part: Buffer) => parts.push(part));
          stream.on('end', () => resolve(Buffer.concat(parts).toString('utf-8')));
        });
      });
      archive.on('end', () => reject(new Error(`${name} is not in the archive`)));
      archive.readEntry();
    });
  });

describe('datasets of the instance’s own (Postgres, issue #540)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  const auth = { Authorization: '' };
  const server = () => app.getHttpServer();
  // set once the suite knows the datasets it removes are its own
  let owned = false;

  const list = async (): Promise<DatasetsListT> =>
    (await request(server()).get('/api/en/datasets').set(auth).expect(200)).body as DatasetsListT;

  // the import slot is let go a moment after the last chunk of the stream
  const released = async (): Promise<void> => {
    for (let attempt = 0; attempt < 50; attempt += 1) {
      const status = await request(server()).get('/api/en/dictionary/import/status').set(auth);
      if (!status.body.running) return;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error('the import slot was not released');
  };

  const rateLimit = process.env.PUBLIC_API_RATE_LIMIT;

  const reader = async (name: string) => {
    const datasets = app.get(DatasetsService);
    return datasets.reader(await datasets.find(name));
  };
  beforeAll(async () => {
    process.env.PUBLIC_API_RATE_LIMIT = '100000/60';
    const username = process.env.ADMIN_USERNAME as string;
    const password = process.env.ADMIN_PASSWORD as string;
    const hashByEnv = await hashLoginString(username, password);
    const secretHash = await hashLoginString(username, hashByEnv);
    auth.Authorization = `Bearer ${createJwt({ role: 'admin' }, secretHash + hashByEnv)}`;

    const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.listen(0, '127.0.0.1');
    await app.get(DatasetsService).install('default');
    dataSource = await app.get(DatasetsService).reader(await app.get(DatasetsService).find('default'));

    const held = (await list()).datasets.filter((dataset) => [MINE, HOUSE, EMPTY].includes(dataset.name));
    if (held.length) {
      await app.close();
      throw new Error(
        `The database holds the dataset(s) ${held.map((dataset) => dataset.name).join(', ')}: ` +
          'this suite creates and deletes them. Run it against a database without them.',
      );
    }
    owned = true;
  });

  afterAll(async () => {
    if (rateLimit === undefined) delete process.env.PUBLIC_API_RATE_LIMIT;
    else process.env.PUBLIC_API_RATE_LIMIT = rateLimit;
    if (!owned) return;
    for (const name of [MINE, HOUSE, EMPTY]) {
      await request(server()).delete(`/api/en/datasets/${name}`).set(auth);
    }
    await app.close();
  });

  it('creates an empty dataset under a license of the list: a schema of its own, public before it is active', async () => {
    const res = await request(server())
      .post('/api/en/datasets')
      .set(auth)
      .send({
        name: MINE,
        title: 'My words',
        license: { spdx: 'CC-BY-SA-4.0' },
        attribution: 'The words of the owner of this instance',
        attribution_url: 'https://example.org/words',
      })
      .expect(201);
    expect(res.body as DatasetT).toEqual(
      expect.objectContaining({
        name: MINE,
        title: 'My words',
        own: true,
        installed: true,
        source: MINE,
        license: 'CC-BY-SA-4.0',
        license_text: null,
      }),
    );

    // the registry marks it the owner's: the catalog of a later version does not take it for its own
    expect(
      await dataSource.query(`SELECT "name", "own" FROM "public"."datasets" WHERE "name" IN ('default', $1)`, [
        MINE,
      ]),
    ).toEqual(
      expect.arrayContaining([
        { name: 'default', own: false },
        { name: MINE, own: true },
      ]),
    );

    expect(await (await reader(MINE)).query('SELECT * FROM en_words')).toEqual([]);

    // twice is refused; a name of the catalog is not taken
    const again = await request(server())
      .post('/api/en/datasets')
      .set(auth)
      .send({ name: MINE, title: 'Again', license: { spdx: 'CC0-1.0' }, attribution: 'Me' })
      .expect(409);
    expect(again.body.message).toBe('dataset_already_exists');
    for (const name of ['wiktionary', 'wordnet', 'default']) {
      const reserved = await request(server())
        .post('/api/en/datasets')
        .set(auth)
        .send({ name, title: 'Mine', license: { spdx: 'CC0-1.0' }, attribution: 'Me' })
        .expect(409);
      expect(reserved.body.message).toBe('dataset_name_reserved');
    }

    // A newly created dataset stays closed until explicitly opened.
    expect(res.body.is_public).toBe(false);
    await request(server())
      .patch(`/api/en/datasets/${MINE}/visibility`)
      .set(auth)
      .send({ is_public: true })
      .expect(200);
    await (await reader(MINE)).query(`INSERT INTO "en_entries" ("word") VALUES ($1)`, [HEADWORD]);
    await (
      await reader(MINE)
    ).query(
      `INSERT INTO "en_words" ("word", "part_of_speech", "form_of_word", "description", "generated")
       VALUES ($1, 'noun', 'base_form', 'a word of the owner', false)`,
      [HEADWORD],
    );
    const { data } = (await request(server()).get(`/api/v1/words/${HEADWORD}/datasets`).expect(200))
      .body as PublicWordDatasetsV1ResT;
    const group = data.find((item) => item.dataset === MINE);
    expect(group).toEqual(
      expect.objectContaining({
        title: 'My words',

        source: MINE,
        license: 'CC-BY-SA-4.0',
        license_url: 'https://creativecommons.org/licenses/by-sa/4.0/',
        attribution: 'The words of the owner of this instance',
        attribution_url: 'https://example.org/words',
        license_text: '',
        count: 1,
      }),
    );
    expect(group?.entries.map((entry) => [entry.source, entry.description])).toEqual([
      [MINE, 'a word of the owner'],
    ]);
    // the datasets of the catalog carry their titles too
    expect(data.find((item) => item.dataset === 'default')?.title).toBe('Vocab Bloom Hub English dataset');
  });

  it('creates a dataset under a license of the owner’s own and serves its text, in the groups and in /meta', async () => {
    await request(server())
      .post('/api/en/datasets')
      .set(auth)
      .send({
        name: HOUSE,
        title: 'House rules',
        license: { name: 'House License 1.0', url: 'https://example.org/license', text: HOUSE_TEXT },
        attribution: 'The house',
      })
      .expect(201);

    await request(server())
      .patch(`/api/en/datasets/${HOUSE}/visibility`)
      .set(auth)
      .send({ is_public: true })
      .expect(200);

    const { data } = (await request(server()).get(`/api/v1/words/${HEADWORD}/datasets`).expect(200))
      .body as PublicWordDatasetsV1ResT;
    expect(data.find((item) => item.dataset === HOUSE)).toEqual(
      expect.objectContaining({
        title: 'House rules',
        license: 'House License 1.0',
        license_url: 'https://example.org/license',
        license_text: HOUSE_TEXT,
        attribution_url: null,
        count: 0,
      }),
    );

    {
      const meta = (await request(server()).get('/api/v1/meta').query({ dataset: HOUSE }).expect(200)).body
        .data;
      expect(meta).toEqual(
        expect.objectContaining({
          dataset: HOUSE,
          title: 'House rules',
          source: HOUSE,
          license: 'House License 1.0',
          license_text: HOUSE_TEXT,
          notice: '',
        }),
      );
    }
  });

  it('changes the license of a dataset of the owner’s and journals the license before and after', async () => {
    const res = await request(server())
      .patch(`/api/en/datasets/${MINE}`)
      .set(auth)
      .send({ license: { spdx: 'CC-BY-4.0' }, title: 'My own words' })
      .expect(200);
    expect(res.body).toEqual(expect.objectContaining({ license: 'CC-BY-4.0', title: 'My own words' }));

    const journal = await request(server()).get('/api/en/audit?entity_type=dataset').set(auth).expect(200);
    const change = journal.body.items.find(
      (row: { headword: string; action: string }) => row.headword === MINE && row.action === 'update',
    );
    expect(change.diff).toEqual(
      expect.objectContaining({
        license: { before: 'CC-BY-SA-4.0', after: 'CC-BY-4.0' },
        title: { before: 'My words', after: 'My own words' },
      }),
    );

    // …and nothing about a dataset of the catalog
    const fixed = await request(server())
      .patch('/api/en/datasets/default')
      .set(auth)
      .send({ license: { spdx: 'CC0-1.0' } })
      .expect(409);
    expect(fixed.body.message).toBe('dataset_terms_fixed');
  });

  // Part 2 of issue #540: the admin routes of the dictionary work on the dataset a request names
  it('edits a dataset that is not served: a word added, edited and deleted in it, the active one untouched', async () => {
    const inMine = { dataset: MINE };
    const activeWords = await dataSource.query(`SELECT count(*)::int AS n FROM "public"."en_words"`);
    const lastModifiedOf = async () =>
      new Date(
        (await request(server()).get(`/api/v1/words/${HEADWORD}/datasets`).expect(200)).headers[
          'last-modified'
        ] as string,
      ).getTime();
    const before = await lastModifiedOf();
    // the header has a resolution of a second
    await new Promise((resolve) => setTimeout(resolve, 1100));

    const added = await request(server())
      .post('/api/en/add/word')
      .query({ dataset: 'default' })
      .query(inMine)
      .set(auth)
      .send({
        word: EDITED,
        part_of_speech: EnPartOfSpeechE.noun,
        form_of_word: EnWordFormsE.base_form,
        // a dataset of the owner's takes what a model generated (issue #540)
        generated: true,
        forms: [],
        meanings: [
          {
            title: 'a word of the owner',
            definition: 'a word written into a dataset that is not served',
            is_obsolete: false,
            sort_order: 1,
            examples: [],
            area_variant: EnAreaVariantsE.common,
            translations: [],
          },
        ],
        short_translations: [],
      })
      .expect(201);
    const id = (added.body as { id: number }).id;

    // written where it was asked, and nowhere else
    expect(
      await (await reader(MINE)).query(`SELECT count(*)::int AS n FROM "en_words" WHERE "word" = $1`, [EDITED]),
    ).toEqual([{ n: 1 }]);
    expect(await dataSource.query(`SELECT count(*)::int AS n FROM "public"."en_words"`)).toEqual(activeWords);
    await request(server()).get(`/api/v1/words/${EDITED}`).query({ dataset: 'default' }).expect(404);
    // …and public on the tab of its dataset, the reads of every dataset changed with it
    const { data } = (await request(server()).get(`/api/v1/words/${EDITED}/datasets`).expect(200))
      .body as PublicWordDatasetsV1ResT;
    expect(data.find((group) => group.dataset === MINE)?.count).toBe(1);
    expect(data.find((group) => group.dataset === 'default')?.count).toBe(0);
    expect(await lastModifiedOf()).toBeGreaterThan(before);

    // the reads of the admin UI answer from the dataset they name
    const check = await request(server())
      .get(`/api/en/check-word/${EDITED}`)
      .query({ dataset: 'default' })
      .query({ partOfSpeech: 'noun', ...inMine })
      .set(auth)
      .expect(200);
    expect(check.body).toEqual({ hasWord: true, id });
    const elsewhere = await request(server())
      .get(`/api/en/check-word/${EDITED}`)
      .query({ dataset: 'default' })
      .query({ partOfSpeech: 'noun' })
      .set(auth)
      .expect(200);
    expect(elsewhere.body.hasWord).toBe(false);
    const found = await request(server())
      .get('/api/en/search')
      .query({ dataset: 'default' })
      .query({ search: EDITED, ...inMine })
      .set(auth);
    expect(found.body.map((item: { word: string }) => item.word)).toEqual([EDITED]);
    // a word found in a dataset that is not served names that dataset as its source
    expect(found.body.map((item: { source: string }) => item.source)).toEqual([MINE]);
    const notFound = await request(server())
      .get('/api/en/search')
      .query({ dataset: 'default' })
      .query({ search: EDITED })
      .set(auth);
    expect(notFound.body).toEqual([]);
    const statistics = await request(server())
      .get('/api/en/statistics')
      .query({ dataset: 'default' })
      .query(inMine)
      .set(auth)
      .expect(200);
    expect(statistics.body.totals.entries).toBeGreaterThanOrEqual(2);

    await request(server())
      .patch(`/api/en/common-info/${id}`)
      .query({ dataset: 'default' })
      .query(inMine)
      .set(auth)
      .send({ description: 'corrected in its own dataset' })
      .expect(200);
    const read = await request(server())
      .get(`/api/en/${id}`)
      .query({ dataset: 'default' })
      .query(inMine)
      .set(auth)
      .expect(200);
    expect(read.body.description).toBe('corrected in its own dataset');

    // the history of edits is the one of the dataset
    const history = await request(server())
      .get('/api/en/changes')
      .query({ dataset: 'default' })
      .query({ headword: EDITED, ...inMine })
      .set(auth);
    expect(history.body.items.map((change: { action: string }) => change.action).sort()).toEqual([
      'create',
      'update',
    ]);
    const activeHistory = await request(server())
      .get('/api/en/changes')
      .query({ dataset: 'default' })
      .query({ headword: EDITED })
      .set(auth);
    expect(activeHistory.body.items).toEqual([]);

    // …and so is the queue of suggestions
    await (
      await reader(MINE)
    ).query(`INSERT INTO "suggestions" ("headword", "message") VALUES ($1, $2)`, [
      EDITED,
      'a report on a word of the owner',
    ]);
    const queue = await request(server())
      .get('/api/en/suggestions')
      .query({ dataset: 'default' })
      .query(inMine)
      .set(auth)
      .expect(200);
    expect(queue.body.items.map((item: { headword: string }) => item.headword)).toEqual([EDITED]);
    const activeQueue = await request(server())
      .get('/api/en/suggestions')
      .query({ dataset: 'default' })
      .set(auth)
      .expect(200);
    expect(activeQueue.body.items.map((item: { headword: string }) => item.headword)).not.toContain(EDITED);

    await request(server())
      .delete(`/api/en/${id}`)
      .query({ dataset: 'default' })
      .query(inMine)
      .set(auth)
      .expect(200);
    expect(
      await (await reader(MINE)).query(`SELECT count(*)::int AS n FROM "en_words" WHERE "word" = $1`, [EDITED]),
    ).toEqual([{ n: 0 }]);
    expect(await dataSource.query(`SELECT count(*)::int AS n FROM "public"."en_words"`)).toEqual(activeWords);
  });

  it('exports a dataset of the owner’s under its terms and takes the copy back; another dataset refuses it', async () => {
    const exported = await request(server())
      .get('/api/en/dictionary/export')
      .query({ dataset: MINE })
      .set(auth);
    const { exportId } = JSON.parse(exported.text.trim().split('\n').at(-1) as string) as { exportId: string };
    const archive = await request(server())
      .get(`/api/en/dictionary/export/download/${exportId}`)
      .query({ dataset: MINE })
      .set(auth)
      .buffer(true)
      .parse((res, done) => {
        const parts: Buffer[] = [];
        res.on('data', (part: Buffer) => parts.push(part));
        res.on('end', () => done(null, Buffer.concat(parts)));
      })
      .expect(200);
    const zip = archive.body as Buffer;

    const manifest = parseManifest(JSON.parse(await fileOfZip(zip, 'manifest.json'))) as DatasetManifestT;
    expect(manifest).toEqual(
      expect.objectContaining({
        source: MINE,
        // a dataset of the owner's without a version has none: not the version of the code
        version: '',
        license: 'CC-BY-4.0',
        attribution: 'The words of the owner of this instance',
        attribution_url: 'https://example.org/words',
      }),
    );
    const license = await fileOfZip(zip, 'LICENSE');
    expect(license).toContain('My own words\nSource: https://example.org/words\n');
    expect(license).toContain('(CC-BY-4.0)');

    // a copy of the dataset goes back into it…
    const back = await request(server())
      .post('/api/en/dictionary/import/upload')
      .set(auth)
      .field('dataset', MINE)
      .attach('archive', zip, 'export.zip')
      .expect(201);
    expect(back.text).toContain('"stage":5');
    expect(
      await (
        await reader(MINE)
      ).query(`SELECT count(*)::int AS n FROM "en_words" WHERE "word" = $1`, [HEADWORD]),
    ).toEqual([{ n: 1 }]);
    await released();

    // …and into no other: another dataset holds data of another source
    const refused = await request(server())
      .post('/api/en/dictionary/import/upload')
      .set(auth)
      .field('dataset', HOUSE)
      .attach('archive', zip, 'export.zip');
    expect(refused.text).toContain('dataset_source_mismatch');
    await released();

    // …nor into itself under another license: data is not relicensed by an import
    await request(server())
      .patch(`/api/en/datasets/${MINE}`)
      .set(auth)
      .send({ license: { spdx: 'CC0-1.0' } })
      .expect(200);
    const relicensed = await request(server())
      .post('/api/en/dictionary/import/upload')
      .set(auth)
      .field('dataset', MINE)
      .attach('archive', zip, 'export.zip');
    expect(relicensed.text).toContain('dataset_source_mismatch');
  });

  it('keeps quality counts, matching records and corrections in the closed, inactive dataset (#648)', async () => {
    await request(server())
      .patch(`/api/en/datasets/${MINE}/visibility`)
      .set(auth)
      .send({ is_public: false })
      .expect(200);
    const headword = `${HEADWORD}quality`;
    for (const dataset of [MINE, HOUSE]) {
      await request(server())
        .post('/api/en/add/word')
        .query({ dataset })
        .set(auth)
        .send({
          word: headword,
          part_of_speech: EnPartOfSpeechE.noun,
          form_of_word: EnWordFormsE.base_form,
          forms: [],
          meanings: [],
          short_translations: [],
          ...(dataset === HOUSE ? { transcription: 'present' } : {}),
        })
        .expect(201);
    }
    const query = { dataset: MINE, category: 'words_without_transcription' };
    const before = (
      await request(server())
        .get('/api/en/statistics/issues/records')
        .query({ dataset: 'default' })
        .set(auth)
        .query(query)
        .expect(200)
    ).body;
    const record = before.items.find((item: { word: string }) => item.word === headword);
    expect(record).toBeDefined();
    const stats = (
      await request(server()).get('/api/en/statistics/issues').set(auth).query({ dataset: MINE }).expect(200)
    ).body;
    expect(stats.dataset).toBe(MINE);
    expect(stats.issues.find((item: { key: string }) => item.key === query.category).count).toBe(before.total);
    const other = (
      await request(server())
        .get('/api/en/statistics/issues/records')
        .query({ dataset: 'default' })
        .set(auth)
        .query({ ...query, dataset: HOUSE })
        .expect(200)
    ).body;
    expect(other.items.map((item: { word: string }) => item.word)).not.toContain(headword);
    await request(server())
      .patch(`/api/en/common-info/${record.word_id}`)
      .query({ dataset: 'default' })
      .set(auth)
      .query({ dataset: MINE })
      .send({ transcription: 'corrected' })
      .expect(200);
    const after = (
      await request(server())
        .get('/api/en/statistics/issues/records')
        .query({ dataset: 'default' })
        .set(auth)
        .query(query)
        .expect(200)
    ).body;
    expect(after.total).toBe(before.total - 1);
    expect(after.items.map((item: { word: string }) => item.word)).not.toContain(headword);
    await request(server())
      .get('/api/en/statistics/issues/records')
      .query({ dataset: 'default' })
      .set(auth)
      .query({ ...query, dataset: 'does_not_exist' })
      .expect(404);
  });

  it('compares populated and empty datasets, includes closed ones and isolates a failed reader', async () => {
    await request(server())
      .post('/api/en/datasets')
      .set(auth)
      .send({
        name: EMPTY,
        title: 'Empty statistics fixture',
        license: { spdx: 'CC0-1.0' },
        attribution: 'Test',
      })
      .expect(201);
    const overview = async (): Promise<EnDatasetsStatisticsT> =>
      (
        await request(server())
          .get('/api/en/statistics/datasets')
          .query({ dataset: 'does_not_exist' })
          .set(auth)
          .expect(200)
      ).body;
    const result = await overview();
    const installed = (await list()).datasets.filter((dataset) => dataset.installed);
    expect(result.datasets.map((row) => row.dataset.name).sort()).toEqual(
      installed.map((dataset) => dataset.name).sort(),
    );
    for (const row of result.datasets) {
      const detail = (
        await request(server())
          .get('/api/en/statistics')
          .query({ dataset: row.dataset.name })
          .set(auth)
          .expect(200)
      ).body;
      expect(row.totals).toEqual(detail.totals);
      expect(row.error).toBeNull();
    }
    expect(result.datasets.find((row) => row.dataset.name === EMPTY)).toMatchObject({
      dataset: { is_public: false },
      totals: { entries: 0, words: 0, meanings: 0 },
    });
    expect(result.datasets.find((row) => row.dataset.name === MINE)?.dataset.is_public).toBe(false);
    const datasets = app.get(DatasetsService);
    const reader = datasets.reader.bind(datasets);
    const unavailable = jest.spyOn(datasets, 'reader').mockImplementation(async (dataset) => {
      if (dataset.name === MINE) throw new Error('reader unavailable');
      return reader(dataset);
    });
    const imports = app.get(ImportStatusService);
    imports.begin(ImportTriggerE.manual, 'statistics test', HOUSE);
    try {
      const partial = await overview();
      expect(partial.datasets.find((row) => row.dataset.name === MINE)).toMatchObject({
        totals: null,
        error: 'statistics_unavailable',
        updating: false,
      });
      expect(partial.datasets.find((row) => row.dataset.name === HOUSE)).toMatchObject({
        error: null,
        updating: true,
      });
      expect(partial.datasets.find((row) => row.dataset.name === EMPTY)).toMatchObject({
        error: null,
        updating: false,
      });
    } finally {
      unavailable.mockRestore();
      imports.end({});
    }
  });

  it('deletes a dataset of the owner’s with its schema', async () => {
    await request(server()).delete(`/api/en/datasets/${HOUSE}`).set(auth).expect(200);
    expect((await list()).datasets.map((dataset) => dataset.name)).not.toContain(HOUSE);
    expect(
      await dataSource.query(
        `SELECT count(*)::int AS n FROM information_schema.schemata WHERE schema_name = $1`,
        [`ds_${HOUSE}`],
      ),
    ).toEqual([{ n: 0 }]);
  });
});
