import { assertV2Storage } from './dataset-storage/preflight';
import { DataSource, MigrationExecutor } from 'typeorm';
import { checkIsPostgres } from '../../configuration';
import { migrations } from './migrations';
import { preparePgvector } from './pgvector-bootstrap';

/** Migrate once, before accepting requests. The read-only format check runs before any changes to the database. */
export async function prepareDatabase(): Promise<void> {
  if (!checkIsPostgres()) return;
  const db = new DataSource({ type: 'postgres', url: process.env.DATABASE_URL, migrations, extra: { max: 1 } });
  await db.initialize();
  try {
    await assertV2Storage(db.manager);
    await db.transaction(async (em) => {
      await em.query("SELECT pg_advisory_xact_lock(hashtext('vocab-bloom-hub:migrations'))");
      await assertV2Storage(em);
      await new MigrationExecutor(db, em.queryRunner).executePendingMigrations();
    });
    await preparePgvector(db);
    const [{ registry }] = await db.query("SELECT to_regclass('public.datasets') AS registry");
    if (!registry)
      throw new Error('Missing datasets registry; inspect the migration journal (docs/migrations.md)');
  } finally {
    await db.destroy();
  }
}
