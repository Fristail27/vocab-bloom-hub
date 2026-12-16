import { schemaProblem } from '../../../../core/utils/dictionary-schema';
import { defaultSpellings, spellingFields } from '../../../../core/utils/schema-spellings';
import type { SchemaDefinitionT, SchemaFieldT } from '../../../../types/dictionary-schema';
import { datasetLayout, meaningColumn } from '../dataset-layout';
import { meaningPart } from '../record-meaning';

const field = (id: string, type: SchemaFieldT['type'] = 'text'): SchemaFieldT => ({
  id,
  label: id,
  type,
  required: false,
  many: false,
  searchable: false,
});
const definition: SchemaDefinitionT = {
  name: 'Dictionary',
  entities: [
    {
      id: 'sense',
      label: 'Sense',
      fields: [
        field('owner'),
        field('summary'),
        field('body'),
        field('rank', 'integer'),
        { ...field('tags'), many: true },
        { ...field('pos', 'choice'), options: [{ id: 'p', label: 'phrase' }] },
      ],
    },
    { id: 'lex', label: 'Lexeme', fields: [field('lemma')] },
  ],
  meaning: {
    entity: 'sense',
    word: 'owner',
    title: 'summary',
    definition: 'body',
    sort_order: 'rank',
    part_of_speech: 'pos',
  },
};
describe('pinned sense mapping (#713)', () => {
  it('excludes the sense entity from headword choices and resolves columns by stable ID', () => {
    expect(schemaProblem(definition)).toBeUndefined();
    expect(defaultSpellings(definition)).toEqual({ headword: 'lemma' });
    expect(spellingFields(definition, 'body').headwords.map((f) => f.id)).toEqual(['lemma']);
    const [sense, word] = datasetLayout(1, definition).filter((table) => !table.parent);
    expect(word.spelling).toEqual('lemma');
    expect(sense.spelling).toBeUndefined();
    expect(meaningColumn(sense, field('body'))).toBe('definition');
    expect(meaningPart(sense, { pos: 'p' })).toBe('phrase');
  });
  it.each([
    { entity: 'absent' },
    { entity: 'lex' },
    { word: 'summary' },
    { word: 'lemma' },
    { title: 'tags' },
    { definition: 'rank' },
    { sort_order: 'owner' },
    { part_of_speech: 'rank' },
    { word: null },
    { word: '' },
    { unknown: 'title' },
  ])('rejects invalid mappings %j', (delta) => {
    expect(schemaProblem({ ...definition, meaning: { ...definition.meaning, ...delta } })).toMatch(/^meaning/);
  });
  it('requires a title or definition, accepts just one, and requires a separate spelling entity', () => {
    const minimal = { entity: 'sense', word: 'owner' };
    expect(schemaProblem({ ...definition, meaning: minimal })).toBe('meaning');
    expect(schemaProblem({ ...definition, meaning: { ...minimal, title: 'summary' } })).toBeUndefined();
    expect(schemaProblem({ ...definition, entities: definition.entities.slice(0, 1) })).toBe('meaning.word');
  });
});
