import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { createJwt } from '../core/utils/auth';
import { hashLoginString } from '../core/utils/crypto';
import { datasetOrigin } from '../core/utils/provenance';
import { Dataset } from '../src/modules/DatasetsModule/entities/dataset.entity';
import { AppModule } from '../src/modules/AppModule/app.module';
import { migrations } from '../src/db/migrations';
import { datasetMigrations } from '../src/db/dataset-migrations';
import { migrations as historical } from '../src/db/migrations/v1';
import { DB_ENTITIES } from '../src/db/typeorm-options';
import { convertLegacyDatabase } from '../src/db/legacy-conversion/convert';
import { seedLegacyDatasets } from './harness/legacy-datasets';

describe('operator-run v1 to v2 conversion', () => {
  const previous = { ...process.env };
  let admin: DataSource;
  beforeAll(async () => {
    admin = await new DataSource({ type: 'postgres', url: process.env.DATABASE_URL }).initialize();
  });
  afterAll(async () => {
    await admin?.destroy();
  });

  const databases: DataSource[] = [];
  const names: string[] = [];
  async function database(legacy = false) {
    const name = 'vbh_convert_' + randomUUID().replaceAll('-', '');
    await admin.query('CREATE DATABASE "' + name + '"');
    names.push(name);
    const url = new URL(previous.DATABASE_URL!);
    url.pathname = '/' + name;
    const db = await new DataSource({
      type: 'postgres',
      url: url.toString(),
      entities: legacy ? DB_ENTITIES.filter((e) => e.name !== 'DatasetSchemaBinding') : DB_ENTITIES,
      migrations,
    }).initialize();
    databases.push(db);
    return db;
  }
  afterEach(async () => {
    for (const key of ['DATABASE_URL', 'UPDATE_CHECK', 'DICTIONARY_AUTO_IMPORT']) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
    for (const db of databases) await db.destroy();
    for (const name of names) await admin.query('DROP DATABASE "' + name + '"');
    names.length = databases.length = 0;
  });

  it.each(['namespaces', 'shared'])(
    'preserves %s data and named API access after a rollback and retry',
    async (layout) => {
      const source = await database(true);
      const target = await database();
      await seedLegacyDatasets(source);
      await source.query(`UPDATE ds_fork.en_meanings SET examples='[0:1]={"first","second"}'::text[]`);
      const parent = await source.manager.findOneByOrFail(Dataset, { name: 'parent' });
      const origins = JSON.stringify([
        {
          ...datasetOrigin(parent),
          acquisitions: [{ id: randomUUID(), method: 'fork', recorded_at: '2026-01-01T00:00:00Z' }],
        },
      ]);
      await source.query('UPDATE ds_fork.en_words SET origins=$1 WHERE id=42', [origins]);
      await source.query(
        "UPDATE datasets SET version='v1-local',license_text='terms',origins=$1 WHERE name='fork'",
        [origins],
      );
      if (layout === 'shared') {
        await source.transaction(async (em) => {
          for (const M of historical.filter((m) => Number(m.name.slice(-13)) >= 1795600000000))
            await new M().up(em.queryRunner!);
        });
        await source.query("INSERT INTO dataset_schemas(name,revision) VALUES ('My schema',1)");
        await source.query(
          `INSERT INTO dataset_schema_revisions VALUES (1,1,'{"name":"My schema","entities":[]}')`,
        );
      } else {
        await source.query("SELECT setval(pg_get_serial_sequence('ds_fork.en_pronunciations','id'),31,false)");
        await source.query(`CREATE TABLE public.dictionary_en_content_reviews AS
          SELECT 2 AS dataset_id,r.* FROM ds_parent.en_content_reviews r`);
        await source.query(
          `INSERT INTO public.dictionary_en_content_reviews
          SELECT 2,scope,$1,content,checked_at FROM ds_parent.en_content_reviews`,
          [randomUUID()],
        );
      }
      const physical = (table: string) =>
        layout === 'shared' ? 'public.dictionary_' + table + ' WHERE dataset_id=3' : 'ds_fork.' + table;
      const records = (db: DataSource, sql: string) =>
        db.query('SELECT * FROM (' + sql + ') t ORDER BY to_jsonb(t)::text');
      const original = async (table: string) =>
        (await records(source, 'SELECT * FROM ' + physical(table))).map(
          ({ dataset_id: _owner, ...data }) => data,
        );
      await expect(convertLegacyDatabase(source, source)).rejects.toThrow('empty');
      await target.query('CREATE SCHEMA occupied');
      await target.query('CREATE TABLE occupied.keep (id int)');
      await expect(convertLegacyDatabase(source, target)).rejects.toThrow('occupied.keep');
      await target.query('DROP TABLE occupied.keep');
      await expect(
        convertLegacyDatabase(source, target, (s) => {
          if (s === 'fork.en_words: 2') throw new Error('interrupted');
        }),
      ).rejects.toThrow('interrupted');
      expect(await target.query("SELECT to_regclass('public.datasets') AS registry")).toEqual([
        { registry: null },
      ]);
      const meanings = layout === 'shared' ? 'public.dictionary_en_meanings' : 'ds_fork.en_meanings';
      await source.query('ALTER TABLE ' + meanings + ' ADD COLUMN unmapped text');
      await expect(convertLegacyDatabase(source, target)).rejects.toThrow('Unmapped columns');
      expect(await target.query("SELECT to_regclass('public.datasets') AS registry")).toEqual([
        { registry: null },
      ]);
      await source.query('ALTER TABLE ' + meanings + ' DROP COLUMN unmapped');
      const result = await convertLegacyDatabase(source, target);
      expect(result.layout).toBe(layout);
      expect(result.activeDataset).toBe('parent');
      expect(
        await target.query(
          "SELECT attname FROM pg_stats WHERE schemaname='public' AND tablename='vbh_ds_3_words' AND attname='word'",
        ),
      ).toEqual([{ attname: 'word' }]);
      expect(
        await target.query('SELECT array_lower(examples,1) AS lower FROM public.vbh_ds_3_meanings'),
      ).toEqual([{ lower: 0 }]);
      expect(result.datasets.map((d) => d.name)).toEqual(['default', 'parent', 'fork']);
      for (const table of [
        'en_changes',
        'en_words',
        'en_content_reviews',
        'en_meaning_embeddings',
        'en_embedding_profiles',
        'reconciliation_identity',
        'reconciliation_baselines',
        'reconciliation_plans',
        'reconciliation_items',
        'reconciliation_embeddings',
      ]) {
        const rows = await original(table);
        expect(rows.length).toBeGreaterThan(0);
        expect(await records(target, 'SELECT * FROM public.vbh_ds_3_' + table.replace(/^en_/, ''))).toEqual(
          rows,
        );
      }
      expect(
        await target.query("SELECT nextval(pg_get_serial_sequence('vbh_ds_3_words','id'))::int AS id"),
      ).toEqual([{ id: 102 }]);
      expect(
        await target.query('SELECT own,is_public,version,license_text,origins FROM datasets WHERE id=3'),
      ).toEqual([{ own: true, is_public: false, version: 'v1-local', license_text: 'terms', origins }]);
      if (layout === 'namespaces') {
        expect(result.datasets[1].tables.en_content_reviews).toBe(2);
        expect(
          await target.query(
            "SELECT nextval(pg_get_serial_sequence('vbh_ds_3_pronunciations','id'))::int AS id",
          ),
        ).toEqual([{ id: 31 }]);
      }
      if (layout === 'shared')
        expect(await target.query('SELECT name FROM dataset_schemas WHERE template_key IS NULL')).toEqual([
          { name: 'My schema' },
        ]);
      await expect(convertLegacyDatabase(source, target)).rejects.toThrow('empty');
      const url = new URL(previous.DATABASE_URL!);
      url.pathname = '/' + names[1];
      Object.assign(process.env, {
        DATABASE_URL: url.toString(),
        UPDATE_CHECK: 'false',
        DICTIONARY_AUTO_IMPORT: 'false',
      });
      const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
      const app = module.createNestApplication();
      try {
        await app.init();
        const api = request(app.getHttpServer());
        const found = await api.get('/api/v1/words/bank?dataset=parent').expect(200);
        expect(found.body.data[0].description).toBe('incoming description');
        const forms = await api.get('/api/v1/words/bank/forms?dataset=parent').expect(200);
        expect(forms.body.data).toEqual([expect.objectContaining({ word: 'banks', word_id: 42 })]);
        const user = process.env.ADMIN_USERNAME!;
        const hash = await hashLoginString(user, process.env.ADMIN_PASSWORD!);
        const jwt = createJwt({ role: 'admin' }, (await hashLoginString(user, hash)) + hash);
        await api
          .patch('/api/en/word/meaning?dataset=fork')
          .set('Authorization', 'Bearer ' + jwt)
          .send({ id: 7, definition: 'Edited after migration' })
          .expect(200);
        expect(await target.query('SELECT definition FROM vbh_ds_3_meanings WHERE id=7')).toEqual([
          { definition: 'Edited after migration' },
        ]);
        expect(await target.query('SELECT definition FROM vbh_ds_2_meanings WHERE id=7')).toEqual([
          { definition: 'ds_parent' },
        ]);
      } finally {
        await app.close();
      }
    },
  );
  it('converts the v1.1 namespace layout before reconciliation and embeddings existed', async () => {
    const source = await database(true);
    const target = await database();
    await source.transaction(async (em) => {
      for (const Migration of historical.filter((m) => Number(m.name.slice(-13)) <= 1790100000000))
        await new Migration().up(em.queryRunner!);
      for (const Migration of datasetMigrations
        .slice(1)
        .filter((m) => Number(m.name.slice(-13)) <= 1789900000000)) {
        await new Migration().up(em.queryRunner!);
        await em.query('INSERT INTO dataset_migrations(timestamp,name) VALUES($1,$2)', [
          Migration.name.slice(-13),
          Migration.name,
        ]);
      }
      await em.query("INSERT INTO en_entries(word) VALUES ('old'),('older')");
      // The referenced base is in the last cursor batch.
      await em.query(`INSERT INTO en_words(id,word,part_of_speech,form_of_word,"baseFormId")
        SELECT n, CASE WHEN n=513 THEN 'old' ELSE 'older' END,'adjective',
          (CASE WHEN n=513 THEN 'base_form' ELSE 'comparative_form' END)::en_words_form_of_word_enum,
          CASE WHEN n<513 THEN 513 END FROM generate_series(1,513) n`);
    });
    const report = await convertLegacyDatabase(source, target);
    expect(report.datasets[0].tables).toMatchObject({
      en_words: 513,
      en_meaning_embeddings: 0,
      reconciliation_records: 0,
    });
    expect(
      await target.query('SELECT count(*)::int AS linked FROM vbh_ds_1_words WHERE "baseFormId"=513'),
    ).toEqual([{ linked: 512 }]);
  });
});
