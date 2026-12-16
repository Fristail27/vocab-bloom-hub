import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { schemaProblem } from 'server/core/utils/dictionary-schema';
import { SchemaEditor, emptySchema } from '..';

jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));

const button = (name: string) => screen.getByRole('button', { name });
const selectNode = (name: RegExp) =>
  fireEvent.click(within(screen.getByRole('navigation', { name: 'structure' })).getByRole('button', { name }));
const rename = (label: string, value: string) =>
  fireEvent.change(screen.getByRole('textbox', { name: label }), { target: { value } });

it('edits an object list and its choices by identity and previews repeated records without saving their values', () => {
  const definition = emptySchema();
  const entity = definition.entities[0];
  const field = entity.fields[0];
  field.label = 'Samples';
  field.type = 'object';
  field.fields = [
    {
      ...field,
      label: 'Aspect',
      id: 'category',
      type: 'choice',
      options: [{ id: 'one', label: 'Old option' }],
    },
  ];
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
  rename('name', 'My dictionary');
  rename('entity', 'Entry');
  selectNode(/^Samples/);
  fireEvent.click(screen.getByRole('checkbox', { name: 'many' }));
  selectNode(/^Aspect/);
  rename('field', 'Category');
  rename('option', 'New option');
  expect(schemaProblem(saved)).toBeUndefined();
  expect(saved.entities[0]).toMatchObject({
    id: entity.id,
    fields: [
      {
        id: field.id,
        many: true,
        fields: [{ id: 'category', label: 'Category', options: [{ id: 'one', label: 'New option' }] }],
      },
    ],
  });
  const beforePreview = saved;
  fireEvent.click(button('preview'));
  fireEvent.click(button('add_value'));
  const samples = screen.getAllByRole('combobox', { name: 'Category' });
  expect(samples).toHaveLength(2);
  fireEvent.change(samples[1], { target: { value: 'one' } });
  expect(samples[0]).toHaveValue('');
  expect(saved).toBe(beforePreview);
});

it('creates nested and sibling fields and links them to an entity by ID', () => {
  const definition = emptySchema();
  const [entity] = definition.entities;
  entity.label = 'Word';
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
  fireEvent.click(button('add_entity'));
  rename('entity', 'Sense');
  fireEvent.click(button('add_field'));
  rename('field', 'Details');
  fireEvent.click(screen.getByRole('radio', { name: 'object' }));
  fireEvent.click(button('add_child'));
  rename('field', 'Lemma');
  fireEvent.click(screen.getByRole('radio', { name: 'relation' }));
  fireEvent.change(screen.getByRole('combobox', { name: 'target' }), { target: { value: entity.id } });
  fireEvent.click(button('add_sibling'));
  rename('field', 'Obsolete');
  fireEvent.click(screen.getByRole('radio', { name: 'boolean' }));
  const children = saved.entities[1].fields[1].fields;
  expect(children?.slice(1)).toMatchObject([
    { label: 'Lemma', type: 'relation', target: entity.id },
    { label: 'Obsolete', type: 'boolean' },
  ]);
  fireEvent.click(button('remove'));
  expect(saved.entities[1].fields[1].fields).toHaveLength(2);
});

it('opens the invalid field and keeps historical properties read-only while browsing the outline', () => {
  const definition = emptySchema();
  definition.entities[0].fields[0].label = 'Kind';
  const change = jest.fn();
  render(
    <SchemaEditor value={definition} onChange={change} problem="entities[1].fields[1].options" readOnly />,
  );
  expect(screen.getByRole('textbox', { name: 'field' })).toHaveValue('Kind');
  expect(screen.getByRole('textbox', { name: 'field' })).toBeDisabled();
  selectNode(/unnamed_entity/);
  expect(screen.getByRole('textbox', { name: 'entity' })).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'add_entity' })).toBeNull();
  expect(change).not.toHaveBeenCalled();
});

it('maps meaning fields by ID and clears the optional mapping when returning to automatic detection', () => {
  const definition = emptySchema();
  definition.name = 'Mapped dictionary';
  const field = definition.entities[0].fields[0];
  definition.entities[0].label = 'Word';
  field.label = 'Headword';
  definition.entities.push({
    id: 'senses',
    label: 'Senses',
    fields: [
      { ...field, id: 'owner', label: 'Entry' },
      { ...field, id: 'gloss', label: 'Text' },
    ],
  });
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
  fireEvent.click(screen.getByText('mapping'));
  const select = (key: string, value: string) =>
    fireEvent.change(screen.getByLabelText('mapping_' + key), { target: { value } });
  select('entity', 'senses');
  select('word', 'owner');
  expect(schemaProblem(saved)).toBe('meaning');
  select('definition', 'gloss');
  expect(saved.meaning).toEqual({ entity: 'senses', word: 'owner', definition: 'gloss' });
  expect(schemaProblem(saved)).toBeUndefined();
  select('entity', '');
  expect(saved).not.toHaveProperty('meaning');
});
