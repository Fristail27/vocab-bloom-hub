import { DatasetRecordsEditor } from '../datasets/_components/DatasetsSection/components/DatasetRecordsEditor';
import { getTranslations } from 'next-intl/server';
import { Breadcrumb } from 'antd';
import { Title } from '@/core/ui/Title';
import { Icon } from '@/core/ui/Icon';
import { BreadcrumbSection } from '@/core/ui/Breadcrumb/components/ManagingBreadcrumbSection';
import { CommonPageP } from '@/types/common';
import { datasetHref } from '@/components/EditedDataset/navigation';
import { ServerEnApi } from '@/core/api/EnApi/ServerEnApi';
import { DatasetPageProps, getEditedDataset } from '@/helpers/getEditedDataset';
import { EnWordForm } from '../_components/EnWordForm';
import { EditedDataset, EditLicenseNote } from '../_components/EditLicenseNote';
import styles from './styles.module.scss';

export default async function AddWordPage({ params, searchParams }: CommonPageP & DatasetPageProps) {
  const { locale } = await params;
  const t = await getTranslations('menu');
  const manageT = await getTranslations('managing');
  // the dataset the word is added to, for the license it is published under (issues #531, #540)
  const dataset = getEditedDataset(await ServerEnApi.getDatasets(), (await searchParams).dataset);
  if (dataset?.schema && !dataset.schema.template)
    return <DatasetRecordsEditor dataset={dataset.name} schema={dataset.schema} title={dataset.title} />;
  const breadCrumbs = [
    { href: `/${locale}`, title: <Icon name="home" size="medium" /> },
    {
      href: datasetHref(`/${locale}/managing`, dataset?.name),
      title: <BreadcrumbSection icon="managing" name={t('managing')} />,
    },
    { title: manageT('add_word') },
  ];
  return (
    <div className={styles.page}>
      <Title level={2}>{manageT('add_word')}</Title>
      <Breadcrumb items={breadCrumbs} />
      <EditedDataset dataset={dataset}>
        <EditLicenseNote confirmSource />
        <EnWordForm />
      </EditedDataset>
    </div>
  );
}
