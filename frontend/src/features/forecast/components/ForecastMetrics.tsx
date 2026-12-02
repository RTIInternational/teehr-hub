import { useState } from 'react';
import { Button, ButtonGroup, Card } from 'react-bootstrap';

import MetricsTable from '@/shared/components/MetricsTable';
import type { MapLocation } from '@/shared/types/locations';

import { useSelection } from '../hooks/useSelection';
import { useLocationMetrics } from '../queries/forecast';

type Props = { selectedLocation: MapLocation };

/**
 * The selected gage's metrics in every forecast configuration: over every lead time
 * (legacy's by location) or by lead time bin (legacy's by lead time bins, plottable).
 */
const ForecastMetrics = ({ selectedLocation }: Props) => {
  const { sources } = useSelection();
  const [byLeadTime, setByLeadTime] = useState(false);
  const [viewMode, setViewMode] = useState<'filters' | 'plot' | 'table'>('table');
  const metrics = useLocationMetrics(sources.data ?? [], selectedLocation.primary_location_id);
  const groupBy = byLeadTime ? ['configuration', 'lead_time_bin'] : ['configuration'];
  const rows = (byLeadTime ? metrics.byLeadTime : metrics.overall).map((r) =>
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
          <Button
            variant={!byLeadTime ? 'primary' : 'outline-primary'}
            onClick={() => {
              setByLeadTime(false);
              if (viewMode === 'plot') setViewMode('table');
            }}
            style={{ fontSize: '11px' }}
          >
            All lead times
          </Button>
          <Button
            variant={byLeadTime ? 'primary' : 'outline-primary'}
            onClick={() => setByLeadTime(true)}
            style={{ fontSize: '11px' }}
          >
            By lead time
          </Button>
        </ButtonGroup>
        <ButtonGroup size="sm">
          {(byLeadTime
            ? (['filters', 'table', 'plot'] as const)
            : (['filters', 'table'] as const)
          ).map((mode) => (
            <Button
              key={mode}
              variant={viewMode === mode ? 'primary' : 'outline-primary'}
              onClick={() => setViewMode(mode)}
              style={{ fontSize: '11px' }}
            >
              {{ filters: '🔍 Filters', table: '📊 Table', plot: '📈 Plot' }[mode]}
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
            description: byLeadTime ? 'By lead time bin' : 'Over every lead time',
            allProperties: [...groupBy, ...metrics.metrics],
          }}
          viewMode={viewMode}
          onViewModeChange={setViewMode}
        />
      </Card.Body>
    </Card>
  );
};

export default ForecastMetrics;
