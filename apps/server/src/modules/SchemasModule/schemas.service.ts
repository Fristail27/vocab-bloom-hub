import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager, QueryFailedError, IsNull } from 'typeorm';
import { schemaProblem } from '../../../core/utils/dictionary-schema';
import type { SchemaDefinitionT, SchemaRevisionT, SchemaSummaryT } from '../../../types/dictionary-schema';
import { DictionarySchema, DictionarySchemaRevision } from './entities';

@Injectable()
export class SchemasService {
  constructor(private readonly db: DataSource) {}

  async list(): Promise<SchemaSummaryT[]> {
    const rows: {
      id: number;
      name: string;
      revision: number;
      dataset: string | null;
      pinned: number | null;
    }[] = await this.db.query(`SELECT s.id, s.name, s.revision, d.name AS dataset, b.revision AS pinned
        FROM dataset_schemas s LEFT JOIN dataset_schema_bindings b ON b.schema_id = s.id
        LEFT JOIN datasets d ON d.id = b.dataset_id WHERE s.template_key IS NULL ORDER BY s.name, s.id, d.name`);
    const schemas = new Map<number, SchemaSummaryT>();
    for (const row of rows) {
      const schema: SchemaSummaryT = schemas.get(row.id) ?? {
        id: row.id,
        name: row.name,
        revision: row.revision,
        datasets: [],
      };
      if (row.dataset !== null && row.pinned !== null)
        schema.datasets.push({ name: row.dataset, revision: row.pinned });
      schemas.set(row.id, schema);
    }
    return [...schemas.values()];
  }

  async read(id: number, revision: number): Promise<SchemaRevisionT> {
    const saved = await this.db.manager.findOneBy(DictionarySchemaRevision, { schema_id: id, revision });
    if (!saved) throw new NotFoundException();
    return saved;
  }

  // SQLite shares one connection; overlapping transactions there would be nested savepoints.
  private pending = Promise.resolve();
  private write<T>(work: (manager: EntityManager) => Promise<T>): Promise<T> {
    if (this.db.options.type === 'postgres') return this.db.transaction(work);
    const result = this.pending.then(() => this.db.transaction(work));
    this.pending = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  publish(
    definition: SchemaDefinitionT,
    previous?: { id: number; revision: number },
  ): Promise<SchemaRevisionT> {
    return this.write((em) => publishRevision(em, definition, previous));
  }

  async remove(id: number, revision: number) {
    try {
      await this.write(async (em) => {
        const result = await em.delete(DictionarySchema, { id, revision, template_key: IsNull() });
        if (!result.affected) throw new ConflictException('schema_stale');
      });
    } catch (error) {
      if (
        error instanceof QueryFailedError &&
        ['23001', '23503', 'SQLITE_CONSTRAINT_FOREIGNKEY', 'SQLITE_CONSTRAINT_TRIGGER'].includes(
          error.driverError.code,
        )
      )
        throw new ConflictException('schema_in_use');
      throw error;
    }
    return { success: true };
  }
}

/** The caller owns the transaction, including an inline dataset creation. */
export async function publishRevision(
  em: EntityManager,
  definition: SchemaDefinitionT,
  previous?: { id: number; revision: number },
): Promise<DictionarySchemaRevision> {
  const problem = schemaProblem(definition);
  if (problem) throw new BadRequestException(`schema_invalid: ${problem}`);
  const name = definition.name;
  const revision = (previous?.revision ?? 0) + 1;
  let id: number;
  if (previous) {
    id = previous.id;
    const changed = await em.update(
      DictionarySchema,
      { ...previous, template_key: IsNull() },
      { revision, name },
    );
    if (!changed.affected) throw new ConflictException('schema_stale');
  } else {
    const created = await em.save(DictionarySchema, { revision, name });
    id = created.id;
  }
  const snapshot = Object.assign(new DictionarySchemaRevision(), { schema_id: id, revision, definition });
  return em.save(snapshot);
}
