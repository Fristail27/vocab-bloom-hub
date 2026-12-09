import { Column, Entity, ForeignKey, PrimaryColumn, PrimaryGeneratedColumn } from 'typeorm';
import { Dataset } from '../DatasetsModule/entities/dataset.entity';
import type { SchemaDefinitionT, SchemaSpellingsT } from '../../../types/dictionary-schema';
import { checkIsPostgres } from '../../../configuration';

@Entity('dataset_schemas')
export class DictionarySchema {
  @Column({ type: 'text', nullable: true, unique: true }) template_key!: string | null;
  @PrimaryGeneratedColumn() id!: number;
  @Column('text') name!: string;
  @Column('integer') revision!: number;
}

@Entity('dataset_schema_revisions')
export class DictionarySchemaRevision {
  @ForeignKey(() => DictionarySchema, { onDelete: 'CASCADE' })
  @PrimaryColumn('integer')
  schema_id!: number;

  @PrimaryColumn('integer') revision!: number;
  @Column({ type: checkIsPostgres() ? 'jsonb' : 'simple-json' }) definition!: SchemaDefinitionT;
}

/** The dataset creation flow pins a specific immutable revision in this registry. */
@Entity('dataset_schema_bindings')
@ForeignKey(() => DictionarySchemaRevision, ['schema_id', 'revision'], ['schema_id', 'revision'], {
  onDelete: 'RESTRICT',
})
export class DatasetSchemaBinding {
  @ForeignKey(() => Dataset, { onDelete: 'CASCADE' })
  @PrimaryColumn('integer')
  dataset_id!: number;

  @Column('integer') schema_id!: number;
  @Column('integer') revision!: number;
  @Column({ type: checkIsPostgres() ? 'jsonb' : 'simple-json', nullable: true })
  spellings!: SchemaSpellingsT | null;
}
