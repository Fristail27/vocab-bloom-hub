import { DatasetPageProps, getEditedDataset } from '@/helpers/getEditedDataset';
import { getTranslations } from 'next-intl/server';
import { Alert, Breadcrumb } from 'antd';
import { OWN_DATASET_SOURCE } from 'server/core/constants/datasets';
import { datasetHref } from '@/components/EditedDataset/navigation';
import { ServerEnApi } from '@/core/api/EnApi/ServerEnApi';
import { Title } from '@/core/ui/Title';
import { Icon } from '@/core/ui/Icon';
import { BreadcrumbSection } from '@/core/ui/Breadcrumb/components/ManagingBreadcrumbSection';
import { CommonPageP } from '@/types/common';
import { ServerSchemasApi } from '@/core/api/SchemasApi/ServerSchemasApi';
import { SchemaBulk } from './_components/BulkRequestSection/SchemaBulk';
import { BulkRequestSection } from './_components/BulkRequestSection';
import styles from './styles.module.scss';

export default async function BulkRequestPage({ params, searchParams }: CommonPageP & DatasetPageProps) {
  const { locale } = await params;
  const t = await getTranslations('menu');
  const manageT = await getTranslations('managing');
  const bulkT = await getTranslations('bulk_request');
  // the rows that are sent out belong to the selected dataset, under its license (issue #531)
  const datasets = await ServerEnApi.getDatasets();
  const dataset = getEditedDataset(datasets, (await searchParams).dataset);
  const pinned = dataset?.schema;
  const schema = pinned && !pinned.template ? await ServerSchemasApi.read(pinned.id, pinned.revision) : null;
  const ofPublicSource = dataset && dataset.source !== OWN_DATASET_SOURCE;
  const breadCrumbs = [
    { href: `/${locale}`, title: <Icon name="home" size="medium" /> },
    {
      href: datasetHref(`/${locale}/managing`, dataset?.name),
      title: <BreadcrumbSection icon="managing" name={t('managing')} />,
    },
    { title: manageT('bulk_request') },
  ];
  return (
    <div className={styles.page}>
      <Title level={2}>{manageT('bulk_request')}</Title>
      <Breadcrumb items={breadCrumbs} />
      {ofPublicSource && (
        <Alert
          type="warning"
          showIcon
          data-testid="bulk-license-note"
          title={bulkT('license_note', { dataset: dataset.title, license: dataset.license })}
        />
      )}
      {schema && dataset ? (
        'error' in schema ? (
          <Alert type="error" title={(await getTranslations('schema_editor'))('failed')} />
        ) : (
          <SchemaBulk key={dataset.name} dataset={dataset.name} schema={schema} />
        )
      ) : (
        <BulkRequestSection />
      )}
    </div>
  );
}
