/**
 * The control plane's v1 API: a typed client, filters, reads, spec reading and query
 * keys. Shared by the dashboards and the project / evaluation pages; the legacy API
 * client (`@/shared/api`) stays until every dashboard has moved.
 */

export { api, call, CONTROL_PLANE_URL } from './client';
export { ApiError, type ErrorEntry } from './errors';
export * as f from './filters';
export type { Filter, Literal } from './filters';
export { keys } from './queryKeys';
export {
  datasetDistinct,
  datasetRows,
  latestRun,
  runResults,
  runResultsArrow,
  runResultsDistinct,
  runResultsGeoJSON,
  valuesOf,
  type Distinct,
  type ReadOptions,
  type Row,
  type Run,
} from './reads';
export {
  ALL,
  GROUPING,
  STAT,
  compareLeadTimeLabels,
  leadTimeLabelStart,
  groupingNames,
  hoursLabel,
  leadTimeLabels,
  quantileSuffix,
  resultColumns,
  secondaryLabels,
  stageDimensions,
  type Dimension,
  type EvaluationSpec,
  type ResultColumns,
  type Stage,
} from './spec';
export type { components, paths } from './schema';
