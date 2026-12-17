import { useTranslations } from 'next-intl';
import type { SchemaDefinitionT, SchemaMeaningT } from 'server/types/dictionary-schema';
import styles from './styles.module.scss';

const roles = {
  word: 'text',
  title: 'text',
  definition: 'text',
  sort_order: 'integer',
  part_of_speech: 'choice',
} as const;

export function MeaningSettings({
  value,
  onChange,
  readOnly,
  problem,
}: {
  value: SchemaDefinitionT;
  onChange: (next: SchemaDefinitionT) => void;
  readOnly: boolean;
  problem?: string;
}) {
  const t = useTranslations('schema_editor');
  const mapping = value.meaning;
  const entities = value.entities.filter((e) => !['phrases', 'grammar_patterns'].includes(e.id));
  const entity = entities.find((e) => e.id === mapping?.entity);
  const change = (meaning?: SchemaMeaningT) => {
    const next = { ...value };
    if (meaning) next.meaning = meaning;
    else delete next.meaning;
    onChange(next);
  };
  const invalid = problem?.startsWith('meaning');
  return (
    <details className={styles.mapping} key={String(invalid)} open={invalid || Boolean(mapping)}>
      <summary>{t('mapping')}</summary>
      <p>{t('mapping_hint')}</p>
      <fieldset disabled={readOnly}>
        <label className={styles.label}>
          {t('mapping_entity')}
          <select
            value={mapping?.entity ?? ''}
            onChange={(event) => {
              const entity = event.target.value;
              change(entity ? { entity, word: '' } : undefined);
            }}
          >
            <option value="">{t('mapping_auto')}</option>
            {entities.map((e) => (
              <option key={e.id} value={e.id}>
                {e.label || e.id}
              </option>
            ))}
          </select>
        </label>
        {mapping &&
          (Object.keys(roles) as (keyof typeof roles)[]).map((role) => (
            <label key={role} className={styles.label}>
              {t(`mapping_${role}`)}
              <select
                value={mapping[role] ?? ''}
                onChange={(event) => {
                  const next = { ...mapping, [role]: event.target.value };
                  if (!event.target.value && role !== 'word') delete next[role];
                  change(next);
                }}
              >
                <option value="">—</option>
                {entity?.fields
                  .filter((f) => !f.many && f.type === roles[role])
                  .map((f) => (
                    <option
                      key={f.id}
                      value={f.id}
                      disabled={f.id !== mapping[role] && Object.values(mapping).includes(f.id)}
                    >
                      {f.label || f.id}
                    </option>
                  ))}
              </select>
            </label>
          ))}
      </fieldset>
    </details>
  );
}
