import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type { SchemaEntityT, SchemaFieldT } from 'server/types/dictionary-schema';
import styles from './styles.module.scss';

function ExampleField({ field, entities }: { field: SchemaFieldT; entities: SchemaEntityT[] }) {
  const t = useTranslations('schema_editor');
  const [count, setCount] = useState(1);
  const title = field.label || t('unnamed_field');
  function example(index: number) {
    const caption = title + (field.many ? ' (' + (index + 1) + ')' : '') + (field.required ? ' *' : '');
    if (field.type === 'object')
      return (
        <fieldset key={index} className={styles.exampleGroup}>
          <legend>{caption}</legend>
          {field.fields?.map((child) => (
            <ExampleField key={child.id} field={child} entities={entities} />
          ))}
        </fieldset>
      );
    if (field.type === 'relation')
      return (
        <div key={index} className={styles.label}>
          <span>{caption}</span>
          <span>
            {'→ '}
            {entities.find((e) => e.id === field.target)?.label || t('select_target')}
          </span>
        </div>
      );
    return (
      <label className={styles.label} key={index}>
        <span>{caption}</span>
        {field.type === 'choice' ? (
          <select defaultValue="">
            <option value="">—</option>
            {field.options?.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label || t('option')}
              </option>
            ))}
          </select>
        ) : (
          <input
            type={field.type === 'boolean' ? 'checkbox' : field.type === 'text' ? 'text' : 'number'}
            step={field.type === 'number' ? 'any' : undefined}
          />
        )}
      </label>
    );
  }
  if (!field.many) return example(0);
  return (
    <fieldset className={styles.exampleGroup}>
      <legend>
        {title} · {t('many')}
      </legend>
      {Array.from({ length: count }, (_, i) => example(i))}
      <button className={styles.addValue} type="button" onClick={() => setCount(count + 1)}>
        {t('add_value')}
      </button>
    </fieldset>
  );
}

export function EntryPreview({ entity, entities }: { entity: SchemaEntityT; entities: SchemaEntityT[] }) {
  const t = useTranslations('schema_editor');
  return (
    <div className={styles.preview}>
      <h3>{entity.label || t('unnamed_entity')}</h3>
      <p>{t('preview_hint')}</p>
      {entity.fields.map((field) => (
        <ExampleField field={field} entities={entities} key={field.id} />
      ))}
    </div>
  );
}
