import { ErrorResT } from 'server/types';
import { ErrorCodes } from 'server/core/constants/error_codes';
import { DATASET_QUERY_PARAM, isDatasetScopedRoute } from 'server/core/constants/datasets';
import { usesDictionary } from '@/components/EditedDataset/navigation';

type QueryScalarT = string | number | boolean;
// an array value is sent as a repeated key (?a=1&a=2), which is how the
// server DTOs receive list filters
export type ApiQueryT = Record<string, QueryScalarT | QueryScalarT[] | undefined | null>;
type RequestOptions = RequestInit & {
  query?: ApiQueryT;
  plainTextErrors?: boolean;
};

export type DownloadedFileT = { blob: Blob; filename?: string };

export class AbstractBaseApi {
  /**
   * Where the API is. In the browser: NEXT_PUBLIC_BASE_API_URL, inlined at
   * build time; a relative value (the default `/api`) is resolved against the
   * page origin, i.e. "the API is served under this origin by the proxy".
   * During server-side rendering: API_INTERNAL_URL when set — the address the
   * frontend process reaches the server by directly (in docker compose
   * `http://server:3010/api`, issue #316) — otherwise the public URL, which
   * must then be absolute.
   */
  static get baseURL(): string {
    const isServer = typeof window === 'undefined';
    if (isServer && process.env.API_INTERNAL_URL) return process.env.API_INTERNAL_URL;
    const configured = process.env.NEXT_PUBLIC_BASE_API_URL || '/api';
    if (!isServer && !/^[a-z][a-z0-9+.-]*:\/\//i.test(configured)) {
      return new URL(configured, window.location.origin).toString();
    }
    return configured;
  }

  private static buildUrl(endpoint: string, query?: RequestOptions['query']) {
    const url = new URL(endpoint, this.baseURL);

    if (query) {
      Object.entries(query).forEach(([key, value]) => {
        if (value === undefined || value === null) return;
        const values = Array.isArray(value) ? value : [value];
        values.forEach((v) => url.searchParams.append(key, String(v)));
      });
    }

    return url.toString();
  }

  static async getToken(): Promise<string | undefined> {
    return undefined;
  }

  /** Server renders pass the page's dataset explicitly. Never infer a mutation target from cookies. */
  static async getDataset(): Promise<string | undefined> {
    if (typeof window === 'undefined' || !usesDictionary(window.location.pathname)) return undefined;
    return new URLSearchParams(window.location.search).get(DATASET_QUERY_PARAM) || undefined;
  }

  /**
   * The query of a request, with the dataset of the switch for the admin
   * routes of the dictionary; a request that names its dataset keeps it
   */
  private static async withDataset(endpoint: string, query?: ApiQueryT): Promise<ApiQueryT | undefined | null> {
    const base = this.baseURL;
    if (!endpoint.startsWith(base) || !isDatasetScopedRoute(endpoint.slice(base.length))) return query;
    if (query?.[DATASET_QUERY_PARAM]) return query;
    const dataset = await this.getDataset();
    return dataset ? { ...query, [DATASET_QUERY_PARAM]: dataset } : null;
  }

  private static async buildAuthHeader(): Promise<Record<string, string>> {
    const token = await this.getToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
  }

