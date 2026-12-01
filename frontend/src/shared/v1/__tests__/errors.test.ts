import { describe, expect, it } from 'vitest';

import { ApiError, apiError } from '../errors';

describe('ApiError', () => {
  it('keeps the problem details and maps 422 entries to form fields', async () => {
    const body = {
      title: 'Unprocessable Content',
      status: 422,
      detail: 'the spec has problems',
      errors: [
        { loc: ['body', 'aggregate', 0, 'metrics'], msg: 'unknown metric', type: 'value' },
        { loc: ['body', 'aggregate', 0, 'metrics'], msg: 'repeated', type: 'value' },
        { loc: ['query', 'filter'], msg: 'bad filter', type: 'value' },
      ],
    };
    const err = await apiError(new Response(JSON.stringify(body), { status: 422 }));
    expect(err).toBeInstanceOf(ApiError);
    expect(err.detail).toBe('the spec has problems');
    expect(err.fieldErrors()).toEqual({ 'aggregate.0.metrics': ['unknown metric', 'repeated'] });
    expect(err.fieldErrors('query')).toEqual({ filter: ['bad filter'] });
  });

  it('reads the code a client acts on', async () => {
    const body = { title: 'Forbidden', status: 403, code: 'token_refresh_required' };
    const err = await apiError(new Response(JSON.stringify(body), { status: 403 }));
    expect(err.code).toBe('token_refresh_required');
  });

  it('copes with a body that is not JSON', async () => {
    const err = await apiError(new Response('upstream request timeout', { status: 504 }));
    expect(err.status).toBe(504);
    expect(err.detail).toBe('upstream request timeout');
  });
});
