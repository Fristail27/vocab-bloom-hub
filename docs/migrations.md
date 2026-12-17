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

Run `db:migrate-v1-to-v2` explicitly to copy an existing PostgreSQL instance into a separate, empty database.
The command reads one repeatable, read-only snapshot of a v1 registry with dataset namespaces
or of the intermediate shared tables from #691. It keeps local IDs, terms, visibility, settings,
audit and edit history, saved reconciliation decisions, embeddings and sequence positions.
Each catalog dataset receives its built-in schema revision. Own dictionaries and existing forks
receive the built-in English revision for their legacy fields. Saved reusable schema definitions
are copied as well. A database predating the dataset registry must first be upgraded to a
registry-based v1 release. Experimental schema bindings from an unpublished storage format
are reported as unsupported.

1. For the final cutover, stop the v1 application and any other writers. You can rehearse
   the copy on a live instance, but edits made after the snapshot belong to the old database.
   Take a full backup, or restore a backup into a scratch database and use that as the source.
   Keep the source and backup until you have checked the new instance.
2. Create an empty PostgreSQL database for v2. The source login needs to read application
   tables and sequences. The destination login needs the usual v2 provisioning privileges,
   including creating the `pg_trgm` extension. Allow disk space for the new tables, indexes
   and PostgreSQL's write-ahead log. Both databases can use the same PostgreSQL server.
3. Set both connection URLs explicitly. For example, with passwords provided by your
   PostgreSQL credential configuration:

   ```bash
   export V1_DATABASE_URL='postgresql://vbh@db/vbh_v1'
   export V2_DATABASE_URL='postgresql://vbh@db/vbh_v2'
   pg_dump --format=custom --file=vbh-v1.dump "$V1_DATABASE_URL"
   yarn workspace server db:migrate-v1-to-v2 > conversion.json
   ```

   From the v2 Compose installation, the equivalent command uses the compiled CLI in
   the server image. Use database hostnames reachable from the container:

   ```bash
   docker compose run --rm --no-deps -T -e V1_DATABASE_URL -e V2_DATABASE_URL server \
     node dist/src/db/legacy-conversion/cli.js > conversion.json
   ```

4. Progress and diagnostics go to stderr. After commit, the JSON report lists the source
   layout, legacy active dataset (informational), registry counts, pinned revisions and verified row counts per
   dataset and table. The command checks field values, validates foreign keys and refreshes
   planner statistics on populated dictionary tables before commit. Open the v2 application
   against the destination, confirm the public dictionary list and look up a known word and
   inflected form. Check a fork with local edits,
   its history and any saved conflict decisions. Set the deployment's `DATABASE_URL` to
   the verified destination when ready.

A failure or disconnection before commit rolls back the destination. Fix the reported problem
and run the same command against that empty database again. A destination that already contains
application tables is refused, including after a successful conversion. If the connection was
lost during commit, inspect the destination before retrying. To return to v1, stop v2 and point
the matching v1 server at its original database. Edits subsequently made in v2 are separate.

A fresh v2 installation only needs its normal startup. Startup on legacy storage reports
the manual command before it changes the database.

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
3. opens the application pool, loads the registry, which may be empty, and accepts requests.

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
