import type { EntityManager } from 'typeorm';
import { dictionaryColumns } from './columns';
import { datasetRelation } from './relations';
import { indexes } from '../shared-dictionary/indexes';
import {
  dictionaryTables,
  dictionaryKeys,
  dictionaryRelations,
  type DictionaryTable,
} from '../shared-dictionary/tables';

/** Lexical identities, their content and the editorial graph all belong to this dataset.
 * The revision's language-specific fields attach to these same local word identities. */
export async function createDictionary(em: EntityManager, datasetId: number) {
  const name = (t: DictionaryTable) => datasetRelation(datasetId, t);
  for (const table of dictionaryTables) {
    await em.query(
      `CREATE TABLE ${name(table)} (${dictionaryColumns[table]}, PRIMARY KEY (${dictionaryKeys[table]}))`,
    );
  }
  await em.query('ALTER TABLE ' + name('en_embedding_profiles') + ' ADD UNIQUE(id,dimensions)');
  for (const [from, column, to, target, action] of dictionaryRelations)
    await em.query(
      `ALTER TABLE ${name(from)} ADD FOREIGN KEY (${column}) REFERENCES ${name(to)} (${target}) ${action}`,
    );
  for (const table of dictionaryTables) {
    for (const expr of indexes[table] ?? []) await em.query(`CREATE INDEX ON ${name(table)} (${expr})`);
    await em.query(`CREATE TRIGGER dictionary_write_lock BEFORE INSERT OR UPDATE OR DELETE ON ${name(table)}
      FOR EACH STATEMENT EXECUTE FUNCTION public.vbh_dictionary_write_lock('${datasetId}')`);
  }
  await em.query('CREATE UNIQUE INDEX ON ' + name('en_etymologies') + ' (word,number)');
  await em.query('CREATE INDEX ON ' + name('en_pronunciations') + ' (word,sort_order)');
  await em.query('CREATE INDEX ON ' + name('en_pronunciation_audio') + ' (pronunciation,sort_order)');
  await em.query('CREATE INDEX ON ' + name('en_entries') + ' USING gin (word gin_trgm_ops)');
  await em.query('CREATE INDEX ON ' + name('en_words') + ' USING gin (categories)');
  for (const table of [
    'en_entries',
    'en_words',
    'en_meanings',
    'en_short_translations',
    'en_meanings_translations',
  ] as const)
    await em.query('CREATE INDEX ON ' + name(table) + ' ("updateAt" DESC)');
}

export async function dropDictionary(em: EntityManager, id: number) {
  await em.query('DROP TABLE ' + dictionaryTables.map((t) => datasetRelation(id, t)).join(', '));
}
