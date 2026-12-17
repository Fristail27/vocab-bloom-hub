const usage =
  'Set V1_DATABASE_URL to the source and V2_DATABASE_URL to a separate empty PostgreSQL database. Run yarn workspace server db:migrate-v1-to-v2.';

const args = process.argv.slice(2);
if (args.length === 1 && args[0] === '--help') {
  console.log(usage);
  process.exit(0);
}
const sourceUrl = process.env.V1_DATABASE_URL;
const targetUrl = process.env.V2_DATABASE_URL;
if (
  !sourceUrl ||
  !targetUrl ||
  args.length ||
  ![sourceUrl, targetUrl].every(
    (url) => URL.canParse(url) && /^postgres(ql)?:\/\//.test(url) && new URL(url).pathname.length > 1,
  )
) {
  console.error(usage);
  process.exit(1);
}
// Entity decorators choose their column types when the modules are loaded.
process.env.DATABASE_URL = targetUrl;
import { DataSource } from 'typeorm';
import { migrations } from '../migrations';
import { REGISTRY_ENTITIES } from '../typeorm-options';
import { convertLegacyDatabase } from './convert';

async function main(sourceUrl: string, targetUrl: string) {
  const source = new DataSource({
    type: 'postgres',
    url: sourceUrl,
    extra: { max: 1, options: '-c default_transaction_read_only=on' },
  });
  const target = new DataSource({
    type: 'postgres',
    url: targetUrl,
    extra: { max: 1 },
    entities: REGISTRY_ENTITIES,
    migrations,
  });
  try {
    await source.initialize();
    await target.initialize();
    const result = await convertLegacyDatabase(source, target, (line) => console.error(line));
    console.log(JSON.stringify(result, null, 2));
  } finally {
    if (target.isInitialized) await target.destroy();
    if (source.isInitialized) await source.destroy();
  }
}

main(sourceUrl, targetUrl).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
