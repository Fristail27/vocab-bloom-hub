import { ErrorCodes } from 'server/core/constants/error_codes';
import { AbstractBaseApi } from '../index';

const BASE = 'http://api.test/api';

type FetchMock = jest.Mock<Promise<Partial<Response>>, [string, RequestInit]>;

const makeHeaders = (map: Record<string, string>) => ({
  get: (key: string) => map[key] ?? null,
});

describe('AbstractBaseApi', () => {
  let fetchMock: FetchMock;

  beforeAll(() => {
    process.env.NEXT_PUBLIC_BASE_API_URL = BASE;
  });

  beforeEach(() => {
    window.history.replaceState({}, '', '/en/managing?dataset=default');
    fetchMock = jest.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
  });

  afterEach(() => {
    window.history.replaceState({}, '', '/');
    document.cookie = 'edited_dataset=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT';
  });

  describe('request / error unions', () => {
    it('возвращает данные при успешном ответе', async () => {
      fetchMock.mockResolvedValue({ ok: true, json: async () => ({ id: 1 }) });

      const res = await AbstractBaseApi.get<{ id: number }>(`${BASE}/en/1`);

      expect(res).toEqual({ id: 1 });
    });

    it('возвращает error-юнион при не-ok ответе, не бросая исключение', async () => {
      fetchMock.mockResolvedValue({ ok: false, json: async () => ({ message: 'word_doesnt_found' }) });

      const res = await AbstractBaseApi.get(`${BASE}/en/1`);

      expect(res).toEqual({ message: 'word_doesnt_found', error: true });
    });

    it('возвращает unparsed_data, если тело не парсится как JSON', async () => {
      fetchMock.mockResolvedValue({
        ok: true,
        json: async () => {
          throw new Error('invalid json');
        },
      });

      const res = await AbstractBaseApi.get(`${BASE}/en/1`);

      expect(res).toEqual({ error: true, message: ErrorCodes.unparsed_data });
    });

    it('возвращает failed_fetch при сетевой ошибке', async () => {
      fetchMock.mockRejectedValue(new Error('network down'));

      const res = await AbstractBaseApi.get(`${BASE}/en/1`);

      expect(res).toEqual({ error: true, message: ErrorCodes.failed_fetch });
    });

    it('сериализует body в JSON и шлёт куки', async () => {
      fetchMock.mockResolvedValue({ ok: true, json: async () => ({}) });

      await AbstractBaseApi.post(`${BASE}/v1/search`, { search: 'run', limit: 100 });

      const [, init] = fetchMock.mock.calls[0];
      expect(init.method).toBe('POST');
      expect(init.body).toBe(JSON.stringify({ search: 'run', limit: 100 }));
      expect(init.credentials).toBe('include');
      expect((init.headers as Record<string, string>)['Content-Type']).toBe('application/json');
    });

    it('добавляет query-параметры и пропускает undefined', async () => {
      fetchMock.mockResolvedValue({ ok: true, json: async () => ({}) });

      await AbstractBaseApi.get(`${BASE}/en/check-word/run`, {
        query: { partOfSpeech: 'verb', forPhrasal: undefined, limit: 5 },
      });

      const [url] = fetchMock.mock.calls[0];
      expect(url).toBe(`${BASE}/en/check-word/run?partOfSpeech=verb&limit=5&dataset=default`);
    });
  });

  describe('downloadFile / extractFilename', () => {
    const makeDownloadResponse = (headers: Record<string, string>) => ({
      ok: true,
      headers: makeHeaders(headers) as unknown as Headers,
      blob: async () => new Blob(['zip-content']),
    });

    it('достаёт имя файла из filename="..."', async () => {
      fetchMock.mockResolvedValue(
        makeDownloadResponse({ 'Content-Disposition': 'attachment; filename="export.zip"' }),
      );

      const res = await AbstractBaseApi.downloadFile(`${BASE}/en/export/1`);

      expect(res).toMatchObject({ filename: 'export.zip' });
    });

    it('предпочитает и декодирует filename*=UTF-8', async () => {
      fetchMock.mockResolvedValue(
        makeDownloadResponse({
          'Content-Disposition': `attachment; filename="fallback.zip"; filename*=UTF-8''%D1%81%D0%BB%D0%BE%D0%B2%D0%B0%D1%80%D1%8C.zip`,
        }),
      );

      const res = await AbstractBaseApi.downloadFile(`${BASE}/en/export/1`);

      expect(res).toMatchObject({ filename: 'словарь.zip' });
    });

    it('оставляет filename пустым без Content-Disposition', async () => {
      fetchMock.mockResolvedValue(makeDownloadResponse({}));

      const res = await AbstractBaseApi.downloadFile(`${BASE}/en/export/1`);

      expect('error' in res).toBe(false);
      expect((res as { filename?: string }).filename).toBeUndefined();
    });

    it('читает поток по чанкам и репортит прогресс', async () => {
      const chunks = [new Uint8Array([1, 2, 3]), new Uint8Array([4, 5])];
      let readIndex = 0;
      fetchMock.mockResolvedValue({
        ok: true,
        headers: makeHeaders({
          'Content-Length': '5',
          'Content-Type': 'application/zip',
        }) as unknown as Headers,
        body: {
          getReader: () => ({
            read: async () =>
              readIndex < chunks.length ? { done: false, value: chunks[readIndex++] } : { done: true },
          }),
        } as unknown as NonNullable<Response['body']>,
      });

      const onProgress = jest.fn();
      const res = await AbstractBaseApi.downloadFile(`${BASE}/en/export/1`, {}, onProgress);

      expect(onProgress.mock.calls).toEqual([
        [3, 5],
        [5, 5],
      ]);
      expect('error' in res).toBe(false);
      expect((res as { blob: Blob }).blob.size).toBe(5);
    });

    it('возвращает error-юнион при не-ok ответе', async () => {
      fetchMock.mockResolvedValue({ ok: false, json: async () => ({ message: 'not_found' }) });

      const res = await AbstractBaseApi.downloadFile(`${BASE}/en/export/1`);

      expect(res).toEqual({ message: 'not_found', error: true });
    });
  });

  describe('stream', () => {
    it('возвращает reader тела ответа', async () => {
      const reader = { read: async () => ({ done: true }) };
      fetchMock.mockResolvedValue({
        ok: true,
        body: { getReader: () => reader } as unknown as NonNullable<Response['body']>,
      });

      const res = await AbstractBaseApi.stream(`${BASE}/en/dictionary/export`);

      expect(res).toBe(reader);
    });

    it('возвращает unparsed_data, если у ответа нет тела', async () => {
      fetchMock.mockResolvedValue({ ok: true, body: null });

      const res = await AbstractBaseApi.stream(`${BASE}/en/dictionary/export`);

      expect(res).toEqual({ error: true, message: ErrorCodes.unparsed_data });
    });
  });
});

