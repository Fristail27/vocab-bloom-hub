import type { SchemaDefinitionT, SchemaSpellingsT } from '../../types/dictionary-schema';

/** A headword lives on an entity; a spelling of its inflected form lives on a repeated object of that entity. */
export function spellingFields(definition: SchemaDefinitionT, selected?: string) {
  const headwords = definition.entities
    .filter((entity) => entity.id !== definition.meaning?.entity)
    .flatMap((entity) =>
      entity.fields
        .filter((field) => field.type === 'text' && !field.many)
        .map((field) => ({ id: field.id, label: entity.label + ' / ' + field.label, entity })),
    );
  const headword =
    headwords.find((field) => field.id === selected) ??
    headwords.find((field) => field.id === 'words-word') ??
    headwords[0];
  const forms =
    headword?.entity.fields
      .filter((field) => field.many && field.type === 'object')
      .flatMap((parent) =>
        (parent.fields ?? [])
          .filter((field) => field.type === 'text' && !field.many)
          .map((field) => ({ id: field.id, label: parent.label + ' / ' + field.label })),
      ) ?? [];
  return { headwords, headword, forms };
}

export function defaultSpellings(definition: SchemaDefinitionT): SchemaSpellingsT | undefined {
  const { headword, forms } = spellingFields(definition);
  if (!headword) return;
  return {
    headword: headword.id,
    ...(forms.some((f) => f.id === 'words-forms-word') && { form: 'words-forms-word' }),
  };
}
