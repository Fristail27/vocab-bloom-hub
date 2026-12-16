import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { ErrorCodes } from '../../../core/constants/error_codes';
import { ChangeOriginE, ChangeActionE, SuggestionTargetE } from '../../../types';
import { withChangeSource } from '../EnModule/utils/changes/context';
import type { Suggestion } from '../SuggestionsModule/entities/suggestion.entity';
import { lexicalColumn, meaningColumn, type PhysicalTable } from './dataset-layout';
import type { SchemaRecords } from './record-transfer';
import { recordOwner } from './record-index';
import { readRecord } from './record-values';
import { writeRecord } from './record-write';

const unsupported = () => new BadRequestException(ErrorCodes.suggestion_not_applicable);

export function projectedField(table: PhysicalTable, key: string) {
  return table.columns.find(({ field }) =>
    table.spelling
      ? (key === 'description' || key === 'transcription') && lexicalColumn(table, field) === key
      : (key === 'title' || key === 'definition') && meaningColumn(table, field) === key,
  )?.field.id;
}

export async function applyRecordSuggestion(em: EntityManager, schema: SchemaRecords, suggestion: Suggestion) {
  const source = {
    origin: ChangeOriginE.suggestion,
    suggestion_id: suggestion.id,
    author: suggestion.author_name,
  };
  await withChangeSource(source, async () => {
    for (const edit of suggestion.edits ?? []) {
      const word = edit.target_type === SuggestionTargetE.word;
      if (!word && edit.target_type !== SuggestionTargetE.meaning) throw unsupported();
      let matched = false;
      for (const table of schema.roots.values()) {
        if (!(word ? table.spelling : table.meaning)) continue;
        const [row] = await em.query(
          'SELECT id FROM ' + table.name + ' WHERE ' + (word ? 'word_id' : 'meaning_id') + '=$1',
          [edit.target_id],
        );
        if (!row) continue;
        const owner = await recordOwner(em, table, row.id);
        if (owner?.headword !== suggestion.headword) throw unsupported();
        const before = await readRecord(em, table, row.id);
        const values = { ...before };
        for (const [key, change] of Object.entries(edit.changes)) {
          const id = projectedField(table, key);
          if (!id || (before[id] ?? (word ? null : '')) !== change.before) throw unsupported();
          values[id] = change.after;
        }
        await writeRecord(em, schema, table, ChangeActionE.update, row.id, before, values);
        matched = true;
        break;
      }
      if (!matched) throw unsupported();
    }
  });
}
