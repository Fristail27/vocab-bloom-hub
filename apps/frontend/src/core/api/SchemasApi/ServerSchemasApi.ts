import { getServerToken } from '../AbstractBaseApi/ServerWrapper';
import { SchemasApi } from './';

export class ServerSchemasApi extends SchemasApi {}
ServerSchemasApi.getToken = getServerToken;
