'use client';

import { useState } from 'react';
import { Button, Input } from 'antd';
import {
  ApartmentOutlined,
  BlockOutlined,
  CheckSquareOutlined,
  FieldNumberOutlined,
  FontSizeOutlined,
  LinkOutlined,
  PlusOutlined,
  UnorderedListOutlined,
} from '@ant-design/icons';
import { useTranslations } from 'next-intl';
import type { SchemaDefinitionT } from 'server/types/dictionary-schema';
import { MeaningSettings } from './MeaningSettings';
import { FieldSettings } from './FieldSettings';
import { EntryPreview } from './EntryPreview';
import { editNode, newEntity, newField, outline, problemRow, type OutlineRow, type SchemaNode } from './model';
import styles from './styles.module.scss';
export { emptySchema } from './model';

const icons = {
  entity: ApartmentOutlined,
  text: FontSizeOutlined,
  integer: FieldNumberOutlined,
  number: FieldNumberOutlined,
  boolean: CheckSquareOutlined,
  choice: UnorderedListOutlined,
  object: BlockOutlined,
  relation: LinkOutlined,
};

export function SchemaEditor({
  value,
  onChange,
  readOnly = false,
  problem,
}: {
  value: SchemaDefinitionT;
  onChange: (value: SchemaDefinitionT) => void;
  readOnly?: boolean;
  problem?: string;
}) {
  const t = useTranslations('schema_editor');
  const rows = outline(value.entities);
  const invalid = problemRow(rows, problem);
  const [selectedId, select] = useState(invalid?.node.id);
  const [preview, setPreview] = useState(false);
  const active = rows.find((row) => row.node.id === selectedId) ?? rows[0];
  const entity = active && value.entities[active.path[0]];
  const field = active && 'type' in active.node ? active.node : undefined;
  const title = (node: SchemaNode) => node.label || t('type' in node ? 'unnamed_field' : 'unnamed_entity');
  function choose(id: string) {
    select(id);
    setPreview(false);
  }
  function modify(row: OutlineRow, edit: (node: SchemaNode) => SchemaNode | null) {
    onChange({ ...value, entities: editNode(value.entities, row.path, edit) });
  }
  function addEntity() {
    const next = newEntity();
    onChange({ ...value, entities: [...value.entities, next] });
    choose(next.id);
  }
  function addField(parent: OutlineRow) {
    const next = newField();
    modify(parent, (node) => ({ ...node, fields: [...(node.fields ?? []), next] }));
    choose(next.id);
  }
  const parentId = active?.parents.at(-1)?.id;
  const parentRow = rows.find((row) => row.node.id === parentId);
  return (
    <div className={styles.editor}>
      <label className={styles.label}>
        {t('name')}
        <Input
          value={value.name}
          maxLength={120}
          disabled={readOnly}
          status={problem === 'name' ? 'error' : undefined}
          onChange={(e) => onChange({ ...value, name: e.target.value })}
        />
      </label>
      <MeaningSettings value={value} onChange={onChange} readOnly={readOnly} problem={problem} />
      {problem && (
        <p role="alert" className={styles.error}>
          {t('invalid', {
            path: invalid
              ? [...invalid.parents, invalid.node].map(title).join(' / ')
              : problem === 'name'
                ? t('name')
                : t('structure'),
          })}
        </p>
      )}
      <div className={styles.workspace}>
        <nav className={styles.outline} aria-label={t('structure')}>
          <div className={styles.bar}>
            <h3>{t('structure')}</h3>
          </div>
          <div className={styles.nodes}>
            {rows.map((row) => {
              const { node } = row;
              const type = 'type' in node ? node.type : 'entity';
              const Icon = icons[type];
              const target =
                'type' in node && node.type === 'relation'
                  ? value.entities.find((e) => e.id === node.target)
                  : undefined;
              return (
                <button
                  type="button"
                  className={styles.node}
                  key={node.id}
                  aria-current={active?.node.id === node.id ? 'true' : undefined}
                  style={{ paddingInlineStart: 12 + Math.min(row.parents.length, 8) * 14 }}
                  onClick={() => choose(node.id)}
                >
                  <Icon aria-hidden="true" />
                  <span>
                    <strong>{title(node)}</strong>
                    {'type' in node && (
                      <small>
                        {[t(node.type), node.many ? t('many') : '', target?.label].filter(Boolean).join(' · ')}
                      </small>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
          {!readOnly && (
            <Button type="dashed" icon={<PlusOutlined aria-hidden="true" />} onClick={addEntity}>
              {t('add_entity')}
            </Button>
          )}
        </nav>
        <section className={styles.detail}>
          {active && entity ? (
            <>
              <div className={styles.tabs}>
                <button type="button" aria-pressed={!preview} onClick={() => setPreview(false)}>
                  {t('properties')}
                </button>
                <button type="button" aria-pressed={preview} onClick={() => setPreview(true)}>
                  {t('preview')}
                </button>
              </div>
              {preview ? (
                <EntryPreview key={entity.id} entity={entity} entities={value.entities} />
              ) : (
                <div className={styles.inspector}>
                  <header>
                    {active.parents.length > 0 && <small>{active.parents.map(title).join(' / ')}</small>}
                    <h3>{title(active.node)}</h3>
                  </header>
                  <fieldset disabled={readOnly} className={styles.controls}>
                    <label className={styles.label}>
                      {t(field ? 'field' : 'entity')}
                      <Input
                        key={active.node.id}
                        value={active.node.label}
                        placeholder={t(field ? 'field_example' : 'entity_example')}
                        maxLength={120}
                        disabled={readOnly}
                        onChange={(e) => modify(active, (node) => ({ ...node, label: e.target.value }))}
                      />
                    </label>
                    {field && (
                      <FieldSettings
                        field={field}
                        entities={value.entities}
                        update={(next) => modify(active, () => next)}
                      />
                    )}
                  </fieldset>
                  {!readOnly && (
                    <div className={styles.actions}>
                      {(!field || field.type === 'object') && (
                        <Button icon={<PlusOutlined aria-hidden="true" />} onClick={() => addField(active)}>
                          {t(field ? 'add_child' : 'add_field')}
                        </Button>
                      )}
                      {field && parentRow && (
                        <Button onClick={() => addField(parentRow)}>{t('add_sibling')}</Button>
                      )}
                      <Button
                        type="text"
                        danger
                        onClick={() => {
                          modify(active, () => null);
                          select(parentId);
                        }}
                      >
                        {t('remove')}
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </>
          ) : null}
        </section>
      </div>
    </div>
  );
}
