import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { EnPartOfSpeechE, EnWordFormsE, PublicSearchWordV1T } from 'server/types';

jest.mock('next-intl', () => ({
  useTranslations: () => {
    const t = (key: string) => key;
    t.has = () => false;
    return t;
  },
}));

jest.mock('@/core/api/EnApi', () => ({
  // the playground runs against the public prefix and shows the v1 envelope
  EnApi: { publicPost: jest.fn(), publicGet: jest.fn() },
}));

import { EnApi } from '@/core/api/EnApi';
import { ApiEndpointKeyE, DOCUMENTED_ENDPOINTS } from '../../../constants';
import { ApiPlayground } from '../index';

const searchEndpoint = DOCUMENTED_ENDPOINTS.find(({ key }) => key === ApiEndpointKeyE.search_get)!;
const wordEndpoint = DOCUMENTED_ENDPOINTS.find(({ key }) => key === ApiEndpointKeyE.word)!;
const wordsEndpoint = DOCUMENTED_ENDPOINTS.find(({ key }) => key === ApiEndpointKeyE.words)!;

const makeWord = (id: number, word: string): PublicSearchWordV1T =>
  ({
    id,
    word,
    part_of_speech: EnPartOfSpeechE.verb,
    form_of_word: EnWordFormsE.base_form,
    forms: [],
  }) as unknown as PublicSearchWordV1T;

const typeSearch = (value: string) =>
  fireEvent.change(screen.getByRole('textbox', { name: /^(search|word)$/ }), { target: { value } });

const fillDataset = () =>
  fireEvent.change(screen.getByRole('textbox', { name: 'dataset' }), { target: { value: 'default' } });

const send = async () => {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'send_request' }));
  });
};

