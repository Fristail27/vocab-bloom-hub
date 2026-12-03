import { Button, Checkbox, Input } from 'antd';
import { useTranslations } from 'next-intl';
import { schemaFieldTypes, type SchemaEntityT, type SchemaFieldT } from 'server/types/dictionary-schema';
import { changeType, named } from './model';
import styles from './styles.module.scss';

export function FieldSettings({
  field,
  entities,
  update,
}: {
  field: SchemaFieldT;
  entities: SchemaEntityT[];
  update: (next: SchemaFieldT) => void;
}) {
  const t = useTranslations('schema_editor');
  return (
    <>
      <fieldset className={styles.types}>
        <legend>{t('type')}</legend>
        <div>
          {schemaFieldTypes.map((type) => (
            <label key={type}>
              <input
                type="radio"
                name={field.id}
                value={type}
                checked={field.type === type}
                onChange={() => update(changeType(field, type))}
              />
              {t(type)}
            </label>
          ))}
        </div>
      </fieldset>
      {field.type === 'choice' && (
        <fieldset className={styles.options}>
          <legend>{t('choices')}</legend>
          {field.options?.map((option) => (
            <div key={option.id}>
              <Input
                aria-label={t('option')}
                placeholder={t('option')}
                value={option.label}
                maxLength={120}
                onChange={(e) =>
                  update({
                    ...field,
                    options: field.options?.map((item) =>
                      item.id === option.id ? { ...item, label: e.target.value } : item,
                    ),
                  })
                }
              />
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
        </fieldset>
      )}
      {field.type === 'relation' && (
        <label className={styles.label}>
          {t('target')}
          <select value={field.target ?? ''} onChange={(e) => update({ ...field, target: e.target.value })}>
            <option value="">{t('select_target')}</option>
            {entities.map((entity) => (
              <option key={entity.id} value={entity.id}>
                {entity.label || t('unnamed_entity')}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className={styles.flags}>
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
    </>
  );
}
