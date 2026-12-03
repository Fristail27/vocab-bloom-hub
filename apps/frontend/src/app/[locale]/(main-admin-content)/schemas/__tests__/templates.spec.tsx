import { fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import { App } from 'antd';
import { SchemasApi } from '@/core/api/SchemasApi';
import type { SchemaDefinitionT } from 'server/types/dictionary-schema';
import { SchemasSection } from '../SchemasSection';

jest.mock('next-intl', () => ({
  useTranslations: () => (key: string, values?: { name: string }) =>
    key === 'copy_name' ? 'Copy of ' + values?.name : key,
}));
jest.mock('next/navigation', () => ({ useRouter: () => ({ refresh: jest.fn() }) }));
jest.mock('@/core/api/SchemasApi', () => ({
  SchemasApi: { template: jest.fn(), create: jest.fn(), update: jest.fn() },
}));

const definition: SchemaDefinitionT = {
  name: 'OpenGloss',
  entities: [
    {
      id: 'words',
      label: 'words',
      fields: [{ id: 'word', label: 'word', type: 'text', required: true, searchable: true, many: false }],
    },
  ],
};
const template = { key: 'opengloss', name: definition.name, language: 'en', entities: ['words'] };
function renderPage() {
  jest.mocked(SchemasApi.template).mockResolvedValue(definition);
  render(
    <App>
      <SchemasSection list={[]} templates={[template]} />
    </App>,
  );
}
it('keeps the built-in read-only and saves a changed copy as a new custom schema', async () => {
  renderPage();
  const catalog = within(screen.getByRole('region', { name: 'templates' }));
  expect(within(screen.getByRole('region', { name: 'custom' })).queryByText('OpenGloss')).toBeNull();
  fireEvent.click(catalog.getByRole('button', { name: 'open' }));
  const dialog = within(await screen.findByRole('dialog'));
  expect(dialog.getByLabelText('entity')).toBeDisabled();
  expect(dialog.queryByRole('button', { name: 'save' })).toBeNull();
  fireEvent.click(dialog.getByRole('button', { name: 'use_template' }));
  expect(dialog.getByLabelText('name')).toHaveValue('Copy of OpenGloss');
  fireEvent.change(dialog.getByLabelText('entity'), { target: { value: 'My words' } });
  expect(dialog.getByRole('combobox', { name: 'template' })).toBeDisabled();
  jest.mocked(SchemasApi.create).mockResolvedValue({ schema_id: 1, revision: 1, definition });
  fireEvent.click(dialog.getByRole('button', { name: 'save' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(SchemasApi.create).toHaveBeenCalledWith({
    ...definition,
    name: 'Copy of OpenGloss',
    entities: [{ ...definition.entities[0], label: 'My words' }],
  });
  expect(SchemasApi.update).not.toHaveBeenCalled();
  expect(definition.entities[0].label).toBe('words');
});
it('allows choosing a template or a blank schema before editing', async () => {
  renderPage();
  fireEvent.click(screen.getByRole('button', { name: 'create' }));
  const dialog = within(await screen.findByRole('dialog'));
  const select = dialog.getByRole('combobox', { name: 'template' });
  fireEvent.change(select, { target: { value: 'opengloss' } });
  await waitFor(() => expect(dialog.getByLabelText('entity')).toHaveValue('words'));
  fireEvent.change(select, { target: { value: '' } });
  expect(dialog.getByLabelText('entity')).toHaveValue('');
  expect(dialog.getByLabelText('name')).toHaveValue('');
});
