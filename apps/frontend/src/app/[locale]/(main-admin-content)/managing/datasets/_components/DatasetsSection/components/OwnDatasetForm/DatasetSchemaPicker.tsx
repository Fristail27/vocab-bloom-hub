'use client';

import { useEffect, useState } from 'react';
import { Alert, Form, Select, Space } from 'antd';
import { useTranslations } from 'next-intl';
import { emptySchema, SchemaEditor } from '@/components/SchemaEditor';
import { SchemasApi } from '@/core/api/SchemasApi';
import { defaultSpellings, spellingFields } from 'server/core/utils/schema-spellings';
import type {
  DatasetSchemaSelectionT,
  SchemaDefinitionT,
  SchemaRevisionT,
  SchemaSummaryT,
} from 'server/types/dictionary-schema';

type Props = {
  value?: DatasetSchemaSelectionT;
  onChange?: (selection: DatasetSchemaSelectionT | undefined) => void;
};
export function DatasetSchemaPicker({ value, onChange }: Props) {
  const t = useTranslations('datasets');
  const s = useTranslations('schema_editor');
  const [schemas, setSchemas] = useState<SchemaSummaryT[]>([]);
  const [snapshot, setSnapshot] = useState<SchemaRevisionT>();
  const [failed, setFailed] = useState(false);
  const [draft, setDraft] = useState<SchemaDefinitionT>();
  const id = value && 'id' in value ? value.id : undefined;
  const revision = value && 'revision' in value ? value.revision : undefined;
  useEffect(() => {
    let current = true;
    void SchemasApi.list().then((result) => {
      if (!current) return;
      if ('error' in result) setFailed(true);
      else setSchemas(result);
    });
    return () => {
      current = false;
    };
  }, []);
  useEffect(() => {
    if (!id || !revision) return;
    let current = true;
    void SchemasApi.read(id, revision).then((result) => {
      if (!current) return;
      if ('error' in result) setFailed(true);
      else setSnapshot(result);
    });
    return () => {
      current = false;
    };
  }, [id, revision]);
  const inline = value && 'definition' in value;
  const definition = inline
    ? value.definition
    : snapshot && snapshot.schema_id === id && snapshot.revision === revision
      ? snapshot.definition
      : undefined;
  const spelling = definition && (value?.spellings ?? defaultSpellings(definition));
  const fields = definition && spellingFields(definition, spelling?.headword);
  const selected = schemas.find((item) => item.id === id);
  return (
    <Space orientation="vertical" style={{ width: '100%' }}>
      <Select
        aria-label={t('schema_label')}
        style={{ width: '100%' }}
        value={inline ? 'inline' : (id ?? 'legacy')}
        options={[
          { value: 'legacy', label: t('schema_legacy') },
          { value: 'inline', label: s('create') },
          ...schemas.map((item) => ({ value: item.id, label: item.name })),
        ]}
        onChange={(choice) => {
          if (choice === 'inline') onChange?.({ definition: draft ?? emptySchema() });
          else if (choice === 'legacy') onChange?.(undefined);
          else {
            const saved = schemas.find((item) => item.id === choice)!;
            onChange?.({ id: saved.id, revision: saved.revision });
          }
        }}
      />
      {failed && <Alert type="error" title={s('failed')} />}
      {selected && (
        <Select
          aria-label={s('versions')}
          value={revision}
          options={Array.from({ length: selected.revision }, (_, i) => ({
            value: i + 1,
            label: s('revision', { revision: i + 1 }),
          })).reverse()}
          onChange={(next) => onChange?.({ id: selected.id, revision: next })}
        />
      )}
      {inline && (
        <SchemaEditor
          value={value.definition}
          onChange={(next) => {
            setDraft(next);
            const { headword, forms } = spellingFields(next, spelling?.headword);
            onChange?.({
              definition: next,
              ...(headword && {
                spellings: {
                  headword: headword.id,
                  ...(spelling?.form && forms.some((f) => f.id === spelling.form) && { form: spelling.form }),
                },
              }),
            });
          }}
        />
      )}
      {fields && !fields.headword && (
        <Alert type="error" title={s('invalid', { path: t('schema_headword') })} />
      )}
      {value && fields?.headword && (
        <>
          <Form.Item label={t('schema_headword')}>
            <Select
              aria-label={t('schema_headword')}
              value={fields.headword.id}
              options={fields.headwords.map(({ id: field, label }) => ({ value: field, label }))}
              onChange={(headword) => onChange?.({ ...value, spellings: { headword } })}
            />
          </Form.Item>
          {!!fields.forms.length && (
            <Form.Item label={t('schema_form')}>
              <Select
                allowClear
                aria-label={t('schema_form')}
                value={spelling?.form}
                options={fields.forms.map((f) => ({ value: f.id, label: f.label }))}
                onChange={(form) =>
                  onChange?.({ ...value, spellings: { headword: fields.headword!.id, ...(form && { form }) } })
                }
              />
            </Form.Item>
          )}
        </>
      )}
    </Space>
  );
}
