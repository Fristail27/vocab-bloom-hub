'use client';
import { useState } from 'react';
import { Alert, Button, Flex, Select } from 'antd';
import { useTranslations } from 'next-intl';
import type { SchemaRevisionT } from 'server/types/dictionary-schema';
import { RecordPicker } from '@/components/RecordPicker';
import { SchemasApi } from '@/core/api/SchemasApi';
import { alias, schemaVariables } from './utils/schema-mapping';
import type { SchemaItemT } from './types';
import { BulkRequestSection } from './index';

export function SchemaBulk({ dataset, schema }: { dataset: string; schema: SchemaRevisionT }) {
  const t = useTranslations('schema_editor');
  const b = useTranslations('bulk_request');
  const { definition, schema_id, revision } = schema;
  const [entity, setEntity] = useState(definition.entities[0]);
  const [fields, setFields] = useState<string[]>([]);
  const [ids, setIds] = useState<number[]>([]);
  const [snapshot, setSnapshot] = useState<SchemaItemT[]>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  async function load() {
    setBusy(true);
    const rows = await SchemasApi.selection(dataset, entity.id, { schema_id, revision, fields, ids });
    setBusy(false);
    setFailed('error' in rows);
    if ('error' in rows) return;
    setSnapshot(
      rows.map(({ id, values }) => {
        const identity = {
          dataset,
          schema_id,
          revision,
          entity: entity.id,
          id,
        };
        return { id, identity, schemaValues: schemaVariables(entity, values) };
      }),
    );
  }
  return (
    <Flex vertical gap="middle">
      <strong>
        {dataset} · {definition.name} · {t('revision', { revision })}
      </strong>
      {failed && <Alert type="error" title={t('invalid_mapping')} />}
      {snapshot ? (
        <>
          <Button onClick={() => setSnapshot(undefined)}>{b('back')}</Button>
          <BulkRequestSection snapshot={snapshot} />
        </>
      ) : (
        <>
          <Select
            disabled={busy}
            aria-label={b('source_table')}
            value={entity.id}
            options={definition.entities.map((e) => ({ label: e.label, value: e.id }))}
            onChange={(v) => {
              setEntity(definition.entities.find((e) => e.id === v)!);
              setIds([]);
              setFields([]);
            }}
          />
          <Select
            disabled={busy}
            mode="multiple"
            aria-label={t('field')}
            placeholder={t('field')}
            options={entity.fields.map((f, i) => ({ label: f.label + ' · {{' + alias(i) + '}}', value: f.id }))}
            value={fields}
            onChange={setFields}
          />
          <RecordPicker
            key={entity.id}
            multiple
            dataset={dataset}
            entity={entity.id}
            disabled={busy}
            label={t('choose_record')}
            value={ids}
            change={setIds}
          />
          <Button loading={busy} disabled={!ids.length || !fields.length} onClick={load}>
            {b('next')}
          </Button>
        </>
      )}
    </Flex>
  );
}
