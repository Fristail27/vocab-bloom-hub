import { dictionarySql, datasetRelation } from './relations';

describe('dataset-local relation resolution', () => {
  it('pins joins, subqueries and conflict writes to the same owner without changing aliases', () => {
    const sql =
      'INSERT INTO "public"."en_entries"(word) SELECT w.word FROM "en_words" w WHERE NOT EXISTS (SELECT 1 FROM en_entries WHERE en_entries.word=w.word) ON CONFLICT DO NOTHING';
    const routed = dictionarySql(sql, 3);
    expect(routed).toBe(
      'INSERT INTO public."vbh_ds_3_entries" AS "en_entries"(word) SELECT w.word FROM public."vbh_ds_3_words" w WHERE NOT EXISTS (SELECT 1 FROM public."vbh_ds_3_entries" AS "en_entries" WHERE en_entries.word=w.word) ON CONFLICT DO NOTHING',
    );
    expect(dictionarySql(sql, 31)).not.toContain('vbh_ds_3_');
  });
  it('retains the literals and comments of raw statements', () => {
    const sql = `SELECT 'FROM en_entries', $body$JOIN en_words$body$, "from en_words" FROM en_words -- FROM suggestions
/* JOIN en_entries */ WHERE id=$1`;
    expect(dictionarySql(sql, 4)).toBe(
      sql.replace('FROM en_words --', 'FROM public."vbh_ds_4_words" AS "en_words" --'),
    );
  });
  it('leaves qualified physical names and non-table identifiers alone', () => {
    const sql = 'SELECT en_words FROM public.vbh_ds_1_words WHERE title IS DISTINCT FROM en_words';
    expect(dictionarySql(sql, 8)).toBe(sql);
    expect(dictionarySql('TRUNCATE TABLE en_entries', 8)).toBe('TRUNCATE TABLE public."vbh_ds_8_entries"');
    expect(() => datasetRelation(0, 'en_words')).toThrow(RangeError);
  });
});
