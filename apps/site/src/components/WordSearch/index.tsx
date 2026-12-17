'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import type {
  PublicApiErrorT,
  PublicDatasetsV1ResT,
  PublicSemanticSearchV1ResT,
  PublicSemanticStatusV1ResT,
  PublicSearchDatasetsV1ResT,
  PublicSearchWordV1T,
  PublicSearchSchemaV1T,
  PublicSearchV1ResT,
} from 'server/types';
import { MAX_SEARCH_DATASETS } from 'server/core/constants/datasets';

import { browserApiBase } from '@/core/apiBase';
import { Link } from '@/i18n/navigation';

import { SchemaFilters } from './SchemaFilters';
import { SchemaMatch } from './SchemaMatch';
import { acceptsFilter, appendFilters, readFilters, sharedFields, validFilters, type FilterT } from './schema';
import styles from './styles.module.scss';

type StateT =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'results'; items: PublicSearchWordV1T[]; fuzzy: boolean; dataset: string }
  | { kind: 'groups'; response: PublicSearchDatasetsV1ResT; query: string }
  | { kind: 'semantic'; response: PublicSemanticSearchV1ResT }
  | { kind: 'semantic_error' }
  | { kind: 'filter_error' }
  | { kind: 'error' };
type SearchModeT = 'spelling' | 'meaning';

const syncUrl = (query: string, datasets: string[], mode: SearchModeT, filters: FilterT[]) => {
  const url = new URL(window.location.href);
  if (mode === 'meaning') url.searchParams.set('mode', 'meaning');
  else url.searchParams.delete('mode');
  if (query) url.searchParams.set('q', query);
  else url.searchParams.delete('q');
  url.searchParams.delete('dataset');
  url.searchParams.delete('datasets');
  datasets.forEach((name) => url.searchParams.append(datasets.length === 1 ? 'dataset' : 'datasets', name));
  url.searchParams.delete('filter');
  if (mode === 'spelling') appendFilters(url.searchParams, filters);
  window.history.replaceState(null, '', url);
};

// Paging a single dictionary still uses the grouped contract. A new selection
// is checked by the API with all conditions intact, even before we have its schema.
async function fetchLexical(query: string, names: string[], filters: FilterT[], page?: number) {
  const grouped = names.length > 1 || page !== undefined;
  const params = new URLSearchParams({ search: query, limit: '20' });
  names.forEach((name) => params.append(grouped ? 'datasets' : 'dataset', name));
  if (page !== undefined) params.set('page', String(page));
  params.set('include_schema', 'true');
  appendFilters(params, filters);
  const res = await fetch(`${browserApiBase()}/v1/search${grouped ? '/datasets' : ''}?${params}`);
  if (res.ok) return res;
  if (res.status === 400 && filters.length) {
    const { message } = (await res.json()) as PublicApiErrorT;
    if (message === 'invalid_search_filter') return null;
  }
  throw new Error(String(res.status));
}

