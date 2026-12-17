import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddDictionarySchemas1795800000000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(`CREATE TABLE public.dataset_schemas (
      id serial PRIMARY KEY, name text NOT NULL, revision integer NOT NULL)`);
    await runner.query(`CREATE TABLE public.dataset_schema_revisions (
      schema_id integer NOT NULL REFERENCES public.dataset_schemas(id) ON DELETE CASCADE,
      revision integer NOT NULL, definition jsonb NOT NULL, PRIMARY KEY (schema_id, revision))`);
    await runner.query(`CREATE TABLE public.dataset_schema_bindings (
      dataset_id integer PRIMARY KEY REFERENCES public.datasets(id) ON DELETE CASCADE,
      schema_id integer NOT NULL, revision integer NOT NULL,
      FOREIGN KEY (schema_id, revision) REFERENCES public.dataset_schema_revisions(schema_id, revision) ON DELETE RESTRICT)`);
  }
  async down(runner: QueryRunner) {
    await runner.query(
      'DROP TABLE public.dataset_schema_bindings, public.dataset_schema_revisions, public.dataset_schemas',
    );
  }
}
