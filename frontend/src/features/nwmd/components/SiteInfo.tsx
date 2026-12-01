import { useMemo } from 'react';
import { Card, Spinner, Row, Col, Badge, ListGroup } from 'react-bootstrap';

import type { LocationMetadataResponse } from '@/shared/api/locations';
import type { MapLocation } from '@/shared/types/locations';
import { isPointCollection } from '@/shared/utils/geojson';

import { useSecondaryKey, useSelection } from '../hooks/useSelection';
import { useLayerRow, usePrimaryLocations } from '../queries/nwmd';

const getUsTimezoneRegion = (timezone: string) => {
  if (!timezone) return null;

  if (timezone.includes('New_York')) return 'Eastern';
  if (timezone.includes('Chicago')) return 'Central';
  if (timezone.includes('Denver') || timezone.includes('Phoenix')) {
    return 'Mountain';
  }
  if (timezone.includes('Los_Angeles')) return 'Pacific';

  return null;
};

const getUsgsSiteUrl = (siteCode: string) => {
  if (!siteCode) return undefined;

  return `https://waterdata.usgs.gov/monitoring-location/${siteCode}`;
};

type SiteInfoProps = {
  selectedLocation: MapLocation | null;
};

/**
 * The selected gage's row in the primary dataset's location layer (e.g. `usgs_gages`),
 * as the one feature the panels read.
 */
const useGageMetadata = (seriesKey: string | undefined) => {
  const { source } = useSelection();
  const primary = source?.spec.inputs.primary;
  const located = usePrimaryLocations(
    primary && 'dataset' in primary ? primary.dataset : undefined
  );
  const gage = seriesKey ? located.data?.gages.get(seriesKey) : undefined;
  const row = useLayerRow(located.data?.project, located.data?.layer, gage?.locationKey);
  const data = useMemo(() => {
    if (!row.data) return undefined;
    const { geometry, ...properties } = row.data;
    return {
      type: 'FeatureCollection',
      features: [{ type: 'Feature', id: properties.location_key, geometry, properties }],
    } as unknown as LocationMetadataResponse;
  }, [row.data]);
  return { data, isLoading: located.isLoading || row.isLoading };
};

export const SiteInfo = ({ selectedLocation }: SiteInfoProps) => {
  const metadata = useGageMetadata(selectedLocation?.primary_location_id);

  return (
    <Card className="shadow-lg h-100 d-flex flex-column" style={{ borderRadius: '8px' }}>
      <Card.Body className="p-0 d-flex flex-column flex-grow-1 overflow-hidden">
        {!selectedLocation ? (
          <div className="d-flex align-items-center justify-content-center flex-grow-1 text-muted">
            <div className="text-center">
              <div style={{ fontSize: '3rem' }}>📍</div>
              <h5>Select a Location</h5>
              <p>Click on a location on the map to view its metadata.</p>
            </div>
          </div>
        ) : metadata.isLoading ? (
          <div className="d-flex justify-content-center align-items-center flex-grow-1">
            <div className="text-center">
              <Spinner animation="border" variant="primary" />
              <div className="mt-2 small text-muted">Loading location metadata...</div>
            </div>
          </div>
        ) : metadata.data ? (
          <div
            className="flex-grow-1 d-flex flex-column"
            style={{ overflow: 'auto', minHeight: 0 }}
          >
            <SiteHeader locationMetadata={metadata.data} selectedLocation={selectedLocation} />
            <SiteDetailsSection locationMetadata={metadata.data} />
          </div>
        ) : (
          <div className="d-flex align-items-center justify-content-center flex-grow-1">
            <div className="text-center text-muted">
              <div style={{ fontSize: '2rem' }}>📊</div>
              <h6>No Data Available</h6>
              <p className="small">No metadata could be retrieved for this location.</p>
            </div>
          </div>
        )}
      </Card.Body>
    </Card>
  );
};

type SiteHeaderProps = {
  locationMetadata: LocationMetadataResponse;
  selectedLocation: MapLocation | null;
};

