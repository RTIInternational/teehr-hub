import EvaluationMapSettings from '@/shared/components/EvaluationMapSettings';
import LocationCard from '@/shared/components/LocationCard';
import ResultsMap from '@/shared/components/ResultsMap';

import RetrospectiveMetrics from './components/RetrospectiveMetrics';
import RetrospectiveTimeseries from './components/RetrospectiveTimeseries';
import { ActionTypes, useDashboard } from './DashboardContext';
import { useFilters } from './hooks/useFilters';
import { useLocationSelection } from './hooks/useLocationSelection';
import { useMapLocations } from './hooks/useMapLocations';
import { useResolvedFilters } from './hooks/useSelection';

export const Dashboard = () => {
  const { sources, metrics } = useResolvedFilters();
  const { mapFilters, updateMapFilters } = useFilters();
  const { state, dispatch } = useDashboard();
  const { selectLocation, selectedLocation } = useLocationSelection();
  const locations = useMapLocations();

  return (
    <div className="d-flex flex-column" style={{ height: 'calc(100dvh - 56px)', minHeight: 0 }}>
      {/* Height adjusted for navbar (Bootstrap navbar is typically 56px) */}

      <div className="container-fluid flex-grow-1 p-0" style={{ minHeight: 0, overflow: 'hidden' }}>
        <div
          className="dashboard-grid h-100"
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gridTemplateRows: 'auto minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1.1fr)',
            gap: '12px',
            padding: '12px',
            height: '100%',
            minHeight: 0,
            overflow: 'hidden',
          }}
        >
          {state.error && (
            <div
              className="alert alert-danger alert-dismissible"
              role="alert"
              style={{ gridColumn: '1 / -1', gridRow: '1 / 2', zIndex: 1000, margin: 0 }}
            >
              <i className="bi bi-exclamation-triangle-fill me-2"></i>
              <strong>Error:</strong> {state.error}
              <button
                type="button"
                className="btn-close"
                onClick={() => dispatch({ type: ActionTypes.CLEAR_ERROR })}
                aria-label="Close"
              ></button>
            </div>
          )}

          <div
            className="map-panel"
            style={{
              gridColumn: '1 / 2',
              gridRow: state.error ? '2 / 4' : '1 / 4',
              border: '1px solid #e0e0e0',
              borderRadius: '8px',
              overflow: 'hidden',
              position: 'relative',
              minHeight: 0,
            }}
          >
            <ResultsMap
              state={state}
              locations={locations}
              dispatch={dispatch}
              ActionTypes={ActionTypes}
              selectLocation={selectLocation}
              mapFilterControls={
                <EvaluationMapSettings
                  sources={sources.data ?? []}
                  metrics={metrics}
                  mapFilters={mapFilters}
                  updateMapFilters={updateMapFilters}
                />
              }
            />
          </div>

          <div
            style={{
              gridColumn: '2 / 3',
              gridRow: state.error ? '2 / 3' : '1 / 2',
              minHeight: 0,
            }}
          >
            <LocationCard
              selectedLocation={selectedLocation}
              onClose={() => selectLocation(null)}
            />
          </div>

          <div
            className="timeseries-panel"
            style={{
              gridColumn: '2 / 3',
              gridRow: state.error ? '3 / 4' : '2 / 4',
              border: '1px solid #e0e0e0',
              borderRadius: '8px',
              overflow: 'hidden',
              minHeight: 0,
            }}
          >
            {selectedLocation ? (
              <RetrospectiveTimeseries selectedLocation={selectedLocation} />
            ) : (
              <div className="d-flex align-items-center justify-content-center h-100 text-muted">
                <div className="text-center">
                  <div style={{ fontSize: '3rem' }}>📈</div>
                  <h5>Select a Location</h5>
                  <p>Click on a location on the map to view its time series data.</p>
                </div>
              </div>
            )}
          </div>

          <div
            className="metrics-panel"
            style={{
              gridColumn: '1 / -1',
              gridRow: state.error ? '5 / 6' : '4 / 5',
              border: '1px solid #e0e0e0',
              borderRadius: '8px',
              minHeight: 0,
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
            }}
          >
            {selectedLocation ? (
              <RetrospectiveMetrics selectedLocation={selectedLocation} />
            ) : (
              <div className="d-flex align-items-center justify-content-center h-100 text-muted">
                <div className="text-center">
                  <div style={{ fontSize: '2rem' }}>📊</div>
                  <h6>Metrics</h6>
                  <p className="small">Select a location to view metrics.</p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
