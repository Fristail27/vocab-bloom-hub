import { useEffect, useState } from 'react';
import { Alert, Button, Flex, Input, Select } from 'antd';
import { useTranslations } from 'next-intl';
import { SchemasApi } from '@/core/api/SchemasApi';

type Props = {
  dataset: string;
  entity: string;
  missing?: string | undefined;
  disabled?: boolean;
  label: string;
} & (
  | { multiple: true; value: number[]; change: (ids: number[]) => void }
  | { multiple?: false; value: number | undefined; change: (id?: number) => void; required?: boolean }
);

export function RecordPicker(props: Props) {
  const t = useTranslations('schema_editor');
  const { dataset, entity, missing, disabled, label } = props;
  const [query, search] = useState('');
  const [after, setAfter] = useState(0);
  const [rows, setRows] = useState<{ id: number; label: string }[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    setBusy(true);
    void SchemasApi.records(dataset, entity, after, query, missing).then((result) => {
      if (!current) return;
      setBusy(false);
      setFailed('error' in result);
      if ('error' in result) {
        setRows([]);
        setNext(null);
        return;
      }
      setRows((prev) => (after ? [...prev, ...result.records] : result.records));
      setNext(result.next);
    });
    return () => {
      current = false;
    };
  }, [dataset, entity, missing, query, after]);
  return (
    <Flex gap="small" wrap>
      <Input.Search
        allowClear
        aria-label={t('find_record')}
        placeholder={t('find_record')}
        style={{ width: 220 }}
        disabled={disabled}
        onSearch={(q) => {
          setAfter(0);
          search(q);
        }}
      />
      <Select<number | number[]>
        aria-label={label}
        placeholder={label}
        disabled={disabled || busy}
        loading={busy}
        style={{ minWidth: 200, flex: 1 }}
        mode={props.multiple ? 'multiple' : undefined}
        maxCount={props.multiple ? 50 : undefined}
        allowClear={props.multiple || !props.required}
        value={props.value}
        onChange={(value) =>
          props.multiple ? props.change(value as number[]) : props.change(value as number | undefined)
        }
        options={rows.map((row) => ({ value: row.id, label: row.label + ' · ' + row.id }))}
      />
      {next !== null && (
        <Button disabled={busy || disabled} onClick={() => setAfter(next)}>
          {t('load_more')}
        </Button>
      )}
      {failed && <Alert type="error" title={t('failed')} />}
    </Flex>
  );
}
