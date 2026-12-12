import { useState } from 'react';
import { Dropdown, Form } from 'react-bootstrap';

import { byEvaluation, splitDataset, type Source } from '@/shared/evaluations';
import { usePreferredUnit } from '@/shared/preferences';
import type { MapMetric } from '@/shared/types/maps';
import { getMetricLabel, isMapMetric } from '@/shared/utils/mapMetrics';

type MapSelections = { configuration?: string | null; metricName?: MapMetric | null };

type Props = {
  sources: Source[];
  /** The metrics the selected source's results can be colored by. */
  metrics: MapMetric[];
  mapFilters: MapSelections;
  updateMapFilters: (filters: Partial<MapSelections>) => void;
};

/** The map's configuration (sources grouped by evaluation) and the metric it's colored by. */
const EvaluationMapSettings = ({ sources, metrics, mapFilters, updateMapFilters }: Props) => {
  const flowUnit = usePreferredUnit('volume_flow');
  const [show, setShow] = useState(false);

  return (
    <div>
      <Dropdown show={show} onToggle={setShow} align="end">
        <Dropdown.Toggle variant="light" className="shadow-sm">
          🗺️ Map Display Settings
        </Dropdown.Toggle>
        <Dropdown.Menu style={{ minWidth: '300px' }}>
          <div className="p-3">
            <Form.Group className="mb-3">
              <Form.Label className="small fw-bold">Configuration</Form.Label>
              <Form.Select
                size="sm"
                value={mapFilters.configuration ?? ''}
                onChange={(e) => updateMapFilters({ configuration: e.target.value || null })}
                disabled={!sources.length}
              >
                {byEvaluation(sources).map(([slug, group]) => (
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
            <Form.Group className="mb-0">
              <Form.Label className="small fw-bold">Color By Metric</Form.Label>
              <Form.Select
                size="sm"
                value={mapFilters.metricName ?? ''}
                onChange={(e) =>
                  updateMapFilters({
                    metricName: isMapMetric(e.target.value) ? e.target.value : null,
                  })
                }
                disabled={!metrics.length}
              >
                {metrics.map((m) => (
                  <option key={m} value={m}>
                    {getMetricLabel(m, flowUnit)}
                  </option>
                ))}
              </Form.Select>
            </Form.Group>
          </div>
        </Dropdown.Menu>
      </Dropdown>
    </div>
  );
};

export default EvaluationMapSettings;
