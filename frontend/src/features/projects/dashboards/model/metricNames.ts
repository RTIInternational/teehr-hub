/** Metric aliases: each short name and the canonical name results carry.
 *
 * Mirrors the registry (``verirace.metrics.registry.ALIASES``); a Python test keeps them equal.
 */
export const ALIASES: Record<string, string> = {
  accuracy: "proportion_correct",
  annual_peak_relative_bias: "annual_peak_flow_bias",
  brier_score: "mean_brier_score",
  crps: "mean_crps_ensemble",
  csi: "critical_success_index",
  ensemble_mean_rmse: "ensemble_mean_root_mean_square_error",
  far: "false_alarm_ratio",
  fdc_slope: "flow_duration_curve_slope",
  frequency_bias: "frequency_bias_index",
  interval_width: "mean_interval_width",
  kge: "kling_gupta_efficiency",
  kge_2012: "kling_gupta_efficiency_mod1",
  kge_2021: "kling_gupta_efficiency_mod2",
  kge_mod1: "kling_gupta_efficiency_mod1",
  kge_mod2: "kling_gupta_efficiency_mod2",
  mae: "mean_absolute_error",
  mape: "mean_absolute_percentage_error",
  mase: "mean_absolute_scaled_error",
  max_value: "maximum",
  me: "mean_error",
  mean_squared_error: "mean_square_error",
  mean_value: "average",
  min_value: "minimum",
  mse: "mean_square_error",
  multbias: "multiplicative_bias",
  nmae: "normalized_mean_absolute_error",
  nnse: "nash_sutcliffe_efficiency_normalized",
  nrmse: "normalized_root_mean_square_error",
  nse: "nash_sutcliffe_efficiency",
  pearson_r: "pearson_correlation",
  pinball_loss: "mean_pinball_loss",
  pod: "probability_of_detection",
  pofd: "probability_of_false_detection",
  relative_max: "relative_maximum",
  relative_mean: "multiplicative_bias",
  relative_min: "relative_minimum",
  relative_std: "relative_standard_deviation",
  relbias: "relative_bias",
  relmean: "multiplicative_bias",
  relstd: "relative_standard_deviation",
  rmse: "root_mean_square_error",
  rsr: "root_mean_standard_deviation_ratio",
  smape: "symmetric_mean_absolute_percentage_error",
  spearman_r: "spearman_correlation",
  sum_value: "sum",
  variability_ratio: "relative_standard_deviation",
  vr: "relative_standard_deviation",
  winkler_score: "mean_interval_score",
}; // prettier-ignore

const SUFFIX =
  /^_(?:log|sqrt|square|cube|exp|reciprocal|abs|skill|ratio|primary|secondary|q\d+(?:_\d+)?|dm_[a-z_]+)(?:_.*)?$/;
const BY_LENGTH = Object.keys(ALIASES).sort((a, b) => b.length - a.length);

/** A result column under its metric's canonical name: ``rmse_skill`` -> ``root_mean_square_error_skill``. */
export function canonicalColumn(column: string): string {
  if (column in ALIASES) return ALIASES[column];
  for (const alias of BY_LENGTH) {
    if (column.startsWith(alias) && SUFFIX.test(column.slice(alias.length))) {
      return ALIASES[alias] + column.slice(alias.length);
    }
  }
  return column;
}

/** Keys of a table written with metric aliases, under canonical names. */
export function canonicalKeys<T>(table: Record<string, T>): Record<string, T> {
  return Object.fromEntries(Object.entries(table).map(([k, v]) => [canonicalColumn(k), v]));
}
