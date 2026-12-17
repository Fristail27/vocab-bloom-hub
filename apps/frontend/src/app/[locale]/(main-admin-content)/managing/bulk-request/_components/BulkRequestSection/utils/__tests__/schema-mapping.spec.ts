import { schemaVariables, validMapping } from '../schema-mapping';
it('binds only selected fields, preserving false, optional values and list order', () => {
  const fields = ['hidden', 'flag', 'list', 'optional'].map((id) => ({
    id,
    label: id,
    many: false,
    required: false,
    type: 'text' as const,
    searchable: false,
  }));
  const vars = schemaVariables(
    { id: 'word', label: 'Entry', fields },
    { flag: false, list: [{ case: 'dat' }, { case: 'gen' }], optional: null },
  );
  expect(vars).toEqual({ field_2: false, field_3: '[{"case":"dat"},{"case":"gen"}]', field_4: null });
  const keys = Object.keys(vars);
  expect(validMapping('{{field_2}}', '{"text":"{{prompt}} {{field_3}}"}', keys)).toBe(true);
  for (const key of ['word', 'field_1', 'field-3', 'constructor', 'prompt'])
    expect(validMapping('{{' + key + '}}', '{{prompt}}', keys)).toBe(false);
  expect(validMapping('{{field_2}}', '{{field_1}}', keys)).toBe(false);
});
