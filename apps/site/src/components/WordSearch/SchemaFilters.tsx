import React from 'react';
import { useTranslations } from 'next-intl';
import type { PublicSearchFieldV1T } from 'server/types';
import { MAX_FILTERS, type FilterT } from './schema';
import styles from './styles.module.scss';

type PropsT = {
  fields: PublicSearchFieldV1T[];
  filters: FilterT[];
  labels?: PublicSearchFieldV1T[];
  disabled: boolean;
  invalid: boolean;
  onChange: (filters: FilterT[]) => void;
};

export function SchemaFilters({ fields, filters, labels, disabled, invalid, onChange }: PropsT) {
  const t = useTranslations('word');
  const boolean = useTranslations('api');
  const control = (field: PublicSearchFieldV1T) => {
    const { id, label, type, options } = field;
    const value = filters.find((filter) => filter.id === id)?.value ?? '';
    const props = {
      value,
      disabled: !value && filters.length >= MAX_FILTERS,
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
        const next = event.target.value;
        const rest = filters.filter((filter) => filter.id !== id);
        onChange(next ? [...rest, { id, value: next }] : rest);
      },
    };
    return (
      <label key={id}>
        <span dir="auto">
          {label}
          {fields.some((other) => other.id !== id && other.scope === field.scope && other.label === label) &&
            ` (${field.entity})`}
        </span>
        {type === 'choice' || type === 'boolean' ? (
          <select {...props}>
            <option value="">{t('search_any')}</option>
            {type === 'boolean' ? (
              <>
                <option value="true">{boolean('yes')}</option>
                <option value="false">{boolean('no')}</option>
              </>
            ) : (
              options?.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))
            )}
          </select>
        ) : type === 'text' ? (
          <input {...props} type="text" maxLength={256} dir="auto" placeholder={t('search_any')} />
        ) : (
          <input {...props} type="number" step={type === 'integer' ? 1 : 'any'} placeholder={t('search_any')} />
        )}
      </label>
    );
  };

  return (
    <div className={styles.filters}>
      {invalid && <p role="alert">{t('search_invalid_filters')}</p>}
      {filters.length > 0 && (
        <div className={styles.activeFilters}>
          {filters.map(({ id, value }, i) => {
            const field = labels?.find((candidate) => candidate.id === id);
            const display =
              field?.type === 'boolean' && (value === 'true' || value === 'false')
                ? boolean(value === 'true' ? 'yes' : 'no')
                : (field?.options?.find((option) => option.id === value)?.label ?? value);
            return (
              <button
                key={`${id}-${i}`}
                aria-label={`${t('search_remove_filter')} ${field?.label ?? id} · ${display}`}
                type="button"
                disabled={disabled}
                onClick={() => onChange(filters.filter((_, index) => index !== i))}
              >
                <bdi>{field?.label ?? id}</bdi> · <bdi>{display}</bdi> <span aria-hidden="true">×</span>
              </button>
            );
          })}
          <button type="button" disabled={disabled} onClick={() => onChange([])}>
            {t('search_clear_filters')}
          </button>
        </div>
      )}
      {fields.length > 0 && (
        <details>
          <summary>{t('search_filters')}</summary>
          <p className={styles.note}>{t('search_filters_hint', { count: MAX_FILTERS })}</p>
          {(['word', 'form'] as const).map((scope) => {
            const scoped = fields.filter((field) => field.scope === scope);
            return (
              scoped.length > 0 && (
                <fieldset key={scope} disabled={disabled}>
                  <legend>{t(scope === 'word' ? 'search_word_fields' : 'search_form_fields')}</legend>
                  {scoped.map(control)}
                </fieldset>
              )
            );
          })}
        </details>
      )}
    </div>
  );
}
