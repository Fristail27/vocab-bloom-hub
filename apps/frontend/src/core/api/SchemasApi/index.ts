import type {
  RecordActivityT,
  RecordStatsT,
  RecordBulkT,
  RecordRequestT,
  SchemaDefinitionT,
  SchemaRevisionT,
  SchemaSummaryT,
  SchemaTemplateSummaryT,
} from 'server/types/dictionary-schema';
import { AbstractBaseApi } from '../AbstractBaseApi';

export class SchemasApi extends AbstractBaseApi {
  private static recordsUrl(dataset: string, entity: string) {
    return (
      this.baseURL + '/en/datasets/' + encodeURIComponent(dataset) + '/records/' + encodeURIComponent(entity)
    );
  }
  static wordRecord(dataset: string, id: number) {
    return this.get<{ entity: string; id: number; values: Record<string, unknown> }>(
      this.baseURL + '/en/datasets/' + encodeURIComponent(dataset) + '/word-records/' + id,
    );
  }
  static records(dataset: string, entity: string, after = 0, q = '', missing?: string) {
    return this.get<{ records: { id: number; label: string }[]; next: number | null }>(
      this.recordsUrl(dataset, entity),
      { query: { after, ...(q && { q }), ...(missing && { missing }) } },
    );
  }
  static stats(dataset: string, entity: string) {
    return this.get<RecordStatsT>(this.recordsUrl(dataset, entity) + '/stats');
  }
  static activity(dataset: string, entity: string, id: number) {
    return this.get<RecordActivityT>(this.recordsUrl(dataset, entity) + '/' + id + '/activity');
  }
  static review(dataset: string, entity: string, id: number, token: string, checked: boolean) {
    return this.post<{ success: true }>(this.recordsUrl(dataset, entity) + '/' + id + '/review', {
      token,
      checked,
    });
  }
  static revert(dataset: string, entity: string, id: number, change: number) {
    return this.post<{ success: true }>(this.recordsUrl(dataset, entity) + '/' + id + '/revert/' + change, {});
  }
  static bulk(dataset: string, entity: string, body: RecordBulkT) {
    return this.post<{ success: true }>(this.recordsUrl(dataset, entity) + '/bulk', body);
  }
  static selection(dataset: string, entity: string, body: RecordRequestT) {
    return this.post<{ id: number; values: Record<string, unknown> }[]>(
      this.recordsUrl(dataset, entity) + '/selection',
      body,
    );
  }
  static record(dataset: string, entity: string, id: number) {
    return this.get<{ id: number; values: Record<string, unknown> }>(
      this.recordsUrl(dataset, entity) + '/' + id,
    );
  }
  static saveRecord(dataset: string, entity: string, values: Record<string, unknown>, id?: number) {
    const url = this.recordsUrl(dataset, entity);
    return id === undefined
      ? this.post<{ id: number }>(url, { values })
      : this.put<{ id: number }>(url + '/' + id, { values });
  }
  static deleteRecord(dataset: string, entity: string, id: number) {
    return this.delete<{ id: number }>(this.recordsUrl(dataset, entity) + '/' + id);
  }
  static list() {
    return this.get<SchemaSummaryT[]>(`${this.baseURL}/schemas`);
  }
  static templates() {
    return this.get<SchemaTemplateSummaryT[]>(`${this.baseURL}/schemas/templates`);
  }
  static template(key: string) {
    return this.get<SchemaDefinitionT>(`${this.baseURL}/schemas/templates/${encodeURIComponent(key)}`);
  }
  static read(id: number, revision: number) {
    return this.get<SchemaRevisionT>(`${this.baseURL}/schemas/${id}/revisions/${revision}`);
  }
  static create(definition: SchemaDefinitionT) {
    return this.post<SchemaRevisionT>(`${this.baseURL}/schemas`, { definition });
  }
  static update(id: number, revision: number, definition: SchemaDefinitionT) {
    return this.put<SchemaRevisionT>(`${this.baseURL}/schemas/${id}`, { definition, revision });
  }
  static remove(id: number, revision: number) {
    return this.delete<{ success: true }>(`${this.baseURL}/schemas/${id}`, { query: { revision } });
  }
}
