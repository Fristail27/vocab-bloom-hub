import { BadRequestException } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import {
  DATASET_QUERY_PARAM,
  DATASET_TARGET_PATTERN,
  isDatasetScopedRoute,
} from '../../../core/constants/datasets';
import { ErrorCodes } from '../../../core/constants/error_codes';
import { withDatasetScope } from '../../core/utils/dataset-scope';
import { requestPath } from '../../core/utils/public-api';
import { isAdminRequest } from '../AuthModule/guards/admin.guard';
import { DatasetsService } from './datasets.service';

const API_PREFIX = '/api';

export const isDatasetScopedPath = (path: string): boolean =>
  path.startsWith(`${API_PREFIX}/`) && isDatasetScopedRoute(path.slice(API_PREFIX.length));

/** Takes `dataset` out of the query string: the DTOs of the routes do not know it, and refuse what they do not know */
const takeDatasetParam = (req: Request): string | null => {
  const mark = req.url.indexOf('?');
  if (mark < 0) return null;
  const path = req.url.slice(0, mark);
  const params = new URLSearchParams(req.url.slice(mark + 1));
  if (!params.has(DATASET_QUERY_PARAM)) return null;
  const names = params.getAll(DATASET_QUERY_PARAM);
  const named = names.length === 1 ? names[0] : '';
  params.delete(DATASET_QUERY_PARAM);
  const rest = params.toString();
  req.url = rest ? `${path}?${rest}` : path;
  return named;
};

/** Pin an explicitly selected dictionary after authenticating the administrator. */
export const datasetScopeMiddleware =
  (datasets: DatasetsService) =>
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const path = requestPath(req).replace(/\/+$/, '').toLowerCase();
    if (req.method === 'OPTIONS') return next();
    const singlePublic =
      /^\/api\/v1\/(meta|random|words(?:\/[^/]+(?:\/(?!datasets(?:\/|$))[^/]+)?)?)$/.test(path) ||
      /^\/api\/compat\/[^/]+\/v\d+\/(languages|entries\/[^/]+\/[^/]+)$/.test(path);
    if (!singlePublic && !isDatasetScopedPath(path)) return next();
    if (!singlePublic && !(await isAdminRequest(req))) return next();
    const named = takeDatasetParam(req);
    const writing = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
    const writesDictionary =
      writing &&
      !path.startsWith('/api/en/reviews/') &&
      path !== '/api/en/changes/forget-author' &&
      !path.startsWith('/api/en/suggestions/');

    if (!named || !DATASET_TARGET_PATTERN.test(named))
      return next(new BadRequestException(ErrorCodes.dataset_name_invalid));

    try {
      const dataset = singlePublic ? (await datasets.selectPublic([named]))[0] : await datasets.find(named);
      const englishReport = /^\/api\/en\/(statistics\/(issues|translations)|reviews)(\/|$)/.test(path);
      if (!singlePublic && (writesDictionary || englishReport)) await datasets.requireEnglishStorage(dataset);
      const dataSource = await datasets.reader(dataset);
      if (singlePublic) res.setHeader('X-Dataset', dataset.name);
      if (!singlePublic && writing) {
        res.once('finish', () => {
          if (res.statusCode < 400) datasets.contentChanged(dataset);
        });
      }
      withDatasetScope({ dataset, dataSource }, () => next());
    } catch (error) {
      next(error);
    }
  };
