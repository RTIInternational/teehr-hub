import { canonicalColumn, canonicalKeys } from './metricNames';
/**
 * Colour scales for metrics on a map, chosen by what the metric means, so a few
 * outlying places don't wash out the rest:
 *
 * - Bounded scores (NSE, KGE, skill, correlation) get a fixed range and a diverging
 *   ramp around their no-skill value; anything past the range takes the end colour.
 * - Signed errors (mean error, bias) and ratios (multiplicative bias, ``*_ratio``)
 *   diverge around 0 or 1, symmetric, clipped at the 98th percentile of the distance.
 * - Probabilities and fractions get a fixed 0 to 1 range.
 * - Everything else (RMSE, MAE, ...) is sequential, clipped to the 2nd to 98th percentile.
 *
 * "full" spans the values' minimum to maximum instead; "quantile" splits the places
 * into classes of equal count, each one colour.
 */

export type ScaleMode = 'auto' | 'full' | 'quantile';

export const SCALE_MODES: [ScaleMode, string][] = [
  ['auto', 'By metric'],
  ['full', 'Full range'],
  ['quantile', 'Quantiles'],
];

/** What a column's values mean, for colouring. */
export interface MetricScale {
  /** Diverging around ``center``, or sequential (low to high). */
  diverging: boolean;
  center?: number;
  /** A fixed range (past it: the end colours); otherwise from the values, clipped. */
  fixed?: [number, number];
  /** Higher is better (diverging scores: blue above the centre); false: lower is. */
  higherBetter?: boolean;
  /** How the range was chosen, for the legend. */
  note: string;
}

const KGE_NO_SKILL = 1 - Math.SQRT2; // KGE of the mean flow as a forecast (Knoben et al. 2019)

const score = (center: number, note: string): MetricScale => ({
  diverging: true,
  center,
  fixed: [-1, 1],
  higherBetter: true,
  note,
});
const signed = (center: number): MetricScale => ({
  diverging: true,
  center,
  note: `centred on ${center}; 98th percentile`,
});
const unit = (note = '0 to 1'): MetricScale => ({ diverging: false, fixed: [0, 1], note });
const MAGNITUDE: MetricScale = { diverging: false, note: '2nd to 98th percentile' };

/** Scales by metric, written with short names (aliases) and keyed by canonical name. */
const METRICS: Record<string, MetricScale> = canonicalKeys({
  nse: score(0, '−1 to 1; 0 is no skill'),
  kge: score(KGE_NO_SKILL, '−1 to 1; −0.41 is no skill'),
  kge_2012: score(KGE_NO_SKILL, '−1 to 1; −0.41 is no skill'),
  kge_2021: score(KGE_NO_SKILL, '−1 to 1; −0.41 is no skill'),
  nnse: {
    diverging: true,
    center: 0.5,
    fixed: [0, 1],
    higherBetter: true,
    note: '0 to 1; 0.5 is no skill',
  },
  pearson_r: score(0, '−1 to 1'),
  spearman_r: score(0, '−1 to 1'),
  r_squared: unit(),
  mean_error: signed(0),
  relative_bias: signed(0),
  max_value_delta: signed(0),
  max_value_time_delta: signed(0),
  annual_peak_relative_bias: signed(0),
  dm_statistic: signed(0),
  multiplicative_bias: signed(1),
  coefficient_of_variation_ratio: signed(1),
  frequency_bias: signed(1),
  spread_skill_ratio: signed(1),
  relative_median: signed(1),
  relative_min: signed(1),
  relative_max: signed(1),
  relative_std: signed(1),
  pod: unit(),
  pofd: unit(),
  far: unit(),
  csi: unit(),
  success_ratio: unit(),
  proportion_correct: unit(),
  interval_coverage: unit(),
  rank_outlier_fraction: unit(),
  dm_p_value: unit(),
});

const TRANSFORMS = ['log', 'sqrt', 'square', 'cube', 'exp', 'reciprocal', 'abs'];
const SUMMARIES = ['mean', 'median', 'min', 'max']; // keep the metric's meaning (std, sum don't)

/** What a result column's values mean: by its metric, through transforms, summaries and skill. */
export function metricScale(given: string): MetricScale {
  const column = canonicalColumn(given);
  if (METRICS[column]) return METRICS[column];
  for (const t of TRANSFORMS) {
    if (column.endsWith(`_${t}`)) return metricScale(column.slice(0, -t.length - 1));
  }
  for (const side of ['primary', 'secondary']) {
    if (column.endsWith(`_${side}`)) return metricScale(column.slice(0, -side.length - 1));
  }
  if (column.endsWith('_skill')) return score(0, "−1 to 1; 0 is the reference's skill");
  if (column.endsWith('_ratio'))
    return {
      ...signed(1),
      higherBetter: false,
      note: 'centred on 1 (the reference); 98th percentile',
    };
  const summary = SUMMARIES.find((s) => column.startsWith(`${s}_`));
  if (summary) return metricScale(column.slice(summary.length + 1));
  return MAGNITUDE;
}

/** How a chart's value axis spans the values: by the metric, a percentile range, or all. */
export type RangeMode = 'auto' | 'percentile' | 'full';

export const RANGE_MODES: [RangeMode, string][] = [
  ['auto', 'By metric'],
  ['percentile', '2nd to 98th percentile'],
  ['full', 'Full range'],
];

/** An axis range over sorted values, and how many values fall past each end. */
export interface AxisRange {
  lo: number;
  hi: number;
  below: number;
  above: number;
  note: string;
}

