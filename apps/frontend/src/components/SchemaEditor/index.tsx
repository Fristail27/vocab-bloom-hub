'use client';

import { Button, Checkbox, Input, Select } from 'antd';
import { useTranslations } from 'next-intl';
import {
  schemaFieldTypes,
  type SchemaDefinitionT,
  type SchemaEntityT,
  type SchemaFieldT,
  type SchemaFieldTypeT,
  type SchemaLabelT,
} from 'server/types/dictionary-schema';
import styles from './styles.module.scss';

// getRandomValues is also available on self-hosted HTTP instances.
const newId = () =>
  Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(16).padStart(8, '0')).join('');
const named = (): SchemaLabelT => ({ id: newId(), label: '' });
const newField = (): SchemaFieldT => ({
  ...named(),
  type: 'text',
  required: false,
  many: false,
  searchable: false,
});
const newEntity = (): SchemaEntityT => ({ ...named(), fields: [newField()] });
export const emptySchema = (): SchemaDefinitionT => ({ name: '', entities: [newEntity()] });

function replace<T extends SchemaLabelT>(items: T[], item: T) {
  return items.map((old) => (old.id === item.id ? item : old));
}

function changeType(field: SchemaFieldT, type: SchemaFieldTypeT): SchemaFieldT {
  const { id, label, many, searchable, required } = field;
  const next = { id, label, many, searchable, required, type };
  switch (type) {
    case 'object':
      return { ...next, fields: [newField()] };
    case 'choice':
      return { ...next, options: [named()] };
    case 'relation':
      return { ...next, target: '' };
    default:
      return next;
  }
}

function Fields({
  fields,
  entities,
  onChange,
}: {
  fields: SchemaFieldT[];
  entities: SchemaEntityT[];
  onChange: (fields: SchemaFieldT[]) => void;
}) {
  const t = useTranslations('schema_editor');
  const update = (field: SchemaFieldT) => onChange(replace(fields, field));
  return (
    <div className={styles.stack}>
      {fields.map((field) => (
        <fieldset className={styles.group} key={field.id}>
          <legend>{field.label || t('field')}</legend>
          <div className={styles.row}>
            <label>
              {t('field')}
              <Input
                value={field.label}
                maxLength={120}
                onChange={(e) => update({ ...field, label: e.target.value })}
              />
            </label>
            <label>
              {t('type')}
              <Select
                aria-label={t('type')}
                value={field.type}
                options={schemaFieldTypes.map((value) => ({ value, label: t(value) }))}
                onChange={(type) => update(changeType(field, type))}
              />
            </label>
            <Button danger type="text" onClick={() => onChange(fields.filter((item) => item.id !== field.id))}>
              {t('remove')}
            </Button>
          </div>
          <div className={styles.row}>
            {(['required', 'many', 'searchable'] as const).map((key) => (
              <Checkbox
                key={key}
                checked={field[key]}
                onChange={(e) => update({ ...field, [key]: e.target.checked })}
              >
                {t(key)}
              </Checkbox>
            ))}
          </div>
          {field.type === 'choice' && (
            <div className={styles.stack}>
              {(field.options ?? []).map((option) => (
                <div key={option.id} className={styles.row}>
                  <label>
                    {t('option')}
                    <Input
                      value={option.label}
                      maxLength={120}
                      onChange={(e) =>
                        update({
                          ...field,
                          options: replace(field.options ?? [], { ...option, label: e.target.value }),
                        })
                      }
                    />
                  </label>
                  <Button
                    type="text"
                    danger
                    onClick={() =>
                      update({ ...field, options: field.options?.filter((item) => item.id !== option.id) })
                    }
                  >
                    {t('remove')}
                  </Button>
                </div>
              ))}
              <Button onClick={() => update({ ...field, options: [...(field.options ?? []), named()] })}>
                {t('add_option')}
              </Button>
            </div>
          )}
          {field.type === 'relation' && (
            <label>
              {t('target')}
              <Select
                aria-label={t('target')}
                value={field.target || undefined}
                options={entities.map((entity) => ({ value: entity.id, label: entity.label || t('entity') }))}
                onChange={(target) => update({ ...field, target })}
              />
            </label>
          )}
          {field.type === 'object' && (
            <Fields
              fields={field.fields ?? []}
              entities={entities}
              onChange={(children) => update({ ...field, fields: children })}
            />
          )}
        </fieldset>
      ))}
      <Button onClick={() => onChange([...fields, newField()])}>{t('add_field')}</Button>
    </div>
  );
}

export function SchemaEditor({
  value,
  onChange,
}: {
  value: SchemaDefinitionT;
  onChange: (value: SchemaDefinitionT) => void;
}) {
  const t = useTranslations('schema_editor');
  const setEntities = (entities: SchemaEntityT[]) => onChange({ ...value, entities });
  const update = (entity: SchemaEntityT) => setEntities(replace(value.entities, entity));
  return (
    <div className={styles.stack}>
      <label>
        {t('name')}
        <Input
          value={value.name}
          maxLength={120}
          onChange={(e) => onChange({ ...value, name: e.target.value })}
        />
      </label>
      {value.entities.map((entity) => (
        <fieldset className={styles.group} key={entity.id}>
          <legend>{entity.label || t('entity')}</legend>
          <div className={styles.row}>
            <label>
              {t('entity')}
              <Input
                value={entity.label}
                maxLength={120}
                onChange={(e) => update({ ...entity, label: e.target.value })}
              />
            </label>
            <Button
              type="text"
              danger
              onClick={() => setEntities(value.entities.filter((item) => item.id !== entity.id))}
            >
              {t('remove')}
            </Button>
          </div>
          <Fields
            fields={entity.fields}
            entities={value.entities}
            onChange={(fields) => update({ ...entity, fields })}
          />
        </fieldset>
      ))}
      <Button onClick={() => setEntities([...value.entities, newEntity()])}>{t('add_entity')}</Button>
    </div>
  );
}
