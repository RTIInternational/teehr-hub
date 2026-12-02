import { useState } from 'react';
import { Button, ButtonGroup, Card } from 'react-bootstrap';

import MetricsTable from '@/shared/components/MetricsTable';
import type { MapLocation } from '@/shared/types/locations';

import { useSelection } from '../hooks/useSelection';
import { useLocationMetrics } from '../queries/retrospective';

type Props = { selectedLocation: MapLocation };

/** The selected gage's metrics for every simulation (legacy's sim_metrics_by_location). */
const RetrospectiveMetrics = ({ selectedLocation }: Props) => {
  const { sources } = useSelection();
  const [viewMode, setViewMode] = useState<'filters' | 'plot' | 'table'>('table');
  const metrics = useLocationMetrics(sources.data ?? [], selectedLocation.primary_location_id);
  const groupBy = ['configuration'];
  const rows = metrics.rows.map((r) =>
    Object.fromEntries([...groupBy, ...metrics.metrics].map((c) => [c, r[c]]))
  );

  return (
    <Card
      className="shadow-lg h-100"
      style={{ borderRadius: '8px', display: 'flex', flexDirection: 'column' }}
    >
      <Card.Header className="py-2 d-flex align-items-center gap-2">
        <Card.Title as="h6" className="mb-0">
          📊 Metrics
        </Card.Title>
        <ButtonGroup size="sm">
          {(['filters', 'table'] as const).map((mode) => (
            <Button
              key={mode}
              variant={viewMode === mode ? 'primary' : 'outline-primary'}
              onClick={() => setViewMode(mode)}
              style={{ fontSize: '11px' }}
            >
              {mode === 'filters' ? '🔍 Filters' : '📊 Table'}
            </Button>
          ))}
        </ButtonGroup>
      </Card.Header>
      <Card.Body className="p-0" style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
        <MetricsTable
          metrics={rows}
          loading={metrics.isLoading}
          error={metrics.error ? `Couldn't load the metrics: ${metrics.error.message}` : null}
          showTitle={false}
          tableProperties={{
            metrics: metrics.metrics,
            group_by: groupBy,
            description: 'Over the whole record',
            allProperties: [...groupBy, ...metrics.metrics],
          }}
          viewMode={viewMode}
          onViewModeChange={setViewMode}
        />
      </Card.Body>
    </Card>
  );
};

export default RetrospectiveMetrics;
