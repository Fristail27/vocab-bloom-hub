'use client';

import { DatasetRecordsEditor } from '@/app/[locale]/(main-admin-content)/managing/datasets/_components/DatasetsSection/components/DatasetRecordsEditor';
import { usesDictionary } from './navigation';
import { usePathname, useSearchParams } from 'next/navigation';

import React from 'react';
import { Alert, Tag, Typography } from 'antd';
import { useLocale, useTranslations } from 'next-intl';
import { isPublicSourceDataset } from 'server/core/constants/dataset_catalog';
import { findStandardLicense } from 'server/core/constants/data_licenses';
import { EnApi } from '@/core/api/EnApi';
import { useEditedDataset } from './index';
import styles from './styles.module.scss';

const { Text } = Typography;

/**
 * What the dataset that is edited is (issue #540), under the switch: its
 * title, source and license, the number of its entries, whether it is a dataset of the catalog or the
 * owner's. A dataset of a public source is reminded of: an edit marks the
 * entry as modified, and the copy says so to its readers.
 */
export const EditedDatasetBlock: React.FC = () => {
  const locale = useLocale();
  const t = useTranslations('edited_dataset');
  const { edited } = useEditedDataset();
  const [entries, setEntries] = React.useState<number | null>(null);
  const name = edited?.name;
  const allDatasets = /\/statistics\/datasets\/?$/.test(usePathname());

  React.useEffect(() => {
    if (!name || allDatasets) return;
    let current = true;
    setEntries(null);
    // the statistics answer from the dataset the switch names
    void EnApi.getStatistics(name).then((res) => {
      if (current && !('error' in res)) setEntries(res.totals.entries);
    });
    return () => {
      current = false;
    };
  }, [name, allDatasets]);

  if (allDatasets) return null;
  if (!edited)
    return (
      <Alert
        type="info"
        showIcon
        title={<a href={`/${locale}/managing/datasets`}>{t('select_dictionary')}</a>}
      />
    );
  const standard = findStandardLicense(edited.license);
  const fromSource = isPublicSourceDataset(edited);

  return (
    // a region of its own, not a section: the pages below keep their first section for their content
    <div role="region" className={styles.block} aria-label={t('block')} data-testid="edited-dataset">
      <div className={styles.heading}>
        <Text type="secondary">{t('editing')}</Text>
        <Text strong>{edited.title}</Text>
        <Text type="secondary" code>
          {edited.name}
        </Text>
        <Tag color={edited.own ? 'purple' : 'default'}>{edited.own ? t('own') : t('catalog')}</Tag>
      </div>
      <dl className={styles.facts}>
        <dt>{t('source')}</dt>
        <dd>
          <Text code>{edited.source}</Text>
        </dd>
        <dt>{t('license')}</dt>
        <dd>
          <a href={edited.license_url} target="_blank" rel="license noreferrer noopener">
            {standard ? standard.spdx : edited.license}
          </a>
        </dd>
        <dt>{t('entries')}</dt>
        <dd data-testid="edited-dataset-entries">
          {entries === null ? '…' : new Intl.NumberFormat(locale).format(entries)}
        </dd>
      </dl>
      {fromSource && (
        <Alert
          type="info"
          showIcon
          className={styles.note}
          data-testid="edited-dataset-modified-note"
          title={t('public_source_note', { title: edited.title })}
        />
      )}
    </div>
  );
};

/** Keep instance pages available until a dictionary is installed and selected. */
export const DatasetContent: React.FC<React.PropsWithChildren> = ({ children }) => {
  const { edited } = useEditedDataset();
  const path = usePathname();
  const query = useSearchParams();
  if (!usesDictionary(path)) return children;
  // Do not mount forms until the server page and browser requests use the same URL.
  if (edited && query.get('dataset') !== edited.name) return null;
  if (!edited && !/\/history\/?$/.test(path) && (!/\/managing\/?$/.test(path) || query.has('dataset')))
    return null;
  if (
    edited?.schema &&
    !edited.schema.template &&
    /\/statistics\/(?:common|translations|issues)\/?$/.test(path)
  )
    return (
      <DatasetRecordsEditor
        key={edited.name}
        inline
        overview
        dataset={edited.name}
        title={edited.title}
        schema={edited.schema}
      />
    );
  return <React.Fragment key={edited?.name}>{children}</React.Fragment>;
};
