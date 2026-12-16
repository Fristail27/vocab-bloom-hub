import type { APIRequestContext } from '@playwright/test';

/** Install the dictionary explicitly before the browser fixtures add their own entries. */
export async function installDictionary(
  request: APIRequestContext,
  api: string,
  headers: Record<string, string> = {},
) {
  const res = await request.post(api + '/en/dictionary/import/upload', {
    headers,
    multipart: {
      dataset: 'default',
      words: { name: 'words.jsonl', mimeType: 'application/x-ndjson', buffer: Buffer.from('\n') },
    },
  });
  if (!res.ok()) throw new Error('Installing test dictionary failed: ' + (await res.text()));
}
