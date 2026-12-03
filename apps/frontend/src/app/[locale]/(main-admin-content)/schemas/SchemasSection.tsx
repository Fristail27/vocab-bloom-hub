'use client';

import { useState } from 'react';
import { Alert, App, ConfigProvider, Button, Card, Modal, Popconfirm, Select, Space } from 'antd';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import type { SchemaDefinitionT, SchemaSummaryT } from 'server/types/dictionary-schema';
import type { ErrorResT } from 'server/types';
import { schemaProblem } from 'server/core/utils/dictionary-schema';
import { SchemasApi } from '@/core/api/SchemasApi';
import { emptySchema, SchemaEditor } from '@/components/SchemaEditor';
import { Title } from '@/core/ui/Title';

type Draft = { definition: SchemaDefinitionT; source?: SchemaSummaryT; revision?: number; dirty?: boolean };

export function SchemasSection({ list }: { list: SchemaSummaryT[] | ErrorResT }) {
  const t = useTranslations('schema_editor');
  const router = useRouter();
  const { message } = App.useApp();
  const [draft, setDraft] = useState<Draft>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  function report(res: ErrorResT) {
    const key =
      res.message === 'schema_in_use' ? 'in_use' : res.message === 'schema_stale' ? 'stale' : 'failed';
    void message.error(t(key));
    router.refresh();
  }
  async function open(source: SchemaSummaryT, revision: number) {
    setBusy(true);
    const res = await SchemasApi.read(source.id, revision);
    setBusy(false);
    if ('error' in res) return report(res);
    setError('');
    setDraft({ definition: res.definition, source, revision });
  }
  async function save() {
    if (!draft) return;
    const problem = schemaProblem(draft.definition);
    if (problem) {
      setError(t('invalid', { path: problem }));
      return;
    }
    setBusy(true);
    const res = draft.source
      ? await SchemasApi.update(draft.source.id, draft.source.revision, draft.definition)
      : await SchemasApi.create(draft.definition);
    setBusy(false);
    if ('error' in res) return report(res);
    setDraft(undefined);
    router.refresh();
  }
  async function remove(schema: SchemaSummaryT) {
    setBusy(true);
    const res = await SchemasApi.remove(schema.id, schema.revision);
    setBusy(false);
    if ('error' in res) return report(res);
    router.refresh();
  }
  const historical = draft?.revision !== draft?.source?.revision;
  return (
    <section>
      <Title level={2}>{t('title')}</Title>
      <Space orientation="vertical" size="middle">
        <Button
          type="primary"
          disabled={busy}
          onClick={() => {
            setError('');
            setDraft({ definition: emptySchema() });
          }}
        >
          {t('create')}
        </Button>
        {'error' in list ? (
          <Alert
            type="error"
            title={t('failed')}
            action={<Button onClick={() => router.refresh()}>{t('reload')}</Button>}
          />
        ) : list.length === 0 ? (
          <p>{t('empty')}</p>
        ) : (
          list.map((schema) => (
            <Card key={schema.id} role="region" aria-label={schema.name} title={schema.name}>
              <p>{t('revision', { revision: schema.revision })}</p>
              <p>
                {t('datasets')}
                {' · '}
                {schema.datasets
                  .map((dataset) => `${dataset.name} (${t('revision', { revision: dataset.revision })})`)
                  .join(', ') || '—'}
              </p>
              <Space>
                <Button disabled={busy} onClick={() => void open(schema, schema.revision)}>
                  {t('open')}
                </Button>
                <Popconfirm
                  title={t('confirm', { name: schema.name })}
                  onConfirm={() => remove(schema)}
                  okText={t('delete')}
                  cancelText={t('cancel')}
                >
                  <Button danger disabled={busy || schema.datasets.length > 0}>
                    {t('delete')}
                  </Button>
                </Popconfirm>
              </Space>
            </Card>
          ))
        )}
      </Space>
      <Modal
        open={!!draft}
        width={760}
        title={draft?.source?.name ?? t('create')}
        onCancel={() => {
          if (!busy) setDraft(undefined);
        }}
        mask={{ closable: false }}
        footer={
          <Space>
            <Button disabled={busy} onClick={() => setDraft(undefined)}>
              {t('cancel')}
            </Button>
            {!historical && (
              <Button type="primary" loading={busy} onClick={() => void save()}>
                {t('save')}
              </Button>
            )}
          </Space>
        }
      >
        {draft && (
          <>
            {draft.source && (
              <Select
                aria-label={t('versions')}
                disabled={busy || draft.dirty}
                value={draft.revision}
                options={Array.from({ length: draft.source.revision }, (_, i) => ({
                  value: i + 1,
                  label: t('revision', { revision: i + 1 }),
                })).reverse()}
                onChange={(revision) => void open(draft.source!, revision)}
              />
            )}
            {error && <Alert type="error" title={error} />}
            <ConfigProvider componentDisabled={busy || historical}>
              <SchemaEditor
                value={draft.definition}
                onChange={(definition) => {
                  if (!busy && !historical) {
                    setDraft({ ...draft, definition, dirty: true });
                    setError('');
                  }
                }}
              />
            </ConfigProvider>
          </>
        )}
      </Modal>
    </section>
  );
}