describe('AbstractBaseApi.baseURL (issue #316)', () => {
  const saved = { public: process.env.NEXT_PUBLIC_BASE_API_URL, internal: process.env.API_INTERNAL_URL };

  afterEach(() => {
    process.env.NEXT_PUBLIC_BASE_API_URL = saved.public;
    if (saved.internal === undefined) delete process.env.API_INTERNAL_URL;
    else process.env.API_INTERNAL_URL = saved.internal;
  });

  it('resolves a relative NEXT_PUBLIC_BASE_API_URL against the page origin in the browser', () => {
    process.env.NEXT_PUBLIC_BASE_API_URL = '/api';
    expect(AbstractBaseApi.baseURL).toBe(`${window.location.origin}/api`);
    process.env.NEXT_PUBLIC_BASE_API_URL = 'https://dict.example.com/api';
    expect(AbstractBaseApi.baseURL).toBe('https://dict.example.com/api');
  });

  it('defaults to /api on the page origin', () => {
    delete process.env.NEXT_PUBLIC_BASE_API_URL;
    expect(AbstractBaseApi.baseURL).toBe(`${window.location.origin}/api`);
  });

  it('ignores API_INTERNAL_URL in the browser: it is the server-side address only', () => {
    process.env.NEXT_PUBLIC_BASE_API_URL = 'https://dict.example.com/api';
    process.env.API_INTERNAL_URL = 'http://server:3010/api';
    expect(AbstractBaseApi.baseURL).toBe('https://dict.example.com/api');
  });
});

