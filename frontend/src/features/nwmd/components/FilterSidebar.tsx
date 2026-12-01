import { Form } from 'react-bootstrap';

import { getMetricLabel } from '@/shared/utils/mapMetrics';

import { useFilters } from '../hooks/useFilters';
import { useSelection } from '../hooks/useSelection';
import { splitDataset, type Source } from '../queries/nwmd';
import type { AltHypothesisOperator, NwmdMapFilters } from '../types/maps';
import { quartersFor } from '../utils/filters';
import { isNwmdMetric } from '../utils/utils';
import LeadTimeRangeFilter from './LeadTimeRangeFilter';

const ALL = '__ALL__';
const ALT_HYPOTHESIS_OPTIONS = [
  { value: '=0', label: 'Metric = 0' },
  { value: '!=0', label: 'Metric != 0' },
  { value: '>1', label: 'Metric > 1' },
  { value: '<1', label: 'Metric < 1' },
  { value: '>0', label: 'Metric > 0' },
  { value: '<0', label: 'Metric < 0' },
];

/** `above_q85` -> `Above 85th percentile`; `all` -> `All flows`. */
const flowLabel = (flow: string) => {
  if (flow === 'all') return 'All flows';
  const m = /^above_q(\d+)$/.exec(flow);
  return m ? `Above ${m[1]}th percentile` : flow;
};

/** Sources grouped by evaluation, in order. */
const byEvaluation = (sources: Source[]) => {
  const groups = new Map<string, Source[]>();
  for (const s of sources) {
    if (!groups.has(s.slug)) groups.set(s.slug, []);
    groups.get(s.slug)!.push(s);
  }
  return [...groups.entries()];
};

export const FilterSidebar = () => {
  const { mapFilters, updateMapFilters } = useFilters();
  const { sources, options } = useSelection();
  const update = (filters: Partial<NwmdMapFilters>) => updateMapFilters(filters);
  const nullable = (value: string) => (value === ALL ? null : value);
  const quarters = options ? quartersFor(options.quarters, mapFilters.waterYear) : [];
  const metrics = options?.metrics ?? [];
  const hasInterval = !!(mapFilters.metricName && options?.intervals[mapFilters.metricName]);

  return (
    <div className="p-3">
      <Form.Group className="mb-3">
        <Form.Label className="small fw-bold">Model Configuration</Form.Label>
        <Form.Select
          size="sm"
          value={mapFilters.configuration ?? ''}
          onChange={(e) => update({ configuration: e.target.value })}
        >
          {byEvaluation(sources.data ?? []).map(([slug, group]) => (
            <optgroup key={slug} label={slug}>
              {group.map((s) => (
                <option key={s.key} value={s.key}>
                  {splitDataset(s.dataset)[1]}
                </option>
              ))}
            </optgroup>
          ))}
        </Form.Select>
      </Form.Group>

      <Form.Group className="mb-3">
        <Form.Label className="small fw-bold">Water Year</Form.Label>
        <Form.Select
          size="sm"
          value={mapFilters.waterYear === null ? ALL : (mapFilters.waterYear ?? '')}
          onChange={(e) => update({ waterYear: nullable(e.target.value) })}
        >
          <option value={ALL}>&lt;all&gt;</option>
          {(options?.waterYears ?? []).map((waterYear) => (
            <option key={waterYear} value={waterYear}>
              {waterYear}
            </option>
          ))}
        </Form.Select>
      </Form.Group>

      <Form.Group className="mb-3">
        <Form.Label className="small fw-bold">Quarter</Form.Label>
        <Form.Select
          size="sm"
          value={mapFilters.quarter === null ? ALL : (mapFilters.quarter ?? '')}
          onChange={(e) => update({ quarter: nullable(e.target.value) })}
        >
          {quarters.map((quarter) => (
            <option key={quarter ?? ALL} value={quarter ?? ALL}>
              {quarter ?? '<all>'}
            </option>
          ))}
        </Form.Select>
      </Form.Group>

      <Form.Group className="mb-3">
        <Form.Label className="small fw-bold">Flow</Form.Label>
        <Form.Select
          size="sm"
          value={mapFilters.flow ?? ''}
          onChange={(e) => update({ flow: e.target.value })}
        >
          {(options?.flows ?? []).map((flow) => (
            <option key={flow} value={flow}>
              {flowLabel(flow)}
            </option>
          ))}
        </Form.Select>
      </Form.Group>

      <Form.Group className="mb-3">
        <Form.Label className="small fw-bold">Metric</Form.Label>
        <Form.Select
          size="sm"
          value={mapFilters.metricName ?? ''}
          onChange={(e) => {
            const metric = e.target.value;
            // The alternative hypothesis is the metric's: start over.
            update({ metricName: isNwmdMetric(metric) ? metric : null, altHypothesis95: null });
          }}
        >
          {metrics.map((metricName) => (
            <option key={metricName} value={metricName}>
              {getMetricLabel(metricName)}
            </option>
          ))}
        </Form.Select>
      </Form.Group>

      <Form.Group className="mb-3">
        <Form.Label className="small fw-bold">Streamflow aggregation method</Form.Label>
        <Form.Select
          size="sm"
          value={mapFilters.stat ?? ''}
          onChange={(e) => update({ stat: e.target.value })}
        >
          {(options?.stats ?? []).map((stat) => (
            <option key={stat} value={stat}>
              {stat}
            </option>
          ))}
        </Form.Select>
      </Form.Group>

      <Form.Group className="mb-3">
        <LeadTimeRangeFilter
          leadTimeBins={options?.leadTimeBins ?? []}
          selectedLeadTimeBin={mapFilters.leadTimeBin}
          onCommit={(leadTimeBin) => update({ leadTimeBin })}
        />
      </Form.Group>

      <Form.Group className="mb-3">
        <Form.Label className="small fw-bold">Alt. Hypothesis (95% confidence)</Form.Label>
        <Form.Select
          size="sm"
          disabled={!hasInterval}
          value={mapFilters.altHypothesis95 ?? ''}
          onChange={(e) =>
            update({ altHypothesis95: (e.target.value || null) as AltHypothesisOperator | null })
          }
        >
          <option value="">None</option>
          {ALT_HYPOTHESIS_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Form.Select>
      </Form.Group>
    </div>
  );
};
