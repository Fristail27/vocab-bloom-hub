import type { EntityManager } from 'typeorm';
import { lexicalColumn, meaningColumn, type PhysicalTable } from './dataset-layout';
import { invalidRecord } from './record-values';

// Only generated table/column names and fixed projection roles enter SQL.
export function recordView(table: PhysicalTable) {
  const join = table.spelling
    ? ' JOIN en_words w ON w.id=t.word_id'
    : table.meaning
      ? ' JOIN en_meanings m ON m.id=t.meaning_id JOIN en_words w ON w.id=m.word'
      : '';
  const from = ' FROM ' + table.name + ' t' + join;
  const empty = new Map<string, string>();
  let label = table.spelling
    ? 'w.word'
    : table.meaning
      ? "concat_ws(' · ',w.word,nullif(m.title,''),left(m.definition,80))"
      : '';
  for (const { field, name } of table.columns) {
    const lexical = lexicalColumn(table, field);
    const role = meaningColumn(table, field);
    const column = lexical ? 'w.' + lexical : role === 'word' ? 'w.word' : role ? 'm.' + role : 't.' + name;
    if (!label && field.type === 'text') label = column;
    const missing = role && role !== 'word' ? "'" + role + "'=ANY(t.missing_fields) OR " : '';
    empty.set(
      field.id,
      missing + column + ' IS NULL' + (field.type === 'text' ? ' OR btrim(' + column + ")=''" : ''),
    );
  }
  for (const child of table.children)
    empty.set(child.key, 'NOT EXISTS (SELECT 1 FROM ' + child.name + ' c WHERE c.parent_id=t.id)');
  return { from, empty, label: label ? 'coalesce(' + label + ',t.id::text)' : 't.id::text' };
}

export async function recordStats(em: EntityManager, table: PhysicalTable) {
  const { from, empty } = recordView(table);
  const fields = [...empty.keys()];
  const aggregates = [...empty.values()].map(
    (condition, i) => 'count(*) FILTER (WHERE ' + condition + ')::int AS f' + i,
  );
  const [row] = await em.query('SELECT ' + ['count(*)::int AS total', ...aggregates].join(',') + from);
  return { total: row.total, fields: fields.map((id, i) => ({ id, empty: row['f' + i] })) };
}

export async function listRecords(
  em: EntityManager,
  table: PhysicalTable,
  after: number,
  q = '',
  missing?: string,
) {
  if (!Number.isSafeInteger(after) || after < 0 || typeof q !== 'string' || q.length > 256)
    throw invalidRecord();
  const { from, empty, label } = recordView(table);
  const filters = ['t.id>$1'];
  const args: (string | number)[] = [after];
  if (missing !== undefined) {
    const condition = empty.get(missing);
    if (!condition) throw invalidRecord();
    filters.push('(' + condition + ')');
  }
  if (q.trim()) {
    args.push(q.trim());
    const matches = ['strpos(lower(' + label + '),lower($2))>0'];
    if (table.spelling)
      matches.push(
        'EXISTS (SELECT 1 FROM en_words f WHERE f."baseFormId"=t.word_id AND strpos(lower(f.word),lower($2))>0)',
      );
    filters.push('(' + matches.join(' OR ') + ')');
  }
  const rows = await em.query(
    'SELECT t.id,' + label + ' AS label' + from + ' WHERE ' + filters.join(' AND ') + ' ORDER BY t.id LIMIT 51',
    args,
  );
  return { records: rows.slice(0, 50), next: rows.length > 50 ? rows[49].id : null };
}
