/**
 * Dashboards' reads and writes (v1): the saved dashboards, their results (each run's
 * read once and kept: a run's results never change), the places a map draws them at,
 * and hydrograph values.
 */

import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { Geometry } from 'geojson';

import { primaryLocationsQuery, primaryDataset } from '@/shared/evaluations';
import type { LayerTiles } from '@/shared/pmtiles';
import {
  api,
  call,
  keys,
  latestRun,
  runResults,
  type components,
  type EvaluationSpec,
  type Row,
} from '@/shared/v1';

import type { DashboardSpec, ValuesSpec } from './model/dashboard';
import type { TemplateInput } from './model/templates';

export type Dashboard = components['schemas']['DashboardOut'];
export type SourceRun = components['schemas']['SourceRunOut'];

/** Results rows a dashboard reads at most per run (as VeriRace). */
export const MAX_ROWS = 100_000;

const path = (name: string) => ({ params: { path: { name } } });
const named = (project: string, dashboard: string) => ({
  params: { path: { name: project, dashboard } },
});

export const useDashboards = (project: string) =>
  useQuery({
    queryKey: keys.dashboards(project),
    queryFn: () => call(() => api.GET('/v1/projects/{name}/dashboards', path(project))),
  });

export const useDashboard = (project: string, name: string) =>
  useQuery({
    queryKey: keys.dashboard(project, name),
    queryFn: () =>
      call(() => api.GET('/v1/projects/{name}/dashboards/{dashboard}', named(project, name))),
  });

export function useSaveDashboard(project: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ name, spec }: { name: string; spec: DashboardSpec }) =>
      call(() =>
        api.PUT('/v1/projects/{name}/dashboards/{dashboard}', {
          ...named(project, name),
          body: spec as unknown as components['schemas']['DashboardSpec'],
        })
      ),
    onSuccess: (saved) => {
      client.setQueryData(keys.dashboard(project, saved.name), saved);
      void client.invalidateQueries({ queryKey: keys.dashboards(project), exact: true });
      void client.invalidateQueries({ queryKey: keys.evaluations(project) });
    },
  });
}

export function useDeleteDashboard(project: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (name: string) =>
      call(() => api.DELETE('/v1/projects/{name}/dashboards/{dashboard}', named(project, name))),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: keys.dashboards(project) });
      void client.invalidateQueries({ queryKey: keys.evaluations(project) });
    },
  });
}

/** A dataset reference as a spec writes it (``name`` or ``public.name``), as
 * ``project.name``. */
export const qualify = (project: string, ref: string) =>
  ref.includes('.') ? ref : `${project}.${ref}`;

/** Where each primary series is: series key -> its place's key, name and geometry; and
 * the layer's vector tiles, when maps draw its shapes from them (lines and polygons: each
 * place's geometry is then its bounding box). */
export interface Places {
  at: Map<string, { locationKey: string; name: string; geometry: Geometry | null }>;
  tiles: LayerTiles | null;
}

/** A run's results: every row up to :data:`MAX_ROWS` (``more``: there were more). */
export interface Results {
  rows: Row[];
  more: boolean;
}

export async function fetchResults(
  project: string,
  runId: string,
  unit?: string
): Promise<Results> {
  const rows = await runResults(project, runId, { unit, maxRows: MAX_ROWS + 1 });
  return { rows: rows.slice(0, MAX_ROWS), more: rows.length > MAX_ROWS };
}

/** An evaluation's latest spec. */
const evaluationSpec = (project: string, slug: string) =>
  call(() =>
    api.GET('/v1/projects/{name}/evaluations/{slug}', {
      params: { path: { name: project, slug } },
    })
  ).then((e) => e.spec as EvaluationSpec);

/**
 * Where an evaluation's results are: its primary dataset's series, located in its layer
 * (read once a session, shared with the other dashboards); null when the dataset has no
 * layer.
 */
export async function fetchPlaces(
  client: QueryClient,
  project: string,
  evaluation: string
): Promise<Places | null> {
  const spec = await client.fetchQuery({
    queryKey: [...keys.evaluation(project, evaluation), 'spec'],
    queryFn: () => evaluationSpec(project, evaluation),
    staleTime: Infinity,
  });
  const primary = primaryDataset(spec);
  if (!primary) return null;
  try {
    const located = await client.fetchQuery(primaryLocationsQuery(qualify(project, primary)));
    return { at: located.gages, tiles: located.tiles };
  } catch {
    return null; // no layer: no map
  }
}

/** A hydrograph's rows: the series and its matches, in one unit. */
export const fetchValues = (project: string, values: ValuesSpec, key: string, unit?: string) =>
  call(() =>
    api.POST('/v1/projects/{name}/dashboards/values', {
      ...path(project),
      body: { values: values as components['schemas']['DashboardValues'], key, unit },
    })
  );

/** What a template builds from: an evaluation's spec and its latest run's results. */
export async function templateInput(
  client: QueryClient,
  project: string,
  evaluation: string
): Promise<TemplateInput> {
  const spec = await evaluationSpec(project, evaluation);
  const run = await latestRun(project, evaluation);
  if (!run) throw new Error(`${evaluation} has no successful run yet: run it first.`);
  // Every row: results stack rollup levels, and a template builds a panel on each.
  const rows = await runResults(project, run.id, { maxRows: 20_000 });
  const places = await fetchPlaces(client, project, evaluation);
  return {
    evaluation,
    rows,
    placed: places !== null,
    spec: spec as unknown as Record<string, unknown>,
  };
}
