'use client';

import { useRouter } from 'next/navigation';
import { useLocale } from 'next-intl';
import { useEffect, useState } from 'react';
import { Alert, Button, Checkbox, Flex, Form, Input, InputNumber, Modal, Popconfirm, Select, Spin } from 'antd';
import { useTranslations } from 'next-intl';
import type {
  DatasetSchemaInfoT,
  SchemaDefinitionT,
  SchemaEntityT,
  SchemaFieldT,
} from 'server/types/dictionary-schema';
import { SchemasApi } from '@/core/api/SchemasApi';

type Values = Record<string, unknown>;
type SelectedRecord = { entity: string; id: number; values: Values };
type FieldProps = {
  field: SchemaFieldT;
  value: unknown;
  change: (value: unknown) => void;
  entities: SchemaEntityT[];
};
function initial(field: SchemaFieldT): unknown {
  if (field.many) return [];
  if (!field.required) return null;
  if (field.type === 'boolean') return false;
  if (field.type === 'object') return defaults(field.fields ?? []);
  return null;
}
function defaults(fields: SchemaFieldT[]): Values {
  return Object.fromEntries(fields.map((f) => [f.id, initial(f)]));
}

function RecordField({ field, value, change, entities }: FieldProps) {
  const t = useTranslations('schema_editor');
  const choices = useTranslations('reconciliation');
  if (field.many) {
    const items = Array.isArray(value) ? value : [];
    const single = { ...field, many: false, required: true };
    return (
      <fieldset>
        <legend>{field.label}</legend>
        {items.map((item, i) => (
          <div key={i}>
            <RecordField
              field={single}
              value={item}
              change={(v) => change(items.map((old, j) => (j === i ? v : old)))}
              entities={entities}
            />
            <Button onClick={() => change(items.filter((_, j) => i !== j))}>{t('remove')}</Button>
          </div>
        ))}
        <Button onClick={() => change([...items, initial(single)])}>{t('add_value')}</Button>
      </fieldset>
    );
  }
  if (field.type === 'object') {
    const nested = field.fields ?? [];
    const obj = value as Values | null;
    return (
      <fieldset>
        <legend>{field.label}</legend>
        {!field.required && (
          <Checkbox checked={obj != null} onChange={(e) => change(e.target.checked ? defaults(nested) : null)}>
            {field.label}
          </Checkbox>
        )}
        {obj &&
          nested.map((child) => (
            <RecordField
              key={child.id}
              field={child}
              value={obj[child.id]}
              change={(v) => change({ ...obj, [child.id]: v })}
              entities={entities}
            />
          ))}
      </fieldset>
    );
  }
  const label =
    field.type === 'relation'
      ? field.label + ' → ' + (entities.find((e) => e.id === field.target)?.label ?? '') + ' (ID)'
      : field.label;
  return (
    <Form.Item label={label} required={field.required}>
      {field.type === 'boolean' ? (
        <Select
          aria-label={label}
          allowClear={!field.required}
          value={value == null ? undefined : Number(value)}
          options={[
            { value: 1, label: choices('yes') },
            { value: 0, label: choices('no') },
          ]}
          onChange={(v) => change(v === undefined ? null : Boolean(v))}
        />
      ) : field.type === 'choice' ? (
        <Select
          aria-label={label}
          allowClear={!field.required}
          value={value as string | null}
          options={field.options?.map((o) => ({ value: o.id, label: o.label }))}
          onChange={(v) => change(v ?? null)}
        />
      ) : field.type === 'text' ? (
        <Input aria-label={label} value={String(value ?? '')} onChange={(e) => change(e.target.value)} />
      ) : (
        <InputNumber
          aria-label={label}
          precision={field.type === 'number' ? undefined : 0}
          min={field.type === 'relation' ? 1 : undefined}
          value={value as number | null}
          onChange={change}
        />
      )}
    </Form.Item>
  );
}

