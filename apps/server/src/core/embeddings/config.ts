import { ServiceUnavailableException } from '@nestjs/common';
import { embeddingProfileId } from './profile';
import { EMBEDDING_DOCUMENT_FORMAT, EMBEDDING_QUERY_FORMAT } from './transfer';

export const semanticSearchEnabled = (env = process.env): boolean =>
  env.SEMANTIC_SEARCH_ENABLED?.trim().toLowerCase() === 'true';

// Only the instance operator selects a query model. Uploaded manifests can never
// direct network requests or change the model served for another dictionary.
function modelFor(env: NodeJS.ProcessEnv, dataset?: string) {
  const raw = env.SEMANTIC_DATASET_PROFILES?.trim();
  if (dataset && raw) {
    const profiles = JSON.parse(raw);
    if (!profiles || typeof profiles !== 'object' || Array.isArray(profiles)) throw new Error();
    if (Object.hasOwn(profiles, dataset)) {
      const value = profiles[dataset];
      if (
        !value ||
        typeof value !== 'object' ||
        Object.keys(value).some((key) => !['model', 'revision', 'dimensions'].includes(key)) ||
        typeof value.model !== 'string' ||
        value.model !== value.model.trim() ||
        typeof value.revision !== 'string' ||
        !Number.isInteger(value.dimensions)
      )
        throw new Error();
      return {
        model: value.model as string,
        revision: value.revision as string,
        dimensions: value.dimensions as number,
      };
    }
  }
  return {
    model: env.EMBEDDINGS_MODEL?.trim() || 'embeddinggemma-2:latest',
    revision: env.EMBEDDINGS_REVISION?.trim() ?? '',
    dimensions: Number(env.EMBEDDINGS_DIMENSIONS ?? '768'),
  };
}

export function semanticSearchConfig(env = process.env, dataset?: string) {
  try {
    const url = new URL(env.EMBEDDINGS_URL ?? 'http://localhost:11434');
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== '/'
    )
      throw new Error();
    const profile = {
      ...modelFor(env, dataset),
      normalization: 'l2' as const,
      document_format: EMBEDDING_DOCUMENT_FORMAT,
      query_format: EMBEDDING_QUERY_FORMAT,
    };
    if (!/^[a-f0-9]{64}$/.test(profile.revision)) throw new Error();
    return { url: url.origin, profile, profileId: embeddingProfileId(profile) };
  } catch {
    throw new ServiceUnavailableException('semantic_search_unconfigured');
  }
}
