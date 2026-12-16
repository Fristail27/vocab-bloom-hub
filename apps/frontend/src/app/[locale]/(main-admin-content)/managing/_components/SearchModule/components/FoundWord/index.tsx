import { useEditedDataset } from '@/components/EditedDataset';
import { datasetHref } from '@/components/EditedDataset/navigation';
import React from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { App, Button, Popover, Tag, Typography } from 'antd';
import { EditOutlined, DeleteOutlined } from '@ant-design/icons';
import { PublicSearchWordV1T } from 'server/types';
import { DeletePopoverContent } from '../DeletePopoverContent';
import { EnApi } from '@/core/api/EnApi';
import styles from './styles.module.scss';

type FoundWordP = {
  w: PublicSearchWordV1T;
  onDeleted: (id: PublicSearchWordV1T['id']) => void;
};

const { Text } = Typography;

export const FoundWord: React.FC<FoundWordP> = ({ w, onDeleted }) => {
  const { edited } = useEditedDataset();
  const locale = useLocale();
  const tErr = useTranslations('errors');
  const t = useTranslations('en_managing_words');
  const manageT = useTranslations('managing');
  const { message } = App.useApp();
  const [deleting, setDeleting] = React.useState(false);

  const onDelete = async () => {
    if (deleting) return;
    setDeleting(true);
    try {
      const res = await EnApi.deleteWord(w.id);

      if ('error' in res) {
        const mes = tErr(res.message);
        message.error(mes);
      } else {
        const mes = t('word_deleted_successfully');
        message.success(mes);
        onDeleted(w.id);
      }
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className={styles.foundWord}>
      <div className={styles.wordInfo}>
        <div className={styles.topLine}>
          <Text strong>{w.word}</Text>
          <Tag variant="outlined" color="orange">
            {w.part_of_speech}
          </Tag>
        </div>
        {w.forms && (
          <div className={styles.forms}>
            {w.forms.map((f) => (
              <Tag variant="outlined" color="geekblue" key={f.id}>
                {f.word}
              </Tag>
            ))}
          </div>
        )}
      </div>

      <div className={styles.buttons}>
        {/* client-side navigation (issues #348, #405): an antd href button reloads the document */}
        <Link
          href={datasetHref(`/${locale}/managing/edit-word/${w.id}`, edited?.name)}
          aria-label={manageT('edit_word')}
        >
          <Button type="primary">
            <EditOutlined />
          </Button>
        </Link>
        <Popover
          content={<DeletePopoverContent onDelete={onDelete} deleting={deleting} />}
          title={w.word}
          trigger="click"
        >
          <Button type="primary" danger>
            <DeleteOutlined />
          </Button>
        </Popover>
      </div>
    </div>
  );
};
