import 'server-only';

import type {
  PublicChangeV1T,
  PublicHeadwordHistoryV1ResT,
  PublicDatasetsV1ResT,
  PublicMetaV1ResT,
  PublicWordDatasetV1T,
  PublicWordDatasetsV1ResT,
  PublicWordFieldsV1ResT,
  PublicWordV1ResT,
} from 'server/types';

import { serverApiBase } from './apiBase';
import { DatasetTermsT } from './datasetTerms';
import { getWithOneRetry, internalApiHeaders } from './internalApi';

// Recheck visibility on each render so cached pages do not expose closed dictionaries.
// Keep enough detail to correlate a failed render with the API request log,
// without logging the internal token, response body or connection URL.
const logHeadwordFailure = (path: string, details: Record<string, unknown>): void => {
  // eslint-disable-next-line no-console -- server-side diagnostics for the operator
  console.warn(
    JSON.stringify({
      event: 'dictionary_api_unavailable',
      path,
      internal_token_configured: Boolean(process.env.INTERNAL_API_TOKEN?.trim()),
      ...details,
    }),
  );
};

/**
 * Thrown by a page that cannot be rendered without the API (issue #480): the
 * route-level error boundary shows it and Next answers 500. The failed
 * render is not kept as a successful or missing page in the ISR cache.
 */
export class DictionaryUnavailableError extends Error {
  constructor() {
    super('the dictionary API is unavailable');
    this.name = 'DictionaryUnavailableError';
  }
}

export const fetchHeadwordDatasets = async (word: string): Promise<PublicWordDatasetV1T[] | null> => {
  const path = `/v1/words/${encodeURIComponent(word)}/datasets`;
  try {
    const res = await getWithOneRetry((signal) =>
      fetch(`${serverApiBase()}${path}`, { headers: internalApiHeaders(), cache: 'no-store', signal }),
    );
    if (res.status === 404) return [];
    if (!res.ok) {
      logHeadwordFailure(path, {
        status: res.status,
        request_id: res.headers.get('x-request-id'),
        retry_after: res.headers.get('retry-after'),
      });
      return null;
    }
    return ((await res.json()) as PublicWordDatasetsV1ResT).data;
  } catch (error) {
    const cause = error instanceof Error ? error.cause : undefined;
    logHeadwordFailure(path, {
      error: error instanceof Error ? error.name : 'UnknownError',
      code: cause && typeof cause === 'object' && 'code' in cause ? cause.code : undefined,
    });
    return null;
  }
};

export const fetchPublicDatasets = async (): Promise<PublicDatasetsV1ResT['data'] | null> => {
  try {
    const res = await getWithOneRetry((signal) =>
      fetch(`${serverApiBase()}/v1/datasets`, { headers: internalApiHeaders(), cache: 'no-store', signal }),
    );
    return res.ok ? ((await res.json()) as PublicDatasetsV1ResT).data : null;
  } catch {
    return null;
  }
};

export const firstPublicDataset = async (): Promise<string | undefined> =>
  (await fetchPublicDatasets())?.[0]?.dataset;

/** A server without the fields endpoint can still serve the ordinary word card. */
export const fetchWordFields = async (
  word: string,
  dataset: string,
): Promise<PublicWordFieldsV1ResT | null> => {
  const path = `/v1/words/${encodeURIComponent(word)}/datasets/${encodeURIComponent(dataset)}/fields`;
  try {
    const res = await getWithOneRetry((signal) =>
      fetch(`${serverApiBase()}${path}`, { headers: internalApiHeaders(), cache: 'no-store', signal }),
    );
    if (!res.ok) return null;
    const result = (await res.json()) as PublicWordFieldsV1ResT;
    return result.meta.dataset === dataset ? result : null;
  } catch {
    return null;
  }
};

/** GET /api/v1/words/{word}/datasets/{dataset}/history: the history read of a dataset that is not the served one */
export const fetchDatasetHistory = async (word: string, dataset: string): Promise<PublicChangeV1T[]> => {
  try {
    const res = await getWithOneRetry((signal) =>
      fetch(
        `${serverApiBase()}/v1/words/${encodeURIComponent(word)}/datasets/${encodeURIComponent(dataset)}/history`,
        { headers: internalApiHeaders(), cache: 'no-store', signal },
      ),
    );
    if (!res.ok) return [];

    return ((await res.json()) as PublicHeadwordHistoryV1ResT).data;
  } catch {
    return [];
  }
};

/** GET /api/v1/random: the headword of a random base-form entry, null when the API does not answer */
export const fetchRandomWord = async (dataset: string): Promise<string | null> => {
  try {
    const res = await fetch(`${serverApiBase()}/v1/random?dataset=${encodeURIComponent(dataset)}`, {
      headers: internalApiHeaders(),
      cache: 'no-store',
    });
    if (!res.ok) return null;

    return ((await res.json()) as PublicWordV1ResT).data.word;
  } catch {
    return null;
  }
};

/** GET /api/v1/meta, reduced to the terms of the data; the project's own when the API does not say */
export const fetchDatasetTerms = async (dataset: string): Promise<DatasetTermsT | null> => {
  try {
    const res = await getWithOneRetry((signal) =>
      fetch(`${serverApiBase()}/v1/meta?dataset=${encodeURIComponent(dataset)}`, {
        headers: internalApiHeaders(),
        cache: 'no-store',
        signal,
      }),
    );
    if (!res.ok) return null;
    const { data } = (await res.json()) as PublicMetaV1ResT;
    if (!data.source) return null;
    return {
      ...(data.title && { title: data.title }),
      source: data.source,
      license: data.license,
      license_url: data.license_url,
      attribution: data.attribution,
      attribution_url: data.attribution_url ?? null,
      notice: data.notice,
      license_text: data.license_text ?? '',
      origins: data.origins ?? [],
      description: data.description ?? null,
    };
  } catch {
    return null;
  }
};
