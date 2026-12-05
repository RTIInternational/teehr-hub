/**
 * Line and bar charts (VeriRace's ``components/Chart.tsx``): ordered x (lead-time bins,
 * times, numbers) draws lines with interval bands; categories draw grouped horizontal
 * bars (``model/figures.ts``).
 */

import { useCallback } from 'react';

import {
  barFigure,
  lineFigure,
  type BarOptions,
  type LineOptions,
  type Theme,
} from '../model/figures';
import { Plot } from './Plot';

export type { Series } from '../model/figures';

/** Lines over an ordered x (categories, or times in epoch ms), with interval bands. */
export function LineChart(props: LineOptions) {
  const build = useCallback((theme: Theme) => lineFigure(theme, props), [props]);
  return (
    <figure className="chart">
      <Plot build={build} label={`${props.yLabel} by ${props.xLabel}`} />
    </figure>
  );
}

/** Grouped horizontal bars: one row per category, one bar per series. */
export function BarChart(props: BarOptions) {
  const build = useCallback((theme: Theme) => barFigure(theme, props), [props]);
  return (
    <figure className="chart">
      <Plot build={build} label={`${props.yLabel} by category`} />
    </figure>
  );
}

/** Metrics a map or panel shows first, when the results have them (in this order). */
export const PREFERRED = [
  'rmse',
  'mape',
  'crps',
  'mean_absolute_error',
  'kge',
  'nse',
  'pinball_loss',
  'rmse_skill',
];
