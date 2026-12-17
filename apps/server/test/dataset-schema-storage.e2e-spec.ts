import { DatasetsService } from '../src/modules/DatasetsModule/datasets.service';
import { checkIsPostgres } from '../configuration';
import type { SchemaDefinitionT, SchemaFieldT } from '../types/dictionary-schema';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { QueryRecorder } from '../src/bench/query-recorder';
import { findSeqScans, type PlanNodeT } from '../src/bench/explain';
import { createJwt } from '../core/utils/auth';
import { hashLoginString } from '../core/utils/crypto';
import { AppModule } from '../src/modules/AppModule/app.module';
import { Dataset } from '../src/modules/DatasetsModule/entities/dataset.entity';

(checkIsPostgres() ? describe : describe.skip)('dataset-specific physical storage (#697)', () => {
  let app: INestApplication;
  let authorization: string;
  beforeAll(async () => {
    process.env.ADMIN_USERNAME = 'e2e-admin';
    process.env.ADMIN_PASSWORD = 'e2e-password';
    const hash = await hashLoginString('e2e-admin', 'e2e-password');
    authorization = 'Bearer ' + createJwt({ role: 'admin' }, (await hashLoginString('e2e-admin', hash)) + hash);
    app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.listen(0, '127.0.0.1');
    await app.get(DatasetsService).install('default');
  });
  afterAll(async () => {
    await app?.close();
  });

  const field = (id: string, type: SchemaFieldT['type'], extra: Partial<SchemaFieldT> = {}): SchemaFieldT => ({
    id,
    label: id,
    type,
    required: true,
    searchable: true,
    many: false,
    ...extra,
  });
  const definition: SchemaDefinitionT = {
    name: 'Tal grammar',
    entities: [
      {
        id: 'lexeme',
        label: 'Word',
        fields: [
          field('lemma', 'text'),
          field('count', 'integer'),
          field('proper', 'boolean'),
          field('cases', 'object', {
            many: true,
            required: false,
            fields: [
              field('written', 'text'),
              field('case', 'choice', {
                options: [
                  { id: 'dat', label: 'Dative' },
                  { id: 'gen', label: 'Genitive' },
                ],
              }),
            ],
          }),
        ],
      },
    ],
  };
  const terms = (name: string) => ({
    name,
    title: name,
    language: 'qya',
    license: { spdx: 'CC0-1.0' },
    attribution: 'Tal author',
  });
  const spellings = { headword: 'lemma', form: 'written' };
  const values = { lemma: 'tara', count: 3, proper: false, cases: [{ written: 'taras', case: 'gen' }] };
  const base = '/api/en/datasets';

  const archive = async (dataset: string) => {
    const http = request(app.getHttpServer());
    const auth = { Authorization: authorization };
    const exported = await http.get('/api/en/dictionary/export').query({ dataset }).set(auth).expect(200);
    const exportId = JSON.parse(exported.text.trim().split('\n').at(-1)!).exportId;
    expect(exportId).toBeTruthy();
    const zip = await http
      .get('/api/en/dictionary/export/download/' + exportId)
      .query({ dataset })
      .set(auth)
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(zip.body.includes(Buffer.from('schema-records.jsonl'))).toBe(true);
    return zip.body as Buffer;
  };

  it('pins the revision, isolates records and forms, serves their spellings, and removes only the target tables', async () => {
    const http = request(app.getHttpServer());
    const auth = { Authorization: authorization };
    const db = app.get(DataSource);
    const created = await http
      .post(base)
      .set(auth)
      .send({ ...terms('tal_one'), schema: { definition, spellings } })
      .expect(201);
    const { schema } = created.body;
    expect(schema).toMatchObject({ name: definition.name, revision: 1 });
    await http
      .put('/api/schemas/' + schema.id)
      .set(auth)
      .send({ revision: 1, definition: { ...definition, name: 'Tal 2' } })
      .expect(200);
    await http
      .post(base)
      .set(auth)
      .send({ ...terms('tal_two'), schema: { id: schema.id, revision: 1, spellings } })
      .expect(201);
    const brief = {
      ...definition,
      entities: [{ ...definition.entities[0]!, fields: [field('lemma', 'text')] }],
    };
    await http
      .post(base)
      .set(auth)
      .send({ ...terms('tal_short'), schema: { definition: brief } })
      .expect(201);
    const list = await http.get(base).set(auth).expect(200);
    expect(list.body.datasets.find((d: { name: string }) => d.name === 'tal_one')).toMatchObject({
      schema,
      language: 'qya',
    });
    const saved = await http.get('/api/schemas').set(auth).expect(200);
    expect(saved.body.find((s: { id: number }) => s.id === schema.id).datasets).toEqual([
      { name: 'tal_one', revision: 1 },
      { name: 'tal_two', revision: 1 },
    ]);
    for (const name of ['tal_one', 'tal_two']) {
      const url = base + '/' + name + '/records/lexeme';
      await http.post(url).send({ values }).expect(401);
      await http.post(url).set(auth).send({ values }).expect(201, { id: 1, values });
      await http
        .patch(base + '/' + name + '/visibility')
        .set(auth)
        .send({ is_public: true })
        .expect(200);
      const search = await http.get('/api/v1/search').query({ dataset: name, search: 'taras' }).expect(200);
      expect(search.body.data).toContainEqual(
        expect.objectContaining({ word: 'tara', part_of_speech: 'unclassified' }),
      );
    }
    const grouped = await http
      .get('/api/v1/search/datasets')
      .query({ search: 'taras', datasets: ['tal_one', 'tal_two'] })
      .expect(200);
    expect(
      grouped.body.data.map((group: { dataset: string; status: string; data: unknown[] }) => [
        group.dataset,
        group.status,
        group.data.length,
      ]),
    ).toEqual([
      ['tal_one', 'ok', 1],
      ['tal_two', 'ok', 1],
    ]);
    const tal = await app.get(DatasetsService).reader(await app.get(DatasetsService).find('tal_two'));
    const [form] = await tal.query("SELECT id FROM en_words WHERE word='taras'");
    const first = base + '/tal_one/records/lexeme/1';
    await http
      .put(first)
      .set(auth)
      .send({ values: { ...values, count: '6' } })
      .expect(400);
    await http
      .put(first)
      .set(auth)
      .send({ values: { ...values, count: 9, cases: [] } })
      .expect(200);
    await http
      .get(first)
      .set(auth)
      .expect(200, { id: 1, values: { ...values, count: 9, cases: [] } });
    await http
      .get(base + '/tal_two/records/lexeme/1')
      .set(auth)
      .expect(200, { id: 1, values });
    const forkTerms = {
      name: 'tal_copy',
      title: 'Tal copy',
      attribution: 'Tal author',
      license: { spdx: 'CC0-1.0' },
    };
    await http
      .post(base + '/tal_two/fork')
      .set(auth)
      .send(forkTerms)
      .expect(202);
    for (
      let poll = 0;
      poll < 100 && app.get(DatasetsService).forkProgress('tal_copy').state === 'copying';
      poll++
    )
      await new Promise((resolve) => setTimeout(resolve, 25));
    expect(
      (
        await http
          .get(base + '/tal_copy/fork-status')
          .set(auth)
          .expect(200)
      ).body.state,
    ).toBe('completed');
    await http
      .get(base + '/tal_copy/records/lexeme/1')
      .set(auth)
      .expect(200, { id: 1, values });
    const forkRecord = base + '/tal_copy/records/lexeme/1';
    const parentRecord = base + '/tal_two/records/lexeme/1';
    const updateCount = (route: string, count: number) =>
      http
        .put(route)
        .set(auth)
        .send({ values: { ...values, count } })
        .expect(200);
    await updateCount(forkRecord, 9);
    await updateCount(parentRecord, 5);
    await http
      .get(base + '/tal_two/word-records/' + form.id)
      .set(auth)
      .expect(200, { entity: 'lexeme', id: 1, values: { ...values, count: 5 } });
    const reconciliation = base + '/tal_copy/reconciliation';
    const prepared = await http
      .post(reconciliation + '/parent')
      .set(auth)
      .send({ source: 'tal_two' })
      .expect((res) => {
        if (res.status !== 201) throw new Error(JSON.stringify(res.body));
      });
    const plan = reconciliation + '/' + prepared.body.id;
    const items = await http
      .get(plan + '/items')
      .set(auth)
      .expect(200);
    const item = items.body.items.find((row: { remaining: number }) => row.remaining);
    expect(item.comparison.conflicts.map((c: { path: string[] }) => c.path)).toContainEqual([
      'values',
      'count',
    ]);
    await http
      .post(plan + '/decisions')
      .set(auth)
      .send({
        headword: item.headword,
        version: item.version,
        decisions: item.comparison.conflicts.map((c: { path: string[] }) => ({
          path: c.path,
          choice: 'incoming',
        })),
      })
      .expect(200);
    await http
      .post(plan + '/apply')
      .set(auth)
      .expect(200);
    await http
      .get(forkRecord)
      .set(auth)
      .expect(200, { id: 1, values: { ...values, count: 5 } });
    await updateCount(parentRecord, 3);
    await http
      .post(base + '/tal_copy/records/lexeme')
      .set(auth)
      .send({ values: { ...values, lemma: 'another' } })
      .expect(201)
      .expect((r) => expect(r.body.id).toBe(2));
    await http
      .delete(base + '/tal_copy/records/lexeme/1')
      .set(auth)
      .expect(200);
    await http
      .get(base + '/tal_two/records/lexeme/1')
      .set(auth)
      .expect(200, { id: 1, values });
    const originalArchive = await archive('tal_two');
    await updateCount(parentRecord, 12);
    const updatedArchive = await archive('tal_two');
    const { id } = await db.manager.findOneByOrFail(Dataset, { name: 'tal_two' });
    const { id: short } = await db.manager.findOneByOrFail(Dataset, { name: 'tal_short' });
    expect(await db.query('SELECT f2 FROM public.vbh_ds_' + id + '_t2 WHERE f2=$1', ['gen'])).toEqual([
      { f2: 'gen' },
    ]);
    expect(
      await db.query(
        "SELECT format_type(atttypid, atttypmod) AS type FROM pg_attribute WHERE attrelid=$1::regclass AND attname IN ('f2','f3') ORDER BY attname",
        ['public.vbh_ds_' + id + '_t1'],
      ),
    ).toEqual([{ type: 'integer' }, { type: 'boolean' }]);
    expect(await db.query('SELECT to_regclass($1) AS absent', ['public.vbh_ds_' + short + '_t2'])).toEqual([
      { absent: null },
    ]);
    expect(
      await db.query(
        "SELECT count(*)::int AS fks FROM pg_constraint WHERE contype='f' AND conrelid=$1::regclass AND confrelid=$2::regclass",
        ['public.vbh_ds_' + id + '_t2', 'public.vbh_ds_' + id + '_t1'],
      ),
    ).toEqual([{ fks: 1 }]);
    await http
      .delete(base + '/tal_two')
      .set(auth)
      .expect(200);
    expect(await db.query('SELECT to_regclass($1) AS absent', ['public.vbh_ds_' + id + '_t1'])).toEqual([
      { absent: null },
    ]);
    await http
      .post(base)
      .set(auth)
      .send({ ...terms('tal_two'), schema: { id: schema.id, revision: 1, spellings } })
      .expect(201);
    const restore = (file: Buffer) =>
      http
        .post('/api/en/dictionary/import/upload')
        .set(auth)
        .field('dataset', 'tal_two')
        .attach('archive', file, 'dataset.zip')
        .expect(201);
    const imported = await restore(originalArchive);
    expect(imported.text).not.toContain('"error"');
    await http.get(parentRecord).set(auth).expect(200, { id: 1, values });
    const restoring = await restore(updatedArchive);
    const update = JSON.parse(restoring.text.trim().split('\n').at(-1)!);
    expect(update.reconciliation_plan).toEqual(expect.any(String));
    const review = base + '/tal_two/reconciliation/' + update.reconciliation_plan;
    await http
      .post(review + '/apply')
      .set(auth)
      .expect(200);
    await http
      .get(parentRecord)
      .set(auth)
      .expect(200, { id: 1, values: { ...values, count: 12 } });
    const reader = await app.get(DatasetsService).reader(await app.get(DatasetsService).find('tal_two'));
    const histories = await reader.query(
      "SELECT diff,contribution FROM en_changes WHERE headword='tara' ORDER BY id",
    );
    expect(
      histories.some(
        (change: { diff: { schema_record?: { after?: { count?: number } } }; contribution: unknown }) =>
          change.diff.schema_record?.after?.count === 12 && change.contribution,
      ),
    ).toBe(true);
    await http.get(first).set(auth).expect(200);
  });

  it('serves typed public fields from the selected dictionary and its pinned revision (#705)', async () => {
    const http = request(app.getHttpServer());
    const auth = { Authorization: authorization };
    const full = 'fields_full',
      brief = 'fields_brief';
    const route = (dataset: string, word = 'tara') =>
      '/api/v1/words/' + word + '/datasets/' + dataset + '/fields';
    const visibility = (dataset: string, is_public: boolean) =>
      http
        .patch(base + '/' + dataset + '/visibility')
        .set(auth)
        .send({ is_public })
        .expect(200);
    const created = await http
      .post(base)
      .set(auth)
      .send({ ...terms(full), schema: { definition, spellings } })
      .expect(201);
    const { id } = created.body.schema;
    const cases = [
      { written: 'taras', case: 'gen' },
      { written: 'tarai', case: 'dat' },
    ];
    const record = { ...values, count: 0, cases };
    await http
      .post(base + '/' + full + '/records/lexeme')
      .set(auth)
      .send({ values: record })
      .expect(201);
    await http.get(route(full)).expect(404);
    await http.get(route('missing_fields')).expect(404);
    await visibility(full, true);
    const revisionTwo = {
      ...definition,
      name: 'Short grammar',
      entities: [{ ...definition.entities[0], fields: [field('lemma', 'text', { label: 'Citation form' })] }],
    };
    await http
      .put('/api/schemas/' + id)
      .set(auth)
      .send({ revision: 1, definition: revisionTwo })
      .expect(200);
    await http
      .post(base)
      .set(auth)
      .send({ ...terms(brief), schema: { id, revision: 2 } })
      .expect(201);
    await http
      .post(base + '/' + brief + '/records/lexeme')
      .set(auth)
      .send({ values: { lemma: 'tara' } })
      .expect(201);
    await visibility(brief, true);
    const original = await http.get(route(full)).expect(200);
    const inflected = await http.get(route(full, 'taras')).expect(200);
    expect(inflected.body).toEqual(original.body);
    expect(original.body.data).toHaveLength(1);
    expect(original.body.data[0]).toMatchObject({
      source: full,
      modified: true,
      word: 'tara',
      entity: 'lexeme',
      values: record,
      contributions: expect.any(Array),
      licenses: expect.any(Array),
    });
    expect(original.body.meta).toMatchObject({
      dataset: full,
      license: 'CC0-1.0',
      attribution: 'Tal author',
      schema: {
        id,
        revision: 1,
        name: definition.name,
        entities: [
          {
            id: 'lexeme',
            headword_field: 'lemma',
            form_field: 'written',
            fields: expect.arrayContaining([
              {
                id: 'cases',
                label: 'cases',
                type: 'object',
                many: true,
                fields: [
                  { id: 'written', label: 'written', type: 'text', many: false },
                  {
                    id: 'case',
                    label: 'case',
                    type: 'choice',
                    many: false,
                    options: [
                      { id: 'dat', label: 'Dative' },
                      { id: 'gen', label: 'Genitive' },
                    ],
                  },
                ],
              },
            ]),
          },
        ],
      },
    });
    const short = await http.get(route(brief)).expect(200);
    expect(short.body.data[0].values).toEqual({ lemma: 'tara' });
    expect(short.body.meta.schema).toEqual({
      id,
      revision: 2,
      name: revisionTwo.name,
      entities: [
        {
          id: 'lexeme',
          label: 'Word',
          headword_field: 'lemma',
          fields: [{ id: 'lemma', label: 'Citation form', type: 'text', many: false }],
        },
      ],
    });
    await http.get(route(brief, 'taras')).expect(404);
    await http.get(route(full)).set('If-None-Match', original.headers.etag!).expect(304);
    await visibility(full, false);
    await http.get(route(full)).set('If-None-Match', original.headers.etag!).expect(404);
  });

  it('stores repeated scalars and forward relationships with dataset-local foreign keys', async () => {
    const http = request(app.getHttpServer());
    const auth = { Authorization: authorization };
    const schema: SchemaDefinitionT = {
      name: 'Linked entries',
      entities: [
        {
          id: 'word',
          label: 'Word',
          fields: [
            field('head', 'text'),
            field('rating', 'number'),
            field('notes', 'text', { many: true }),
            field('class', 'relation', { target: 'category' }),
          ],
        },
        {
          id: 'category',
          label: 'Category',
          fields: [
            field('code', 'text'),
            field('metadata', 'object', { required: false, fields: [field('official', 'boolean')] }),
          ],
        },
      ],
    };
    await http
      .post(base)
      .set(auth)
      .send({ ...terms('tal_links'), schema: { definition: schema } })
      .expect(201);
    const route = base + '/tal_links/records';
    const values = { head: 'tara', rating: 0.5, notes: ['first', 'second'], class: 1 };
    await http
      .post(route + '/word')
      .set(auth)
      .send({ values })
      .expect(400);
    await http
      .post(route + '/category')
      .set(auth)
      .send({ values: { code: 'noun', metadata: { official: false } } })
      .expect(201);
    const record = await http
      .post(route + '/word')
      .set(auth)
      .send({ values })
      .expect(201);
    await http
      .get(route + '/word/' + record.body.id)
      .set(auth)
      .expect(200, { id: record.body.id, values });
    await http
      .delete(route + '/category/1')
      .set(auth)
      .expect(400);
    await http
      .get(route + '/category/1')
      .set(auth)
      .expect(200, { id: 1, values: { code: 'noun', metadata: { official: false } } });
    const savedArchive = await archive('tal_links');
    await http
      .delete(route + '/word/' + record.body.id)
      .set(auth)
      .expect(200);
    await http
      .delete(route + '/category/1')
      .set(auth)
      .expect(200);
    await http
      .delete(base + '/tal_links')
      .set(auth)
      .expect(200);
    await http
      .post(base)
      .set(auth)
      .send({ ...terms('tal_links'), schema: { definition: schema } })
      .expect(201);
    const target = await app.get(DatasetsService).find('tal_links');
    const reader = await app.get(DatasetsService).reader(target);
    const table = 'public.vbh_ds_' + target.id + '_t3';
    await reader.query("SELECT setval(pg_get_serial_sequence($1,'id'),40)", [table]);
    const imported = await http
      .post('/api/en/dictionary/import/upload')
      .set(auth)
      .field('dataset', 'tal_links')
      .attach('archive', savedArchive, 'dataset.zip')
      .expect(201);
    expect(imported.text).not.toContain('"error"');
    await http
      .get(route + '/word/1')
      .set(auth)
      .expect(200, { id: 1, values: { ...values, class: 41 } });
    const [category] = await reader.query('SELECT sync_id FROM ' + table + ' WHERE id=41');
    const [change] = await reader.query("SELECT diff FROM en_changes WHERE headword='tara' ORDER BY id");
    expect(change.diff.schema_record.after.class).toEqual(category.sync_id);
  });

  it('rolls back registry, inline revision and earlier DDL, then accepts a corrected retry', async () => {
    const http = request(app.getHttpServer());
    const auth = { Authorization: authorization };
    const db = app.get(DataSource);
    const body = terms('tal_retry');
    await http
      .post(base)
      .set(auth)
      .send({ ...body, schema: { id: 2147483647, revision: 1 } })
      .expect(400);
    const schemas = await db.query('SELECT id FROM dataset_schemas ORDER BY id');
    const tables = () =>
      db.query(
        "SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename LIKE 'vbh_ds_%' ORDER BY tablename",
      );
    const previous = await tables();
    // Exceed PostgreSQL's column limit on the second entity, after creating the first table.
    const invalid = {
      ...definition,
      entities: [
        ...definition.entities,
        {
          id: 'oversize',
          label: 'oversize',
          fields: Array.from({ length: 1601 }, (_, i) => field('wide' + i, 'integer')),
        },
      ],
    };
    await expect(
      app.get(DatasetsService).create({ ...body, schema: { definition: invalid } }),
    ).rejects.toThrow();
    expect(await tables()).toEqual(previous);
    expect(await db.query('SELECT id FROM dataset_schemas ORDER BY id')).toEqual(schemas);
    expect(await db.manager.findOneBy(Dataset, { name: body.name })).toBeNull();
    await http
      .post(base)
      .set(auth)
      .send({ ...body, schema: { definition, spellings } })
      .expect(201);
  });

  it('filters a single matched spelling against each pinned revision before pagination (#712)', async () => {
    const http = request(app.getHttpServer());
    const auth = { Authorization: authorization };
    const create = (name: string, schema: object) =>
      http
        .post(base)
        .set(auth)
        .send({ ...terms(name), schema })
        .expect(201);
    const open = (name: string) =>
      http
        .patch(base + '/' + name + '/visibility')
        .set(auth)
        .send({ is_public: true })
        .expect(200);
    const write = (name: string, values: object, entity = 'lexeme') =>
      http
        .post(base + '/' + name + '/records/' + entity)
        .set(auth)
        .send({ values })
        .expect(201);
    const grammar = structuredClone(definition);
    grammar.name = 'Search grammar';
    const fields = grammar.entities[0]!.fields;
    const cases = fields.find((f) => f.id === 'cases')!.fields!;
    cases.push(
      field('number', 'choice', {
        options: [
          { id: 'sg', label: 'Singular' },
          { id: 'pl', label: 'Plural' },
        ],
      }),
    );
    fields.push(
      field('pos', 'choice', {
        options: [
          { id: 'nom', label: 'Nominal' },
          { id: 'act', label: 'Action' },
        ],
      }),
      field('generated', 'boolean'),
      field('weight', 'number'),
      field('dialect', 'text'),
      field('note', 'text', { searchable: false }),
    );
    grammar.entities.push({
      id: 'phrases',
      label: 'Phrases',
      fields: [field('phrases-phrase', 'text'), field('fixed', 'boolean')],
    });
    const first = 'search_first',
      second = 'search_second',
      brief = 'search_brief';
    const {
      body: { schema },
    } = await create(first, { definition: grammar, spellings });
    cases[1]!.options![1]!.label = 'Possessive';
    await http
      .put('/api/schemas/' + schema.id)
      .set(auth)
      .send({ revision: 1, definition: grammar })
      .expect(200);
    await create(second, { id: schema.id, revision: 2, spellings });
    await create(brief, {
      definition: {
        name: 'Search without forms',
        entities: [{ id: 'lexeme', label: 'Word', fields: [field('lemma', 'text')] }],
      },
    });
    const row = {
      ...values,
      pos: 'nom',
      weight: 1.25,
      dialect: 'West=1',
      note: 'internal',
      generated: false,
      cases: [
        { written: 'taras', case: 'gen', number: 'sg' },
        { written: 'doru', case: 'dat', number: 'pl' },
      ],
    };
    for (const name of [first, second]) {
      await write(name, row);
      await open(name);
    }
    await write(brief, { lemma: 'taras' });
    await write(first, { 'phrases-phrase': 'tara rose', fixed: true }, 'phrases');
    await write(first, { ...row, lemma: 'tarax', cases: [{ written: 'tarass', case: 'gen', number: 'sg' }] });
    const search = (filter: string | string[], term = 'taras') =>
      http.get('/api/v1/search').query({ dataset: first, search: term, filter });
    const filter = ['case=gen', 'number=sg', 'pos=nom', 'count=3', 'proper=false'];
    const grouped = (datasets: string[], extra: object = {}) =>
      http.get('/api/v1/search/datasets').query({ search: 'taras', datasets, filter, limit: 1, ...extra });
    await grouped([first, brief]).expect(404);
    await open(brief);
    await grouped([first, brief]).expect(400);
    const all = await grouped([second, first]).expect(200);
    expect(all.body.data).toMatchObject(
      [first, second].map((dataset, i) => ({
        dataset,
        status: 'ok',
        meta: {
          has_more: i === 0,
          search_schema: {
            id: schema.id,
            revision: i + 1,
            fields: expect.arrayContaining([
              expect.objectContaining({
                id: 'case',
                scope: 'form',
                options: expect.arrayContaining([{ id: 'gen', label: i ? 'Possessive' : 'Genitive' }]),
              }),
            ]),
          },
        },
        data: [
          {
            id: 1,
            word: 'tara',
            schema_match: {
              entity: 'lexeme',
              fields: { pos: 'nom', proper: false },
              form: { id: 2, word: 'taras', fields: { case: 'gen', number: 'sg' } },
            },
          },
        ],
      })),
    );
    expect(all.body.data[0].data[0].schema_match.fields).not.toHaveProperty('generated');
    const page = await grouped([first, second], { page: 2 }).expect(200);
    expect(page.body.data).toMatchObject([
      { data: [{ word: 'tarax' }], meta: { has_more: false } },
      { data: [] },
    ]);
    const db = app.get(DataSource);
    const logger = db.logger;
    const recorder = new QueryRecorder();
    recorder.attach(db);
    recorder.start();
    try {
      const detailed = await http
        .get('/api/v1/search/detailed')
        .query({ dataset: first, search: 'taras', filter })
        .expect(200);
      expect(detailed.body.data[0].schema_match).toEqual(all.body.data[0].data[0].schema_match);
    } finally {
      db.logger = logger;
    }
    const statements = recorder.stop().filter((q) => q.sql.includes(' attr WHERE attr.word_id'));
    expect(statements.length).toBeGreaterThan(0);
    await db.transaction(async (em) => {
      // The fixture is tiny. Verify an index path is available on both typed tables.
      await em.query('SET LOCAL enable_seqscan = off');
      for (const q of statements) {
        const [row] = await em.query('EXPLAIN (FORMAT JSON) ' + q.sql, q.parameters);
        const plan: PlanNodeT = row['QUERY PLAN'][0].Plan;
        expect(findSeqScans(plan, q.sql, ['en_t1', 'en_t2', 'en_words', 'en_entries'])).toEqual([]);
      }
    });
    const plain = await http.get('/api/v1/search').query({ dataset: second, search: 'taras' }).expect(200);
    expect(plain.body.data[0].schema_match.form.fields.case).toBe('gen');
    expect((await search(['case=gen', 'number=pl']).expect(200)).body.data).toEqual([]);
    expect((await search('pos=act').expect(200)).body.data).toEqual([]);
    expect((await search('pos=nom', 'tara').expect(200)).body.data[0].schema_match).not.toHaveProperty('form');
    expect((await search('fixed=true', 'tara rose').expect(200)).body.data[0]).toMatchObject({
      word: 'tara rose',
      schema_match: { entity: 'phrases', fields: { fixed: true } },
    });
    const scalar = await search(['weight=1.25', 'dialect=West=1'], 'aras').expect(200);
    expect(scalar.body.data[0].schema_match.form.word).toBe('taras');
    expect(scalar.body.data[0].schema_match.fields).not.toHaveProperty('note');
    expect((await search("dialect=x' OR true --").expect(200)).body.data).toEqual([]);
    const fuzzy = await search('case=gen', 'taraz').expect(200);
    expect(fuzzy.body.meta.fuzzy).toBe(true);
    expect(fuzzy.body.data[0].schema_match.form.fields.case).toBe('gen');
    for (const bad of [
      'weight=NaN',
      'note=internal',
      'count=2147483648',
      'case=Genitive',
      'proper=0',
      'count=3.1',
      'unknown=x',
      'generated=true',
      'case=',
      ['case=gen', 'case=dat'],
    ]) {
      await search(bad).expect(400);
    }
  });

  it('finds inflections, filters missing fields and isolates atomic edits, reviews and reverts', async () => {
    const http = request(app.getHttpServer());
    const auth = { Authorization: authorization };
    const route = (name: string) => base + '/' + name + '/records/lexeme';
    const url = route('tal_review');
    const second = route('tal_other');
    const created = await http
      .post(base)
      .set(auth)
      .send({
        ...terms('tal_review'),
        schema: { definition: { ...definition, name: 'Reviewed grammar' }, spellings },
      })
      .expect(201);
    const { id, revision } = created.body.schema;
    await http
      .post(base)
      .set(auth)
      .send({ ...terms('tal_other'), schema: { id, revision, spellings } })
      .expect(201);
    for (const path of [url, second]) await http.post(path).set(auth).send({ values }).expect(201);
    await http
      .post(url)
      .set(auth)
      .send({ values: { ...values, lemma: 'another phrase', cases: [] } })
      .expect(201);
    const stats = await http
      .get(url + '/stats')
      .set(auth)
      .expect(200);
    expect(stats.body.total).toBe(2);
    expect(stats.body.fields.filter((f: { empty: number }) => f.empty)).toEqual([{ id: 'cases', empty: 1 }]);
    await http
      .get(url + '?q=TARAS')
      .set(auth)
      .expect(200, { records: [{ id: 1, label: 'tara' }], next: null });
    await http
      .get(url + '?missing=cases')
      .set(auth)
      .expect(200, { records: [{ id: 2, label: 'another phrase' }], next: null });
    await http
      .get(url + '?missing=word_level')
      .set(auth)
      .expect(400);
    const common = await http.get('/api/en/statistics?dataset=tal_review').set(auth).expect(200);
    expect(common.body.by_word_level).toEqual([]);
    const selection = { schema_id: id, revision, fields: ['proper', 'cases'], ids: [1] };
    await http
      .post(url + '/selection')
      .set(auth)
      .send(selection)
      .expect(201, [{ id: 1, values: { proper: false, cases: values.cases } }]);
    for (const patch of [{ revision: 3 }, { fields: ['word_level'] }, { ids: [] }])
      await http
        .post(url + '/selection')
        .set(auth)
        .send({ ...selection, ...patch })
        .expect(400);
    await http.get('/api/en/statistics/issues?dataset=tal_review').set(auth).expect(409);
    const activity = async (path = url) =>
      (
        await http
          .get(path + '/1/activity')
          .set(auth)
          .expect(200)
      ).body;
    const review = { token: (await activity()).token, checked: true };
    await http
      .post(url + '/1/review')
      .set(auth)
      .send(review)
      .expect(201);
    expect((await activity()).checked).toBe(true);
    await http
      .post(second + '/1/review')
      .set(auth)
      .send(review)
      .expect(409);
    const bulk = { schema_id: id, revision, field: 'proper', ids: [1, 2], value: true };
    for (const patch of [{ revision: 2 }, { field: 'word_level' }, { value: 'false' }, { ids: [1, 1] }])
      await http
        .post(url + '/bulk')
        .set(auth)
        .send({ ...bulk, ...patch })
        .expect(400);
    await http
      .post(url + '/bulk')
      .set(auth)
      .send({ ...bulk, ids: [1, 999] })
      .expect(404);
    expect((await activity()).values).toEqual(values);
    await http
      .post(url + '/bulk')
      .set(auth)
      .send(bulk)
      .expect(201);
    const changed = await activity();
    expect(changed.checked).toBe(false);
    expect(changed.history[0]).toMatchObject({
      before: values,
      after: { ...values, proper: true },
      canRevert: true,
    });
    await http
      .post(url + '/1/review')
      .set(auth)
      .send(review)
      .expect(409);
    const revert = '/revert/' + changed.history[0].id;
    await http
      .post(url + '/2' + revert)
      .set(auth)
      .expect(409);
    await http
      .post(url + '/1' + revert)
      .set(auth)
      .expect(201);
    await http
      .post(url + '/1' + revert)
      .set(auth)
      .expect(409);
    expect(await activity()).toMatchObject({ values, checked: true });
    expect(await activity(second)).toMatchObject({ values, checked: false });
    await http
      .post(url + '/bulk')
      .set(auth)
      .send({ ...bulk, value: false })
      .expect(201);
    await http
      .get(url + '/2')
      .set(auth)
      .expect(200, { id: 2, values: { ...values, lemma: 'another phrase', cases: [] } });
    await http
      .delete(base + '/tal_other')
      .set(auth)
      .expect(200);
    await http
      .get(second + '/stats')
      .set(auth)
      .expect(404);
  });

  it('applies only current, mapped suggestions to a word without forms', async () => {
    const http = request(app.getHttpServer());
    const auth = { Authorization: authorization };
    const name = 'tal_plain';
    const path = base + '/' + name;
    const url = path + '/records/lexeme';
    const plain = {
      name: 'Plain dictionary',
      entities: [
        {
          id: 'lexeme',
          label: 'Word',
          fields: [field('lemma', 'text'), field('lexeme-description', 'text', { required: false })],
        },
      ],
    };
    await http
      .post(base)
      .set(auth)
      .send({ ...terms(name), schema: { definition: plain, spellings: { headword: 'lemma' } } })
      .expect(201);
    await http
      .post(url)
      .set(auth)
      .send({ values: { lemma: 'tara' } })
      .expect(201);
    await http
      .patch(path + '/visibility')
      .set(auth)
      .send({ is_public: true })
      .expect(200);
    const propose = async (changes: Record<string, string>) => {
      const response = await http
        .post('/api/v1/suggestions')
        .send({
          dataset: name,
          headword: 'tara',
          kind: 'edit',
          edits: [{ target_type: 'word', target_id: 1, changes }],
        })
        .expect(201);
      return '/api/en/suggestions/' + response.body.data.id + '/apply?dataset=' + name;
    };
    const stale = await propose({ description: 'late' });
    await http
      .post(await propose({ transcription: 'unsupported' }))
      .set(auth)
      .expect(400);
    await http
      .post(await propose({ description: 'new' }))
      .set(auth)
      .expect(201);
    await http.post(stale).set(auth).expect(400);
    await http
      .get(url + '/1')
      .set(auth)
      .expect(200, { id: 1, values: { lemma: 'tara', 'lexeme-description': 'new' } });
  });
});
