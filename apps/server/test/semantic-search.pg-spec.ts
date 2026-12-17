import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatasetsService } from '../src/modules/DatasetsModule/datasets.service';
import type { SchemaFieldT } from '../types/dictionary-schema';
import { SchemaRecords } from '../src/modules/SchemasModule/record-transfer';
import { bindTemplate } from '../src/modules/SchemasModule/dataset-storage';
import { OWN_DATASET_PROVENANCE } from '../src/modules/DatasetsModule/datasets.service';
import { dictionaryConnection, enableDictionaryScope } from '../src/db/shared-dictionary/connection';
import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/modules/AppModule/app.module';
import { prepareDatabase } from '../src/db/datasets';
import { DB_ENTITIES } from '../src/db/typeorm-options';
import { Dataset } from '../src/modules/DatasetsModule/entities/dataset.entity';
import { EnEntry } from '../src/modules/EnModule/entities/en_entry.entity';
import { EnWord } from '../src/modules/EnModule/entities/en_word.entity';
import { EnMeaning } from '../src/modules/EnModule/entities/en_meaning.entity';
import { EnMeaningEmbedding } from '../src/modules/EnModule/entities/en_meaning_embedding.entity';
import { EnEmbeddingProfile } from '../src/modules/EnModule/entities/en_embedding_profile.entity';
import { EnChange } from '../src/modules/EnModule/entities/en_change.entity';
import {
  embeddingDocument,
  currentEmbeddingLines,
  importMeaningEmbeddings,
  exportMeaningEmbeddings,
} from '../src/core/embeddings/transfer';
import { embeddingInputHash, embeddingProfileId } from '../src/core/embeddings/profile';
import { createJwt } from '../core/utils/auth';
import { hashLoginString } from '../core/utils/crypto';
import { EnPartOfSpeechE, EnWordFormsE, ChangeEntityE, ChangeActionE, ChangeOriginE } from '../types';