/** A selected search keeps each dictionary's results and links attributable to that dataset. */
export const WordSearch = ({ initialTerm = '' }: { initialTerm?: string }) => {
  const t = useTranslations('word');
  const [term, setTerm] = useState(initialTerm);
  const [mode, setMode] = useState<SearchModeT>('spelling');
  const [semanticEnabled, setSemanticEnabled] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [state, setState] = useState<StateT>({ kind: 'idle' });
  const [filters, setFilters] = useState<FilterT[]>([]);
  const [schemas, setSchemas] = useState(() => new Map<string, PublicSearchSchemaV1T>());
  const [inventory, setInventory] = useState<PublicDatasetsV1ResT['data'] | null>(null);
  const [inventoryError, setInventoryError] = useState(false);
  const inventoryLoading = useRef(false);
  const [paging, setPaging] = useState(false);
  const requestId = useRef(0);

  const selectedSchemas = selected.map((name) => schemas.get(name));
  const fields = sharedFields(selectedSchemas);
  const known = selected.length > 0 && selectedSchemas.every(Boolean);
  const missingSchema =
    state.kind === 'results'
      ? !schemas.has(state.dataset)
      : state.kind === 'groups' &&
        state.response.data.some((group) => group.status === 'ok' && !group.meta.search_schema);
  const invalid =
    mode === 'spelling' &&
    (!validFilters(filters) ||
      (filters.length > 0 && missingSchema) ||
      (known && filters.some((filter) => !acceptsFilter(fields, filter))) ||
      state.kind === 'filter_error');

  const loadDatasets = async () => {
    if (inventory || inventoryLoading.current) return;
    inventoryLoading.current = true;
    setInventoryError(false);
    try {
      const res = await fetch(`${browserApiBase()}/v1/datasets`);
      if (!res.ok) throw new Error(String(res.status));
      const list = ((await res.json()) as PublicDatasetsV1ResT).data;
      setInventory(list);
      if (list.length) setSelected((previous) => (previous.length ? previous : [list[0].dataset]));
    } catch {
      setInventoryError(true);
    } finally {
      inventoryLoading.current = false;
    }
  };

  const showGroups = (response: PublicSearchDatasetsV1ResT, query: string) => {
    const next = new Map<string, PublicSearchSchemaV1T>();
    for (const group of response.data) {
      if (group.status === 'ok' && group.meta.search_schema) next.set(group.dataset, group.meta.search_schema);
    }
    setSchemas(next);
    setState({ kind: 'groups', response, query });
  };

  const runSearch = async (query: string, names: string[], searchMode: SearchModeT, conditions: FilterT[]) => {
    if (!names.length || (searchMode === 'spelling' && !validFilters(conditions))) return;
    const id = ++requestId.current;
    setState({ kind: 'loading' });
    try {
      if (searchMode === 'meaning') {
        if (names.length > 1) throw new Error('one dataset required');
        const params = new URLSearchParams({ query, limit: '20' });
        if (names[0]) params.set('dataset', names[0]);
        const res = await fetch(`${browserApiBase()}/v1/search/semantic?${params}`);
        if (!res.ok) throw new Error(String(res.status));
        const response = (await res.json()) as PublicSemanticSearchV1ResT;
        if (id === requestId.current) setState({ kind: 'semantic', response });
        return;
      }
      const res = await fetchLexical(query, names, conditions);
      if (!res) {
        if (id === requestId.current) setState({ kind: 'filter_error' });
        return;
      }
      if (names.length > 1) {
        const response = (await res.json()) as PublicSearchDatasetsV1ResT;
        if (id === requestId.current) showGroups(response, query);
      } else {
        const { data, meta } = (await res.json()) as PublicSearchV1ResT;
        if (id !== requestId.current) return;
        const dataset = meta.dataset ?? names[0];
        setSchemas(new Map(meta.search_schema ? [[dataset, meta.search_schema]] : []));
        setState({ kind: 'results', items: data, fuzzy: meta.fuzzy, dataset });
      }
    } catch {
      if (id === requestId.current) setState({ kind: searchMode === 'meaning' ? 'semantic_error' : 'error' });
    }
  };

  useEffect(() => {
    let alive = true;
    const restoredRequest = requestId.current;
    const params = new URLSearchParams(window.location.search);
    const names = params.has('datasets') ? params.getAll('datasets') : params.getAll('dataset');
    const restoredMode = params.get('mode') === 'meaning' ? 'meaning' : 'spelling';
    const restoredFilters = restoredMode === 'spelling' ? readFilters(params) : [];
    setFilters(restoredFilters);
    setMode(restoredMode);
    setSelected(names);
    void loadDatasets();
    const query = params.get('q')?.trim();
    if (query) {
      setTerm(query);
      if (names.length && restoredMode === 'spelling')
        void runSearch(query, names, restoredMode, restoredFilters);
    }
    // One server flag controls both API and UI, including already-built images.
    // No model request is made by this capability read.
    void fetch(`${browserApiBase()}/v1/search/semantic/status`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    })
      .then(async (res) => res.ok && (await res.json()).data?.enabled === true)
      .catch(() => false)
      .then((enabled) => {
        if (!alive) return;
        setSemanticEnabled(enabled);
        if (restoredMode === 'meaning' && requestId.current === restoredRequest) {
          if (!enabled || names.length > 1) setState({ kind: 'semantic_error' });
          else if (query && names.length) void runSearch(query, names, 'meaning', []);
        }
      });
    return () => {
      alive = false;
      requestId.current++;
    };
    // Read once on mount: this page can be statically prerendered.
  }, []);

  const [capability, setCapability] = useState<PublicSemanticStatusV1ResT['data']>();
  const target = semanticEnabled && mode === 'meaning' && selected.length === 1 ? selected[0] : undefined;
  useEffect(() => {
    if (!target) return;
    let active = true;
    void fetch(`${browserApiBase()}/v1/search/semantic/status?dataset=${encodeURIComponent(target)}`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    })
      .then(async (res) => {
        if (!res.ok) return;
        const { data } = (await res.json()) as PublicSemanticStatusV1ResT;
        if (active && data?.dataset === target) setCapability(data);
      })
      .catch(() => {
        /* The search itself remains available for a retry. */
      });
    return () => {
      active = false;
    };
  }, [target]);
  const reason =
    target && capability?.dataset === target && capability.available === false ? capability.reason : undefined;

  const changeMode = (next: SearchModeT) => {
    requestId.current++;
    setMode(next);
    setState({ kind: 'idle' });
    syncUrl(term.trim(), selected, next, filters);
  };

  const choose = (names: string[]) => {
    requestId.current++;
    setState({ kind: 'idle' });
    setSelected(names);
    syncUrl(term.trim(), names, mode, filters);
  };

  const changeFilters = (next: FilterT[]) => {
    setFilters(next);
    setState({ kind: 'idle' });
    syncUrl(term.trim(), selected, mode, next);
  };

  const search = (event: React.FormEvent) => {
    event.preventDefault();
    const query = term.trim();
    if (!query || !selected.length || invalid || state.kind === 'loading' || paging) return;
    syncUrl(query, selected, mode, filters);
    if (mode === 'meaning' && !semanticEnabled) {
      requestId.current++;
      setState({ kind: 'semantic_error' });
      return;
    }
    void runSearch(query, selected, mode, filters);
  };

  const pageGroup = async (dataset: string, page: number) => {
    if (state.kind !== 'groups' || paging) return;
    const id = requestId.current;
    setPaging(true);
    try {
      const res = await fetchLexical(state.query, [dataset], filters, page);
      if (!res) {
        if (id === requestId.current) setState({ kind: 'filter_error' });
        return;
      }
      const response = (await res.json()) as PublicSearchDatasetsV1ResT;
      if (id === requestId.current)
        showGroups(
          {
            data: state.response.data.map((group) => (group.dataset === dataset ? response.data[0] : group)),
            meta: {
              ...state.response.meta,
              partial:
                response.meta.partial ||
                state.response.data.some((g) => g.dataset !== dataset && g.status === 'unavailable'),
            },
          },
          state.query,
        );
    } catch {
      // A closed target must not linger in a previously successful group.
      if (id === requestId.current) setState({ kind: 'error' });
    } finally {
      setPaging(false);
    }
  };

  const count =
    state.kind === 'results'
      ? state.items.length
      : state.kind === 'semantic'
        ? state.response.data.length
        : state.kind === 'groups'
          ? state.response.data.reduce((sum, g) => sum + (g.status === 'ok' ? g.data.length : 0), 0)
          : 0;
  const status =
    state.kind === 'loading' || paging
      ? t('search_loading')
      : state.kind === 'semantic_error'
        ? t('semantic_unavailable')
        : state.kind === 'error'
          ? t('search_error')
          : state.kind === 'results' || state.kind === 'groups' || state.kind === 'semantic'
            ? [
                count === 0
                  ? state.kind === 'groups' && state.response.meta.partial
                    ? ''
                    : t('search_empty')
                  : t('search_results', { count }),
                state.kind === 'results' && state.fuzzy ? t('search_fuzzy') : '',
                state.kind === 'groups' && state.response.meta.partial ? t('search_partial') : '',
              ]
                .filter(Boolean)
                .join(' ')
            : '';

  const results = (items: PublicSearchWordV1T[], dataset: string) => (
    <ul className={styles.results}>
      {items.map((item) => (
        <li key={item.id}>
          <Link href={`/word/${encodeURIComponent(item.word)}?dataset=${encodeURIComponent(dataset)}`}>
            {item.word}
          </Link>
          <small>{item.part_of_speech}</small>
          {item.transcription && <small>/{item.transcription.replace(/^[/[]|[/\]]$/g, '')}/</small>}
          {item.schema_match && <SchemaMatch match={item.schema_match} schema={schemas.get(dataset)} />}
        </li>
      ))}
    </ul>
  );

  return (
    <div>
      <form onSubmit={search} role="search" aria-busy={state.kind === 'loading' || paging}>
        {(semanticEnabled || mode === 'meaning') && (
          <fieldset className={styles.modes} disabled={state.kind === 'loading' || paging}>
            <legend>{t('search_mode')}</legend>
            <label>
              <input
                type="radio"
                name="search-mode"
                checked={mode === 'spelling'}
                onChange={() => changeMode('spelling')}
              />
              {t('search_by_spelling')}
            </label>
            {semanticEnabled && (
              <label>
                <input
                  type="radio"
                  name="search-mode"
                  checked={mode === 'meaning'}
                  disabled={selected.length > 1}
                  onChange={() => changeMode('meaning')}
                />
                {t('search_by_meaning')}
              </label>
            )}
          </fieldset>
        )}
        {semanticEnabled && (
          <p className={styles.note} aria-live="polite">
            {reason && state.kind === 'idle'
              ? t(
                  reason === 'semantic_mapping_unavailable' || reason === 'semantic_vectors_unavailable'
                    ? 'semantic_missing_data'
                    : 'semantic_unavailable',
                )
              : t(mode === 'meaning' ? 'semantic_hint' : 'semantic_dataset_hint')}
          </p>
        )}
        <div className={styles.form}>
          <input
            type="search"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            placeholder={t(mode === 'meaning' ? 'semantic_placeholder' : 'search_placeholder')}
            aria-label={t(mode === 'meaning' ? 'semantic_label' : 'search_label')}
            maxLength={mode === 'meaning' ? 1000 : undefined}
          />
          <button
            type="submit"
            disabled={!term.trim() || !selected.length || invalid}
            aria-disabled={state.kind === 'loading' || paging || !term.trim() || !selected.length || invalid}
          >
            {t('search_button')}
          </button>
        </div>
        <details
          className={styles.datasets}
          onToggle={(event) => {
            if (event.currentTarget.open) void loadDatasets();
          }}
        >
          <summary>
            {t('search_datasets')}
            {selected.length
              ? ` · ${selected.join(', ')}`
              : inventory?.length === 0
                ? ` · ${t('search_no_datasets')}`
                : ''}
          </summary>
          <p>
            {mode === 'meaning'
              ? t('semantic_dataset_hint')
              : t('search_dataset_hint', { count: MAX_SEARCH_DATASETS })}
          </p>
          {inventoryError ? (
            <p>
              {t('search_error')}{' '}
              <button type="button" onClick={() => void loadDatasets()}>
                {t('search_retry')}
              </button>
            </p>
          ) : !inventory ? (
            <p>{t('search_loading')}</p>
          ) : (
            <fieldset disabled={state.kind === 'loading' || paging}>
              <legend>{t('search_datasets')}</legend>
              {inventory.length === 0 && <p>{t('search_no_datasets')}</p>}
              {inventory.map((dataset) => (
                <label key={dataset.dataset}>
                  <input
                    type={mode === 'meaning' ? 'radio' : 'checkbox'}
                    name="search-dataset"
                    checked={selected.includes(dataset.dataset)}
                    disabled={
                      mode !== 'meaning' &&
                      !selected.includes(dataset.dataset) &&
                      selected.length >= MAX_SEARCH_DATASETS
                    }
                    onChange={(event) =>
                      choose(
                        event.target.checked
                          ? mode === 'meaning'
                            ? [dataset.dataset]
                            : [...selected, dataset.dataset]
                          : selected.filter((name) => name !== dataset.dataset),
                      )
                    }
                  />
                  {dataset.title ?? dataset.dataset}
                </label>
              ))}
            </fieldset>
          )}
        </details>
        {mode === 'spelling' && (
          <>
            {known && selected.length > 1 && !fields.length && !filters.length && (
              <p className={styles.note}>{t('search_no_shared_fields')}</p>
            )}
            <SchemaFilters
              fields={fields}
              filters={filters}
              labels={selectedSchemas.find(Boolean)?.fields}
              invalid={invalid}
              disabled={state.kind === 'loading' || paging}
              onChange={changeFilters}
            />
          </>
        )}
      </form>
      <p className={styles.note} role="status" aria-live="polite" aria-atomic="true">
        {!invalid && status}
      </p>
      {!invalid && state.kind === 'results' && state.items.length > 0 && results(state.items, state.dataset)}
      {state.kind === 'semantic' && (
        <section className={styles.group} aria-label={t('semantic_results')}>
          <h2>{t('semantic_results')}</h2>
          <p>
            {state.response.meta.dataset.title ?? state.response.meta.dataset.dataset} ·{' '}
            {state.response.meta.dataset.attribution} · {state.response.meta.dataset.license}
          </p>
          <ul className={styles.meanings}>
            {state.response.data.map(({ word, meaning }) => (
              <li key={meaning.id}>
                <Link
                  href={`/word/${encodeURIComponent(word.word)}?dataset=${encodeURIComponent(state.response.meta.dataset.dataset)}`}
                >
                  {word.word}
                </Link>{' '}
                <small>{word.part_of_speech}</small>
                <p>
                  <strong>{meaning.title}</strong>
                </p>
                <p>{meaning.definition}</p>
                {meaning.modified && <small>{t('semantic_modified')}</small>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {!invalid &&
        state.kind === 'groups' &&
        state.response.data.map((group) => (
          <section className={styles.group} key={group.dataset} aria-label={group.title ?? group.dataset}>
            <h2>{group.title ?? group.dataset}</h2>
            <p>
              {group.attribution} · {group.license}
            </p>
            {group.status === 'unavailable' ? (
              <p>{t('search_group_unavailable')}</p>
            ) : (
              <>
                {group.meta.fuzzy && <p>{t('search_fuzzy')}</p>}
                {group.data.length ? results(group.data, group.dataset) : <p>{t('search_empty')}</p>}
                {(group.meta.page > 1 || group.meta.has_more) && (
                  <nav
                    className={styles.paging}
                    aria-label={t('search_group_pages', { dataset: group.title ?? group.dataset })}
                  >
                    <button
                      type="button"
                      disabled={paging || group.meta.page <= 1}
                      onClick={() => void pageGroup(group.dataset, group.meta.page - 1)}
                    >
                      {t('search_previous')}
                    </button>
                    <span>{t('search_page', { page: group.meta.page })}</span>
                    <button
                      type="button"
                      disabled={paging || !group.meta.has_more || group.meta.page >= 20}
                      onClick={() => void pageGroup(group.dataset, group.meta.page + 1)}
                    >
                      {t('search_next')}
                    </button>
                  </nav>
                )}
              </>
            )}
          </section>
        ))}
    </div>
  );
};