function EntityEditor({
  dataset,
  entity,
  entities,
  initialRecord,
}: {
  dataset: string;
  initialRecord?: SelectedRecord | undefined;
  entity: SchemaEntityT;
  entities: SchemaEntityT[];
}) {
  const t = useTranslations('schema_editor');
  const [values, setValues] = useState<Values>(() => initialRecord?.values ?? defaults(entity.fields));
  const [id, select] = useState<number | undefined>(initialRecord?.id);
  const [rows, setRows] = useState<{ id: number; label: string }[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [busy, setBusy] = useState(true);
  const [failure, setFailure] = useState(false);
  const [revision, reload] = useState(0);
  useEffect(() => {
    let current = true;
    void (async () => {
      const list = await SchemasApi.records(dataset, entity.id);
      if (!current) return;
      setFailure('error' in list);
      if (!('error' in list)) {
        setRows(list.records);
        setNext(list.next);
      }
      setBusy(false);
    })();
    return () => {
      current = false;
    };
  }, [dataset, entity.id, revision]);
  async function pick(value?: number) {
    if (value === undefined) {
      select(undefined);
      setValues(defaults(entity.fields));
      setFailure(false);
      return;
    }
    setBusy(true);
    const record = await SchemasApi.record(dataset, entity.id, value);
    setFailure('error' in record);
    if (!('error' in record)) {
      select(value);
      setValues(record.values);
    }
    setBusy(false);
  }
  async function save(remove = false) {
    setBusy(true);
    const result = remove
      ? await SchemasApi.deleteRecord(dataset, entity.id, id!)
      : await SchemasApi.saveRecord(dataset, entity.id, values, id);
    if ('error' in result) {
      setFailure(true);
      setBusy(false);
      return;
    }
    await pick(remove ? undefined : result.id);
    reload((v) => v + 1);
  }
  async function more() {
    if (next === null) return;
    setBusy(true);
    const result = await SchemasApi.records(dataset, entity.id, next);
    setFailure('error' in result);
    if (!('error' in result)) {
      setRows([...rows, ...result.records]);
      setNext(result.next);
    }
    setBusy(false);
  }
  return (
    <Flex vertical gap="middle">
      {failure && <Alert type="error" title={t('failed')} />}
      <Flex gap="small" wrap>
        <Select
          aria-label={t('choose_record')}
          placeholder={t('choose_record')}
          disabled={busy}
          value={id}
          onChange={pick}
          options={rows.map((row) => ({ value: row.id, label: row.label + ' · ' + row.id }))}
          showSearch={{ optionFilterProp: 'label' }}
        />
        {next !== null && (
          <Button disabled={busy} onClick={more}>
            {t('load_more')}
          </Button>
        )}
        <Button disabled={busy} onClick={() => pick()}>
          {t('new_record')}
        </Button>
      </Flex>
      <Form layout="vertical" disabled={busy} onFinish={() => save()}>
        {entity.fields.map((field) => (
          <RecordField
            key={field.id}
            field={field}
            entities={entities}
            value={values[field.id]}
            change={(v) => setValues((prev) => ({ ...prev, [field.id]: v }))}
          />
        ))}
        <Flex gap="small">
          <Button type="primary" htmlType="submit" loading={busy}>
            {t('save_record')}
          </Button>
          {id !== undefined && (
            <Popconfirm title={t('delete_record')} onConfirm={() => save(true)}>
              <Button danger>{t('delete')}</Button>
            </Popconfirm>
          )}
        </Flex>
      </Form>
    </Flex>
  );
}

export function DatasetRecordsEditor({
  dataset,
  title,
  schema,
  close,
  initialRecord,
}: {
  dataset: string;
  title: string;
  schema: DatasetSchemaInfoT;
  close?: () => void;
  initialRecord?: SelectedRecord | undefined;
}) {
  const t = useTranslations('schema_editor');
  const router = useRouter();
  const locale = useLocale();
  const [definition, setDefinition] = useState<SchemaDefinitionT>();
  const [entityId, choose] = useState<string>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    void SchemasApi.read(schema.id, schema.revision).then((result) => {
      if (!current) return;
      if ('error' in result) setFailed(true);
      else {
        setDefinition(result.definition);
        choose(initialRecord?.entity ?? result.definition.entities[0]?.id);
      }
    });
    return () => {
      current = false;
    };
  }, [schema.id, schema.revision, initialRecord?.entity]);
  const entity = definition?.entities.find((e) => e.id === entityId);
  return (
    <Modal
      open
      onCancel={close ?? (() => router.push('/' + locale + '/managing?dataset=' + encodeURIComponent(dataset)))}
      title={title + ' · ' + schema.name}
      footer={null}
      width={720}
    >
      {failed ? (
        <Alert type="error" title={t('failed')} />
      ) : definition && entity ? (
        <Flex vertical gap="middle">
          <Select
            aria-label={t('entity')}
            value={entity.id}
            options={definition.entities.map((e) => ({ label: e.label, value: e.id }))}
            onChange={choose}
          />
          <EntityEditor
            initialRecord={entity.id === initialRecord?.entity ? initialRecord : undefined}
            key={entity.id}
            dataset={dataset}
            entity={entity}
            entities={definition.entities}
          />
        </Flex>
      ) : (
        <Spin />
      )}
    </Modal>
  );
}
