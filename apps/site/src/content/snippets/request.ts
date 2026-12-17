import { EndpointT, jsonSchemaOf, OpenApiSpecT, refName, sampleBody, sampleValue } from '../openapi';
import type { SnippetRequestT } from './types';

/** The request of an endpoint as the snippets see it: sample path params filled in, a body of the required fields */
export const buildSnippetRequest = (
  endpoint: EndpointT,
  baseUrl: string,
  spec: OpenApiSpecT,
): SnippetRequestT => {
  const { operation } = endpoint;
  let path = endpoint.path;
  for (const param of operation.parameters ?? []) {
    if (param.in === 'path') {
      path = path.replace(
        `{${param.name}}`,
        encodeURIComponent(String(sampleValue(param.schema, param.name, spec))),
      );
    }
  }
  const origin = baseUrl.replace(/\/api\/?$/, '');

  const query = new URLSearchParams();
  for (const param of operation.parameters ?? []) {
    if (param.in === 'query' && param.required) {
      const sample = param.name === 'datasets' ? 'default' : sampleValue(param.schema, param.name, spec);
      query.set(param.name, String(sample));
    }
  }
  const bodySchema = jsonSchemaOf(operation.requestBody?.content);
  const resolved = bodySchema?.$ref ? spec.components.schemas[refName(bodySchema.$ref)] : bodySchema;

  return {
    method: endpoint.method,
    url: `${origin}${path}${query.size ? '?' + query.toString() : ''}`,
    path,
    origin,
    // A report requires a message although edit proposals can omit it in the shared DTO.
    body:
      endpoint.slug === 'post-suggestions'
        ? { dataset: 'default', headword: 'run', message: 'Please check the definition of this word.' }
        : resolved
          ? sampleBody(resolved, spec)
          : null,
    slug: endpoint.slug,
  };
};

/**
 * The sample values of the path of a request, in the order of the path:
 * `/api/v1/words/run/datasets/default/history` names `run` and `default`.
 * For the snippets written by hand, which pass them as arguments
 */
export const pathArguments = (request: SnippetRequestT, template: string): string[] => {
  const values = request.path.split('/');

  return template
    .split('/')
    .map((segment, index) => (segment.startsWith('{') ? decodeURIComponent(values[index] ?? '') : null))
    .filter((value): value is string => value !== null);
};
