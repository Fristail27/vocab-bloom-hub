import type { EntityManager } from 'typeorm';
import { EnWordFormsE, EnPartOfSpeechE, EnEntryTypesE } from '../../../types';
import { lexicalColumn, type PhysicalTable } from './dataset-layout';
import { BadRequestException } from '@nestjs/common';
import type { RecordValues } from './record-values';

function entryKind(table: PhysicalTable) {
  if (table.key === 'phrases') return EnEntryTypesE.phrase;
  if (table.key === 'grammar_patterns') return EnEntryTypesE.grammar_pattern;
  return EnEntryTypesE.word;
}

export function optionLabel(table: PhysicalTable, values: RecordValues, id: string) {
  const field = table.columns.find((c) => c.field.id === id)?.field;
  return field?.options?.find((o) => o.id === values[id])?.label;
}

export function lexemePart(table: PhysicalTable, values: RecordValues) {
  const kind = entryKind(table);
  if (kind === EnEntryTypesE.phrase) return EnPartOfSpeechE.phrase;
  if (kind === EnEntryTypesE.grammar_pattern) return EnPartOfSpeechE.grammar_pattern;
  return (
    Object.values(EnPartOfSpeechE).find((v) => v === optionLabel(table, values, 'words-part_of_speech')) ??
    EnPartOfSpeechE.unclassified
  );
}

/** The word row is the spelling's physical storage and public identity. Custom
 * fields point to it via word_id; all lexical readers use this same dataset-local row. */
export async function saveLexeme(
  em: EntityManager,
  table: PhysicalTable,
  values: RecordValues,
  existing?: number,
  base?: number,
) {
  const word = values[table.spelling!];
  if (typeof word !== 'string' || !word.trim() || Array.from(word).length > 128)
    throw new BadRequestException('dataset_record_invalid');
  const kind = entryKind(table);
  const pos = base
    ? (await em.query('SELECT part_of_speech FROM en_words WHERE id=$1', [base]))[0].part_of_speech
    : lexemePart(table, values);
  const form = base
    ? (Object.values(EnWordFormsE).find(
        (v) => v !== EnWordFormsE.base_form && v === optionLabel(table, values, 'words-forms-form_of_word'),
      ) ?? EnWordFormsE.inflected_form)
    : EnWordFormsE.base_form;
  const data = (key: 'description' | 'transcription') => {
    const col = table.columns.find((c) => lexicalColumn(table, c.field) === key);
    return col ? values[col.field.id] : null;
  };
  await em.query('INSERT INTO en_entries(word,type) VALUES ($1,$2) ON CONFLICT(word) DO NOTHING', [word, kind]);
  const params = [word, pos, form, data('description'), data('transcription'), base ?? null];
  if (existing !== undefined) {
    await em.query(
      'UPDATE en_words SET word=$1,part_of_speech=$2,form_of_word=$3,description=$4,transcription=$5,"baseFormId"=$6,"updateAt"=now() WHERE id=$7',
      [...params, existing],
    );
    return existing;
  }
  const [row] = await em.query(
    'INSERT INTO en_words(word,part_of_speech,form_of_word,description,transcription,"baseFormId",generated) VALUES ($1,$2,$3,$4,$5,$6,false) RETURNING id',
    params,
  );
  return Number(row.id);
}

export async function previousLexeme(em: EntityManager, table: PhysicalTable, id: number) {
  if (!table.spelling) return;
  const [row] = await em.query(
    'SELECT w.id,w.word AS headword,w.part_of_speech FROM ' +
      table.name +
      ' t JOIN en_words w ON w.id=t.word_id WHERE t.id=$1',
    [id],
  );
  return row as { id: number; headword: string; part_of_speech: string } | undefined;
}

export async function recordOwner(em: EntityManager, table: PhysicalTable, id: number) {
  if (!table.meaning) return previousLexeme(em, table, id);
  const [word] = await em.query(
    'SELECT w.id,w.word AS headword,w.part_of_speech FROM ' +
      table.name +
      ' t JOIN en_meanings m ON m.id=t.meaning_id JOIN en_words w ON w.id=m.word WHERE t.id=$1',
    [id],
  );
  return word as { id: number; headword: string; part_of_speech: string } | undefined;
}
