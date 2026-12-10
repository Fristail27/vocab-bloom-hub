import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddSchemaSpellings1795900000000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query('ALTER TABLE public.dataset_schema_bindings ADD COLUMN spellings jsonb');
    await runner.query("ALTER TYPE public.en_words_part_of_speech_enum ADD VALUE IF NOT EXISTS 'unclassified'");
    await runner.query("ALTER TYPE public.en_words_form_of_word_enum ADD VALUE IF NOT EXISTS 'inflected_form'");
  }
  async down(runner: QueryRunner) {
    const [existing] = await runner.query(
      'SELECT 1 FROM public.dataset_schema_bindings WHERE spellings IS NOT NULL LIMIT 1',
    );
    if (existing)
      throw new Error(
        'Remove schema-backed datasets or restore the backup before reverting their storage migration.',
      );
    // PostgreSQL cannot remove an enum label while installations can still have rows using it.
    await runner.query('ALTER TABLE public.dataset_schema_bindings DROP COLUMN spellings');
  }
}
