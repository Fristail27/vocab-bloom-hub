import type { EntityManager } from 'typeorm';

export const quote = (identifier: string) => '"' + identifier.replaceAll('"', '""') + '"';

export async function columns(db: EntityManager, relation: string): Promise<string[]> {
  const rows: { name: string }[] = await db.query(
    `SELECT attname AS name FROM pg_attribute WHERE attrelid=to_regclass($1)
       AND attnum>0 AND NOT attisdropped ORDER BY attnum`,
    [relation],
  );
  return rows.map(({ name }) => name);
}

export async function sequenceValue(db: EntityManager, relation: string) {
  const [sequence] = await db.query(
    "SELECT n.nspname, c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.oid=pg_get_serial_sequence($1,'id')::regclass",
    [relation],
  );
  if (!sequence) throw new Error('Missing id sequence for ' + relation);
  const [{ value }] = await db.query(
    'SELECT (last_value - CASE WHEN is_called THEN 0 ELSE 1 END)::text AS value FROM ' +
      quote(sequence.nspname) +
      '.' +
      quote(sequence.relname),
  );
  return value as string | null;
}

export async function restoreSequence(db: EntityManager, relation: string, last: string | null) {
  const [{ high }] = await db.query(`SELECT greatest(max(id),$1::bigint) AS high FROM ${relation}`, [last]);
  if (high !== null && Number(high) > 0)
    await db.query("SELECT setval(pg_get_serial_sequence($1,'id'),$2,true)", [relation, high]);
}

type Source = { relation: string; owner?: number; omit?: string[] };

/** Read one snapshot in bounded batches. PostgreSQL encodes/decodes the values:
 * timestamps, JSON numbers and vectors never pass through JavaScript value conversion. */
export async function copyTable(from: EntityManager, to: EntityManager, sources: Source[], target: string) {
  const targetColumns = await columns(to, target);
  // A JSON array loses PostgreSQL's lower bounds. Its text form preserves them.
  const arrayColumns: { name: string }[] = await to.query(
    'SELECT attname AS name FROM pg_attribute WHERE attrelid=$1::regclass AND attndims>0 AND NOT attisdropped',
    [target],
  );
  const arrays = new Set(arrayColumns.map(({ name }) => name));
  const encode = (name: string) => (arrays.has(name) ? quote(name) + '::text AS ' + quote(name) : quote(name));
  const primary = sources[0];
  const names = (await columns(from, primary.relation)).filter(
    (name) => !(primary.owner !== undefined && name === 'dataset_id') && !primary.omit?.includes(name),
  );
  if (!names.length) throw new Error('Missing source table ' + primary.relation);
  const unknown = names.filter((name) => !targetColumns.includes(name));
  if (unknown.length) throw new Error(`Unmapped columns in ${primary.relation}: ${unknown.join(', ')}`);
  const query = [];
  const owners: number[] = [];
  for (const source of sources) {
    if (source !== primary) {
      const other = (await columns(from, source.relation)).filter((name) => name !== 'dataset_id');
      if (other.length !== names.length || other.some((name) => !names.includes(name)))
        throw new Error('Incompatible review columns in ' + source.relation);
    }
    if (source.owner !== undefined) owners.push(source.owner);
    query.push(
      'SELECT ' +
        names.map(encode).join(',') +
        ' FROM ' +
        source.relation +
        (source.owner === undefined ? '' : ' WHERE dataset_id=$' + owners.length),
    );
  }
  const fields = names.map(quote).join(',');
  await from.query(
    'DECLARE vbh_copy NO SCROLL CURSOR FOR SELECT row_to_json(s)::text AS payload FROM (' +
      query.join(' UNION ') +
      ') s',
    owners,
  );
  let total = 0;
  for (;;) {
    const batch: { payload: string }[] = await from.query('FETCH FORWARD 512 FROM vbh_copy');
    if (!batch.length) break;
    const [{ matches }] = await to.query(
      `WITH copied AS (INSERT INTO ${target} (${fields})
          SELECT ${fields} FROM json_populate_recordset(NULL::${target},$1::json) RETURNING ${names.map(encode).join(',')})
       SELECT NOT EXISTS (SELECT value FROM jsonb_array_elements($1::jsonb)
          EXCEPT ALL SELECT to_jsonb(c) FROM copied c) AS matches`,
      ['[' + batch.map((row) => row.payload).join(',') + ']'],
    );
    if (!matches) throw new Error('Copied values differ in ' + target);
    total += batch.length;
  }
  await from.query('CLOSE vbh_copy');
  const [{ count }] = await to.query('SELECT count(*) FROM ' + target);
  if (Number(count) !== total) throw new Error('Copied row count differs in ' + target);
  return total;
}
