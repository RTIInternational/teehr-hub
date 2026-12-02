/**
 * A dashboard's configurations: the secondary datasets of a family of evaluations
 * (`<prefix>*` in a project, e.g. `platform`'s `nwmd_*` or `fcst_*`), each from its
 * evaluation's latest succeeded run, with the spec that run ran.
 */

import { useQuery } from '@tanstack/react-query';

import {
  api,
  call,
  keys,
  latestRun,
  resultColumns,
  runResultsDistinct,
  type EvaluationSpec,
} from '@/shared/v1';

/** One secondary dataset of an evaluation's latest run: what a dashboard shows. */
export type Source = {
  key: string;
  project: string;
  slug: string;
  runId: string;
  spec: EvaluationSpec;
  /**
   * The metric columns its results have (from the spec's plan): a metric's column isn't
   * always its name in the spec (`average` is `average_primary`, `kge` is
   * `kling_gupta_efficiency`). Bootstrap interval columns aren't included.
   */
  metrics: string[];
  /** Each bootstrapped metric's interval columns (low to high quantile). */
  intervals: Record<string, string[]>;
  /** The secondary dataset, `project.name` (the `secondary_dataset` values). */
  dataset: string;
  /** The spec's filter on it, if any (e.g. `member = '1'`). */
  filter?: string;
};

export const sourceKey = (slug: string, dataset: string) => `${slug}|${dataset}`;

/** `project.name` -> [project, name]. */
export const splitDataset = (qualified: string): [string, string] => {
  const dot = qualified.indexOf('.');
  return [qualified.slice(0, dot), qualified.slice(dot + 1)];
};

/** The spec's primary dataset (`project.name`), when it names one. */
export const primaryDataset = (spec: EvaluationSpec | undefined): string | undefined => {
  const primary = spec?.inputs.primary;
  return primary && 'dataset' in primary ? primary.dataset : undefined;
};

const asList = <T>(value: T | T[]): T[] => (Array.isArray(value) ? value : [value]);

/** The metric (and interval) columns the spec's results have: its last stage's, from its plan. */
async function planColumns(project: string, saved: unknown, spec: EvaluationSpec) {
  const plan = await call(() =>
    api.POST('/v1/projects/{name}/runs/plan', {
      params: { path: { name: project } },
      body: saved as never,
    })
  );
  const stage = plan.stages[plan.stages.length - 1];
  return resultColumns(spec.aggregate[spec.aggregate.length - 1], stage.columns);
}

async function loadSources(project: string, prefix: string): Promise<Source[]> {
  const evaluations = await call(() =>
    api.GET('/v1/projects/{name}/evaluations', { params: { path: { name: project } } })
  );
  const perEvaluation = await Promise.all(
    evaluations
      .filter((e) => e.slug.startsWith(prefix))
      .map(async ({ slug }): Promise<Source[]> => {
        const run = await latestRun(project, slug);
        if (!run) return [];
        const path = { name: project, slug };
        const [saved, found] = await Promise.all([
          // The spec the run ran (the current one when the run doesn't say).
          run.version == null
            ? call(() =>
                api.GET('/v1/projects/{name}/evaluations/{slug}', { params: { path } })
              ).then((e) => e.spec)
            : call(() =>
                api.GET('/v1/projects/{name}/evaluations/{slug}/versions/{version}', {
                  params: { path: { ...path, version: run.version! } },
                })
              ),
          runResultsDistinct(project, run.id, ['secondary_dataset']),
        ]);
        // The spec as the API returns it: its output schema (lists, not pairs).
        const spec = saved as unknown as EvaluationSpec;
        const { metrics, intervals } = await planColumns(project, saved, spec);
        const present = new Set(found.values.map((v) => String(v[0])));
        return asList(spec.inputs.secondary)
          .filter((input) => 'dataset' in input && present.has(input.dataset))
          .map((input) => {
            const dataset = (input as { dataset: string }).dataset;
            return {
              key: sourceKey(slug, dataset),
              project,
              slug,
              runId: run.id,
              spec,
              metrics,
              intervals,
              dataset,
              filter: (input as { filter?: string | null }).filter ?? undefined,
            };
          });
      })
  );
  return perEvaluation.flat().sort((a, b) => a.key.localeCompare(b.key));
}

/** Every `<prefix>*` evaluation's secondary datasets, from each one's latest run. */
export const useEvaluationSources = (project: string, prefix: string) =>
  useQuery({
    queryKey: [...keys.evaluations(project), 'sources', prefix],
    queryFn: () => loadSources(project, prefix),
  });

/** Sources grouped by evaluation, in order (e.g. a dropdown's optgroups). */
export function byEvaluation(sources: Source[]): [string, Source[]][] {
  const groups = new Map<string, Source[]>();
  for (const s of sources) {
    if (!groups.has(s.slug)) groups.set(s.slug, []);
    groups.get(s.slug)!.push(s);
  }
  return [...groups.entries()];
}
