import { BadRequestException } from '@nestjs/common';
import type { EntityManager, SelectQueryBuilder } from 'typeorm';
import {
  EnEntryTypesE,
  EnPartOfSpeechE,
  type PublicSearchFieldV1T,
  type PublicSearchMatchV1T,
  type PublicSearchSchemaV1T,
  type PublicSearchWordV1T,
} from '../../../../../types';
import { currentDatasetScope } from '../../../../core/utils/dataset-scope';
import { publicFields } from '../../../PublicApiModule/utils/schema-fields';
import { datasetLayout, lexicalColumn, type PhysicalTable } from '../../../SchemasModule/dataset-layout';
import { schemaOf } from '../../../SchemasModule/lexical-schema';
import type { EnWord } from '../../entities/en_word.entity';
import type { SchemaSearchQueryDTO } from './dto/SchemaSearchQuery.dto';

// Only these public properties have a direct equivalent in the built-in dictionary.
const nativeFields = new Set([
  'part_of_speech',
  'form_of_word',
  'word_level',
  'area_variant',
  'language_register',
  'is_obsolete',
  'is_abbreviation',
  'noun___is_proper',
  'noun___uncountable',
  'noun___irregular_plural',
  'noun___always_plural',
  'verb___is_irregular',
  'verb___is_phrasal',
  'verb___transitivity',
  'verb___phrasal_object_pattern',
]);
type Column = { descriptor: PublicSearchFieldV1T; column: string; lexical: boolean };
type Source = { table: PhysicalTable; columns: Column[] };
type Condition = { sql: string; params: Record<string, unknown> };

function columnsOf(table: PhysicalTable, builtin: boolean): Column[] {
  const columns: Column[] = [];
  const visible = publicFields(
    table.columns.map((c) => c.field),
    table.key,
    new Set(),
  );
  for (const { field, name } of table.columns) {
    if (
      field.id === table.spelling ||
      !visible.some((f) => f.id === field.id) ||
      field.type === 'relation' ||
      field.type === 'object' ||
      field.many
    )
      continue;
    const native = field.label === 'level' ? 'word_level' : field.label;
    if (builtin ? !nativeFields.has(native) : !field.searchable && field.type !== 'choice') continue;
    const lexical = builtin ? native : lexicalColumn(table, field);
    columns.push({
      column: lexical ?? name,
      lexical: Boolean(lexical),
      descriptor: {
        entity: table.parent?.key ?? table.key,
        scope: table.parent ? 'form' : 'word',
        id: field.id,
        label: field.label,
        type: field.type,
        filterable: builtin || field.searchable,
        ...(field.options && { options: field.options.map(({ id, label }) => ({ id, label })) }),
      },
    });
  }
  return columns;
}

function invalid(): never {
  throw new BadRequestException('invalid_search_filter');
}

function typedValue(field: PublicSearchFieldV1T, value: string, builtin: boolean) {
  if (!value.length || value.length > 256 || value.includes('\0')) invalid();
  switch (field.type) {
    case 'choice': {
      const option = field.options?.find((o) => o.id === value);
      if (!option) invalid();
      return builtin ? option.label : option.id;
    }
    case 'boolean':
      if (value !== 'true' && value !== 'false') invalid();
      return value === 'true';
    case 'integer':
      if (!/^-?\d+$/.test(value) || Number(value) < -2147483648 || Number(value) > 2147483647) invalid();
      return Number(value);
    case 'number':
      if (!/^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(value) || !Number.isFinite(Number(value))) invalid();
      return Number(value);
    case 'text':
      return value;
  }
}

function lexicalValue(column: string, form: boolean) {
  return form ? `w.${column}` : `CASE WHEN baseForm.id IS NULL THEN w.${column} ELSE baseForm.${column} END`;
}

// Correlate each form table with the spelling being ranked. All predicates for
// that table use the same row, including when a lemma has hundreds of forms.
function predicates(sources: Source[], filters: string[], builtin: boolean): Condition[] {
  const seen = new Set<string>();
  const result: Condition[] = [];
  const tables = new Map<PhysicalTable, Condition[]>();
  for (const [index, raw] of filters.entries()) {
    const split = raw.indexOf('=');
    const id = raw.slice(0, split);
    if (split <= 0 || seen.has(id)) invalid();
    seen.add(id);
    const source = sources.find((s) => s.columns.some((c) => c.descriptor.id === id));
    const field = source?.columns.find((c) => c.descriptor.id === id);
    if (!source || !field?.descriptor.filterable) invalid();
    const key = 'grammar' + index;
    const params: Record<string, unknown> = {
      [key]: typedValue(field.descriptor, raw.slice(split + 1), builtin),
    };
    const form = field.descriptor.scope === 'form';
    const target = ':' + key;
    if (builtin) {
      const entity = field.descriptor.entity;
      params[key + 'Kind'] =
        entity === 'phrases'
          ? EnEntryTypesE.phrase
          : entity === 'grammar_patterns'
            ? EnEntryTypesE.grammar_pattern
            : EnEntryTypesE.word;
      const owner = form ? 'baseForm.id IS NOT NULL AND ' : '';
      result.push({
        sql: `entry.type = :${key}Kind AND ${owner}${lexicalValue(field.column, form)} = ${target}`,
        params,
      });
      continue;
    }
    const column = field.lexical ? lexicalValue(field.column, form) : 'attr.' + field.column;
    // The text index is a bounded prefix. Check the original value as well.
    const prefix =
      !field.lexical && field.descriptor.type === 'text'
        ? `left(lower(${column}), 256) COLLATE "C" = left(lower(${target}), 256) COLLATE "C" AND `
        : '';
    const conditions = tables.get(source.table) ?? [];
    conditions.push({ sql: `${prefix}${column} = ${target}`, params });
    tables.set(source.table, conditions);
  }
  for (const [table, conditions] of tables) {
    const owner = table.parent ? 'w.id' : 'COALESCE(baseForm.id, w.id)';
    const where = conditions.map((c) => c.sql).join(' AND ');
    result.push({
      sql: `EXISTS (SELECT 1 FROM ${table.name} attr WHERE attr.word_id = ${owner} AND ${where})`,
      params: Object.assign({}, ...conditions.map((c) => c.params)),
    });
  }
  return result;
}

