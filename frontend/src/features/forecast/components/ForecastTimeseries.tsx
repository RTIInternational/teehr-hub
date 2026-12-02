import { useMemo, useState } from 'react';
import { Button, ButtonGroup, Card, Col, Form, Row, Spinner } from 'react-bootstrap';

import MultiSelectDropdown from '@/shared/components/MultiSelectDropdown';
import PlotlyChart from '@/shared/components/PlotlyChart';
import {
  primaryDataset,
  splitDataset,
  useCrosswalks,
  useManyForecasts,
  useObservations,
  type ForecastRead,
} from '@/shared/evaluations';
import type { MapLocation } from '@/shared/types/locations';

import { useFilters } from '../hooks/useFilters';
import { useSelection } from '../hooks/useSelection';

/** A datetime-local value, read as UTC. */
const utc = (value: string) => new Date(`${value}Z`);

type Props = { selectedLocation: MapLocation };

/**
 * The selected gage's observations over a window and the forecasts of the chosen
 * configurations issued in another, each paired through its own crosswalk. The windows
 * and configurations apply on Load.
 */
const ForecastTimeseries = ({ selectedLocation }: Props) => {
  const { timeseriesFilters, updateTimeseriesFilters } = useFilters();
  const { sources, source } = useSelection();
  const [view, setView] = useState<'filters' | 'plot'>('plot');
  const [draft, setDraft] = useState(timeseriesFilters);
  const location = selectedLocation.primary_location_id;

  const all = useMemo(() => sources.data ?? [], [sources.data]);
  const crosswalks = useCrosswalks(
    all.map((s) => s.spec.pair?.relation).filter((r): r is string => !!r)
  );
  // The configurations with a series for this gage, by name.
  const pairable = all.filter((s) =>
    crosswalks.data.get(s.spec.pair?.relation ?? '')?.has(location)
  );
  const nameOf = (key: string) => splitDataset(all.find((s) => s.key === key)?.dataset ?? key)[1];
  const keyOf = (name: string) => pairable.find((s) => splitDataset(s.dataset)[1] === name)?.key;

  const applied = timeseriesFilters;
  const chosen = applied.sources.length ? applied.sources : source ? [source.key] : [];
  const reads: ForecastRead[] = chosen.flatMap((key) => {
    const s = pairable.find((p) => p.key === key);
    const secondaryKey = s && crosswalks.data.get(s.spec.pair?.relation ?? '')?.get(location);
    return s && secondaryKey
      ? [
          {
            source: s,
            location,
            secondaryKey,
            window: { start: utc(applied.referenceStart), end: utc(applied.referenceEnd) },
          },
        ]
      : [];
  });
  const observed = useObservations(primaryDataset(source?.spec ?? all[0]?.spec), location, {
    start: utc(applied.start),
    end: utc(applied.end),
  });
  const forecasts = useManyForecasts(reads);
  const loading = observed.isLoading || forecasts.isLoading || crosswalks.isLoading;
  const error = observed.error ?? forecasts.error ?? crosswalks.error;
  const primaryData = observed.data ?? [];
  const secondaryData = forecasts.data;

  const load = () => {
    updateTimeseriesFilters(draft);
    setView('plot');
  };
  const field = (name: keyof typeof draft, label: string) => (
    <Form.Group as={Col} xs={6}>
      <Form.Label className="small fw-bold mb-1">{label}</Form.Label>
      <Form.Control
        type="datetime-local"
        size="sm"
        value={draft[name] as string}
        onChange={(e) => setDraft({ ...draft, [name]: e.target.value })}
      />
    </Form.Group>
  );

  return (
    <Card className="shadow-lg h-100 d-flex flex-column" style={{ borderRadius: '8px' }}>
      <Card.Header className="py-2 d-flex align-items-center gap-2 flex-shrink-0">
        <Card.Title as="h6" className="mb-0">
          📈 Time Series
        </Card.Title>
        <ButtonGroup size="sm">
          {(['filters', 'plot'] as const).map((v) => (
            <Button
              key={v}
              variant={view === v ? 'primary' : 'outline-primary'}
              onClick={() => {
                if (v === 'filters') setDraft(timeseriesFilters);
                setView(v);
              }}
              style={{ fontSize: '11px' }}
            >
              {v === 'filters' ? '🔍 Filters' : '📈 Plot'}
            </Button>
          ))}
        </ButtonGroup>
      </Card.Header>
      <Card.Body className="p-0 d-flex flex-column flex-grow-1 overflow-hidden">
        {view === 'filters' ? (
          <div className="p-3 flex-grow-1 overflow-auto">
            <h6 className="small text-muted">Observations (UTC)</h6>
            <Row className="g-2 mb-3">
              {field('start', 'Start')}
              {field('end', 'End')}
            </Row>
            <h6 className="small text-muted">Forecasts</h6>
            <Form.Group className="mb-2">
              <Form.Label className="small fw-bold mb-1">Configurations</Form.Label>
              <MultiSelectDropdown
                options={pairable.map((s) => splitDataset(s.dataset)[1])}
                selected={(draft.sources.length ? draft.sources : chosen).map(nameOf)}
                onChange={(names) =>
                  setDraft({
                    ...draft,
                    sources: names.map(keyOf).filter((k): k is string => !!k),
                  })
                }
                allSelectedText="All configurations"
                noneSelectedText="Select configurations..."
              />
            </Form.Group>
            <Row className="g-2 mb-3">
              {field('referenceStart', 'Issued from (UTC)')}
              {field('referenceEnd', 'Issued to (UTC)')}
            </Row>
            <Button size="sm" onClick={load}>
              Load
            </Button>
          </div>
        ) : loading ? (
          <div className="d-flex justify-content-center align-items-center flex-grow-1">
            <div className="text-center">
              <Spinner animation="border" variant="primary" />
              <div className="mt-2 small text-muted">Loading timeseries data...</div>
            </div>
          </div>
        ) : primaryData.length || secondaryData.length ? (
          <div className="flex-grow-1 p-2" style={{ overflow: 'hidden', minHeight: 0 }}>
            <PlotlyChart
              selectedLocation={selectedLocation}
              primaryData={primaryData}
              secondaryData={secondaryData}
              height="100%"
              allowForecastSelect={true}
            />
          </div>
        ) : (
          <div className="d-flex align-items-center justify-content-center flex-grow-1">
            <div className="text-center text-muted px-3">
              <div style={{ fontSize: '2rem' }}>📊</div>
              <h6>No Data Available</h6>
              <p className="small">
                {error
                  ? `Couldn't load the timeseries: ${error.message}`
                  : 'Nothing in these windows: use Filters to change them.'}
              </p>
            </div>
          </div>
        )}
      </Card.Body>
    </Card>
  );
};

export default ForecastTimeseries;