// issue #540: the admin routes of the dictionary get the dataset the switch of the header names
describe('AbstractBaseApi: the dataset that is edited', () => {
  let fetchMock: FetchMock;

  beforeAll(() => {
    process.env.NEXT_PUBLIC_BASE_API_URL = BASE;
  });

  beforeEach(() => {
    fetchMock = jest.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
  });

  afterEach(() => {
    window.history.replaceState({}, '', '/');
    document.cookie = 'edited_dataset=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT';
  });

  const urlOf = (call: number): URL => new URL(fetchMock.mock.calls[call][0]);

  it('pins editor reads and mutations to the URL dataset despite a cookie changed in another tab', async () => {
    document.cookie = 'edited_dataset=other; path=/';
    window.history.replaceState({}, '', '/en/managing/edit-word/1?dataset=mine&category=words_without_level');
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({}) });
    try {
      await AbstractBaseApi.get(`${BASE}/en/1`);
      await AbstractBaseApi.patch(`${BASE}/en/common-info/1`, { transcription: 'fixed' });
      expect(urlOf(0).searchParams.get('dataset')).toBe('mine');
      expect(urlOf(1).searchParams.get('dataset')).toBe('mine');
    } finally {
      window.history.replaceState({}, '', '/');
    }
  });

  it('does not request dictionary data without a selection even with a cookie', async () => {
    document.cookie = 'edited_dataset=other; path=/';
    window.history.replaceState({}, '', '/en/managing/edit-word/1');
    expect(await AbstractBaseApi.get(AbstractBaseApi.baseURL + '/en/words')).toEqual({
      error: true,
      message: ErrorCodes.dataset_name_invalid,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('names the chosen dataset on the routes of the dictionary, and on no other', async () => {
    window.history.replaceState({}, '', '/en/managing?dataset=my_words');
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({}) });

    await AbstractBaseApi.get(`${BASE}/en/words`, { query: { page: 2 } });
    await AbstractBaseApi.post(`${BASE}/en/add/word`, {});
    await AbstractBaseApi.get(`${BASE}/en/datasets`);
    await AbstractBaseApi.get(`${BASE}/en/audit`);
    await AbstractBaseApi.post(`${BASE}/en/dictionary/import`, {});
    await AbstractBaseApi.get(`${BASE}/v1/words/run`);
    await AbstractBaseApi.get(`${BASE}/settings`);
    await AbstractBaseApi.get(`${BASE}/en/statistics/datasets`);

    expect(urlOf(0).searchParams.get('dataset')).toBe('my_words');
    expect(urlOf(0).searchParams.get('page')).toBe('2');
    expect(urlOf(1).searchParams.get('dataset')).toBe('my_words');
    for (const call of [2, 3, 4, 5, 6, 7]) expect(urlOf(call).searchParams.get('dataset')).toBeNull();
  });
});

describe('statistics dataset selection', () => {
  afterEach(() => {
    window.history.replaceState({}, '', '/');
    document.cookie = 'edited_dataset=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT';
  });
  it.each(['common', 'translations', 'issues'])('uses the explicit dataset on the %s page', async (page) => {
    document.cookie = 'edited_dataset=other; path=/';
    window.history.replaceState({}, '', `/en/statistics/${page}?dataset=mine`);
    expect(await AbstractBaseApi.getDataset()).toBe('mine');
  });
});
