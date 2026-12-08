# Database migrations

PostgreSQL v2 stores registry tables and per-dataset content tables in `public`.
On an empty database the server applies the v2 baseline. Bootstrap creates the
default dictionary and pins its built-in schema revision. SQLite development
databases continue to use TypeORM synchronization.

## Commands

All commands run in the `server` workspace and need `DATABASE_URL` (they refuse to start
without it — migrations target Postgres only):

```bash
DATABASE_URL=postgres://user:pass@host:5432/db yarn workspace server migration:show      # list applied/pending
DATABASE_URL=... yarn workspace server migration:run                                     # apply pending
DATABASE_URL=... yarn workspace server migration:revert                                  # roll back the last one
DATABASE_URL=... yarn workspace server migration:generate src/db/migrations/MyChange     # diff entities vs DB
yarn workspace server migration:create src/db/migrations/MyDataFix                       # empty migration skeleton
DATABASE_URL=... yarn workspace server db:reset                                          # DEV ONLY: wipe schema, re-run all migrations
```

> [!CAUTION]
> `db:reset` drops every table and type in the database and replays all migrations from
> scratch — a factory reset for a broken or half-migrated **development** database. Never point
> it at a database whose data you care about.

> [!TIP]
> `DATABASE_URL` may also come from the root `.env` — the CLI DataSource loads it the same way
> the server does. A variable already set in the shell wins over the `.env` value.

## Upgrading a database with dataset schemas

Startup inspects the PostgreSQL catalog before applying migrations, enabling
extensions or importing data. A v1 dictionary in `public`, a legacy dataset
registry, or the interim shared dictionary storage stops startup. The database
stays available to the matching old server. Keep that version and take a full
backup before planning the cutover. The standalone conversion command and
operator procedure are tracked in [#702](https://github.com/Fristail27/vocab-bloom-hub/issues/702).
Until the command ships, use a separate empty database to try v2.

## Dictionary migrations

Change the dataset provisioning code and add a migration for existing v2 datasets.
Read their registry IDs and pinned revisions, apply the change to the matching
physical tables in the same transaction, and exercise two dictionaries with
overlapping local IDs. The runtime list is in `src/db/migrations/index.ts`.
Generate registry-only diffs against a disposable migrated v2 database.

## Generating migrations for registry tables

1. Edit the entity (add a column, index, table, …).
2. Generate a migration against a Postgres database that has the **current** (pre-change)
   schema:

   ```bash
   DATABASE_URL=... yarn workspace server migration:generate src/db/migrations/AddRegistryField
   ```

   TypeORM diffs the entities against that database and writes
   `src/db/migrations/<timestamp>-AddFrequencyRank.ts` with `up()`/`down()`.

3. **Register the class in `src/db/migrations/index.ts`** — both the CLI and the running
   server read this explicit array (an explicit list resolves identically from ts-node and
   from the compiled `dist`, unlike path globs). A generated migration that is not listed
   there will never run.
4. Review the generated SQL, run `yarn format`, and commit the migration file together with
   the entity change in the same PR.

Once a migration has run, add later schema changes in a new migration with a new name and
timestamp. TypeORM records the migration's name, not a checksum of its SQL: editing an
applied file will not update existing databases. Test both a fresh schema and an upgrade
from the earlier schema; a passing fresh-database test alone does not cover that upgrade.
CI also runs `TEST_UPGRADE_BACKUP=true yarn workspace server test:postgres shared-dictionary.pg-spec.ts`
with `DATABASE_URL` pointing to a disposable PostgreSQL instance with database-creation
privileges. This test uses `pg_dump` and `pg_restore` to restore a populated v2 database and verify the restored
local IDs and schema bindings. A separate test checks that startup refuses a populated legacy database.

No local Postgres? Spin up a throwaway one, apply the already-committed migrations to bring
it to the current schema, then generate:

```bash
docker run -d --rm --name vbh-pg -e POSTGRES_PASSWORD=pg -e POSTGRES_DB=vbh -p 55432:5432 postgres:17-alpine
export DATABASE_URL=postgres://postgres:pg@localhost:55432/vbh
yarn workspace server migration:run
# ...edit the entity...
yarn workspace server migration:generate src/db/migrations/MyChange
docker stop vbh-pg
```

### Extensions

`AddEntryWordTrigramIndex` runs `CREATE EXTENSION IF NOT EXISTS pg_trgm` (trigram search).
`pg_trgm` ships with every Postgres distribution and is a _trusted_ extension since Postgres 13, so the database owner can create it without superuser rights; managed
services (RDS, Cloud SQL, Supabase, Neon, …) allow it too.

> [!TIP]
> If the migration fails with a permission error, create the extension once as a superuser and
> rerun `migration:run`.

### Hand-written migrations

`migration:generate` only diffs the schema. Write the migration yourself (start from
`migration:create`) when you need:

- **data backfills** — e.g. adding a `NOT NULL` column: add it as nullable, `UPDATE` existing
  rows, then set `NOT NULL`;
- **renames** — the generator sees a rename as drop + create, which loses data; write
  `ALTER TABLE ... RENAME COLUMN ...` manually;
- any other data transformation.

Keep `down()` a real inverse of `up()` — `migration:revert` executes it.

## How migrations run on deployment

On every start on Postgres, before its own connection is opened, the server
(`prepareDatabase` in `src/db/datasets.ts`):

1. reads the `migrations` table to see what has already been applied;
2. executes every pending shared migration in order inside **one transaction** (TypeORM's
   default `migrationsTransactionMode: "all"`) and records each;
3. opens the application pool, loads the active registry row and accepts requests.

A failed migration rolls that transaction back — every migration of that start with it, so the
database stays where the previous version left it — and **the server does not start**: better a
service that is down than one running against a schema its code does not match. A start with no
pending migrations is effectively instant. The operator's side — what an upgrade does to the
database, backups, and why the rollback is the pre-upgrade backup rather than `migration:revert`
— is in [`database.md`](./database.md#the-schema-migrations) and
[`operations.md`](./operations.md#upgrading-the-code).

## Troubleshooting

- If startup reports legacy dictionary storage, follow the upgrade procedure above.
- If a new migration never runs, check its registration in `src/db/migrations/index.ts`.
- Use the workspace migration commands with a PostgreSQL `DATABASE_URL`. Entity
  column types depend on the driver selected when the modules are imported.
