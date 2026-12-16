jest.mock('server-only', () => ({}));
jest.mock('../apiBase', () => ({ serverApiBase: () => 'http://api.test/api' }));

import {
  fetchPublicDatasets,
  fetchHeadwordDatasets,
  fetchDatasetHistory,
  fetchDatasetTerms,
  fetchWordFields,
} from '../dictionary';

describe('word page API diagnostics', () => {
  const fetchMock = jest.fn();
  let warn: jest.SpyInstance;
  const originalFetch = global.fetch;

  it('distinguishes an empty public registry from a failed inventory request', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ data: [] }));
    expect(await fetchPublicDatasets()).toEqual([]);
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 403 }));
    expect(await fetchPublicDatasets()).toBeNull();
  });

  beforeEach(() => {
    global.fetch = fetchMock;
    warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
    fetchMock.mockReset();
  });

  it('keeps the upstream status, request ID and Retry-After without logging credentials or body', async () => {
    const token = process.env.INTERNAL_API_TOKEN;
    process.env.INTERNAL_API_TOKEN = 'private-internal-token';
    try {
      fetchMock.mockResolvedValue(
        new Response('private response', {
          status: 429,
          headers: { 'x-request-id': 'request-123', 'retry-after': '60' },
        }),
      );
      expect(await fetchHeadwordDatasets('look')).toEqual(null);
      expect(JSON.parse(warn.mock.calls[0][0])).toEqual({
        event: 'dictionary_api_unavailable',
        path: '/v1/words/look/datasets',
        internal_token_configured: true,
        status: 429,
        request_id: 'request-123',
        retry_after: '60',
      });
      expect(warn.mock.calls[0][0]).not.toContain('private');
    } finally {
      if (token === undefined) delete process.env.INTERNAL_API_TOKEN;
      else process.env.INTERNAL_API_TOKEN = token;
    }
  });

  it('does not turn a missing word into an outage or log it as one', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 404 }));
    expect(await fetchHeadwordDatasets('absent')).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('records the connection error code after the retry fails', async () => {
    const error = new TypeError('fetch failed', {
      cause: Object.assign(new Error(), { code: 'ECONNREFUSED' }),
    });
    fetchMock.mockRejectedValue(error);
    expect(await fetchHeadwordDatasets('look')).toEqual(null);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(warn.mock.calls[0][0])).toMatchObject({
      path: '/v1/words/look/datasets',
      error: 'TypeError',
      code: 'ECONNREFUSED',
    });
  });
  it('reads the requested spelling in one dataset and tolerates servers without the fields route', async () => {
    const result = { meta: { dataset: 'tal' }, data: [] };
    fetchMock
      .mockResolvedValueOnce(Response.json(result))
      .mockResolvedValueOnce(new Response('', { status: 404 }));
    expect(await fetchWordFields('tara vel', 'tal')).toEqual(result);
    expect(fetchMock).toHaveBeenCalledWith(
      'http://api.test/api/v1/words/tara%20vel/datasets/tal/fields',
      expect.objectContaining({ cache: 'no-store' }),
    );
    expect(await fetchWordFields('tara', 'old')).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('rejects fields returned for another dataset even if local word IDs coincide', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ meta: { dataset: 'other' }, data: [{ word_id: 1 }] }));
    expect(await fetchWordFields('tara', 'tal')).toBeNull();
  });

  it('rechecks visibility on every server render, including history and terms', async () => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ data: [] })));
    await fetchHeadwordDatasets('look');
    await fetchDatasetHistory('look', 'wordnet');
    await fetchDatasetTerms('wordnet');
    expect(fetchMock).toHaveBeenCalledTimes(3);
    for (const [, options] of fetchMock.mock.calls) {
      expect(options.cache).toBe('no-store');
      expect(options.next).toBeUndefined();
    }
  });
});
