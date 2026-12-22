/**
 * TanStack Query keys for the v1 API, shared by every feature, so a change made in one
 * place (e.g. a run started) can refresh every view of it:
 *
 * @example
 * queryClient.invalidateQueries({ queryKey: keys.runs(project, slug) });
 */

import type { Filter } from './filters';

export const keys = {
  all: ['v1'] as const,
  me: () => [...keys.all, 'me'] as const,
  preferences: () => [...keys.me(), 'preferences'] as const,
  units: () => [...keys.all, 'domains', 'units'] as const,
  tokens: () => [...keys.all, 'tokens'] as const,
  projects: () => [...keys.all, 'projects'] as const,
  project: (project: string) => [...keys.all, 'project', project] as const,
  members: (project: string) => [...keys.project(project), 'members'] as const,
  projectRuns: (project: string, statuses?: string[]) =>
    [...keys.project(project), 'runs', statuses?.join(',') ?? '*'] as const,
  evaluations: (project: string) => [...keys.project(project), 'evaluations'] as const,
  evaluation: (project: string, slug: string) => [...keys.evaluations(project), slug] as const,
  runs: (project: string, slug: string) => [...keys.evaluation(project, slug), 'runs'] as const,
  latestRun: (project: string, slug: string) => [...keys.runs(project, slug), 'latest'] as const,
  run: (project: string, runId: string) => [...keys.project(project), 'run', runId] as const,
  results: (project: string, runId: string, columns?: string[], filter?: Filter) =>
    [...keys.run(project, runId), 'results', columns?.join(',') ?? '*', filter ?? ''] as const,
  resultsDistinct: (project: string, runId: string, columns: string[], filter?: Filter) =>
    [...keys.run(project, runId), 'distinct', columns.join(','), filter ?? ''] as const,
  datasets: (project: string) => [...keys.project(project), 'datasets'] as const,
  dataset: (project: string, dataset: string) => [...keys.datasets(project), dataset] as const,
  datasetRows: (project: string, dataset: string, columns?: string[], filter?: Filter) =>
    [...keys.dataset(project, dataset), 'rows', columns?.join(',') ?? '*', filter ?? ''] as const,
  datasetDistinct: (project: string, dataset: string, columns: string[], filter?: Filter) =>
    [...keys.dataset(project, dataset), 'distinct', columns.join(','), filter ?? ''] as const,
  repos: (project: string) => [...keys.project(project), 'repos'] as const,
  dashboards: (project: string) => [...keys.project(project), 'dashboards'] as const,
  dashboard: (project: string, name: string) => [...keys.dashboards(project), name] as const,
  metrics: () => [...keys.all, 'domains', 'metrics'] as const,
};