const SiteHeader = ({ locationMetadata, selectedLocation }: SiteHeaderProps) => {
  const data = locationMetadata?.features?.[0];
  if (!data) return null;

  const primaryIdRaw =
    selectedLocation?.primary_location_id || data.id || data.properties?.id || '';
  const primaryIdValue = String(primaryIdRaw).replace(/^usgs-/i, '');
  const secondaryIdValue = useSecondaryKey(selectedLocation?.primary_location_id).key;
  const usgsUrl = getUsgsSiteUrl(
    typeof data.id === 'string' ? data.id?.toUpperCase() : primaryIdRaw
  );
  const timezoneRegion = getUsTimezoneRegion(
    data.properties?.timezone || data.properties?.iana_timezone
  );

  return (
    <div className="border-bottom p-2" style={{ backgroundColor: '#f8f9fa' }}>
      <div className="d-flex justify-content-between align-items-start gap-2">
        <div>
          <h6 className="mb-1 fw-bold text-truncate">{data.properties?.name}</h6>
          <div className="d-flex align-items-center gap-1">
            <Badge
              as="a"
              href={usgsUrl}
              target="_blank"
              rel="noopener noreferrer"
              bg="info"
              className="fs-8 text-decoration-none"
              style={{ cursor: 'pointer' }}
              aria-label={`Open USGS site details for ${data.properties?.name}`}
              title="Open USGS site details in a new tab"
            >
              USGS-{primaryIdValue}
            </Badge>
            {secondaryIdValue ? (
              <Badge bg="secondary" className="fs-8">
                {secondaryIdValue}
              </Badge>
            ) : null}
          </div>
        </div>
      </div>
      <small className="text-muted d-block" style={{ fontSize: '0.75rem', marginTop: '0.25rem' }}>
        {data.properties?.state_name || ''}
        {data.properties?.county_name ? ` • ${data.properties.county_name}` : ''}
        {timezoneRegion ? ` • ${timezoneRegion} Time` : ''}
      </small>
    </div>
  );
};

type SiteDetailsSectionProps = {
  locationMetadata: LocationMetadataResponse;
};

