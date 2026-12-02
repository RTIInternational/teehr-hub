import { useState } from 'react';
import { Dropdown, Form } from 'react-bootstrap';

import { byEvaluation, splitDataset } from '@/shared/evaluations';
import { getMetricLabel, isMapMetric } from '@/shared/utils/mapMetrics';

import { useFilters } from '../hooks/useFilters';
import { useSelection } from '../hooks/useSelection';

/** The map's forecast (grouped by evaluation) and the metric it's colored by. */
const MapSettings = () => {
  const [show, setShow] = useState(false);
  const { mapFilters, updateMapFilters } = useFilters();
  const { sources, metrics } = useSelection();

  return (
    <div className="position-absolute top-0 end-0 m-3" style={{ zIndex: 1000 }}>
      <Dropdown show={show} onToggle={setShow}>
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
                disabled={!sources.data?.length}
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
                    {getMetricLabel(m)}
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

export default MapSettings;
