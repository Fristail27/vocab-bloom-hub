import type { SchemaDefinitionT, SchemaRevisionT, SchemaSummaryT } from 'server/types/dictionary-schema';
import { AbstractBaseApi } from '../AbstractBaseApi';

export class SchemasApi extends AbstractBaseApi {
  static list() {
    return this.get<SchemaSummaryT[]>(`${this.baseURL}/schemas`);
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
