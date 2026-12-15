import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import type { Request, Response } from 'express';
import { mergeMap } from 'rxjs/operators';
import { weakEtagOf } from '../../core/utils/http-cache';

// Private response metadata, never serialized into the v1 contract. Computed
// inside the selected read's scope, so caching opens no additional readers.
const metadata = new WeakMap<object, { lastModified: Date | null; partial: boolean }>();
export const cacheSearch = <T extends object>(body: T, lastModified: Date | null, partial = false): T => {
  metadata.set(body, { lastModified, partial });
  return body;
};

@Injectable()
export class PublicSearchCacheInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler) {
    const req = context.switchToHttp().getRequest<Request>();
    const res = context.switchToHttp().getResponse<Response>();
    return next.handle().pipe(
      mergeMap(async (body: object) => {
        const selected = metadata.get(body);
        const dataset = (body as { meta?: { dataset?: string } }).meta?.dataset;
        if (dataset) res.setHeader('X-Dataset', dataset);
        // HTTP dates cannot validate visibility changes within one second.
        delete req.headers['if-modified-since'];
        const date = selected?.lastModified;
        res.setHeader('Cache-Control', selected?.partial ? 'no-store' : 'public, no-cache, must-revalidate');
        if (selected?.partial) {
          // An intermittent failure must never validate an earlier failed response.
          delete req.headers['if-none-match'];
        }
        res.setHeader('ETag', weakEtagOf(JSON.stringify(body)));
        if (date) res.setHeader('Last-Modified', date.toUTCString());
        return body;
      }),
    );
  }
}
