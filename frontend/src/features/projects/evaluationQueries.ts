/**
 * Evaluations and runs (v1 API): an evaluation's versions, saving a new one, starting
 * and following runs (polled while they go), a run's results a page at a time, and its
 * log.
 */

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api, call, keys, type components, type Filter } from '@/shared/v1';

type Schemas = components['schemas'];
export type Evaluation = Schemas['EvaluationOut'];
export type Spec = Schemas['EvaluationSpec'];
export type RunOut = Schemas['RunOut'];
export type Page = Schemas['DataPageOut'];

export const ACTIVE = ['queued', 'running'];
const POLL_MS = 3000;
const PAGE = 100;

const going = (runs?: RunOut[]) => runs?.some((r) => ACTIVE.includes(r.status)) ?? false;

const at = (name: string, slug: string) => ({ params: { path: { name, slug } } });
/** Every list of the project's runs (whatever its status filter). */
const projectRuns = (project: string) => [...keys.project(project), 'runs'];

export const useEvaluation = (project: string, slug: string, enabled = true) =>
  useQuery({
    queryKey: keys.evaluation(project, slug),
    queryFn: () => call(() => api.GET('/v1/projects/{name}/evaluations/{slug}', at(project, slug))),
    enabled,
  });

/** One saved version's spec (the latest comes with the evaluation). */
export const useVersion = (project: string, slug: string, version: number | null) =>
  useQuery({
    queryKey: [...keys.evaluation(project, slug), 'version', version],
    queryFn: () =>
      call(() =>
        api.GET('/v1/projects/{name}/evaluations/{slug}/versions/{version}', {
          params: { path: { name: project, slug, version: version! } },
        })
      ),
    enabled: version !== null,
    staleTime: Infinity, // a saved version never changes
  });

export const useEvaluationRuns = (project: string, slug: string, enabled = true) =>
  useQuery({
    queryKey: keys.runs(project, slug),
    queryFn: () =>
      call(() => api.GET('/v1/projects/{name}/evaluations/{slug}/runs', at(project, slug))),
    refetchInterval: (q) => (going(q.state.data) ? POLL_MS : false),
    enabled,
  });

export function useEvaluationChanges(project: string, slug: string) {
  const client = useQueryClient();
  const refresh = () => {
    void client.invalidateQueries({ queryKey: keys.evaluations(project) });
    void client.invalidateQueries({ queryKey: projectRuns(project) });
  };
  return {
    /** Save the spec as the next version (unchanged: nothing saved, `changed` false). */
    save: useMutation({
      mutationFn: ({ slug: as, spec }: { slug: string; spec: Spec }) =>
        call(() =>
          api.PUT('/v1/projects/{name}/evaluations/{slug}', { ...at(project, as), body: spec })
        ),
      onSuccess: refresh,
    }),
    run: useMutation({
      mutationFn: (body: { full?: boolean; version?: number }) =>
        call(() =>
          api.POST('/v1/projects/{name}/evaluations/{slug}/runs', { ...at(project, slug), body })
        ),
      onSuccess: refresh,
    }),
    remove: useMutation({
      mutationFn: (keepResults: boolean) =>
        call(() =>
          api.DELETE('/v1/projects/{name}/evaluations/{slug}', {
            params: { path: { name: project, slug }, query: { keep_results: keepResults } },
          })
        ),
      onSuccess: () => {
        client.removeQueries({ queryKey: keys.evaluation(project, slug) });
        refresh();
        void client.invalidateQueries({ queryKey: keys.datasets(project) });
      },
    }),
  };
}

export const useRun = (project: string, runId: string) =>
  useQuery({
    queryKey: keys.run(project, runId),
    queryFn: () =>
      call(() =>
        api.GET('/v1/projects/{name}/runs/{run_id}', {
          params: { path: { name: project, run_id: runId } },
        })
      ),
    refetchInterval: (q) =>
      q.state.data && ACTIVE.includes(q.state.data.status) ? POLL_MS : false,
  });

export function useCancelRun(project: string, runId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () =>
      call(() =>
        api.POST('/v1/projects/{name}/runs/{run_id}/cancel', {
          params: { path: { name: project, run_id: runId } },
        })
      ),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: keys.run(project, runId) });
      void client.invalidateQueries({ queryKey: projectRuns(project) });
      void client.invalidateQueries({ queryKey: keys.evaluations(project) });
    },
  });
}

/**
 * A run's log, oldest first. Polled until the API says it has ended (no more lines will
 * come), not until the run's status does: pods send their last lines as the run finishes.
 */
export const useRunLogs = (project: string, runId: string) =>
  useQuery({
    queryKey: [...keys.run(project, runId), 'logs'],
    queryFn: () =>
      call(() =>
        api.GET('/v1/projects/{name}/runs/{run_id}/logs', {
          params: { path: { name: project, run_id: runId }, query: { limit: 10_000 } },
        })
      ),
    refetchInterval: (q) => (q.state.data?.ended ? false : POLL_MS),
  });

/** A succeeded run's results, a page at a time, matching `filter`; the first page counts them. */
export const useResultPages = (project: string, runId: string, filter: Filter, enabled: boolean) =>
  useInfiniteQuery({
    queryKey: [...keys.run(project, runId), 'pages', filter],
    queryFn: async ({ pageParam }) =>
      (await call(() =>
        api.GET('/v1/projects/{name}/runs/{run_id}/results', {
          params: {
            path: { name: project, run_id: runId },
            query: {
              limit: PAGE,
              cursor: pageParam ?? undefined,
              filter: filter || undefined,
              count: pageParam === null,
            },
          },
        })
      )) as Page,
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    enabled,
  });
