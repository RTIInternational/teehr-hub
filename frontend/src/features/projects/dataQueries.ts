/**
 * A project's datasets (v1 API): one dataset's record, what it holds (from table
 * metadata), its rows a page at a time, its write history, and deleting it.
 */

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api, call, keys, type components, type Filter } from '@/shared/v1';

export type Dataset = components['schemas']['DatasetOut'];
export type Coverage = components['schemas']['CoverageOut'];
export type Write = components['schemas']['WriteOut'];
/** A page of rows (the JSON form of the data read). */
export type Page = components['schemas']['DataPageOut'];

const PAGE = 100;

const at = (name: string, dataset: string) => ({ params: { path: { name, dataset } } });

export const useDataset = (name: string, dataset: string) =>
  useQuery({
    queryKey: keys.dataset(name, dataset),
    queryFn: () => call(() => api.GET('/v1/projects/{name}/datasets/{dataset}', at(name, dataset))),
  });

/** What a dataset holds, from table metadata: rows, bytes, time ranges, rows per partition. */
export const useCoverage = (name: string, dataset: string, enabled = true) =>
  useQuery({
    queryKey: [...keys.dataset(name, dataset), 'coverage'],
    queryFn: () =>
      call(() => api.GET('/v1/projects/{name}/datasets/{dataset}/coverage', at(name, dataset))),
    enabled,
  });

export const useWrites = (name: string, dataset: string, enabled = true) =>
  useQuery({
    queryKey: [...keys.dataset(name, dataset), 'writes'],
    queryFn: () =>
      call(() =>
        api.GET('/v1/projects/{name}/datasets/{dataset}/writes', {
          params: { path: { name, dataset }, query: { limit: 200 } },
        })
      ),
    enabled,
  });

/**
 * A dataset's rows, a page at a time ("load more"), matching `filter` (the shared
 * expression language). The first page says how many match in all.
 */
export const useRowPages = (name: string, dataset: string, filter: Filter, enabled = true) =>
  useInfiniteQuery({
    queryKey: [...keys.dataset(name, dataset), 'pages', filter],
    queryFn: async ({ pageParam }) =>
      (await call(() =>
        api.GET('/v1/projects/{name}/datasets/{dataset}/data', {
          params: {
            path: { name, dataset },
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

export function useDeleteDataset(name: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (dataset: string) =>
      call(() => api.DELETE('/v1/projects/{name}/datasets/{dataset}', at(name, dataset))),
    onSuccess: (_, dataset) => {
      client.removeQueries({ queryKey: keys.dataset(name, dataset) });
      void client.invalidateQueries({ queryKey: keys.datasets(name) });
    },
  });
}

/** What a dataset is, in a few words: `timeseries · observed · streamflow_hourly_inst`. */
export function describe(d: Dataset): string {
  const ts = d.timeseries;
  if (ts) return [d.kind, ts.role, ts.variable].filter(Boolean).join(' · ');
  return d.kind;
}
