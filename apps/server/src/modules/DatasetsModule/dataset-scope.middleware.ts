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
  const named = params.get(DATASET_QUERY_PARAM) ?? '';
  params.delete(DATASET_QUERY_PARAM);
  const rest = params.toString();
  req.url = rest ? `${path}?${rest}` : path;
  return named;
};

/** Pin an explicitly selected dictionary after authenticating the administrator. */
export const datasetScopeMiddleware =
  (datasets: DatasetsService) =>
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const path = requestPath(req);
    if (!isDatasetScopedPath(path)) return next();
    const named = takeDatasetParam(req);
    const writing = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
    const writesDictionary =
      writing &&
      !path.startsWith('/api/en/reviews/') &&
      path !== '/api/en/changes/forget-author' &&
      (!path.startsWith('/api/en/suggestions/') || path.endsWith('/apply'));

    if (!named && (!writesDictionary || !datasets.getActive().own)) return next();
    if (!(await isAdminRequest(req))) return next();
    if (named && !DATASET_TARGET_PATTERN.test(named))
      return next(new BadRequestException(ErrorCodes.dataset_name_invalid));

    try {
      const dataset = named ? await datasets.find(named) : datasets.getActive();
      if (writesDictionary) await datasets.requireEnglishStorage(dataset);
      if (dataset.id === datasets.getActive().id) return next();
      const dataSource = await datasets.reader(dataset);
      // an edit of a dataset that is not served changes what the reads of every dataset answer
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.once('finish', () => {
          if (res.statusCode < 400) datasets.contentChanged(dataset);
        });
      }
      withDatasetScope({ dataset, dataSource }, () => next());
    } catch (error) {
      next(error);
    }
  };
