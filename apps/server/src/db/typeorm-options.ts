import {
  DictionarySchema,
  DictionarySchemaRevision,
  DatasetSchemaBinding,
} from '../modules/SchemasModule/entities';
import * as path from 'path';
import { TypeOrmModuleOptions } from '@nestjs/typeorm';
import { checkIsPostgres, parseDatabaseUrl } from '../../configuration';
import { DICTIONARY_ENTITIES } from '../modules/EnModule/entities/dictionary-entities';
import { Settings } from '../modules/SettingsModule/entities/settings.entity';
import { AuditLog } from '../modules/AuditModule/entities/audit_log.entity';
import { Suggestion } from '../modules/SuggestionsModule/entities/suggestion.entity';
import { Dataset } from '../modules/DatasetsModule/entities/dataset.entity';
import { getDbPoolConfig } from '../core/utils/db-pool';
import { migrations } from './migrations';
import { RECONCILIATION_ENTITIES } from '../modules/EnModule/modules/EnReconciliation/entities';

export const REGISTRY_ENTITIES = [
  Settings,
  AuditLog,
  Dataset,
  DictionarySchema,
  DictionarySchemaRevision,
  DatasetSchemaBinding,
];

export const DB_ENTITIES = [
  ...DICTIONARY_ENTITIES,
  ...RECONCILIATION_ENTITIES,
  Suggestion,
  ...REGISTRY_ENTITIES,
];

// checkIsPostgres() is locked at the first call (entity import), so the
// DataSource driver can never diverge from the entity column types.
export const buildTypeOrmOptions = (): TypeOrmModuleOptions => {
  const base = {
    entities: DB_ENTITIES,
    autoLoadEntities: true,
  };

  if (checkIsPostgres()) {
    const pool = getDbPoolConfig();
    return {
      ...base,
      type: 'postgres',
      url: process.env.DATABASE_URL,
      // Pool limits for the pg driver (issue #333): DB_POOL_SIZE connections
      // at most, an idle client closed after DB_POOL_IDLE_TIMEOUT seconds.
      // Keep replicas × DB_POOL_SIZE under a managed instance's connection
      // limit (docs/environment.md)
      extra: {
        max: pool.max,
        idleTimeoutMillis: pool.idleTimeoutSeconds * 1000,
      },
      // Schema changes reach Postgres only through committed migrations;
      // auto-DDL against a real database is destructive (see issue #181)
      synchronize: false,
      migrations,
      migrationsRun: true,
      // The database may still be starting (docker compose brings both up at
      // once, an external instance may lag): keep trying for a minute before
      // giving up — the process manager restarts the server after that
      retryAttempts: 20,
      retryDelay: 3000,
    };
  }

  // An explicit sqlite:<path> DATABASE_URL (e.g. an isolated e2e database)
  // resolves relative to the server workspace cwd; :memory: is passed through
  const { sqlitePath } = parseDatabaseUrl(process.env.DATABASE_URL);
  const database = sqlitePath
    ? sqlitePath === ':memory:'
      ? sqlitePath
      : path.resolve(sqlitePath)
    : path.join(process.cwd(), '..', '..', 'dev.sqlite');

  return {
    ...base,
    type: 'better-sqlite3',
    database,
    // The SQLite mode is a development/test database (production requires a
    // postgres:// DATABASE_URL, see assertRequiredConfig): auto-DDL keeps it
    // in sync with the entities without migrations
    synchronize: true,
    prepareDatabase: (db) => {
      db.pragma('foreign_keys = ON');
    },
  };
};
