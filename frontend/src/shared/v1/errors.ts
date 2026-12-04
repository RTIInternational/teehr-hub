/**
 * The control plane's errors (RFC 9457 problem details, the shared error format):
 * `detail` for people, `code` for code (`token_refresh_required`), and for a 422 the
 * `errors` entries, each pointing at what it's about with `loc`.
 */

export interface ErrorEntry {
  /** Where: `['body', 'aggregate', 0, 'metrics']`, `['query', 'filter']`, ... */
  loc: (string | number)[];
  msg: string;
  type: string;
}

interface ProblemBody {
  title?: string;
  detail?: string | null;
  code?: string | null;
  errors?: ErrorEntry[];
}

export class ApiError extends Error {
  readonly status: number;
  readonly detail: string;
  readonly code: string | null;
  readonly errors: ErrorEntry[];

  constructor(status: number, body: ProblemBody | null, fallback = '') {
    const detail = body?.detail || body?.title || fallback || `HTTP ${status}`;
    super(detail);
    this.name = 'ApiError';
    this.status = status;
    this.detail = detail;
    this.code = body?.code ?? null;
    this.errors = Array.isArray(body?.errors) ? body.errors : [];
  }

  /**
   * Each entry's message keyed by its location under `root` (dotted: a form's field
   * names), e.g. `{'aggregate.0.metrics': ['unknown metric']}`. Entries elsewhere are
   * left out: `detail` covers them.
   *
   * @example
   * err.fieldErrors()['inputs.primary.dataset']  // ['no dataset named obs']
   */
  fieldErrors(root: string = 'body'): Record<string, string[]> {
    const out: Record<string, string[]> = {};
    for (const e of this.errors) {
      if (e.loc[0] !== root) continue;
      const key = e.loc.slice(1).join('.');
      (out[key] ??= []).push(e.msg);
    }
    return out;
  }
}

/**
 * Build an `ApiError` from a failed response's body as already read: openapi-fetch reads
 * an error's body itself (JSON parsed, else text) and hands it over as `error`, so the
 * response's own body is spent by then.
 */
export function errorFromBody(status: number, body: unknown, statusText = ''): ApiError {
  if (body && typeof body === 'object') return new ApiError(status, body as ProblemBody);
  const text = typeof body === 'string' ? body : '';
  return new ApiError(status, null, text.slice(0, 200) || statusText);
}

/** Build an `ApiError` from a failed response whose body is unread (it may not be JSON). */
export async function apiError(response: Response): Promise<ApiError> {
  let body: ProblemBody | null = null;
  let text = '';
  try {
    text = await response.clone().text();
    body = text ? (JSON.parse(text) as ProblemBody) : null;
  } catch {
    body = null;
  }
  return new ApiError(response.status, body, text.slice(0, 200) || response.statusText);
}
