import { schemaFieldTypes } from '../../types/dictionary-schema';

type Node = Record<string, unknown>;
const record = (value: unknown): value is Node =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const label = (value: unknown) => typeof value === 'string' && value.trim().length > 0 && value.length <= 120;
const keys = (node: Node, allowed: string[]) => Object.keys(node).every((key) => allowed.includes(key));

/** First invalid path, shared by the form and API. All relationship targets are entity IDs. */
export function schemaProblem(definition: unknown): string | undefined {
  if (!record(definition) || !keys(definition, ['name', 'entities', 'meaning']) || !label(definition.name))
    return 'name';
  const entities = definition.entities;
  if (!Array.isArray(entities) || !entities.length) return 'entities';
  const ids = new Set<string>();
  const targets = new Set(entities.filter(record).map((entity) => entity.id));
  const named = (value: unknown): value is Node => {
    if (
      !record(value) ||
      !label(value.label) ||
      typeof value.id !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,80}$/.test(value.id) ||
      ids.has(value.id)
    )
      return false;
    ids.add(value.id);
    return true;
  };

  function fields(nodes: unknown, path: string, depth: number): string | undefined {
    if (!Array.isArray(nodes) || !nodes.length || depth > 16) return path;
    for (const [i, field] of nodes.entries()) {
      const here = `${path}[${i + 1}]`;
      if (!named(field) || !schemaFieldTypes.some((type) => type === field.type)) return here;
      const allowed = ['id', 'label', 'type', 'many', 'required', 'searchable'];
      if (!['many', 'required', 'searchable'].every((key) => typeof field[key] === 'boolean')) return here;
      switch (field.type) {
        case 'choice':
          allowed.push('options');
          if (
            !Array.isArray(field.options) ||
            !field.options.length ||
            !field.options.every((option) => named(option) && keys(option, ['id', 'label']))
          )
            return here + '.options';
          break;
        case 'relation':
          allowed.push('target');
          if (!targets.has(field.target)) return here + '.target';
          break;
        case 'object': {
          allowed.push('fields');
          const problem = fields(field.fields, here + '.fields', depth + 1);
          if (problem) return problem;
          break;
        }
      }
      if (!keys(field, allowed)) return here;
    }
  }

  for (const [i, entity] of entities.entries()) {
    const path = `entities[${i + 1}]`;
    if (!named(entity) || !keys(entity, ['id', 'label', 'fields'])) return path;
    const problem = fields(entity.fields, path + '.fields', 1);
    if (problem) return problem;
  }

  if (definition.meaning !== undefined) {
    const mapping = definition.meaning;
    const types = {
      word: 'text',
      title: 'text',
      definition: 'text',
      sort_order: 'integer',
      part_of_speech: 'choice',
    };
    if (
      !record(mapping) ||
      !keys(mapping, ['entity', ...Object.keys(types)]) ||
      !mapping.word ||
      (!mapping.title && !mapping.definition)
    )
      return 'meaning';
    const entity = entities.find((e) => e.id === mapping.entity);
    if (!entity || ['phrases', 'grammar_patterns'].includes(entity.id)) return 'meaning.entity';
    const used = new Set<string>();
    for (const [role, type] of Object.entries(types)) {
      if (!Object.hasOwn(mapping, role)) continue;
      const id = mapping[role];
      if (
        typeof id !== 'string' ||
        used.has(id) ||
        !entity.fields.some((f: Node) => f.id === id && f.type === type && !f.many)
      )
        return 'meaning.' + role;
      used.add(id);
    }
    if (!entities.some((e) => e !== entity && e.fields.some((f: Node) => f.type === 'text' && !f.many)))
      return 'meaning.word';
  }
}