const pg = process.env.TEST_PGVECTOR === 'true' ? describe : describe.skip;
pg('separate semantic API with a local fixture model', () => {
  const previous = { ...process.env };
  const database = `vbh_semantic_${randomUUID().replaceAll('-', '')}`;
  const profile = {
    model: 'fixture:latest',
    revision: 'a'.repeat(64),
    dimensions: 3,
    normalization: 'l2' as const,
    document_format: 'meaning-v1',
    query_format: 'search-query-v1',
  };
  const profileId = embeddingProfileId(profile);
  const bilingual = { ...profile, model: 'bilingual:fixture', revision: 'd'.repeat(64), dimensions: 2 };
  let admin: DataSource;
  let ds: DataSource;
  let other: DataSource;
  let app: INestApplication<App>;
  let model: Server;
  let modelFailure = false;
  let modelMismatch = false;
  let servingRevision = profile.revision;
  const auth = { Authorization: '' };
  const calls: Array<{ path: string; body: string }> = [];
  let mainMeaning: EnMeaning;
  const api = () => request(app.getHttpServer());
  const endpoint = '/api/v1/search/semantic';

  async function seed(db: DataSource, spelling: string, embedding: number[]) {
    const word = await db.manager.save(EnWord, {
      word: await db.manager.save(EnEntry, { word: spelling }),
      part_of_speech: EnPartOfSpeechE.noun,
      form_of_word: EnWordFormsE.base_form,
      generated: false,
    });
    const meaning = await db.manager.save(EnMeaning, {
      word,
      sync_id: randomUUID(),
      sort_order: 1,
      title: 'Bird scientist — 鸟类',
      definition: 'A scientist who studies birds.',
    });
    await db.manager.save(EnMeaningEmbedding, {
      meaning_id: meaning.id,
      profile_id: profileId,
      dimensions: 3,
      input_hash: embeddingInputHash(embeddingDocument(meaning)),
      embedding,
    });
    return meaning;
  }
  beforeAll(async () => {
    Object.assign(process.env, {
      SEMANTIC_SEARCH_ENABLED: 'false',
      DICTIONARY_AUTO_IMPORT: 'false',
      UPDATE_CHECK: 'false',
      EMBEDDINGS_MODEL: profile.model,
      EMBEDDINGS_REVISION: profile.revision,
      EMBEDDINGS_DIMENSIONS: '3',
      PUBLIC_API_RATE_LIMIT: '1000/60',
      ADMIN_USERNAME: 'semantic-admin',
      ADMIN_PASSWORD: 'semantic-fixture-password',
    });
    const hash = await hashLoginString(process.env.ADMIN_USERNAME!, process.env.ADMIN_PASSWORD!);
    auth.Authorization = `Bearer ${createJwt({ role: 'admin' }, (await hashLoginString(process.env.ADMIN_USERNAME!, hash)) + hash)}`;
    admin = await new DataSource({ type: 'postgres', url: previous.DATABASE_URL }).initialize();
    await admin.query(`CREATE DATABASE "${database}"`);
    const url = new URL(previous.DATABASE_URL!);
    url.pathname = `/${database}`;
    process.env.DATABASE_URL = url.toString();
    await prepareDatabase();
    ds = await new DataSource({ type: 'postgres', url: url.toString(), entities: DB_ENTITIES }).initialize();
    enableDictionaryScope(ds);
    const defaultId = await ds.transaction(async (em) => {
      const root = await em.save(Dataset, { name: 'default', ...OWN_DATASET_PROVENANCE });
      await bindTemplate(em, root.id, 'default');
      return root.id;
    });
    ds = dictionaryConnection(ds, defaultId);
    await ds.query('CREATE SCHEMA vector_extension');
    await ds.query('CREATE EXTENSION vector WITH SCHEMA vector_extension');
    await ds.manager.insert(EnEmbeddingProfile, { ...profile, id: profileId });
    mainMeaning = await seed(ds, 'ornithologist', [1, 0, 0]);
    await seed(ds, 'birdwatcher', [0.8, 0.6, 0]);
    const stale = await seed(ds, 'stale', [1, 0, 0]);
    await ds.manager.update(EnMeaning, stale.id, { definition: 'Changed after embedding' });
    const owner = await ds.manager.save(Dataset, {
      name: 'semanticother',
      source: 'semanticother',
      own: true,
      title: 'Other dictionary',
      license: 'CC0-1.0',
      license_url: 'https://creativecommons.org/publicdomain/zero/1.0/',
      attribution: 'Other author',
      is_public: true,
      language: 'en',
    });
    await ds.transaction((em) => bindTemplate(em, owner.id, 'default'));
    other = dictionaryConnection(ds, owner.id);
    await other.manager.insert(EnEmbeddingProfile, { ...profile, id: profileId });
    await seed(other, 'otherword', [1, 0, 0]);
    model = createServer(async (req, res) => {
      let body = '';
      for await (const chunk of req) body += chunk.toString();
      calls.push({ path: req.url!, body });
      res.setHeader('Content-Type', 'application/json');
      if (modelFailure) {
        res.statusCode = 503;
        res.end('{}');
        return;
      }
      if (req.url === '/api/tags') {
        res.end(
          JSON.stringify({
            models: [
              { name: profile.model, digest: modelMismatch ? 'b'.repeat(64) : servingRevision },
              { name: bilingual.model, digest: bilingual.revision },
            ],
          }),
        );
      } else {
        const input = JSON.parse(body);
        res.end(
          JSON.stringify(
            input.model === bilingual.model
              ? { model: bilingual.model, embeddings: [input.input.endsWith('ночное небо') ? [0, 1] : [1, 0]] }
              : { model: profile.model, embeddings: [[1, 0, 0]] },
          ),
        );
      }
    });
    await new Promise<void>((resolve) => model.listen(0, '127.0.0.1', resolve));
    process.env.EMBEDDINGS_URL = `http://127.0.0.1:${(model.address() as { port: number }).port}`;
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    app.getHttpAdapter().getInstance().set('trust proxy', true);
    await app.init();
  });
  afterAll(async () => {
    await app?.close();
    if (ds?.isInitialized) await ds.destroy();
    if (model) await new Promise<void>((resolve, reject) => model.close((e) => (e ? reject(e) : resolve())));
    if (admin?.isInitialized) {
      await admin.query(`DROP DATABASE IF EXISTS "${database}"`);
      await admin.destroy();
    }
    for (const key of [
      'DATABASE_URL',
      'SEMANTIC_SEARCH_ENABLED',
      'DICTIONARY_AUTO_IMPORT',
      'UPDATE_CHECK',
      'EMBEDDINGS_MODEL',
      'EMBEDDINGS_REVISION',
      'SEMANTIC_DATASET_PROFILES',
      'EMBEDDINGS_DIMENSIONS',
      'EMBEDDINGS_URL',
      'PUBLIC_API_RATE_LIMIT',
      'ADMIN_USERNAME',
      'ADMIN_PASSWORD',
    ]) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  });
  beforeEach(() => {
    delete process.env.SEMANTIC_DATASET_PROFILES;
    calls.length = 0;
    modelFailure = false;
    modelMismatch = false;
    servingRevision = profile.revision;
    process.env.SEMANTIC_SEARCH_ENABLED = 'true';
  });

  it('hides search while disabled and serves a no-inference, uncacheable capability', async () => {
    process.env.SEMANTIC_SEARCH_ENABLED = 'false';
    const status = await api().get(`${endpoint}/status`).expect(200);
    expect(status.body).toEqual({ data: { enabled: false } });
    expect(status.headers['cache-control']).toBe('no-store');
    await api().get(endpoint).query({ dataset: 'default', query: 'birds' }).expect(404);
    await api().get('/api/v1/search').query({ dataset: 'default', search: 'ornithologist' }).expect(200);
    expect(calls).toHaveLength(0);
  });
  it('returns matching senses with exact input filtering, public provenance and deterministic ranking', async () => {
    await ds.manager.save(EnChange, {
      headword: 'ornithologist',
      part_of_speech: EnPartOfSpeechE.noun,
      entity: ChangeEntityE.meaning,
      action: ChangeActionE.update,
      origin: ChangeOriginE.admin,
      record: {},
      diff: { definition: { before: 'old', after: mainMeaning.definition } },
      author: null,
      superseded_at: null,
    });
    const response = await api()
      .get(endpoint)
      .query({ dataset: 'default', query: 'учёный, изучающий птиц', limit: 20 })
      .expect(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body.data.map((r: { word: { word: string } }) => r.word.word)).toEqual([
      'ornithologist',
      'birdwatcher',
    ]);
    const top = response.body.data[0];
    expect(top.meaning.id).toBe(mainMeaning.id);
    expect(top.meaning.modified).toBe(true);
    expect(top.word.source).toBe('vocab-bloom-hub');
    expect(top.meaning.source).toBe(top.word.source);
    expect(top.score).toBeCloseTo(1);
    expect(response.body.meta.dataset.attribution).toBeTruthy();
    expect(JSON.parse(calls.find((c) => c.path === '/api/embed')!.body).input).toBe(
      'task: search result | query: учёный, изучающий птиц',
    );
    expect(JSON.stringify(response.body)).not.toMatch(/embedding|generated_by_model|sync_id/);
  });
  it('isolates equal IDs in another public schema and rejects closed/unknown datasets before inference', async () => {
    const response = await api().get(endpoint).query({ query: 'birds', dataset: 'semanticother' }).expect(200);
    expect(response.body.data[0].word.word).toBe('otherword');
    expect(response.body.data[0].meaning.source).toBe('semanticother');
    expect(response.body.meta.dataset.dataset).toBe('semanticother');
    await ds.manager.update(Dataset, { name: 'semanticother' }, { is_public: false });
    calls.length = 0;
    await api().get(endpoint).query({ query: 'birds', dataset: 'semanticother' }).expect(404);
    await api().get(endpoint).query({ query: 'birds', dataset: 'missing' }).expect(404);
    expect(calls).toHaveLength(0);
    await ds.manager.update(Dataset, { name: 'semanticother' }, { is_public: true });
  });
  it('ranks compatible senses entered through a custom schema and invalidates their vectors after an edit', async () => {
    const field = (id: string, type: SchemaFieldT['type']): SchemaFieldT => ({
      id,
      label: id,
      type,
      required: true,
      searchable: true,
      many: false,
    });
    const definition = {
      name: 'Local senses',
      entities: [
        { id: 'custom', label: 'Word', fields: [field('lemma', 'text')] },
        {
          id: 'meanings',
          label: 'Sense',
          fields: [
            field('meanings-word', 'text'),
            field('meanings-title', 'text'),
            field('meanings-definition', 'text'),
            field('meanings-sort_order', 'integer'),
            field('regional', 'boolean'),
          ],
        },
      ],
    };
    const name = 'customsenses';
    await api()
      .post('/api/en/datasets')
      .set(auth)
      .send({
        name,
        title: name,
        attribution: 'Fixture',
        license: { spdx: 'CC0-1.0' },
        schema: { definition, spellings: { headword: 'lemma' } },
      })
      .expect(201);
    await api()
      .patch('/api/en/datasets/' + name + '/visibility')
      .set(auth)
      .send({ is_public: true })
      .expect(200);
    const route = '/api/en/datasets/' + name + '/records/';
    await api()
      .post(route + 'custom')
      .set(auth)
      .send({ values: { lemma: 'ornithology' } })
      .expect(201);
    const values = {
      'meanings-word': 'ornithology',
      'meanings-title': 'Birds',
      'meanings-definition': 'Study of birds',
      'meanings-sort_order': 1,
      regional: true,
    };
    const saved = await api()
      .post(route + 'meanings')
      .set(auth)
      .send({ values })
      .expect(201);
    await api()
      .get(route + 'meanings/' + saved.body.id)
      .set(auth)
      .expect(200, { id: saved.body.id, values });
    const owner = await ds.manager.findOneByOrFail(Dataset, { name });
    const target = dictionaryConnection(ds, owner.id);
    const meaning = await target.manager.findOneOrFail(EnMeaning, {
      where: { title: 'Birds' },
      relations: { word: { word: true } },
    });
    const [typed] = await target.query('SELECT sync_id FROM public.vbh_ds_' + owner.id + '_t2 WHERE id=$1', [
      saved.body.id,
    ]);
    expect(meaning.sync_id).toBe(typed.sync_id);
    await target.manager.insert(EnEmbeddingProfile, { ...profile, id: profileId });
    await target.manager.insert(EnMeaningEmbedding, {
      profile_id: profileId,
      meaning_id: meaning.id,
      dimensions: 3,
      input_hash: embeddingInputHash(embeddingDocument(meaning)),
      embedding: [1, 0, 0],
    });
    const response = await api().get(endpoint).query({ query: 'birds', dataset: name }).expect(200);
    expect(response.body.data[0].meaning.definition).toBe('Study of birds');
    // A replacement may have the same spelling and a new UUID. Both the sense and
    // its imported vector must keep their identity when the previous base is deleted.
    await target.transaction(async (em) => {
      const schema = (await SchemaRecords.on(em))!;
      const docs = [];
      for await (const doc of schema.records()) docs.push(doc);
      const base = docs.find((r) => r.headword !== typed.sync_id)!;
      const replacement = { ...base, headword: randomUUID() };
      async function* changes() {
        yield { headword: base.headword, content: null };
        yield replacement;
      }
      async function* result() {
        yield replacement;
        yield docs.find((r) => r.headword === typed.sync_id)!;
      }
      await schema.apply(changes, 'CC0-1.0', undefined, result);
    });
    const moved = await target.manager.findOneOrFail(EnMeaning, {
      where: { id: meaning.id },
      relations: { word: true },
    });
    expect(moved.word.id).not.toBe(meaning.word.id);
    expect(
      (await api().get(endpoint).query({ query: 'birds', dataset: name }).expect(200)).body.data[0].meaning.id,
    ).toBe(meaning.id);
    await api()
      .put(route + 'meanings/' + saved.body.id)
      .set(auth)
      .send({ values: { ...values, 'meanings-definition': 'Revised' } })
      .expect(200);
    const updated = await api().get(endpoint).query({ query: 'birds', dataset: name }).expect(503);
    expect(updated.body.message).toBe('semantic_vectors_unavailable');
  });
  it('resolves multilingual records and exact imported profiles by dataset (#713)', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'semantic-713-'));
    const status = (dataset: string) =>
      api()
        .get(endpoint + '/status')
        .query({ dataset });
    const field = (id: string, required = true): SchemaFieldT => ({
      id,
      label: id,
      type: 'text',
      required,
      many: false,
      searchable: true,
    });
    const configure = (revision: string) => {
      process.env.SEMANTIC_DATASET_PROFILES = JSON.stringify({
        russian: { model: bilingual.model, revision, dimensions: bilingual.dimensions },
      });
    };
    configure(bilingual.revision);
    try {
      for (const fixture of [
        {
          name: 'spanish',
          language: 'es',
          key: 'entrada',
          owner: 'lema',
          body: 'glosa',
          query: 'estrella del día',
          words: ['sol', 'luna'],
          texts: ['Estrella del día', 'Satélite nocturno'],
          model: profile,
          expected: 0,
        },
        {
          name: 'russian',
          language: 'ru',
          key: 'phrases',
          owner: 'fraza',
          body: 'smysl',
          query: 'ночное небо',
          words: ['яркое солнце', 'полная луна'],
          texts: ['Солнце днём', 'Луна ночью'],
          model: bilingual,
          expected: 1,
        },
      ]) {
        const { name, language, key, owner, body, query, words, texts, model, expected } = fixture;
        const spelling = key === 'phrases' ? 'phrases-phrase' : 'nombre';
        const entity = 'senses_' + language;
        const definition = {
          name,
          meaning: { entity, word: owner, title: 'caption', definition: body },
          entities: [
            { id: key, label: key, fields: [field(spelling)] },
            {
              id: entity,
              label: entity,
              fields: [field(owner), field(body), field('caption', false), field('note')],
            },
          ],
        };
        const base = '/api/en/datasets/' + name;
        await api()
          .post('/api/en/datasets')
          .set(auth)
          .send({
            name,
            title: name,
            language,
            attribution: 'Fixture',
            license: { spdx: 'CC0-1.0' },
            schema: { definition },
          })
          .expect(201);
        await status(name).expect(404);
        await api()
          .patch(base + '/visibility')
          .set(auth)
          .send({ is_public: true })
          .expect(200);
        const records = base + '/records/';
        const values = words.map((word, i) => ({ [owner]: word, [body]: texts[i], caption: null, note: 'v1' }));
        for (const [i, word] of words.entries()) {
          await api()
            .post(records + key)
            .set(auth)
            .send({ values: { [spelling]: word } })
            .expect(201);
          await api()
            .post(records + entity)
            .set(auth)
            .send({ values: values[i] })
            .expect(201);
        }
        expect((await status(name).expect(200)).body.data.reason).toBe('semantic_vectors_unavailable');
        const target = dictionaryConnection(ds, (await ds.manager.findOneByOrFail(Dataset, { name })).id);
        const rows = await target.manager.find(EnMeaning, {
          order: { id: 'ASC' },
          relations: { word: { word: true } },
        });
        const id = embeddingProfileId(model);
        const lines = rows.map((row, i) => {
          const document = `title: ${words[i]} (${key === 'phrases' ? 'phrase' : 'unclassified'}) | text: . ${texts[i]}`;
          expect(embeddingDocument(row)).toBe(document);
          return {
            meaning_sync_id: row.sync_id,
            profile_id: id,
            input_hash: embeddingInputHash(document),
            embedding: Array.from({ length: model.dimensions }, (_, k) => Number(k === i)),
          };
        });
        expect(lines).toHaveLength(2);
        const file = join(directory, name + '.jsonl');
        const manifest = { format: 1 as const, profiles: [{ ...model, id }] };
        await writeFile(file, lines.map((l) => JSON.stringify(l)).join('\n'));
        await importMeaningEmbeddings(target.manager, file, manifest, 2);
        const probe = calls.length;
        expect((await status(name).expect(200)).body.data).toEqual({
          dataset: name,
          enabled: true,
          available: true,
          profile_id: id,
        });
        expect(calls.slice(probe).map((c) => c.path)).toEqual(['/api/tags']);
        const search = () => api().get(endpoint).query({ dataset: name, query, limit: 1 });
        const result = await search().expect(200);
        expect(result.body).toMatchObject({
          data: [
            {
              word: { word: words[expected] },
              meaning: { id: rows[expected].id, definition: texts[expected] },
              score: 1,
            },
          ],
          meta: { profile_id: id, dataset: { dataset: name } },
        });
        expect(JSON.parse(calls.at(-2)!.body)).toMatchObject({
          model: model.model,
          dimensions: model.dimensions,
        });
        const edit = async (changes: object) =>
          api()
            .put(records + entity + '/' + (expected + 1))
            .set(auth)
            .send({ values: { ...values[expected], ...changes } })
            .expect(200);
        await edit({ note: 'v2' });
        expect((await search().expect(200)).body.data[0].word.word).toBe(words[expected]);
        await edit({ [body]: 'new text' });
        expect((await search().expect(200)).body.data[0].word.word).toBe(words[1 - expected]);
        const out = file + '.out';
        expect((await exportMeaningEmbeddings(target.manager, out))?.count).toBe(1);
        expect(JSON.parse(await readFile(out, 'utf8'))).toEqual(lines[1 - expected]);
        await expect(importMeaningEmbeddings(target.manager, file, manifest, 2)).rejects.toThrow(
          'embeddings_content_mismatch',
        );
        await edit({ note: 'restored' });
        expect((await search().expect(200)).body.data[0].word.word).toBe(words[expected]);
      }
      const fork = 'spanishfork';
      await api()
        .post('/api/en/datasets/spanish/fork')
        .set(auth)
        .send({
          name: fork,
          title: fork,
          attribution: 'Fixture',
          license: { spdx: 'CC0-1.0' },
        })
        .expect(202);
      const datasets = app.get(DatasetsService);
      for (let i = 0; i < 200 && datasets.forkProgress(fork).state === 'copying'; i++)
        await new Promise((resolve) => setTimeout(resolve, 25));
      expect(datasets.forkProgress(fork).state).toBe('completed');
      await status(fork).expect(404);
      await api()
        .patch('/api/en/datasets/' + fork + '/visibility')
        .set(auth)
        .send({ is_public: true })
        .expect(200);
      const forkResult = await api()
        .get(endpoint)
        .query({ dataset: fork, query: 'estrella del día' })
        .expect(200);
      expect(forkResult.body.data[0].word.word).toBe('sol');
      expect(forkResult.body.meta.dataset.dataset).toBe(fork);
      // A pinned lexical-only schema cannot use a different dataset's vectors.
      const lexical = 'lexicalonly';
      await api()
        .post('/api/en/datasets')
        .set(auth)
        .send({
          name: lexical,
          title: lexical,
          attribution: 'Fixture',
          license: { spdx: 'CC0-1.0' },
          schema: {
            definition: { name: lexical, entities: [{ id: 'lex', label: 'Lex', fields: [field('lemma')] }] },
          },
        })
        .expect(201);
      await api()
        .patch('/api/en/datasets/' + lexical + '/visibility')
        .set(auth)
        .send({ is_public: true })
        .expect(200);
      const count = calls.length;
      expect((await status(lexical).expect(200)).body.data.reason).toBe('semantic_mapping_unavailable');
      await api().get(endpoint).query({ dataset: lexical, query: 'birds' }).expect(503);
      expect(calls).toHaveLength(count);
      configure('c'.repeat(64));
      expect((await status('russian').expect(200)).body.data.reason).toBe('semantic_vectors_unavailable');
      modelFailure = true;
      expect((await status('spanish').expect(200)).body.data.reason).toBe('semantic_model_unavailable');
      await status('missing').expect(404);
    } finally {
      await rm(directory, { force: true, recursive: true });
    }
  });

  it('rejects invalid inputs before contacting the model', async () => {
    for (const query of [
      { query: ' ' },
      { query: 'x'.repeat(1001) },
      { query: 'birds', limit: 21 },
      { query: 'birds', limit: 0 },
      { query: 'birds', page: 2 },
      { query: 'birds', dataset: 'bad/name' },
    ])
      await api().get(endpoint).query(query).expect(400);
    expect(calls).toHaveLength(0);
  });
  it('fails explicitly for missing compatible vectors, incompatible models and offline inference', async () => {
    process.env.EMBEDDINGS_REVISION = 'c'.repeat(64);
    const absent = await api().get(endpoint).query({ dataset: 'default', query: 'birds' }).expect(503);
    expect(absent.body.message).toBe('semantic_vectors_unavailable');
    expect(calls).toHaveLength(0);
    process.env.EMBEDDINGS_REVISION = profile.revision;
    modelMismatch = true;
    const mismatch = await api().get(endpoint).query({ dataset: 'default', query: 'birds' }).expect(503);
    expect(mismatch.body.message).toBe('semantic_model_incompatible');
    modelMismatch = false;
    modelFailure = true;
    const failed = await api().get(endpoint).query({ dataset: 'default', query: 'birds' }).expect(503);
    expect(failed.body.message).toBe('semantic_model_unavailable');
    await api().get('/api/v1/search').query({ dataset: 'default', search: 'ornithologist' }).expect(200);
  });
  it('shares the existing public rate budget', async () => {
    process.env.PUBLIC_API_RATE_LIMIT = '1/60';
    await api()
      .get('/api/v1/search')
      .set('X-Forwarded-For', '198.51.100.42')
      .query({ dataset: 'default', search: 'bird' })
      .expect(200);
    await api()
      .get(endpoint)
      .set('X-Forwarded-For', '198.51.100.42')
      .query({ dataset: 'default', query: 'birds' })
      .expect(429);
    expect(calls).toHaveLength(0);
    process.env.PUBLIC_API_RATE_LIMIT = '1000/60';
  });
  it('excludes edited and suggested inputs, restores exact reverts, and cascades deleted meanings', async () => {
    const meaning = await seed(ds, 'lifecycle', [1, 0, 0]);
    const current = async (expected: boolean) => {
      const response = await api()
        .get(endpoint)
        .query({ dataset: 'default', query: 'birds', limit: 20 })
        .expect(200);
      expect(response.body.data.some((row: { meaning: { id: number } }) => row.meaning.id === meaning.id)).toBe(
        expected,
      );
      const exported = [];
      for await (const line of currentEmbeddingLines(ds.manager, { ...profile, id: profileId }))
        exported.push(line);
      expect(exported.some((line) => line.meaning_sync_id === meaning.sync_id)).toBe(expected);
    };
    const revertLast = async () => {
      const change = await ds.manager.findOneOrFail(EnChange, {
        where: { headword: 'lifecycle' },
        order: { id: 'DESC' },
      });
      await api()
        .post(`/api/en/changes/${change.id}/revert`)
        .query({ dataset: 'default' })
        .set(auth)
        .expect(200);
    };
    await current(true);
    await api()
      .patch('/api/en/word/meaning')
      .query({ dataset: 'default' })
      .set(auth)
      .send({ id: meaning.id, title: 'Changed title' })
      .expect(200);
    await current(false);
    await revertLast();
    await current(true);
    // These fields are not in the model input and must not invalidate a usable vector.
    await api()
      .patch('/api/en/word/meaning')
      .query({ dataset: 'default' })
      .set(auth)
      .send({ id: meaning.id, examples: ['An example.'] })
      .expect(200);
    await current(true);
    const suggestion = await api()
      .post('/api/v1/suggestions')
      .send({
        dataset: 'default',
        headword: 'lifecycle',
        kind: 'edit',
        edits: [
          { target_type: 'meaning', target_id: meaning.id, changes: { definition: 'A revised definition.' } },
        ],
      })
      .expect(201);
    await api()
      .post(`/api/en/suggestions/${suggestion.body.data.id}/apply`)
      .query({ dataset: 'default' })
      .set(auth)
      .expect(201);
    await current(false);
    await revertLast();
    await current(true);
    // There is no admin rename/POS endpoint; exercise the stored inputs directly.
    await ds.manager.save(EnEntry, { word: 'renamed-lifecycle' });
    await ds.manager.update(EnWord, meaning.word.id, { word: { word: 'renamed-lifecycle' } });
    await current(false);
    await ds.manager.update(EnWord, meaning.word.id, { word: { word: 'lifecycle' } });
    await ds.manager.update(EnWord, meaning.word.id, { part_of_speech: EnPartOfSpeechE.verb });
    await current(false);
    await ds.manager.update(EnWord, meaning.word.id, { part_of_speech: EnPartOfSpeechE.noun });
    await current(true);
    await api()
      .delete(`/api/en/word/meaning/${meaning.id}`)
      .query({ dataset: 'default' })
      .set(auth)
      .expect(200);
    expect(await ds.manager.countBy(EnMeaningEmbedding, { meaning_id: meaning.id })).toBe(0);
    await revertLast();
    // Deletion discards derived data; restoring text never invents a missing vector.
    expect(await ds.manager.countBy(EnMeaningEmbedding, { meaning_id: meaning.id })).toBe(0);
    await current(false);
  });

  it('selects only the exact model generation even when another profile has the same dimensions', async () => {
    const next = { ...profile, revision: 'b'.repeat(64) };
    const id = embeddingProfileId(next);
    await ds.manager.insert(EnEmbeddingProfile, { ...next, id });
    const loaded = await ds.manager.findOneOrFail(EnMeaning, {
      where: { id: mainMeaning.id },
      relations: { word: { word: true } },
    });
    await ds.manager.insert(EnMeaningEmbedding, {
      profile_id: id,
      meaning_id: loaded.id,
      dimensions: 3,
      input_hash: embeddingInputHash(embeddingDocument(loaded)),
      embedding: [0, 1, 0],
    });
    try {
      process.env.EMBEDDINGS_REVISION = next.revision;
      servingRevision = next.revision;
      const response = await api()
        .get(endpoint)
        .query({ dataset: 'default', query: 'birds', limit: 20 })
        .expect(200);
      expect(response.body.meta.profile_id).toBe(id);
      expect(response.body.data).toHaveLength(1);
      expect(response.body.data[0].score).toBeCloseTo(0);
      process.env.EMBEDDINGS_REVISION = 'c'.repeat(64);
      calls.length = 0;
      await api().get(endpoint).query({ dataset: 'default', query: 'birds' }).expect(503);
      expect(calls).toHaveLength(0);
    } finally {
      process.env.EMBEDDINGS_REVISION = profile.revision;
      servingRevision = profile.revision;
    }
  });
  it('keeps readiness and lexical search available without pgvector or a configured model', async () => {
    await ds.query('DROP EXTENSION vector');
    try {
      for (const enabled of ['false', 'true']) {
        process.env.SEMANTIC_SEARCH_ENABLED = enabled;
        await api().get('/api/ready').expect(200);
        await api().get('/api/v1/search').query({ dataset: 'default', search: 'ornithologist' }).expect(200);
        const response = await api()
          .get(endpoint)
          .query({ dataset: 'default', query: 'birds' })
          .expect(enabled === 'true' ? 503 : 404);
        expect(response.body.message).toBe(
          enabled === 'true' ? 'semantic_storage_unavailable' : 'semantic_search_disabled',
        );
      }
      process.env.EMBEDDINGS_REVISION = '';
      const unconfigured = await api().get(endpoint).query({ dataset: 'default', query: 'birds' }).expect(503);
      expect(unconfigured.body.message).toBe('semantic_search_unconfigured');
      expect(calls).toHaveLength(0);
    } finally {
      process.env.EMBEDDINGS_REVISION = profile.revision;
      await ds.query('CREATE EXTENSION vector WITH SCHEMA vector_extension');
    }
  });
});
