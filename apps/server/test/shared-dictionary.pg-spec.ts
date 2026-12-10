import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { migrations } from '../src/db/migrations';
import { DB_ENTITIES } from '../src/db/typeorm-options';
import { Dataset } from '../src/modules/DatasetsModule/entities/dataset.entity';
import { bindTemplate } from '../src/modules/SchemasModule/dataset-storage';
import { datasetRelation } from '../src/db/dataset-storage/relations';
import { assertV2Storage } from '../src/db/dataset-storage/preflight';
import { seedLegacyDatasets } from './harness/legacy-datasets';

const execute = promisify(execFile);

describe('PostgreSQL v2 physical storage', () => {
  let admin: DataSource;
  beforeAll(async () => {
    admin = await new DataSource({ type: 'postgres', url: process.env.DATABASE_URL }).initialize();
  });
  afterAll(async () => {
    await admin?.destroy();
  });
  async function isolated(work: (db: DataSource, url: string) => Promise<void>, legacy = false) {
    const name = 'vbh_storage_' + randomUUID().replaceAll('-', '');
    await admin.query('CREATE DATABASE "' + name + '"');
    const address = new URL(process.env.DATABASE_URL!);
    address.pathname = '/' + name;
    const url = address.toString();
    const db = new DataSource({
      type: 'postgres',
      url,
      entities: legacy ? DB_ENTITIES.filter((entity) => entity.name !== 'DatasetSchemaBinding') : DB_ENTITIES,
      migrations,
    });
    try {
      await db.initialize();
      await work(db, url);
    } finally {
      if (db.isInitialized) await db.destroy();
      await admin.query('DROP DATABASE "' + name + '"');
    }
  }

  it('refuses an installation with multiple populated legacy namespaces before starting the v2 baseline', async () => {
    await isolated(async (db) => {
      await seedLegacyDatasets(db);
      const snapshot = async () => ({
        rows: await db.query('SELECT * FROM ds_parent.en_words ORDER BY id'),
        journal: await db.query('SELECT * FROM public.migrations ORDER BY id'),
        tables: await db.query(
          "SELECT schemaname,tablename FROM pg_tables WHERE schemaname IN ('public','ds_parent','ds_fork') ORDER BY 1,2",
        ),
      });
      const before = await snapshot();
      expect(before.rows.length).toBeGreaterThan(0);
      await expect(assertV2Storage(db.manager)).rejects.toThrow('db:migrate-v1-to-v2');
      await expect(db.runMigrations()).rejects.toThrow('db:migrate-v1-to-v2');
      expect(await snapshot()).toEqual(before);
    }, true);
  });

  it('creates independent sequences and foreign keys for two dictionaries using the same revision', async () => {
    await isolated(async (db, url) => {
      await db.runMigrations();
      const names: string[] = [];
      for (const name of ['first', 'second']) {
        const id = await db.transaction(async (em) => {
          const row = await em.save(Dataset, {
            name,
            source: name,
            license: 'CC0-1.0',
            license_url: '',
            attribution: 'Fixture',
          });
          await bindTemplate(em, row.id, 'default');
          return row.id;
        });
        const entries = datasetRelation(id, 'en_entries');
        const words = datasetRelation(id, 'en_words');
        await db.query('INSERT INTO ' + entries + '(word,type) VALUES ($1,$2)', [name, 'word']);
        expect(
          await db.query(
            'INSERT INTO ' + words + '(word,part_of_speech,form_of_word) VALUES ($1,$2,$3) RETURNING id',
            [name, 'noun', 'base_form'],
          ),
        ).toEqual([{ id: 1 }]);
        names.push(words);
      }
      const verify = async (connection: DataSource) => {
        expect(
          await connection.query(
            "SELECT to_regclass('public.en_words') AS legacy,to_regclass('public.dictionary_en_words') AS shared",
          ),
        ).toEqual([{ legacy: null, shared: null }]);
        expect(
          await connection.query(
            'SELECT count(DISTINCT schema_id)::integer AS revisions,count(*)::integer AS bindings FROM dataset_schema_bindings',
          ),
        ).toEqual([{ revisions: 1, bindings: 2 }]);
        for (const [i, name] of ['first', 'second'].entries())
          expect(await connection.query('SELECT id,word FROM ' + names[i])).toEqual([{ id: 1, word: name }]);
      };
      await verify(db);
      await expect(
        db.query('INSERT INTO ' + names[0] + '(word,part_of_speech,form_of_word) VALUES ($1,$2,$3)', [
          'second',
          'noun',
          'base_form',
        ]),
      ).rejects.toThrow(/foreign key/);
      if (process.env.TEST_UPGRADE_BACKUP === 'true') {
        const dir = await mkdtemp(join(tmpdir(), 'vbh-v2-backup-'));
        try {
          const file = join(dir, 'instance.dump');
          await execute('pg_dump', ['--format=custom', '--file', file, url]);
          await isolated(async (restored, address) => {
            await execute('pg_restore', ['--exit-on-error', '--no-owner', '--dbname', address, file]);
            await verify(restored);
          });
        } finally {
          await rm(dir, { recursive: true, force: true });
        }
      }
    });
  });
});
