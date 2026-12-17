import { useTranslations } from 'next-intl';
import type { SchemaFieldT } from 'server/types/dictionary-schema';

type Values = Record<string, unknown>;

export function SchemaDiff({
  fields,
  before,
  after,
}: {
  fields: SchemaFieldT[];
  before: unknown;
  after: unknown;
}) {
  const t = useTranslations('changes');
  const choices = useTranslations('reconciliation');
  function format(field: SchemaFieldT, value: unknown): string {
    if (value == null) return '—';
    if (Array.isArray(value)) return value.map((item) => format(field, item)).join(' · ') || '—';
    if (field.type === 'object')
      return (field.fields ?? [])
        .map((child) => child.label + ' ' + format(child, (value as Values)[child.id]))
        .join(', ');
    if (typeof value === 'boolean') return choices(value ? 'yes' : 'no');
    return field.options?.find((option) => option.id === value)?.label ?? String(value);
  }
  return (
    <dl style={{ overflowWrap: 'anywhere' }}>
      {fields.map((field) => {
        const a = (before as Values | null)?.[field.id];
        const b = (after as Values | null)?.[field.id];
        if (JSON.stringify(a ?? null) === JSON.stringify(b ?? null)) return null;
        return (
          <div key={field.id}>
            <dt>
              <strong>{field.label}</strong>
            </dt>
            <dd>
              {t('before')} <bdi>{format(field, a)}</bdi> · {t('after')} <bdi>{format(field, b)}</bdi>
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
