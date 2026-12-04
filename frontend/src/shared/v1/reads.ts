/**
 * Reading results and datasets: every page (the API pages by cursor, all pages of a
 * read from one snapshot), distinct values, and an evaluation's latest results.
 */

import { tableFromIPC, type Table, type Vector } from 'apache-arrow';

import { api, call } from './client';
import { errorFromBody } from './errors';
import type { Filter } from './filters';
import type { components } from './schema';

export type Row = Record<string, unknown>;
export type Run = components['schemas']['RunOut'];
export type Distinct = components['schemas']['DistinctOut'];
/** A JSON page (these routes also serve GeoJSON, Arrow and Parquet, by Accept). */
type Page = components['schemas']['DataPageOut'];

export interface ReadOptions {
  /** Columns to return (default all): ask for what's shown, pages are smaller. */
  columns?: string[];
  filter?: Filter;
  /** Return values in this unit (UCUM, e.g. `[cft_i]/s`). */
  unit?: string;
  /** Stop after this many rows (default: every page). */
  maxRows?: number;
  signal?: AbortSignal;
}

/** Rows per page asked for (the API's JSON cap). */
const PAGE_ROWS = 10_000;
/** Rows per page asked for in Arrow (the API's binary cap is larger). */
const ARROW_PAGE_ROWS = 200_000;
const ARROW_STREAM = 'application/vnd.apache.arrow.stream';

function query(o: ReadOptions, cursor: string | null, rows: number, pageRows = PAGE_ROWS) {
  return {
    columns: o.columns?.join(','),
    filter: o.filter,
    unit: o.unit,
    limit: Math.min(pageRows, o.maxRows === undefined ? pageRows : o.maxRows - rows),
    cursor: cursor ?? undefined,
  };
}

/** An Arrow table's rows as plain objects (int64 as numbers; nulls kept). */
export function arrowRows(table: Table): Row[] {
  const columns = table.schema.fields.map((field) => [field.name, table.getChild(field.name)!]);
  const rows: Row[] = Array.from({ length: table.numRows });
  for (let i = 0; i < table.numRows; i++) {
    const row: Row = {};
    for (const [name, column] of columns as [string, Vector][]) {
      const value: unknown = column.get(i);
      row[name] = typeof value === 'bigint' ? Number(value) : value;
    }
    rows[i] = row;
  }
  return rows;
}

/** A succeeded run's results: every row the filter keeps (or `maxRows`). */
export async function runResults(
  project: string,
  runId: string,
  options: ReadOptions & { geometry?: boolean } = {}
): Promise<Row[]> {
  const out: Row[] = [];
  let cursor: string | null = null;
  do {
    const page = (await call(() =>
      api.GET('/v1/projects/{name}/runs/{run_id}/results', {
        params: {
          path: { name: project, run_id: runId },
          query: { ...query(options, cursor, out.length), geometry: options.geometry ?? false },
        },
        signal: options.signal,
      })
    )) as Page;
    out.push(...(page.rows as Row[]));
    cursor = page.next_cursor ?? null;
  } while (cursor && (options.maxRows === undefined || out.length < options.maxRows));
  return out;
}

/** A dataset's rows (all, or `maxRows`). */
export async function datasetRows(
  project: string,
  dataset: string,
  options: ReadOptions = {}
): Promise<Row[]> {
  const out: Row[] = [];
  let cursor: string | null = null;
  do {
    const page = (await call(() =>
      api.GET('/v1/projects/{name}/datasets/{dataset}/data', {
        params: {
          path: { name: project, dataset },
          query: query(options, cursor, out.length),
        },
        signal: options.signal,
      })
    )) as Page;
    out.push(...(page.rows as Row[]));
    cursor = page.next_cursor ?? null;
  } while (cursor && (options.maxRows === undefined || out.length < options.maxRows));
  return out;
}

/**
 * A succeeded run's results, read as Arrow and returned as rows, without geometry. For
 * wide reads (many metric columns): Arrow is several times smaller than JSON and quicker
 * for the API to make. Timestamps come as epoch milliseconds, not strings.
 */
export async function runResultsArrow(
  project: string,
  runId: string,
  options: ReadOptions = {}
): Promise<Row[]> {
  const out: Row[] = [];
  let cursor: string | null = null;
  do {
    const { response, error }: { response: Response; error?: unknown } = await api.GET(
      '/v1/projects/{name}/runs/{run_id}/results',
      {
        params: {
          path: { name: project, run_id: runId },
          query: { ...query(options, cursor, out.length, ARROW_PAGE_ROWS), geometry: false },
        },
        headers: { Accept: ARROW_STREAM },
        parseAs: 'stream',
        signal: options.signal,
      }
    );
    // openapi-fetch has read a failed response's body into `error`.
    if (!response.ok) throw errorFromBody(response.status, error, response.statusText);
    out.push(...arrowRows(tableFromIPC(new Uint8Array(await response.arrayBuffer()))));
    cursor = response.headers.get('X-Next-Cursor');
  } while (cursor && (options.maxRows === undefined || out.length < options.maxRows));
  return out;
}

/**
 * A run's results as one GeoJSON FeatureCollection (results with `output.geometry`),
 * e.g. for a map. Pages are joined.
 */
export async function runResultsGeoJSON(
  project: string,
  runId: string,
  options: ReadOptions = {}
): Promise<GeoJSON.FeatureCollection> {
  const features: GeoJSON.Feature[] = [];
  let cursor: string | null = null;
  do {
    const { response, error }: { response: Response; error?: unknown } = await api.GET(
      '/v1/projects/{name}/runs/{run_id}/results',
      {
        params: {
          path: { name: project, run_id: runId },
          query: query(options, cursor, features.length),
        },
        headers: { Accept: 'application/geo+json' },
        parseAs: 'stream',
        signal: options.signal,
      }
    );
    // openapi-fetch has read a failed response's body into `error`.
    if (!response.ok) throw errorFromBody(response.status, error, response.statusText);
    const page = (await response.json()) as GeoJSON.FeatureCollection;
    features.push(...page.features);
    cursor = response.headers.get('X-Next-Cursor');
  } while (cursor && (options.maxRows === undefined || features.length < options.maxRows));
  return { type: 'FeatureCollection', features };
}

/** The distinct combinations of `columns` among a run's results, with row counts. */
export function runResultsDistinct(
  project: string,
  runId: string,
  columns: string[],
  filter?: Filter
): Promise<Distinct> {
  return call(() =>
    api.GET('/v1/projects/{name}/runs/{run_id}/results/distinct', {
      params: {
        path: { name: project, run_id: runId },
        query: { columns: columns.join(','), filter },
      },
    })
  );
}

/** The distinct combinations of `columns` among a dataset's rows, with row counts. */
export function datasetDistinct(
  project: string,
  dataset: string,
  columns: string[],
  filter?: Filter
): Promise<Distinct> {
  return call(() =>
    api.GET('/v1/projects/{name}/datasets/{dataset}/distinct', {
      params: {
        path: { name: project, dataset },
        query: { columns: columns.join(','), filter },
      },
    })
  );
}

/** A distinct answer's values for its one column (e.g. a dropdown's options). */
export function valuesOf(found: Distinct): unknown[] {
  return found.values.map((v) => v[0]);
}

/** An evaluation's newest succeeded run (null: none yet). Runs list newest first. */
export async function latestRun(project: string, slug: string): Promise<Run | null> {
  const runs = await call(() =>
    api.GET('/v1/projects/{name}/evaluations/{slug}/runs', {
      params: { path: { name: project, slug } },
    })
  );
  return runs.find((r) => r.status === 'succeeded') ?? null;
}
