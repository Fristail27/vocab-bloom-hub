import { ServerSchemasApi } from '@/core/api/SchemasApi/ServerSchemasApi';
import { SchemasSection } from './SchemasSection';

export default async function SchemasPage() {
  const list = await ServerSchemasApi.list();
  return <SchemasSection list={list} />;
}
