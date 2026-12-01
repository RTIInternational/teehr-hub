import { Form } from 'react-bootstrap';

import { getMetricLabel } from '@/shared/utils/mapMetrics';

import { useDashboard } from '../DashboardContext';
import { useCdfPlots } from '../hooks/useCdfPlots';
import { useSelection } from '../hooks/useSelection';
import { isNwmdMetric } from '../utils/utils';

export const CdfSidebar = () => {
  const { state } = useDashboard();
  const { plotIds, setCdfPlotMetric } = useCdfPlots();
  const { options } = useSelection();
  const metrics = options?.metrics ?? [];

  return (
    <div className="p-3">
      {plotIds.map((plotId: string) => (
        <Form.Group key={plotId} className="mb-3">
          <Form.Label className="small fw-bold">{plotId}</Form.Label>
          <Form.Select
            size="sm"
            value={state.cdfPlots?.[plotId]?.metricName}
            onChange={(e) => {
              const selectedMetric = e.target.value;
              if (isNwmdMetric(selectedMetric)) {
                setCdfPlotMetric(plotId, selectedMetric);
              }
            }}
          >
            {metrics.map((metricName) => (
              <option key={metricName} value={metricName}>
                {getMetricLabel(metricName)}
              </option>
            ))}
          </Form.Select>
        </Form.Group>
      ))}
    </div>
  );
};
