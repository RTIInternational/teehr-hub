import createClient from 'openapi-fetch';
import { describe, expect, it } from 'vitest';

import { ApiError, call } from '../client';
import type { paths } from '../schema';

/** A client whose every request gets `response` (openapi-fetch reads its body). */
const answering = (response: () => Response) =>
  createClient<paths>({ baseUrl: 'http://test', fetch: () => Promise.resolve(response()) });

describe('call', () => {
  it('keeps the problem details of a refused request', async () => {
    const body = {
      title: 'Unprocessable Content',
      status: 422,
      detail: 'The spec has problems',
      errors: [{ loc: ['body', 'inputs', 'primary', 'dataset'], msg: 'required', type: 'missing' }],
    };
    const client = answering(
      () =>
        new Response(JSON.stringify(body), {
          status: 422,
          headers: { 'Content-Type': 'application/problem+json' },
        })
    );
    const err = await call(() =>
      client.POST('/v1/projects/{name}/runs/plan', {
        params: { path: { name: 'p' } },
        body: {} as never,
      })
    ).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).detail).toBe('The spec has problems');
    expect((err as ApiError).fieldErrors()).toEqual({ 'inputs.primary.dataset': ['required'] });
  });

  it('keeps a refusal that is not JSON', async () => {
    const client = answering(() => new Response('upstream request timeout', { status: 504 }));
    const err = await call(() => client.GET('/v1/me')).catch((e: unknown) => e);
    expect((err as ApiError).status).toBe(504);
    expect((err as ApiError).detail).toBe('upstream request timeout');
  });
});