  static async request<T>(endpoint: string, options: RequestOptions = {}): Promise<T | ErrorResT> {
    const { query, headers = {}, body, plainTextErrors, ...fetchOptions } = options;
    try {
      const selected = await this.withDataset(endpoint, query);
      if (selected === null) return { error: true, message: ErrorCodes.dataset_name_invalid };
      const url = this.buildUrl(endpoint, selected);

      const res = await fetch(url, {
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(await this.buildAuthHeader()),
          ...headers,
        },
        ...(body && { body: JSON.stringify(body) }),
        ...fetchOptions,
      });
      if (plainTextErrors && !res.ok) return { error: true, message: await res.text() };
      let data: T | null = null;
      try {
        data = await res.json();
      } catch {
        return { error: true, message: ErrorCodes.unparsed_data };
      }

      if (!res.ok) {
        return { ...(data as ErrorResT), error: true };
      }

      return data as T;
    } catch {
      return { error: true, message: ErrorCodes.failed_fetch };
    }
  }

  static get<T>(url: string, options?: Omit<RequestOptions, 'body' | 'method'>) {
    return this.request<T>(url, { ...(options || {}), method: 'GET' });
  }

  static post<T>(url: string, body?: any, options?: Omit<RequestOptions, 'body' | 'method'>) {
    return this.request<T>(url, { ...options, method: 'POST', body });
  }

  static put<T>(url: string, body?: any, options?: Omit<RequestOptions, 'body' | 'method'>) {
    return this.request<T>(url, { ...options, method: 'PUT', body });
  }

  static patch<T>(url: string, body?: any, options?: Omit<RequestOptions, 'body' | 'method'>) {
    return this.request<T>(url, { ...options, method: 'PATCH', body });
  }

  static delete<T>(url: string, options?: Omit<RequestOptions, 'body' | 'method'>) {
    return this.request<T>(url, { ...options, method: 'DELETE' });
  }

  static async stream(
    endpoint: string,
    options: RequestOptions = {},
  ): Promise<ReadableStreamDefaultReader<Uint8Array> | ErrorResT> {
    const { query, headers = {}, body, ...fetchOptions } = options;
    // a FormData body goes out as multipart: the browser sets the boundary
    // header itself, an explicit content type would break it
    const isMultipart = typeof FormData !== 'undefined' && body instanceof FormData;

    try {
      const selected = await this.withDataset(endpoint, query);
      if (selected === null) return { error: true, message: ErrorCodes.dataset_name_invalid };
      const url = this.buildUrl(endpoint, selected);

      const res = await fetch(url, {
        credentials: 'include',
        headers: {
          ...(!isMultipart && { 'Content-Type': 'application/json' }),
          ...(await this.buildAuthHeader()),
          ...headers,
        },
        ...(body && { body: isMultipart ? body : JSON.stringify(body) }),
        ...fetchOptions,
      });

      if (!res.ok) {
        const err = await res.json().catch(() => null);

        return { ...(err || {}), error: true };
      }

      if (!res.body) {
        return {
          error: true,
          message: ErrorCodes.unparsed_data,
        };
      }

      return res.body.getReader();
    } catch {
      return {
        error: true,
        message: ErrorCodes.failed_fetch,
      };
    }
  }

  private static extractFilename(res: Response): string | undefined {
    const disposition = res.headers.get('Content-Disposition');
    if (!disposition) return undefined;

    const utf8Match = disposition.match(/filename\*=UTF-8''([^;]+)/i);
    if (utf8Match?.[1]) {
      try {
        return decodeURIComponent(utf8Match[1]);
      } catch {
        return utf8Match[1];
      }
    }

    const plainMatch = disposition.match(/filename="?([^";]+)"?/i);
    return plainMatch?.[1];
  }

  static async downloadFile(
    endpoint: string,
    options: RequestOptions = {},
    onProgress?: (loaded: number, total: number) => void,
  ): Promise<DownloadedFileT | ErrorResT> {
    const { query, headers = {}, body, ...fetchOptions } = options;

    try {
      const selected = await this.withDataset(endpoint, query);
      if (selected === null) return { error: true, message: ErrorCodes.dataset_name_invalid };
      const url = this.buildUrl(endpoint, selected);

      const res = await fetch(url, {
        credentials: 'include',
        headers: {
          ...(await this.buildAuthHeader()),
          ...headers,
        },
        ...(body && { body: JSON.stringify(body) }),
        ...fetchOptions,
      });

      if (!res.ok) {
        const err = await res.json().catch(() => null);
        return { ...(err || {}), error: true };
      }

      const filename = this.extractFilename(res);

      if (onProgress && res.body) {
        const total = Number(res.headers.get('Content-Length')) || 0;
        const reader = res.body.getReader();
        const chunks: BlobPart[] = [];
        let loaded = 0;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
          loaded += value.length;
          onProgress(loaded, total);
        }

        const blob = new Blob(chunks, { type: res.headers.get('Content-Type') ?? undefined });
        return { blob, filename };
      }

      const blob = await res.blob();

      return { blob, filename };
    } catch {
      return { error: true, message: ErrorCodes.failed_fetch };
    }
  }

  static saveBlobAsFile(blob: Blob, filename: string): void {
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
  }
}
