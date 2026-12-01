/**
 * Reading results and datasets: every page (the API pages by cursor, all pages of a
 * read from one snapshot), distinct values, and an evaluation's latest results.
 */

import { api, call } from './client';
import { apiError } from './errors';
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

function query(o: ReadOptions, cursor: string | null, rows: number) {
  return {
    columns: o.columns?.join(','),
    filter: o.filter,
    unit: o.unit,
    limit: Math.min(PAGE_ROWS, o.maxRows === undefined ? PAGE_ROWS : o.maxRows - rows),
    cursor: cursor ?? undefined,
  };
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
    const { response }: { response: Response } = await api.GET(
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
    if (!response.ok) throw await apiError(response);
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