describe('ApiPlayground (issue #245)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('runs freedictionaryapi with default options omitted and shows its object response', async () => {
    (EnApi.publicGet as jest.Mock).mockResolvedValue({ word: 'take flight', entries: [], source: {} });
    const endpoint = DOCUMENTED_ENDPOINTS.find(({ key }) => key === ApiEndpointKeyE.freedictionaryapi_entries)!;
    render(<ApiPlayground endpoint={endpoint} />);
    fillDataset();
    typeSearch('take flight');
    await send();
    expect(EnApi.publicGet).toHaveBeenCalledWith('/compat/freedictionaryapi/v1/entries/en/take%20flight', {
      dataset: 'default',
    });
    expect(screen.getByText(/"entries":/)).toBeInTheDocument();
  });

  it('runs the compatibility route with English selected and shows the raw array', async () => {
    (EnApi.publicGet as jest.Mock).mockResolvedValue([
      { word: 'take flight', phonetics: [], meaning: { verb: [] } },
    ]);
    const endpoint = DOCUMENTED_ENDPOINTS.find(({ key }) => key === ApiEndpointKeyE.dictionaryapi_v1)!;
    render(<ApiPlayground endpoint={endpoint} />);
    fillDataset();
    typeSearch('take flight');
    await send();
    expect(EnApi.publicGet).toHaveBeenCalledWith('/compat/dictionaryapi/v1/entries/en/take%20flight', {
      dataset: 'default',
    });
    expect(screen.getByText(/"meaning":/)).toBeInTheDocument();
  });

  it('не даёт отправить запрос без обязательного параметра', () => {
    render(<ApiPlayground endpoint={searchEndpoint} />);

    expect(screen.getByRole('button', { name: 'send_request' })).toBeDisabled();

    typeSearch('run');
    expect(screen.getByRole('button', { name: 'send_request' })).toBeDisabled();
    fillDataset();
    expect(screen.getByRole('button', { name: 'send_request' })).toBeEnabled();
  });

  it('отправляет заполненные фильтры и показывает ответ в виде JSON', async () => {
    (EnApi.publicGet as jest.Mock).mockResolvedValue({ data: [makeWord(1, 'run')], meta: { count: 1 } });

    render(<ApiPlayground endpoint={searchEndpoint} />);
    fillDataset();
    typeSearch('run');
    await send();

    expect(EnApi.publicGet).toHaveBeenCalledWith('/v1/search', {
      search: 'run',
      dataset: 'default',
      limit: 10,
    });
    expect(screen.getByText(/"word": "run"/)).toBeInTheDocument();
    expect(screen.getByText(/"count": 1/)).toBeInTheDocument();
  });

  it('sends a selected dataset without confusing it with the search term', async () => {
    (EnApi.publicGet as jest.Mock).mockResolvedValue({ data: [], meta: { count: 0 } });
    render(<ApiPlayground endpoint={searchEndpoint} />);
    fillDataset();
    typeSearch('run');
    fireEvent.change(screen.getByRole('textbox', { name: 'dataset' }), {
      target: { value: 'reader_words' },
    });
    await send();
    expect(EnApi.publicGet).toHaveBeenCalledWith('/v1/search', {
      search: 'run',
      dataset: 'reader_words',
      limit: 10,
    });
  });

  it('requires grouped targets and submits them separately from the search term', async () => {
    (EnApi.publicGet as jest.Mock).mockResolvedValue({ data: [], meta: { datasets: 2, partial: false } });
    const endpoint = DOCUMENTED_ENDPOINTS.find(({ key }) => key === ApiEndpointKeyE.search_datasets_get)!;
    render(<ApiPlayground endpoint={endpoint} />);
    typeSearch('run');
    expect(screen.getByRole('button', { name: 'send_request' })).toBeDisabled();
    fireEvent.change(screen.getByRole('textbox', { name: 'datasets' }), {
      target: { value: 'default, reader_words' },
    });
    await send();
    expect(EnApi.publicGet).toHaveBeenCalledWith('/v1/search/datasets', {
      search: 'run',
      datasets: ['default', 'reader_words'],
      limit: 10,
      page: 1,
    });
  });

  it('переключает ответ между JSON и таблицей', async () => {
    (EnApi.publicGet as jest.Mock).mockResolvedValue({ data: [makeWord(1, 'run')], meta: { count: 1 } });

    render(<ApiPlayground endpoint={searchEndpoint} />);
    fillDataset();
    typeSearch('run');
    await send();

    fireEvent.click(screen.getByText('view_table'));

    expect(screen.queryByText(/"word": "run"/)).not.toBeInTheDocument();
    // the horizontally scrollable table renders its header twice
    expect(screen.getAllByText('col_word').length).toBeGreaterThan(0);
    expect(screen.getAllByText('run').length).toBeGreaterThan(0);
  });

  it('показывает ошибку сервера вместо ответа', async () => {
    (EnApi.publicGet as jest.Mock).mockResolvedValue({
      error: true,
      message: ['limit must not be greater than 100'],
    });

    render(<ApiPlayground endpoint={searchEndpoint} />);
    fillDataset();
    typeSearch('run');
    await send();

    expect(screen.getByText('request_failed')).toBeInTheDocument();
    expect(screen.getByText('limit must not be greater than 100')).toBeInTheDocument();
  });

  it('строит пример запроса из текущих фильтров', () => {
    render(<ApiPlayground endpoint={searchEndpoint} />);
    fillDataset();
    typeSearch('run');

    expect(
      screen.getByText(/curl -X GET '.*\/v1\/search\?search=run&dataset=default&limit=10'/),
    ).toBeInTheDocument();
  });

  it('выполняет GET-метод с path-параметром через публичный префикс (issue #272)', async () => {
    (EnApi.publicGet as jest.Mock).mockResolvedValue({
      data: [makeWord(1, 'run')],
      meta: { word: 'run', count: 1 },
    });

    render(<ApiPlayground endpoint={wordEndpoint} />);
    fillDataset();
    expect(screen.getByRole('button', { name: 'send_request' })).toBeDisabled();

    typeSearch('run');
    expect(screen.getByText(/curl -X GET '.*\/v1\/words\/run\?dataset=default'/)).toBeInTheDocument();
    await send();

    expect(EnApi.publicGet).toHaveBeenCalledWith('/v1/words/run', { dataset: 'default' });
    expect(screen.getByText(/"count": 1/)).toBeInTheDocument();
  });

  it('отправляет фильтры списка как query-параметры', async () => {
    (EnApi.publicGet as jest.Mock).mockResolvedValue({
      data: [],
      meta: { limit: 20, has_more: false, next_cursor: null },
    });

    render(<ApiPlayground endpoint={wordsEndpoint} />);
    fillDataset();
    await send();

    expect(EnApi.publicGet).toHaveBeenCalledWith('/v1/words', {
      dataset: 'default',
      form_of_word: ['base_form'],
      limit: 20,
    });
    expect(
      screen.getByText(/\/v1\/words\?dataset=default&form_of_word=base_form&limit=20'/),
    ).toBeInTheDocument();
  });
});
