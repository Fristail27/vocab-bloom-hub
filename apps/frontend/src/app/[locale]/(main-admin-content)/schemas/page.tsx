import { ServerSchemasApi } from '@/core/api/SchemasApi/ServerSchemasApi';
import { SchemasSection } from './SchemasSection';

export default async function SchemasPage() {
  const [list, templates] = await Promise.all([ServerSchemasApi.list(), ServerSchemasApi.templates()]);
  return <SchemasSection list={list} templates={templates} />;
}
