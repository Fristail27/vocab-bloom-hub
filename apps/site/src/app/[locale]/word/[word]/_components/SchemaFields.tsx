import React from 'react';
import { useTranslations } from 'next-intl';
import type { PublicSchemaFieldV1T, PublicWordSchemaEntityV1T } from 'server/types';

import { Pronounce } from '@/components/Pronounce';
import styles from '../../word.module.scss';

type Values = Record<string, unknown>;
type Field = PublicSchemaFieldV1T;

const isObject = (value: unknown): value is Values =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

function fieldList(fields: Field[], values: Values, booleanLabel: (value: boolean) => string) {
  function item(field: Field, value: unknown): React.ReactNode {
    if (field.type === 'object') {
      return isObject(value) ? fieldList(field.fields ?? [], value, booleanLabel) : null;
    }
    if (field.type === 'choice') return field.options?.find((option) => option.id === value)?.label;
    if (typeof value === 'boolean') return booleanLabel(value);
    if (typeof value === 'number') return String(value);
    return typeof value === 'string' && value.trim() ? value : null;
  }

  const rows = fields.map((field) => {
    const value = values[field.id];
    const items = (Array.isArray(value) ? value : [value])
      .map((part) => item(field, part))
      .filter((part) => part != null);
    if (!items.length) return null;
    return (
      <div key={field.id}>
        <dt>
          <bdi>{field.label}</bdi>
        </dt>
        <dd>
          {field.many ? (
            <ol>
              {items.map((part, index) => (
                <li key={index} dir="auto">
                  {part}
                </li>
              ))}
            </ol>
          ) : typeof items[0] === 'string' ? (
            <bdi>{items[0]}</bdi>
          ) : (
            items[0]
          )}
        </dd>
      </div>
    );
  });
  return rows.some(Boolean) ? <dl className={styles.schemaFields}>{rows}</dl> : null;
}

export const SchemaFields = ({ fields, values }: { fields: Field[]; values: Values }) => {
  const t = useTranslations('api');
  return fieldList(fields, values, (value) => t(value ? 'yes' : 'no'));
};

/** The spelling belongs to the repeated object identified by the revision.
 * A spelling may occur more than once, with different grammatical values. */
export function formCollection(entity: PublicWordSchemaEntityV1T) {
  if (!entity.form_field) return;
  for (const field of entity.fields) {
    if (!field.many || field.type !== 'object') continue;
    const spelling = field.fields?.find((child) => child.id === entity.form_field);
    if (spelling) return { field, spelling };
  }
}

type SchemaFormsP = {
  field: Field;
  spelling: Field;
  values: unknown;
};

export const SchemaForms = ({ field, spelling, values }: SchemaFormsP) => {
  if (!Array.isArray(values)) return null;
  const forms = values.flatMap((row) => {
    if (!isObject(row)) return [];
    const word = row[spelling.id];
    return typeof word === 'string' ? [{ word, row }] : [];
  });
  if (!forms.length) return null;
  const details = field.fields?.filter((child) => child !== spelling) ?? [];
  return (
    <div className={styles.schemaForms}>
      <bdi className={styles.label}>{field.label}</bdi>
      <ol>
        {forms.map(({ word, row }, index) => (
          <li key={index}>
            <dl className={styles.schemaFields}>
              <dt>
                <bdi>{spelling.label}</bdi>
              </dt>
              <dd className={styles.formWord}>
                <bdi>{word}</bdi>
                <Pronounce word={word} small />
              </dd>
            </dl>
            <SchemaFields fields={details} values={row} />
          </li>
        ))}
      </ol>
    </div>
  );
};
