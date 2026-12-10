'use client';

import { useState } from 'react';
import { Alert, App, ConfigProvider, Button, Card, Modal, Popconfirm, Space } from 'antd';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import type { SchemaDefinitionT, SchemaSummaryT, SchemaTemplateSummaryT } from 'server/types/dictionary-schema';
import type { ErrorResT } from 'server/types';
import { schemaProblem } from 'server/core/utils/dictionary-schema';
import { SchemasApi } from '@/core/api/SchemasApi';
import { emptySchema, SchemaEditor } from '@/components/SchemaEditor';
import { Title } from '@/core/ui/Title';

import styles from './styles.module.scss';

type Draft = {
  viewingTemplate?: boolean;
  templateKey?: string;
  definition: SchemaDefinitionT;
  source?: SchemaSummaryT;
  revision?: number;
  dirty?: boolean;
};

export function SchemasSection({
  list,
  templates,
}: {
  list: SchemaSummaryT[] | ErrorResT;
  templates: SchemaTemplateSummaryT[] | ErrorResT;
}) {
  const t = useTranslations('schema_editor');
  const router = useRouter();
  const { message } = App.useApp();
  const [draft, setDraft] = useState<Draft>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [validationAttempt, setValidationAttempt] = useState(0);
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
  function copyOf(definition: SchemaDefinitionT) {
    return { ...definition, name: t('copy_name', { name: definition.name }) };
  }
  async function startDraft(key = '', viewingTemplate = false) {
    if (!key) {
      setError('');
      setDraft({ definition: emptySchema() });
      return;
    }
    setBusy(true);
    const definition = await SchemasApi.template(key);
    setBusy(false);
    if ('error' in definition) return report(definition);
    setError('');
    setDraft({
      templateKey: key,
      viewingTemplate,
      definition: viewingTemplate ? definition : copyOf(definition),
    });
  }
  async function save() {
    if (!draft) return;
    const problem = schemaProblem(draft.definition);
    if (problem) {
      setError(problem);
      setValidationAttempt((n) => n + 1);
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
  const source = draft?.source;
  const readOnly = draft?.viewingTemplate || draft?.revision !== source?.revision;
  return (
    <section>
      <Title level={2}>{t('title')}</Title>
      <section aria-label={t('templates')}>
        <Title level={3}>{t('templates')}</Title>
        {'error' in templates ? (
          <Alert
            type="error"
            title={t('failed')}
            action={<Button onClick={() => router.refresh()}>{t('reload')}</Button>}
          />
        ) : (
          <div className={styles.grid}>
            {templates.map((template) => (
              <section key={template.key} className={styles.templateCard} aria-label={template.name}>
                <h4>{template.name}</h4>
                <p title={template.entities.join(' · ')}>{template.entities.join(' · ')}</p>
                <div className={styles.templateActions}>
                  <Button size="small" disabled={busy} onClick={() => void startDraft(template.key, true)}>
                    {t('open')}
                  </Button>
                  <Button size="small" disabled={busy} onClick={() => void startDraft(template.key)}>
                    {t('use_template')}
                  </Button>
                </div>
              </section>
            ))}
          </div>
        )}
      </section>
      <section aria-label={t('custom')}>
        <Title level={3}>{t('custom')}</Title>
        <Space orientation="vertical" size="middle">
          <Button type="primary" disabled={busy} onClick={() => void startDraft()}>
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
      </section>
      <Modal
        open={!!draft}
        width={1040}
        centered
        styles={{ body: { maxHeight: '72dvh', overflowY: 'auto', paddingInlineEnd: 4 } }}
        title={draft?.viewingTemplate ? draft.definition.name : (draft?.source?.name ?? t('create'))}
        onCancel={() => {
          if (!busy) setDraft(undefined);
        }}
        mask={{ closable: false }}
        footer={
          <Space>
            <Button disabled={busy} onClick={() => setDraft(undefined)}>
              {t('cancel')}
            </Button>
            {draft?.viewingTemplate && (
              <Button
                type="primary"
                onClick={() =>
                  setDraft({ ...draft, viewingTemplate: false, definition: copyOf(draft.definition) })
                }
              >
                {t('use_template')}
              </Button>
            )}
            {!readOnly && (
              <Button type="primary" loading={busy} onClick={() => void save()}>
                {t('save')}
              </Button>
            )}
          </Space>
        }
      >
        {draft && (
          <>
            {!draft.source && !draft.viewingTemplate && Array.isArray(templates) && (
              <label className={styles.schemaSelect}>
                {t('template')}
                <select
                  disabled={busy || draft.dirty}
                  value={draft.templateKey ?? ''}
                  onChange={(e) => void startDraft(e.target.value)}
                >
                  <option value="">{t('blank')}</option>
                  {templates.map((template) => (
                    <option key={template.key} value={template.key}>
                      {template.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {source && (
              <label className={styles.schemaSelect}>
                {t('versions')}
                <select
                  disabled={busy || draft.dirty}
                  value={draft.revision}
                  onChange={(e) => void open(source, Number(e.target.value))}
                >
                  {Array.from({ length: source.revision }, (_, i) => source.revision - i).map((revision) => (
                    <option key={revision} value={revision}>
                      {t('revision', { revision })}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <ConfigProvider componentDisabled={busy || readOnly}>
              <SchemaEditor
                key={`${draft.templateKey ?? ''}-${validationAttempt}`}
                readOnly={busy || readOnly}
                problem={error}
                value={draft.definition}
                onChange={(definition) => {
                  if (!busy && !readOnly) {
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