/**
 * The axis range for sorted finite ``values`` of ``column``. "auto" spans a bounded score's
 * values within its fixed range (KGE from −1, a fraction within 0 to 1), and clips anything
 * else to the 2nd to 98th percentile, as the map's colours do.
 */
export function axisRange(column: string, sorted: number[], mode: RangeMode): AxisRange {
  const min = sorted[0] ?? 0;
  const max = sorted[sorted.length - 1] ?? 1;
  const fixed = mode === 'auto' ? metricScale(column).fixed : undefined;
  let lo = min;
  let hi = max;
  let note = 'full range';
  const inside = fixed ? sorted.filter((v) => v >= fixed[0] && v <= fixed[1]) : [];
  if (fixed && inside.length) {
    [lo, hi] = [inside[0], inside[inside.length - 1]];
    note = `within ${fixed[0]} to ${fixed[1]}`;
  } else if (mode !== 'full' && sorted.length > 1) {
    [lo, hi] = [quantile(sorted, 0.02), quantile(sorted, 0.98)];
    note = '2nd to 98th percentile';
  }
  if (!(hi > lo)) [lo, hi, note] = [min, max, 'full range']; // all past one end, or one value
  const below = sorted.filter((v) => v < lo).length;
  const above = sorted.filter((v) => v > hi).length;
  return { lo, hi, below, above, note };
}

/** Sequential ramps (low to high): light to dark on light maps, the reverse on dark. */
export const SEQUENTIAL = {
  light: ['#dbe9fb', '#9cc3f1', '#5a9be6', '#2a78d6', '#1a4f93', '#0e2f5a'],
  dark: ['#12325a', '#1d4f8a', '#2a6cc0', '#3987e5', '#7fb2ef', '#c7dcf8'],
};
/** Diverging ramps (red, neutral grey, blue), each arm fading towards the surface's grey. */
export const DIVERGING = {
  light: ['#8c2124', '#c93c3a', '#ec8a83', '#f0efec', '#86b6ef', '#2a78d6', '#104281'],
  dark: ['#f5a29c', '#e05a56', '#9a2e2c', '#383835', '#1d4f8a', '#3987e5', '#9ec5f4'],
};

/** A map's colours: ``ramp[i]`` at ``stops[i]`` (a gradient), or classes between breaks. */
export interface ColorScale {
  ramp: string[];
  /** Gradient: one value per ramp colour. Classes: ``ramp.length - 1`` breaks. */
  stops: number[];
  classes: boolean;
  /** The range shown (values past it take the end colours). */
  lo: number;
  hi: number;
  /** Places past each end (shown in the end colours). */
  below: number;
  above: number;
  note: string;
}

/** The value at fraction ``p`` of sorted ``values`` (linear between neighbours). */
export function quantile(sorted: number[], p: number): number {
  if (sorted.length === 0) return NaN;
  const i = (sorted.length - 1) * p;
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
}

const spread = (lo: number, hi: number, n: number) =>
  Array.from({ length: n }, (_, i) => lo + ((hi - lo) * i) / (n - 1));

/** The colour scale for ``values`` of ``column`` (finite numbers) in a mode. */
export function colorScale(
  column: string,
  values: number[],
  mode: ScaleMode,
  dark: boolean
): ColorScale {
  const sorted = [...values].sort((a, b) => a - b);
  const theme = dark ? 'dark' : 'light';
  const seq = SEQUENTIAL[theme];
  const count = (lo: number, hi: number) => ({
    below: sorted.filter((v) => v < lo).length,
    above: sorted.filter((v) => v > hi).length,
  });
  const min = sorted[0] ?? 0;
  const max = sorted[sorted.length - 1] ?? 1;

  if (mode === 'quantile' && sorted.length > 1) {
    const breaks = [...new Set(seq.slice(1).map((_, i) => quantile(sorted, (i + 1) / seq.length)))];
    const ramp =
      breaks.length === seq.length - 1
        ? seq
        : spread(0, seq.length - 1, breaks.length + 1).map((i) => seq[Math.round(i)]);
    return {
      ramp,
      stops: breaks,
      classes: true,
      lo: min,
      hi: max,
      below: 0,
      above: 0,
      note: `${ramp.length} classes of equal count`,
    };
  }

  const meaning =
    mode === 'auto' ? metricScale(column) : { ...metricScale(column), fixed: undefined };
  if (meaning.diverging && meaning.center !== undefined) {
    const c = meaning.center;
    let [lo, hi] = meaning.fixed ?? [0, 0];
    if (!meaning.fixed) {
      const reach =
        mode === 'full'
          ? Math.max(c - min, max - c, 0)
          : quantile(
              sorted.map((v) => Math.abs(v - c)).sort((a, b) => a - b),
              0.98
            );
      [lo, hi] = [c - (reach || 1), c + (reach || 1)];
    }
    // Lower is better (ratios to a reference): good stays blue.
    const div = DIVERGING[theme];
    const ramp = meaning.higherBetter === false ? [...div].reverse() : div;
    const half = (ramp.length - 1) / 2;
    const stops = [...spread(lo, c, half + 1), ...spread(c, hi, half + 1).slice(1)];
    const note = mode === 'full' ? `centred on ${c}; full range` : meaning.note;
    return { ramp, stops, classes: false, lo, hi, ...count(lo, hi), note };
  }

  const [lo, hi] =
    meaning.fixed ??
    (mode === 'full' ? [min, max] : [quantile(sorted, 0.02), quantile(sorted, 0.98)]);
  const note = mode === 'full' ? 'full range' : meaning.note;
  return {
    ramp: seq,
    stops: spread(lo, hi, seq.length),
    classes: false,
    lo,
    hi,
    ...count(lo, hi),
    note,
  };
}
