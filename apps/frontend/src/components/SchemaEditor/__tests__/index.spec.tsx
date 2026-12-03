import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { schemaProblem } from 'server/core/utils/dictionary-schema';
import { SchemaEditor, emptySchema } from '..';

jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));

it('authors structured lists and preserves field and option identities across label edits', () => {
  const definition = emptySchema();
  const entity = definition.entities[0];
  const field = entity.fields[0];
  field.type = 'object';
  field.fields = [{ ...field, id: 'category', type: 'choice', options: [{ id: 'one', label: 'Old option' }] }];
  let saved = definition;
  function Editor() {
    const [value, setValue] = useState(definition);
    return (
      <SchemaEditor
        value={value}
        onChange={(next) => {
          saved = next;
          setValue(next);
        }}
      />
    );
  }
  render(<Editor />);
  const rename = (element: HTMLElement, value: string) => fireEvent.change(element, { target: { value } });
  rename(screen.getByLabelText('name'), 'My dictionary');
  rename(screen.getByLabelText('entity'), 'Entry');
  rename(screen.getAllByLabelText('field')[0], 'Samples');
  const group = within(screen.getByRole('group', { name: 'Samples' }));
  fireEvent.click(group.getAllByLabelText('many')[0]);
  rename(group.getAllByLabelText('field')[1], 'Aspect');
  rename(group.getByLabelText('option'), 'New option');
  expect(schemaProblem(saved)).toBeUndefined();
  expect(saved.entities[0]).toMatchObject({
    id: entity.id,
    fields: [
      {
        id: field.id,
        many: true,
        fields: [{ id: 'category', label: 'Aspect', options: [{ id: 'one', label: 'New option' }] }],
      },
    ],
  });
});