function valuesOf(source: Source, row: EnWord, stored: Record<string, unknown>, builtin: boolean) {
  return Object.fromEntries(
    source.columns.map(({ column, lexical, descriptor }) => {
      const raw = lexical ? row[column as keyof EnWord] : stored[column];
      const value =
        builtin && descriptor.type === 'choice' ? descriptor.options?.find((o) => o.label === raw)?.id : raw;
      return [descriptor.id, value ?? null];
    }),
  );
}

/** One instance per search and dataset. Capture the first winning spelling before deduplication. */
export class SchemaSearch {
  private readonly winners = new Map<number, number>();
  private readonly conditions: Condition[];
  readonly metadata: PublicSearchSchemaV1T;

  private constructor(
    private readonly em: EntityManager,
    private readonly sources: Source[],
    private readonly builtin: boolean,
    schema: Awaited<ReturnType<typeof schemaOf>>,
    filters: string[],
  ) {
    this.conditions = predicates(sources, filters, builtin);
    this.metadata = {
      id: schema.schema_id,
      revision: schema.revision,
      fields: sources.flatMap((source) => source.columns.map((c) => c.descriptor)),
    };
  }

  static async prepare({ filter = [], include_schema }: SchemaSearchQueryDTO) {
    const scope = currentDatasetScope();
    const explicit = filter.length || include_schema;
    if (!scope) {
      if (explicit) invalid();
      return;
    }
    if (!explicit && !scope.dataset.own) return;
    const em = scope.manager ?? scope.dataSource.manager;
    const schema = await schemaOf(em, scope.dataset.id);
    const builtin = schema.template_key !== null;
    if (builtin && !explicit) return;
    const tables = datasetLayout(scope.dataset.id, schema.definition, schema.spellings);
    const sources = tables
      .filter((table) => table.spelling)
      .map((table) => ({ table, columns: columnsOf(table, builtin) }));
    return new SchemaSearch(em, sources, builtin, schema, filter);
  }

  get filtered() {
    return this.conditions.length > 0;
  }

  constrain(qb: SelectQueryBuilder<EnWord>) {
    for (const { sql, params } of this.conditions) qb.andWhere(sql, params);
  }

  remember(base: number, spelling: number) {
    if (!this.winners.has(base)) this.winners.set(base, spelling);
  }

  async project(words: EnWord[], items: PublicSearchWordV1T[]) {
    const rows = new Map<number, { source: Source; stored: Record<string, unknown> }>();
    if (!this.builtin && words.length) {
      const ids = words.map((w) => w.id);
      const forms = ids.map((id) => this.winners.get(id)).filter((id) => id !== undefined && !ids.includes(id));
      for (const source of this.sources) {
        const wanted = source.table.parent ? forms : ids;
        if (!wanted.length) continue;
        const columns = ['word_id', ...source.columns.filter((c) => !c.lexical).map((c) => c.column)];
        const records = await this.em.query(
          'SELECT ' + columns.join(',') + ' FROM ' + source.table.name + ' WHERE word_id = ANY($1::int[])',
          [wanted],
        );
        for (const stored of records) rows.set(stored.word_id, { source, stored });
      }
    }
    for (const [i, word] of words.entries()) {
      const entity =
        word.part_of_speech === EnPartOfSpeechE.phrase
          ? 'phrases'
          : word.part_of_speech === EnPartOfSpeechE.grammar_pattern
            ? 'grammar_patterns'
            : 'words';
      const root = this.builtin
        ? this.sources.find((s) => !s.table.parent && s.table.key === entity)
        : rows.get(word.id)?.source;
      if (!root) continue;
      const match: PublicSearchMatchV1T = {
        entity: root.table.key,
        fields: valuesOf(root, word, rows.get(word.id)?.stored ?? {}, this.builtin),
      };
      const form = word.forms?.find((f) => f.id === this.winners.get(word.id));
      if (form) {
        const child = this.builtin
          ? this.sources.find((s) => s.table.parent === root.table)
          : rows.get(form.id)?.source;
        if (child)
          match.form = {
            id: form.id,
            word: form.word.word,
            fields: valuesOf(child, form, rows.get(form.id)?.stored ?? {}, this.builtin),
          };
      }
      items[i]!.schema_match = match;
    }
  }
}
