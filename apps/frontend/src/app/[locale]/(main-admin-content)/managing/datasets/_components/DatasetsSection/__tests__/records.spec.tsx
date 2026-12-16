import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DatasetRecordsEditor } from '../components/DatasetRecordsEditor';
import { SchemasApi } from '@/core/api/SchemasApi';
import type { SchemaDefinitionT } from 'server/types/dictionary-schema';

jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key, useLocale: () => 'en' }));
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));
const definition: SchemaDefinitionT = {
  name: 'Local grammar',
  entities: [
    {
      id: 'lexeme',
      label: 'Word',
      fields: [
        { id: 'lemma', label: 'Lemma', type: 'text', required: true, many: false, searchable: true },
        {
          id: 'forms',
          label: 'Cases',
          type: 'object',
          required: false,
          many: true,
          searchable: false,
          fields: [
            {
              id: 'written',
              label: 'Written form',
              type: 'text',
              required: true,
              many: false,
              searchable: true,
            },
          ],
        },
      ],
    },
  ],
};

it('opens an existing schema record by its portable editor route and saves nested field values', async () => {
  const existing = { entity: 'lexeme', id: 27, values: { lemma: 'tara', forms: [{ written: 'taras' }] } };
  jest.spyOn(SchemasApi, 'read').mockResolvedValue({ schema_id: 4, revision: 1, definition });
  jest.spyOn(SchemasApi, 'records').mockResolvedValue({ records: [{ id: 27, label: 'tara' }], next: null });
  const save = jest.spyOn(SchemasApi, 'saveRecord').mockResolvedValue({ id: 27 });
  const activity = jest.spyOn(SchemasApi, 'activity').mockResolvedValue({
    token: 'initial',
    checked: false,
    history: [],
    values: existing.values,
  });
  try {
    render(
      <DatasetRecordsEditor
        dataset="sample"
        title="Sample"
        schema={{ id: 4, revision: 1, name: definition.name }}
        initialRecord={existing}
        close={() => {}}
      />,
    );
    const input = await screen.findByRole('textbox', { name: 'Written form' });
    await waitFor(() => expect(input).toBeEnabled());
    expect(activity).toHaveBeenCalledWith('sample', 'lexeme', 27);
    expect(input).toHaveValue('taras');
    fireEvent.change(input, { target: { value: 'tarai' } });
    fireEvent.click(screen.getByRole('button', { name: 'save_record' }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith(
        'sample',
        'lexeme',
        { lemma: 'tara', forms: [{ written: 'tarai' }] },
        27,
      ),
    );
  } finally {
    jest.restoreAllMocks();
  }
});
