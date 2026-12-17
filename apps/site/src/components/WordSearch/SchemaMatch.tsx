import React from 'react';
import { useTranslations } from 'next-intl';
import type { PublicSearchMatchV1T, PublicSearchSchemaV1T } from 'server/types';
import styles from './styles.module.scss';

export function SchemaMatch({
  match,
  schema,
}: {
  match: PublicSearchMatchV1T;
  schema?: PublicSearchSchemaV1T;
}) {
  const t = useTranslations('word');
  const boolean = useTranslations('api');
  const values = (scope: 'word' | 'form', fields: Record<string, unknown>) =>
    schema?.fields.flatMap((field) => {
      if (field.entity !== match.entity || field.scope !== scope) return [];
      const value = fields[field.id];
      if (value == null || value === '') return [];
      const label =
        field.type === 'choice'
          ? field.options?.find((option) => option.id === value)?.label
          : typeof value === 'boolean'
            ? boolean(value ? 'yes' : 'no')
            : String(value);
      if (!label) return [];
      return [
        <span key={field.id}>
          <bdi>{field.label}</bdi> · <bdi>{label}</bdi>
        </span>,
      ];
    }) ?? [];

  const word = values('word', match.fields);
  return (
    <>
      {match.form && (
        <div className={styles.match}>
          <span>
            {t('search_matched_form')}{' '}
            <strong>
              <bdi>{match.form.word}</bdi>
            </strong>
          </span>
          {values('form', match.form.fields)}
        </div>
      )}
      {word.length > 3 ? (
        <details className={styles.wordFields}>
          <summary>{t('search_word_fields')}</summary>
          <div className={styles.match}>{word}</div>
        </details>
      ) : (
        word.length > 0 && <div className={styles.match}>{word}</div>
      )}
    </>
  );
}
