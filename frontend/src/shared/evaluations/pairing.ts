/**
 * Which of a source's series pairs with a gage: the one its crosswalk gives
 * (`pair.relation`), or the one whose series table shares the gage's value of an
 * attribute (`pair.on_attribute`, e.g. `location_key` for models keyed by gage).
 */

import { useQueries } from '@tanstack/react-query';

import { api, call, datasetRows, f, keys } from '@/shared/v1';

import { FOREVER, useCrosswalks } from './locations';
import { primaryDataset, splitDataset, type Source } from './sources';

const seriesTable = async (qualified: string) => {
  const [project, dataset] = splitDataset(qualified);
  const shown = await call(() =>
    api.GET('/v1/projects/{name}/datasets/{dataset}', {
      params: { path: { name: project, dataset } },
    })
  );
  if (!shown.timeseries?.series_table) throw new Error(`${qualified} has no series table`);
  return [project, shown.timeseries.series_table] as const;
};

/** The first series in a dataset's series table where `column` is `value`. */
const seriesWhere = async (qualified: string, column: string, value: string, wanted: string) => {
  const [project, table] = await seriesTable(qualified);
  const rows = await datasetRows(project, table, {
    columns: [wanted],
    filter: f.eq(column, value),
    maxRows: 1,
  });
  return rows[0] ? String(rows[0][wanted]) : null;
};

/**
 * Each source's series for the gage (source key -> series key; sources with none are
 * left out). Crosswalks are read whole once; attribute pairing reads the two series
 * rows it needs.
 */
export const useSecondaryKeys = (sources: Source[], primaryKey: string | undefined) => {
  const relations = sources.map((s) => s.spec.pair?.relation).filter((r): r is string => !!r);
  const crosswalks = useCrosswalks(relations);
  const byAttribute = sources.filter((s) => !s.spec.pair?.relation && s.spec.pair?.on_attribute);
  const attribute = useQueries({
    queries: byAttribute.map((s) => {
      const on = s.spec.pair!.on_attribute!;
      const primary = primaryDataset(s.spec);
      return {
        queryKey: [...keys.all, 'paired-series', s.dataset, on, primary, primaryKey],
        queryFn: async () => {
          const value = await seriesWhere(primary!, 'series_key', primaryKey!, on);
          return value === null ? null : seriesWhere(s.dataset, on, value, 'series_key');
        },
        enabled: !!primaryKey && !!primary,
        staleTime: FOREVER,
      };
    }),
  });

  const data = new Map<string, string>();
  if (primaryKey) {
    for (const s of sources) {
      const relation = s.spec.pair?.relation;
      const key = relation ? crosswalks.data.get(relation)?.get(primaryKey) : undefined;
      if (key) data.set(s.key, key);
    }
    byAttribute.forEach((s, i) => {
      const key = attribute[i].data;
      if (key) data.set(s.key, key);
    });
  }
  return {
    data,
    isLoading: crosswalks.isLoading || attribute.some((q) => q.isLoading),
    error: crosswalks.error ?? attribute.find((q) => q.error)?.error ?? null,
  };
};
