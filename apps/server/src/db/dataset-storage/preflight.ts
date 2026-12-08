import type { EntityManager } from 'typeorm';

export const manualUpgradeMessage =
  'Legacy dictionary storage detected. Stop v2 and use the standalone v1-to-v2 conversion command tracked in #702 (docs/migrations.md).';

/** Inspect the catalog before extensions, migrations, bootstrap imports or registry writes. */
export async function assertV2Storage(em: EntityManager): Promise<void> {
  const [row] = await em.query(`SELECT EXISTS (
      SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE (n.nspname='public' OR starts_with(n.nspname,'ds_'))
        AND c.relname IN ('en_words','en_entries','dictionary_en_words','dictionary_en_entries')
        AND c.relkind IN ('r','p','v','m'))
    OR (to_regclass('public.datasets') IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('public.dataset_schemas')
        AND attname='template_key' AND NOT attisdropped)) AS legacy`);
  if (row.legacy) throw new Error(manualUpgradeMessage);
}
