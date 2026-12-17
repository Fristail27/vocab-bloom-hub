import type {
  SchemaDefinitionT,
  SchemaEntityT,
  SchemaFieldT,
  SchemaFieldTypeT,
  SchemaLabelT,
} from 'server/types/dictionary-schema';

// getRandomValues is also available on self-hosted HTTP instances.
const newId = () =>
  Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(16).padStart(8, '0')).join('');
export const named = (): SchemaLabelT => ({ id: newId(), label: '' });
export const newField = (): SchemaFieldT => ({
  ...named(),
  type: 'text',
  required: false,
  many: false,
  searchable: false,
});
export const newEntity = (): SchemaEntityT => ({ ...named(), fields: [newField()] });
export const emptySchema = (): SchemaDefinitionT => ({ name: '', entities: [newEntity()] });

export function changeType(field: SchemaFieldT, type: SchemaFieldTypeT): SchemaFieldT {
  const { id, label, many, searchable, required } = field;
  const next = { id, label, many, searchable, required, type };
  switch (type) {
    case 'object':
      return { ...next, fields: [newField()] };
    case 'choice':
      return { ...next, options: [named()] };
    case 'relation':
      return { ...next, target: '' };
    default:
      return next;
  }
}

export type SchemaNode = SchemaEntityT | SchemaFieldT;
export type OutlineRow = { node: SchemaNode; path: number[]; parents: SchemaNode[] };

export function outline(entities: SchemaEntityT[]): OutlineRow[] {
  const rows: OutlineRow[] = [];
  function visit(nodes: SchemaNode[], prefix: number[], parents: SchemaNode[]) {
    nodes.forEach((node, i) => {
      const path = [...prefix, i];
      rows.push({ node, path, parents });
      if (node.fields) visit(node.fields, path, [...parents, node]);
    });
  }
  visit(entities, [], []);
  return rows;
}

// Copy only the ancestors of the edited node. Siblings and their portable IDs stay intact.
export function editNode(
  entities: SchemaEntityT[],
  path: number[],
  edit: (node: SchemaNode) => SchemaNode | null,
): SchemaEntityT[] {
  function change(node: SchemaNode, depth: number): SchemaNode | null {
    if (depth === path.length) return edit(node);
    const fields = (node.fields ?? []).flatMap((field, i) => {
      if (i !== path[depth]) return [field];
      const next = change(field, depth + 1);
      return next && 'type' in next ? [next] : [];
    });
    return { ...node, fields };
  }
  return entities.flatMap((entity, i) => {
    if (i !== path[0]) return [entity];
    const next = change(entity, 1);
    return next && !('type' in next) ? [next] : [];
  });
}

export function problemRow(rows: OutlineRow[], problem?: string) {
  const path = Array.from(problem?.matchAll(/\[(\d+)\]/g) ?? [], (match) => Number(match[1]) - 1);
  return rows.find((row) => row.path.length === path.length && row.path.every((part, i) => part === path[i]));
}
