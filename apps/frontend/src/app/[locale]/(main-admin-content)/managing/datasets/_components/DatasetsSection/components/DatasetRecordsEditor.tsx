'use client';

import { useRouter } from 'next/navigation';
import { useLocale } from 'next-intl';
import { useEffect, useState } from 'react';
import { Alert, Button, Checkbox, Flex, Form, Input, InputNumber, Modal, Popconfirm, Select, Spin } from 'antd';
import { useTranslations } from 'next-intl';
import type {
  RecordActivityT,
  RecordStatsT,
  DatasetSchemaInfoT,
  SchemaDefinitionT,
  SchemaEntityT,
  SchemaFieldT,
} from 'server/types/dictionary-schema';
import type { ErrorResT } from 'server/types';
import { SchemaDiff } from '@/components/SchemaDiff';
import { RecordPicker } from '@/components/RecordPicker';
import { SchemasApi } from '@/core/api/SchemasApi';

type Values = Record<string, unknown>;
type SelectedRecord = { entity: string; id: number; values: Values };
type FieldProps = {
  dataset: string;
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

function RecordField({ dataset, field, value, change, entities }: FieldProps) {
  const t = useTranslations('schema_editor');
  const choices = useTranslations('reconciliation');
  if (field.many) {
    const items = Array.isArray(value) ? value : [];
    const single = { ...field, many: false, required: true };
    return (
      <fieldset>
        <legend>
          {field.label}
          {field.required ? ' *' : ''}
        </legend>
        {items.map((item, i) => (
          <div key={i}>
            <RecordField
              dataset={dataset}
              field={single}
              value={item}
              change={(v) => change(items.map((old, j) => (j === i ? v : old)))}
              entities={entities}
            />
            {i > 0 && (
              <Button
                onClick={() => {
                  const copy = [...items];
                  copy.splice(i - 1, 0, ...copy.splice(i, 1));
                  change(copy);
                }}
              >
                {t('earlier')}
              </Button>
            )}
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
        <legend>
          {field.label}
          {field.required ? ' *' : ''}
        </legend>
        {!field.required && (
          <Checkbox checked={obj != null} onChange={(e) => change(e.target.checked ? defaults(nested) : null)}>
            {field.label}
          </Checkbox>
        )}
        {obj &&
          nested.map((child) => (
            <RecordField
              dataset={dataset}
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
      ? field.label + ' → ' + (entities.find((e) => e.id === field.target)?.label ?? '')
      : field.label;
  return (
    <Form.Item label={label} required={field.required}>
      {field.type === 'relation' ? (
        <RecordPicker
          dataset={dataset}
          entity={field.target!}
          label={label}
          required={field.required}
          value={value == null ? undefined : Number(value)}
          change={(id) => change(id ?? null)}
        />
      ) : field.type === 'boolean' ? (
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
        <Input
          aria-label={label}
          value={String(value ?? '')}
          onChange={(e) => change(e.target.value || (field.required ? '' : null))}
        />
      ) : (
        <InputNumber
          aria-label={label}
          precision={field.type === 'number' ? undefined : 0}
          value={value as number | null}
          onChange={change}
        />
      )}
    </Form.Item>
  );
}

function EntityEditor({
  schema,
  overview,
  dataset,
  entity,
  entities,
  initialRecord,
}: {
  schema: DatasetSchemaInfoT;
  overview: boolean;
  dataset: string;
  initialRecord?: SelectedRecord | undefined;
  entity: SchemaEntityT;
  entities: SchemaEntityT[];
}) {
  const t = useTranslations('schema_editor');
  const [values, setValues] = useState<Values>(() => initialRecord?.values ?? defaults(entity.fields));
  const [id, select] = useState<number | undefined>(initialRecord?.id);
  const locale = useLocale();
  const changes = useTranslations('changes');
  const [stats, setStats] = useState<RecordStatsT>();
  const [missing, filter] = useState<string>();
  const [activity, setActivity] = useState<RecordActivityT>();
  const [busy, setBusy] = useState(false);
  const errors = useTranslations('errors');
  const [failure, setFailure] = useState<string>();
  const errorMessage = (message: string) =>
    ['dataset_record_invalid', 'dataset_not_found', 'review_content_changed', 'change_outdated'].includes(
      message,
    )
      ? errors(message)
      : t('failed');
  const [bulkOpen, setBulkOpen] = useState(false);
  const [revision, reload] = useState(0);
  const [ids, setIds] = useState<number[]>([]);
  const [fieldId, setField] = useState<string>();
  const field = entity.fields.find((f) => f.id === fieldId);
  const [input, setInput] = useState<unknown>();
  useEffect(() => {
    if (!overview) return;
    let current = true;
    void SchemasApi.stats(dataset, entity.id).then((result) => {
      if (!current) return;
      if ('error' in result) setFailure(errorMessage(result.message));
      else setStats(result);
    });
    return () => {
      current = false;
    };
  }, [overview, dataset, entity.id, revision]);
  useEffect(() => {
    if (id === undefined) {
      setActivity(undefined);
      return;
    }
    let current = true;
    setBusy(true);
    void SchemasApi.activity(dataset, entity.id, id).then((result) => {
      if (!current) return;
      setFailure('error' in result ? errorMessage(result.message) : undefined);
      if ('error' in result) setActivity(undefined);
      else {
        setActivity(result);
        setValues(result.values);
      }
      setBusy(false);
    });
    return () => {
      current = false;
    };
  }, [dataset, entity.id, id, revision]);

  function pick(value?: number) {
    setBusy(value !== undefined);
    setActivity(undefined);
    setFailure(undefined);
    setValues(defaults(entity.fields));
    select(value);
  }
  async function mutate(request: Promise<{ success: true } | ErrorResT>) {
    setBusy(true);
    const result = await request;
    if ('error' in result) setFailure(errorMessage(result.message));
    else {
      setFailure(undefined);
      reload((v) => v + 1);
      setIds([]);
    }
    setBusy(false);
  }
  async function save(remove = false) {
    setBusy(true);
    const result = remove
      ? await SchemasApi.deleteRecord(dataset, entity.id, id!)
      : await SchemasApi.saveRecord(dataset, entity.id, values, id);
    if ('error' in result) {
      setFailure(errorMessage(result.message));
      setBusy(false);
      return;
    }
    setBusy(false);
    pick(remove ? undefined : result.id);
    reload((v) => v + 1);
  }
  const options = entity.fields.filter((f) => !f.many && f.type !== 'object');
  const dirty = activity && JSON.stringify(activity.values) !== JSON.stringify(values);
  return (
    <Flex vertical gap="middle">
      {failure && <Alert type="error" title={failure} />}
      {stats && (
        <section>
          <h3>{t('coverage', { count: stats.total })}</h3>
          <Flex gap="small" wrap>
            {entity.fields.map((f) => {
              const count = stats.fields.find((s) => s.id === f.id)?.empty ?? 0;
              return (
                <Button
                  key={f.id}
                  type={missing === f.id ? 'primary' : 'default'}
                  disabled={!count && missing !== f.id}
                  onClick={() => filter(missing === f.id ? undefined : f.id)}
                >
                  {f.label}
                  {f.required ? ' *' : ''} · {t('missing', { count })}
                </Button>
              );
            })}
          </Flex>
        </section>
      )}
      <RecordPicker
        key={String(missing) + ':' + revision}
        dataset={dataset}
        entity={entity.id}
        label={t('choose_record')}
        value={id}
        change={pick}
        disabled={busy}
        missing={missing}
      />
      <Flex>
        <Button disabled={busy} onClick={() => pick()}>
          {t('new_record')}
        </Button>
      </Flex>
      {options.length > 0 && (
        <details onToggle={(e) => setBulkOpen(e.currentTarget.open)}>
          <summary>{t('bulk_edit')}</summary>
          {bulkOpen && (
            <Flex vertical gap="small">
              <RecordPicker
                key={revision}
                dataset={dataset}
                entity={entity.id}
                label={t('bulk_edit')}
                multiple
                value={ids}
                change={setIds}
                disabled={busy}
              />
              <Select
                aria-label={t('field')}
                placeholder={t('field')}
                options={options.map((f) => ({ label: f.label, value: f.id }))}
                value={fieldId}
                onChange={(v) => {
                  setField(v);
                  setInput(initial(options.find((o) => o.id === v)!));
                }}
              />
              {field && (
                <Form layout="vertical" disabled={busy}>
                  <RecordField
                    key={field.id}
                    field={field}
                    entities={entities}
                    dataset={dataset}
                    value={input}
                    change={setInput}
                  />
                  <Popconfirm
                    title={t('apply_count', { count: ids.length })}
                    onConfirm={() =>
                      mutate(
                        SchemasApi.bulk(dataset, entity.id, {
                          schema_id: schema.id,
                          revision: schema.revision,
                          field: field.id,
                          value: input,
                          ids,
                        }),
                      )
                    }
                  >
                    <Button disabled={!ids.length || !!dirty || (field.required && input == null)}>
                      {t('apply_count', { count: ids.length })}
                    </Button>
                  </Popconfirm>
                </Form>
              )}
            </Flex>
          )}
        </details>
      )}
      <Form layout="vertical" disabled={busy || (id !== undefined && !activity)} onFinish={() => save()}>
        {entity.fields.map((field) => (
          <RecordField
            dataset={dataset}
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
      {id !== undefined && activity && (
        <>
          <Checkbox
            disabled={busy || !!dirty}
            checked={activity.checked}
            onChange={(e) =>
              mutate(SchemasApi.review(dataset, entity.id, id, activity.token, e.target.checked))
            }
          >
            {t('reviewed')}
          </Checkbox>
          <details>
            <summary>{t('record_history')}</summary>
            {activity.history.map((row) => (
              <section key={row.id}>
                <time>{new Date(row.created_at).toLocaleString(locale)}</time>
                <SchemaDiff fields={entity.fields} before={row.before} after={row.after} />
                {row.canRevert && (
                  <Popconfirm
                    title={changes('revert_confirm')}
                    onConfirm={() => mutate(SchemasApi.revert(dataset, entity.id, id, row.id))}
                  >
                    <Button disabled={busy || !!dirty}>{changes('revert')}</Button>
                  </Popconfirm>
                )}
              </section>
            ))}
          </details>
        </>
      )}
    </Flex>
  );
}

export function DatasetRecordsEditor({
  inline = false,
  overview = false,
  dataset,
  title,
  schema,
  close,
  initialRecord,
}: {
  dataset: string;
  title: string;
  inline?: boolean;
  overview?: boolean;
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
        choose(
          initialRecord?.entity ??
            result.definition.entities.find((e) => e.fields.some((f) => f.id === schema.spellings?.headword))
              ?.id ??
            result.definition.entities[0]?.id,
        );
      }
    });
    return () => {
      current = false;
    };
  }, [schema.id, schema.revision, schema.spellings?.headword, initialRecord?.entity]);
  const entity = definition?.entities.find((e) => e.id === entityId);
  const content = (
    <>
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
            schema={schema}
            overview={overview}
            initialRecord={entity.id === initialRecord?.entity ? initialRecord : undefined}
            key={dataset + ':' + entity.id + ':' + initialRecord?.id}
            dataset={dataset}
            entity={entity}
            entities={definition.entities}
          />
        </Flex>
      ) : (
        <Spin />
      )}
    </>
  );
  if (inline)
    return (
      <section>
        <h2>
          {title} · {schema.name}
        </h2>
        {content}
      </section>
    );
  return (
    <Modal
      open
      onCancel={close ?? (() => router.push('/' + locale + '/managing?dataset=' + encodeURIComponent(dataset)))}
      title={title + ' · ' + schema.name}
      footer={null}
      width={720}
    >
      {content}
    </Modal>
  );
}
