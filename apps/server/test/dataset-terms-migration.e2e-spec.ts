import { DataSource } from 'typeorm';
import { checkIsPostgres } from '../configuration';
import { prepareDatabase } from '../src/db/datasets';

(checkIsPostgres() ? it : it.skip)(
  'refuses legacy storage before changing the registry, data, extensions or migration journal',
  async () => {
    const db = await new DataSource({ type: 'postgres', url: process.env.DATABASE_URL }).initialize();
    try {
      await db.query(
        "CREATE TABLE public.en_words(id integer PRIMARY KEY, word text); INSERT INTO public.en_words VALUES (17,'retained')",
      );
      const catalog = () =>
        db.query("SELECT relname FROM pg_class WHERE relnamespace='public'::regnamespace ORDER BY relname");
      const before = await catalog();
      await expect(prepareDatabase()).rejects.toThrow('#702');
      expect(await catalog()).toEqual(before);
      expect(await db.query('SELECT * FROM public.en_words')).toEqual([{ id: 17, word: 'retained' }]);
    } finally {
      await db.destroy();
    }
  },
);
