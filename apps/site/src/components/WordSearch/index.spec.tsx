/** @jest-environment jsdom */
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { WordSearch } from './index';
import en from '../../../messages/en';
import ar from '../../../messages/ar';
import ru from '../../../messages/ru';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('@/core/apiBase', () => ({ browserApiBase: () => '/api' }));
jest.mock('@/i18n/navigation', () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
}));

const hit = (id: number) => ({ id, word: `word${id}`, part_of_speech: 'noun' });
const response = (count: number, fuzzy = false, ok = true) =>
  ({
    ok,
    status: ok ? 200 : 503,
    json: async () => ({ data: Array.from({ length: count }, (_, i) => hit(i)), meta: { fuzzy } }),
  }) as Response;

describe('WordSearch status', () => {
  let container: HTMLDivElement;
  let root: Root;
  let fetchMock: jest.Mock;
  const originalFetch = globalThis.fetch;
  let enabled = false;
  beforeEach(() => {
    enabled = false;
    window.history.replaceState(null, '', '/');
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    fetchMock = jest.fn();
    globalThis.fetch = ((url: string, init?: RequestInit) =>
      url.endsWith('/datasets') && !url.includes('search/')
        ? Promise.resolve({ ok: true, json: async () => ({ data: [{ dataset: 'default' }] }) } as Response)
        : url.endsWith('/search/semantic/status')
          ? Promise.resolve({ ok: true, json: async () => ({ data: { enabled } }) } as Response)
          : fetchMock(url, ...(init ? [init] : []))) as typeof fetch;
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    globalThis.fetch = originalFetch;
  });
  const render = async (locale = 'en', messages = en) => {
    await act(async () =>
      root.render(
        <NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
          <WordSearch initialTerm="run" />
        </NextIntlClientProvider>,
      ),
    );
  };
  const submit = async () => {
    await act(async () => {
      container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
  };
  const status = () => container.querySelector('[role="status"]')!;

  it('checks readiness for the selected dataset in meaning mode without a lexical request', async () => {
    enabled = true;
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        data: { enabled: true, dataset: 'default', available: false, reason: 'semantic_vectors_unavailable' },
      }),
    });
    await render();
    await act(async () => container.querySelectorAll<HTMLInputElement>('input[name="search-mode"]')[1].click());
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/v1/search/semantic/status?dataset=default',
    ]);
    expect(container.textContent).toContain('compatible, up-to-date vectors');
  });

  it('keeps an empty live region mounted, announces loading and results, and preserves focus', async () => {
    let resolve!: (value: Response) => void;
    fetchMock.mockReturnValue(
      new Promise<Response>((done) => {
        resolve = done;
      }),
    );
    await render();
    const region = status();
    expect(region.textContent).toBe('');
    expect(region.getAttribute('aria-live')).toBe('polite');
    expect(region.getAttribute('aria-atomic')).toBe('true');
    expect(fetchMock).not.toHaveBeenCalled();
    const button = container.querySelector('button')!;
    button.focus();
    await submit();
    expect(status()).toBe(region);
    expect(region.textContent).toBe('Searching…');
    expect(container.querySelector('form')!.getAttribute('aria-busy')).toBe('true');
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(button);
    await submit();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => resolve(response(2)));
    expect(region.textContent).toBe('2 results shown.');
    expect(region.querySelector('ul')).toBeNull();
    expect(container.querySelectorAll('ul a')).toHaveLength(2);
    expect(container.querySelector('form')!.getAttribute('aria-busy')).toBe('false');
    expect(document.activeElement).toBe(button);
  });

  it('announces empty results, HTTP and network errors, and fuzzy recovery', async () => {
    fetchMock
      .mockResolvedValueOnce(response(0))
      .mockResolvedValueOnce(response(0, false, false))
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(response(1, true));
    await render();
    for (const expected of [
      'Nothing found.',
      'The dictionary did not answer.',
      'The dictionary did not answer.',
      '1 result shown. No exact match — these are the closest spellings.',
    ]) {
      await submit();
      expect(status().textContent).toBe(expected);
      expect(container.querySelector('form')!.getAttribute('aria-busy')).toBe('false');
    }
  });

  it.each([
    ['ar', ar, 1, 'تُعرض نتيجة واحدة.'],
    ['ar', ar, 2, 'تُعرض نتيجتان.'],
    ['ru', ru, 1, 'Показан 1 результат.'],
    ['ru', ru, 2, 'Показано 2 результата.'],
    ['ru', ru, 5, 'Показано 5 результатов.'],
  ] as const)('renders localized result counts (%s)', async (locale, messages, count, expected) => {
    fetchMock.mockResolvedValue(response(count));
    await render(locale, messages);
    await submit();
    expect(status().textContent).toBe(expected);
  });

  it('announces completion for a restored query', async () => {
    window.history.replaceState(null, '', '/?q=run&dataset=default');
    fetchMock.mockResolvedValue(response(1));
    await render();
    expect(status().textContent).toBe('1 result shown.');
  });
  it('restores a selected dictionary and links to its exact word tab', async () => {
    window.history.replaceState(null, '', '/en/word?q=run&dataset=wordnet');
    fetchMock.mockResolvedValue(response(1));
    await render();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/search?search=run&limit=20&dataset=wordnet&include_schema=true',
    );
    expect(container.querySelector('ul a')!.getAttribute('href')).toBe('/word/word0?dataset=wordnet');
  });

  it('keeps equal local IDs in separate groups and never calls a failed group empty', async () => {
    window.history.replaceState(null, '', '/en/word?q=run&datasets=default&datasets=wordnet');
    const group = (dataset: string) => ({
      dataset,
      title: dataset,
      attribution: dataset,
      license: 'CC0',
      status: 'ok',
      data: [hit(1)],
      meta: { page: 1, limit: 20, has_more: false, fuzzy: false },
    });
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ data: [group('default'), group('wordnet')], meta: { datasets: 2, partial: false } }),
    });
    await render();
    expect(container.querySelectorAll('section')).toHaveLength(2);
    expect([...container.querySelectorAll('ul a')].map((a) => a.getAttribute('href'))).toEqual([
      '/word/word1?dataset=default',
      '/word/word1?dataset=wordnet',
    ]);
    expect(status().textContent).toBe('2 results shown.');
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [
          {
            ...group('wordnet'),
            status: 'unavailable',
            data: undefined,
            meta: undefined,
            error: 'dataset_unavailable',
          },
        ],
        meta: { datasets: 1, partial: true },
      }),
    });
    await submit();
    expect(status().textContent).toBe('Some dictionaries could not be searched.');
    expect(container.querySelector('section')!.textContent).toContain('This dictionary could not be searched.');
    expect(container.textContent).not.toContain('Nothing found.');
  });

  const word = { entity: 'lexeme', scope: 'word', filterable: true };
  const form = { ...word, scope: 'form' };
  const caseField = {
    ...form,
    id: 'case',
    label: 'Case',
    type: 'choice',
    options: [
      { id: 'gen', label: 'Genitive' },
      { id: 'dat', label: 'Dative' },
    ],
  };
  const numberField = {
    ...form,
    id: 'number',
    label: 'Number',
    type: 'choice',
    options: [{ id: 'sg', label: 'Singular' }],
  };
  const match = {
    entity: 'lexeme',
    fields: { proper: false, rank: 0 },
    form: { id: 5, word: 'taras', fields: { case: 'gen', number: 'sg' } },
  };
  const lexeme = { ...hit(1), word: 'tara', schema_match: match };
  const params = () => new URLSearchParams(window.location.search);
  const lastRequest = () => new URL(fetchMock.mock.calls.at(-1)[0], window.location.href).searchParams;

  it('keeps typed controls on empty results and sends false, zero, text and stable option IDs', async () => {
    const fields = [
      { ...word, id: 'proper', label: 'Proper noun', type: 'boolean' },
      { ...word, id: 'rank', label: 'Rank', type: 'integer' },
      { ...word, id: 'weight', label: 'Weight', type: 'number' },
      { ...word, id: 'note', label: 'Note', type: 'text' },
      caseField,
      { ...numberField, filterable: false },
    ];
    const meta = { search_schema: { fields } };
    window.history.replaceState(
      null,
      '',
      '/?q=taras&dataset=tal&filter=proper=false&filter=rank=0&filter=weight=0.1&filter=note=a%3Db',
    );
    fetchMock
      .mockResolvedValueOnce({ ok: true, json: async () => ({ data: [], meta }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ data: [lexeme], meta }) });
    await render();
    expect(status().textContent).toBe('Nothing found.');
    const selects = container.querySelectorAll('select');
    expect(selects).toHaveLength(2);
    expect(selects[0].value).toBe('false');
    expect(
      [...container.querySelectorAll<HTMLInputElement>('input[type=number]')].map((e) => [e.step, e.value]),
    ).toEqual([
      ['1', '0'],
      ['any', '0.1'],
    ]);
    expect(container.querySelector<HTMLInputElement>('input[type=text]')?.value).toBe('a=b');
    await act(async () => {
      selects[1].value = 'gen';
      selects[1].dispatchEvent(new Event('change', { bubbles: true }));
    });
    await submit();
    expect(lastRequest().get('include_schema')).toBe('true');
    expect(lastRequest().getAll('filter')).toEqual([
      'proper=false',
      'rank=0',
      'weight=0.1',
      'note=a=b',
      'case=gen',
    ]);
    expect(params().getAll('filter')).toEqual(lastRequest().getAll('filter'));
    const result = container.querySelector('li')!;
    for (const text of [
      'Matched form taras',
      'Case · Genitive',
      'Number · Singular',
      'Proper noun · no',
      'Rank · 0',
    ])
      expect(result.textContent).toContain(text);
    expect(result.querySelector('a')?.getAttribute('href')).toBe('/word/tara?dataset=tal');
  });

  it('intersects filters with empty groups, but resolves matches against each original schema', async () => {
    window.history.replaceState(
      null,
      '',
      '/?q=taras&datasets=default&datasets=other&datasets=empty&filter=case=gen',
    );
    const group = (dataset: string, fields: object[], data: object[]) => ({
      dataset,
      status: 'ok',
      data,
      meta: { search_schema: { fields }, page: 1, has_more: false },
    });
    const data = [
      group('default', [caseField, numberField], [lexeme]),
      group(
        'other',
        [
          { ...caseField, label: 'Kasus', options: [{ id: 'gen', label: 'Genitiv' }] },
          { ...numberField, scope: 'word' },
        ],
        [lexeme],
      ),
      group('empty', [caseField], []),
    ];
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ data, meta: { partial: false } }) });
    await render();
    expect(container.querySelectorAll('select')).toHaveLength(1);
    expect([...container.querySelectorAll('option')].map((o) => o.textContent)).toEqual(['Any', 'Genitive']);
    const sections = container.querySelectorAll('section');
    expect(sections[0].textContent).toContain('Case · Genitive');
    expect(sections[1].textContent).toContain('Kasus · Genitiv');
    expect(sections[2].textContent).toContain('Nothing found.');
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        data: [data[0], { dataset: 'other', status: 'unavailable' }, data[2]],
        meta: { partial: true },
      }),
    });
    await submit();
    expect(container.querySelector('select')).toBeNull();
    expect(container.querySelector('section')?.textContent).toContain('Case · Genitive');
    expect(params().getAll('filter')).toEqual(['case=gen']);
    expect(status().textContent).toContain('Some dictionaries could not be searched.');
  });

  it('offers no form fields for a dictionary without forms or form caption for a direct hit', async () => {
    const fields = [{ ...word, id: 'proper', label: 'Proper noun', type: 'boolean' }];
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        data: [{ ...lexeme, schema_match: { entity: 'lexeme', fields: { proper: false } } }],
        meta: { search_schema: { fields } },
      }),
    });
    await render();
    await submit();
    expect(container.querySelectorAll('select')).toHaveLength(1);
    expect(container.textContent).not.toContain('Matched form');
    expect(container.querySelector('li')?.textContent).toContain('Proper noun · no');
  });

  it('disables only unused controls at eight distinct filters and lets the reader remove one', async () => {
    const fields = Array.from({ length: 9 }, (_, i) => ({
      ...word,
      id: `f${i}`,
      label: `Field ${i}`,
      type: 'boolean',
    }));
    const filters = fields.slice(0, 8).map(({ id }) => `${id}=false`);
    const query = new URLSearchParams({ q: 'run', dataset: 'default' });
    filters.forEach((value) => query.append('filter', value));
    window.history.replaceState(null, '', '/?' + query);
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ data: [], meta: { search_schema: { fields } } }),
    });
    await render();
    expect(lastRequest().getAll('filter')).toEqual(filters);
    const controls = container.querySelectorAll('select');
    expect(controls[0].disabled).toBe(false);
    expect(controls[8].disabled).toBe(true);
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[aria-label^="Remove filter Field 0"]')!.click(),
    );
    expect(controls[8].disabled).toBe(false);
    expect(params().getAll('filter')).toEqual(filters.slice(1));
  });

  it('withholds unverified filtered results and never retries without the filter', async () => {
    window.history.replaceState(null, '', '/?q=run&dataset=default&filter=proper=false');
    fetchMock.mockResolvedValueOnce(response(1));
    await render();
    expect(container.querySelector('li')).toBeNull();
    expect(container.querySelector('[role=alert]')?.textContent).toContain('Some filters are invalid');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(lastRequest().getAll('filter')).toEqual(['proper=false']);
  });

  it('rejects a word field and a form field sharing an ID even if the server accepts the value', async () => {
    window.history.replaceState(null, '', '/?q=taras&datasets=default&datasets=other&filter=case=gen');
    const data = ['default', 'other'].map((dataset, i) => ({
      dataset,
      status: 'ok',
      data: [lexeme],
      meta: { search_schema: { fields: [{ ...caseField, scope: i ? 'word' : 'form' }] } },
    }));
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ data, meta: { partial: false } }) });
    await render();
    expect(container.querySelector('select')).toBeNull();
    expect(container.querySelector('section')).toBeNull();
    expect(container.querySelector('[role=alert]')?.textContent).toContain('Some filters are invalid');
    expect(params().getAll('filter')).toEqual(['case=gen']);
  });

  it.each([
    'filter=case=gen&filter=case=dat',
    'filter=broken',
    Array.from({ length: 9 }, (_, i) => `filter=f${i}=1`).join('&'),
  ])('blocks malformed, duplicate or excessive URL filters until cleared (%s)', async (raw) => {
    window.history.replaceState(null, '', '/?q=run&dataset=default&' + raw);
    await render();
    await submit();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(container.querySelector('[role=alert]')?.textContent).toContain('Some filters are invalid');
    await act(async () =>
      [...container.querySelectorAll('button')]
        .find((button) => button.textContent === 'Clear filters')!
        .click(),
    );
    expect(params().has('filter')).toBe(false);
    fetchMock.mockResolvedValueOnce(response(1));
    await submit();
    expect(status().textContent).toBe('1 result shown.');
  });
});
