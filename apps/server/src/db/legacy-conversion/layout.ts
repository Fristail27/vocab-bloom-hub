import type { EntityManager } from 'typeorm';
import { dictionaryTables, sharedTable, type DictionaryTable } from '../shared-dictionary/tables';
import { columns, quote } from './copy';

type Owner = { id: number; name: string; own: boolean; schema?: string };

export async function tableExists(db: EntityManager, relation: string): Promise<boolean> {
  const [{ present }] = await db.query(
    "SELECT EXISTS(SELECT 1 FROM pg_class WHERE oid=to_regclass($1) AND relkind IN ('r','p')) AS present",
    [relation],
  );
  return present;
}

// An older v1 release can legitimately lack a whole feature. A missing table
// after its migration was recorded is an incomplete source, not an empty feature.
const introducedBy: Partial<Record<DictionaryTable, string>> = {
  en_content_reviews: 'AddContentReviews1792500000000',
  en_embedding_profiles: 'AddMeaningEmbeddings1792700000000',
  en_meaning_embeddings: 'AddMeaningEmbeddings1792700000000',
  reconciliation_embeddings: 'AddPendingEmbeddings1792700001000',
  en_entry_alternatives: 'AddEntryAlternatives1791400000000',
  en_etymologies: 'AddWordEtymologies1791500000000',
  en_pronunciations: 'AddWordPronunciations1791700000000',
  en_pronunciation_audio: 'AddPronunciationAudio1791800000000',
  reconciliation_identity: 'AddReconciliation1792100000000',
  reconciliation_revisions: 'AddReconciliation1792100000000',
  reconciliation_records: 'AddReconciliation1792100000000',
  reconciliation_baselines: 'AddReconciliation1792100000000',
  reconciliation_plans: 'AddReconciliation1792100000000',
  reconciliation_items: 'AddReconciliation1792100000000',
};

export async function datasetSources(db: EntityManager, owner: Owner, sharedReviews: boolean) {
  const tables = new Map<DictionaryTable, { relation: string; owner?: number }[]>();
  const journal = owner.schema
    ? await db.query('SELECT name FROM ' + quote(owner.schema) + '.dataset_migrations')
    : [];
  const applied = new Set(journal.map((row: { name: string }) => row.name));
  for (const table of dictionaryTables) {
    const relation = owner.schema ? quote(owner.schema) + '.' + quote(table) : sharedTable(table);
    const sources = [];
    if (await tableExists(db, relation)) sources.push({ relation, owner: owner.schema ? undefined : owner.id });
    else if (!owner.schema || !introducedBy[table] || applied.has(introducedBy[table]))
      throw new Error('Missing source table ' + relation);
    if (sharedReviews && table === 'en_content_reviews')
      sources.push({ relation: sharedTable(table), owner: owner.id });
    tables.set(table, sources);
  }
  return tables;
}

export async function sourceLayout(db: EntityManager) {
  const fields = await columns(db, 'public.datasets');
  const namespaces = fields.includes('schema');
  const shared = await tableExists(db, sharedTable('en_words'));
  if (!fields.includes('own') || namespaces === shared)
    throw new Error(
      'Expected a v1 dataset registry with namespaces or #691 shared tables. See docs/migrations.md.',
    );
  const owners: Owner[] = await db.query(
    'SELECT id,name,own' + (namespaces ? ',schema' : '') + ' FROM public.datasets ORDER BY id',
  );
  if (
    !owners.some((owner) => owner.name === 'default') ||
    owners.some((owner) => !Number.isSafeInteger(owner.id) || owner.id <= 0 || (namespaces && !owner.schema))
  )
    throw new Error('Invalid source dataset registry');
  const [active] = await db.query("SELECT value FROM public.settings WHERE field='active_dataset'");
  if (active && !owners.some((d) => d.name === active.value))
    throw new Error('Unknown active dataset: ' + active.value);
  const [unexpected] = await db.query(
    `SELECT c.oid::regclass::text AS relation FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE c.relkind IN ('r','p') AND ((n.nspname='public' AND (starts_with(c.relname,'vbh_ds_')
      OR (starts_with(c.relname,'dictionary_') AND c.relname <> ALL($1::text[]))))
      OR (n.nspname = ANY($2::text[]) AND (starts_with(c.relname,'en_') OR starts_with(c.relname,'reconciliation_'))
        AND c.relname <> ALL($3::text[]))
      OR ((starts_with(n.nspname,'ds_') OR n.nspname='public') AND c.relname IN ('en_entries','en_words') AND n.nspname <> ALL($2::text[]))) LIMIT 1`,
    [
      shared ? dictionaryTables.map((t) => 'dictionary_' + t) : ['dictionary_en_content_reviews'],
      owners.map((o) => o.schema ?? ''),
      dictionaryTables,
    ],
  );
  if (unexpected) throw new Error('Unmapped source table: ' + unexpected.relation);
  if (await tableExists(db, 'public.dataset_schema_bindings')) {
    const [bound] = await db.query('SELECT dataset_id FROM public.dataset_schema_bindings LIMIT 1');
    if (bound) throw new Error('Unsupported pre-release custom schema binding on dataset ' + bound.dataset_id);
  }
  const sharedReviews = !shared && (await tableExists(db, sharedTable('en_content_reviews')));
  if (shared || sharedReviews) {
    for (const table of shared ? dictionaryTables : (['en_content_reviews'] as const)) {
      const relation = sharedTable(table);
      const [orphan] = await db.query(`SELECT dataset_id FROM ${relation} s WHERE NOT EXISTS
        (SELECT 1 FROM public.datasets d WHERE d.id=s.dataset_id) LIMIT 1`);
      if (orphan) throw new Error(`Unknown dataset ${orphan.dataset_id} in ${relation}`);
    }
  }
  return { owners, shared, sharedReviews, activeDataset: active?.value ?? null };
}