const SiteDetailsSection = ({ locationMetadata }: SiteDetailsSectionProps) => {
  if (!isPointCollection(locationMetadata)) return null;

  const data = locationMetadata?.features?.[0];
  if (!data) return null;

  const p = data.properties;
  const coords = data.geometry?.coordinates;

  return (
    <div className="p-2 d-flex flex-column overflow-auto">
      <Row className="g-3">
        <Col xs={12} md={6}>
          <div className="h-100 px-1">
            <h6
              className="fw-bold text-uppercase text-muted mb-1"
              style={{ fontSize: '0.68rem', letterSpacing: '0.04em' }}
            >
              Location
            </h6>
            <ListGroup variant="flush" className="small">
              <ListGroup.Item className="px-0 py-1 border-0" style={{ fontSize: '0.85rem' }}>
                <div className="d-flex justify-content-between">
                  <span>Lat</span>
                  <span className="fw-bold">{coords?.[1]?.toFixed(4)}</span>
                </div>
              </ListGroup.Item>
              <ListGroup.Item className="px-0 py-1 border-0" style={{ fontSize: '0.85rem' }}>
                <div className="d-flex justify-content-between">
                  <span>Lon</span>
                  <span className="fw-bold">{coords?.[0]?.toFixed(4)}</span>
                </div>
              </ListGroup.Item>
              <ListGroup.Item className="px-0 py-1 border-0" style={{ fontSize: '0.85rem' }}>
                <div className="d-flex justify-content-between">
                  <span>Elev (m)</span>
                  <span className="fw-bold">{p?.elev_mean_m || '—'}</span>
                </div>
              </ListGroup.Item>
            </ListGroup>
          </div>
        </Col>

        <Col xs={12} md={6}>
          <div className="h-100 px-1">
            <h6
              className="fw-bold text-uppercase text-muted mb-1"
              style={{ fontSize: '0.68rem', letterSpacing: '0.04em' }}
            >
              Hydrology
            </h6>
            <ListGroup variant="flush" className="small">
              <ListGroup.Item className="px-0 py-1 border-0" style={{ fontSize: '0.85rem' }}>
                <div className="d-flex justify-content-between">
                  <span>Drain (km²)</span>
                  <span className="fw-bold">{p?.drainage_area_km2 || '—'}</span>
                </div>
              </ListGroup.Item>
              <ListGroup.Item className="px-0 py-1 border-0" style={{ fontSize: '0.85rem' }}>
                <div className="d-flex justify-content-between">
                  <span>Q50 (cms)</span>
                  <span className="fw-bold">
                    {p?.q50_cms ? parseFloat(p.q50_cms).toFixed(2) : '—'}
                  </span>
                </div>
              </ListGroup.Item>
              <ListGroup.Item className="px-0 py-1 border-0" style={{ fontSize: '0.85rem' }}>
                <div className="d-flex justify-content-between">
                  <span>HUC-12</span>
                  <span className="fw-bold">{p?.huc12?.slice(6) || '—'}</span>
                </div>
              </ListGroup.Item>
            </ListGroup>
          </div>
        </Col>

        <Col xs={12} md={6}>
          <div className="h-100 px-1">
            <h6
              className="fw-bold text-uppercase text-muted mb-1"
              style={{ fontSize: '0.68rem', letterSpacing: '0.04em' }}
            >
              Monitoring
            </h6>
            <ListGroup variant="flush" className="small">
              <ListGroup.Item className="px-0 py-1 border-0" style={{ fontSize: '0.85rem' }}>
                <div className="d-flex justify-content-between">
                  <span>First Year</span>
                  <span className="fw-bold">{p?.first_year || '—'}</span>
                </div>
              </ListGroup.Item>
              <ListGroup.Item className="px-0 py-1 border-0" style={{ fontSize: '0.85rem' }}>
                <div className="d-flex justify-content-between">
                  <span>Last Year</span>
                  <span className="fw-bold">{p?.last_year || '—'}</span>
                </div>
              </ListGroup.Item>
              <ListGroup.Item className="px-0 py-1 border-0" style={{ fontSize: '0.85rem' }}>
                <div className="d-flex justify-content-between">
                  <span>Series Count</span>
                  <span className="fw-bold">{p?.num_timeseries || '—'}</span>
                </div>
              </ListGroup.Item>
            </ListGroup>
          </div>
        </Col>

        <Col xs={12} md={6}>
          <div className="h-100 px-1">
            <h6
              className="fw-bold text-uppercase text-muted mb-1"
              style={{ fontSize: '0.68rem', letterSpacing: '0.04em' }}
            >
              Climate
            </h6>
            <ListGroup variant="flush" className="small">
              <ListGroup.Item className="px-0 py-1 border-0" style={{ fontSize: '0.85rem' }}>
                <div className="d-flex justify-content-between">
                  <span>Temp (C)</span>
                  <span className="fw-bold">{p?.temp_mean_c || '—'}</span>
                </div>
              </ListGroup.Item>
              <ListGroup.Item className="px-0 py-1 border-0" style={{ fontSize: '0.85rem' }}>
                <div className="d-flex justify-content-between">
                  <span>Precip (mm)</span>
                  <span className="fw-bold">{p?.pcpn_mean_mm || '—'}</span>
                </div>
              </ListGroup.Item>
              <ListGroup.Item className="px-0 py-1 border-0" style={{ fontSize: '0.85rem' }}>
                <div className="d-flex justify-content-between">
                  <span>L2 Ecoregion</span>
                  <span className="fw-bold">{p?.epa_ecoregion_l2 || '—'}</span>
                </div>
              </ListGroup.Item>
            </ListGroup>
          </div>
        </Col>
      </Row>
    </div>
  );
};
