import type { Feature, FeatureCollection, Point } from 'geojson';
import maplibregl, {
  Map,
  Popup,
  type FilterSpecification,
  type MapLayerMouseEvent,
} from 'maplibre-gl';
import React, { useEffect, useRef, useCallback, useMemo, useState, type Dispatch } from 'react';

import 'maplibre-gl/dist/maplibre-gl.css';
import MapLegend from '@/shared/components/MapLegend';
import { usePreferredUnit } from '@/shared/preferences';
import type { MapLocation } from '@/shared/types/locations';
import type { InvalidFeature, MapMetric, MapMetricClamped } from '@/shared/types/maps';
import { getMetricColorExpression, getMetricLabel, isLngLatTuple } from '@/shared/utils/mapMetrics';

/** The map's view, in degrees. */
export type ViewportBounds = {
  west: number;
  south: number;
  east: number;
  north: number;
};

/** The gages to show: features whose properties hold the metrics, as a query gives them. */
export type MapLocations = {
  data?: FeatureCollection<Point>;
  isLoading: boolean;
  error?: Error | null;
};

type ResultsMapState = {
  /** `configuration` (a source key): the map zooms to the gages when it changes. */
  mapFilters: { configuration?: string | null; metricName?: MapMetric | null };
  mapLoaded: boolean;
};

type MapComponentProps<TActionTypes extends ActionTypesShape> = {
  state: ResultsMapState;
  locations: MapLocations;
  dispatch: Dispatch<MapComponentAction<TActionTypes>>;
  ActionTypes: TActionTypes;
  selectLocation: (location: MapLocation | null) => void;
  onViewportBoundsChange?: ((bounds: ViewportBounds) => void) | null;
  isLoading?: boolean;
  mapFilterControls?: React.ReactNode;
  showSearch?: boolean;
  overlayLocations?: FeatureCollection;
  overlayVisible?: boolean;
  hoveredOverlayId?: string;
};

type ActionTypesShape = {
  SET_MAP_LOADED: string;
  SET_ERROR: string;
};

type MapComponentAction<TActionTypes extends ActionTypesShape> =
  | {
      type: TActionTypes['SET_MAP_LOADED'];
      payload: boolean;
    }
  | {
      type: TActionTypes['SET_ERROR'];
      payload: string;
    };

/**
 * A map of an evaluation's results: a point per gage, colored by the selected metric,
 * with search, popups and selection. The caller reads the gages (`locations`).
 */
const ResultsMap = <TActionTypes extends ActionTypesShape>({
  state,
  locations,
  dispatch,
  ActionTypes,
  selectLocation,
  onViewportBoundsChange = null,
  isLoading = false,
  mapFilterControls,
  showSearch = true,
  overlayLocations,
  overlayVisible = true,
  hoveredOverlayId,
}: MapComponentProps<TActionTypes>) => {
  const mapContainer = useRef<HTMLDivElement>(null);
  const map = useRef<Map>(null);
  const popup = useRef<Popup>(null);
  const lastAutoFitConfiguration = useRef<string | null | undefined>(undefined);
  const visibleLocationBounds = useRef<[[number, number], [number, number]] | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  // A flow metric's stops and label follow the unit results were read in.
  const flowUnit = usePreferredUnit('volume_flow');

  const selectFeatureOnMap = useCallback(
    (feature: Feature<Point>, options: { flyTo?: boolean } = {}) => {
      if (!feature?.geometry?.coordinates || !feature?.properties) return;
      if (!isLngLatTuple(feature.geometry.coordinates)) return;

      const { flyTo = true } = options;
      const coordinates = feature.geometry.coordinates;
      const properties = feature.properties;

      selectLocation({
        primary_location_id: properties.location_id,
        secondary_location_id: properties.secondary_location_id,
        name: properties.name,
        coordinates,
      });

      if (map.current?.getLayer('locations-selected')) {
        map.current.setFilter('locations-selected', ['==', 'location_id', properties.location_id]);
      }

      if (flyTo && map.current) {
        map.current.flyTo({
          center: coordinates,
          zoom: Math.max(map.current.getZoom(), 10),
          duration: 700,
          essential: true,
        });
      }
    },
    [selectLocation]
  );

  const matchedLocations = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    const features = locations.data?.features || [];

    if (!term) return [];

    return features
      .filter((feature: Feature) => {
        const props = feature?.properties || {};
        const locationId = String(props.location_id || '').toLowerCase();
        const secondaryId = String(props.secondary_location_id || '').toLowerCase();
        const name = String(props.name || '').toLowerCase();

        return locationId.includes(term) || secondaryId.includes(term) || name.includes(term);
      })
      .slice(0, 15);
  }, [searchTerm, locations.data]);

  const emitViewportBounds = useCallback(() => {
    if (!onViewportBoundsChange || !map.current || !state.mapLoaded) return;

    const bounds = map.current.getBounds();
    onViewportBoundsChange({
      west: bounds.getWest(),
      south: bounds.getSouth(),
      east: bounds.getEast(),
      north: bounds.getNorth(),
    });
  }, [onViewportBoundsChange, state.mapLoaded]);

  const zoomToVisibleLocations = useCallback(() => {
    if (!map.current || !visibleLocationBounds.current) return;

    map.current.fitBounds(visibleLocationBounds.current, {
      padding: 50,
      duration: 700,
      maxZoom: 14,
    });
  }, []);

  // Initialize map function
  const initializeMap = useCallback(() => {
    if (map.current) return; // Initialize map only once

    if (!mapContainer.current) {
      console.error('MapComponent: Map container not found');
      return;
    }

    try {
      map.current = new maplibregl.Map({
        container: mapContainer.current,
        style: {
          version: 8,
          sources: {},
          layers: [],
        },
        center: [-95.7129, 37.0902],
        zoom: 4,
        attributionControl: false,
      });

      popup.current = new maplibregl.Popup({
        closeButton: true,
        closeOnClick: false,
        maxWidth: '300px',
      });

      map.current.on('load', () => {
        if (!map.current) return;

        // Add OpenStreetMap background
        map.current.addSource('osm', {
          type: 'raster',
          tiles: ['https://a.tile.openstreetmap.org/{z}/{x}/{y}.png'],
          tileSize: 256,
        });

        map.current.addLayer({
          id: 'osm',
          type: 'raster',
          source: 'osm',
        });

        dispatch({ type: ActionTypes.SET_MAP_LOADED, payload: true });
      });

      // Add click handler for empty space (deselect location)
      map.current.on('click', (e) => {
        if (!map.current) return;

        // Only deselect if we didn't click on a location feature
        const features = map.current.queryRenderedFeatures(e.point, {
          layers: ['locations-layer'],
        });

        if (features.length === 0) {
          // Clicked on empty space - deselect location
          selectLocation(null);

          // Clear map selection
          if (map.current.getLayer('locations-selected')) {
            map.current.setFilter('locations-selected', ['==', 'location_id', '']);
          }

          // Close popup
          if (popup.current) popup.current.remove();
        }
      });

      map.current.on('error', (e) => {
        console.error('MapLibre error:', e);
        dispatch({
          type: ActionTypes.SET_ERROR,
          payload: `Map error: ${e.error?.message || 'Unknown error'}`,
        });
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error('MapComponent: Error creating map:', error);
      dispatch({
        type: ActionTypes.SET_ERROR,
        payload: `Map initialization failed: ${message}`,
      });
    }
  }, [dispatch, selectLocation, ActionTypes]);

  // Initialize map
  useEffect(() => {
    initializeMap();

    return () => {
      if (map.current) {
        map.current.remove();
        map.current = null;
      }
    };
  }, [initializeMap]);

  // Update map when locations change
  useEffect(() => {
    if (!map.current || !state.mapLoaded) return;

    const mapInstance = map.current;
    const currentConfiguration = state.mapFilters.configuration ?? null;

    // Validate GeoJSON structure
    if (!locations.data || !locations.data?.features || !Array.isArray(locations.data?.features)) {
      return;
    }

    // Clear existing layers when there's no data
    if (locations.data.features.length === 0) {
      visibleLocationBounds.current = null;

      // Remove existing layers and sources to clear old data from the map
      if (mapInstance.getLayer('locations-layer')) {
        mapInstance.removeLayer('locations-layer');
      }
      if (mapInstance.getLayer('locations-selected')) {
        mapInstance.removeLayer('locations-selected');
      }
      if (mapInstance.getSource('locations')) {
        mapInstance.removeSource('locations');
      }
      // Close any open popup
      if (popup.current) {
        popup.current.remove();
      }
      return;
    }

    // Define event handlers outside try block so they're accessible in cleanup
    const handleLocationClick = (e: MapLayerMouseEvent) => {
      if (e.features && e.features.length > 0) {
        const feature = e.features[0] as Feature<Point>;
        selectFeatureOnMap(feature, { flyTo: false });
      }
    };

    const handleLocationHover = (e: MapLayerMouseEvent) => {
      mapInstance.getCanvas().style.cursor = 'pointer';

      if (!e.features?.length) return;
      const feature = e.features[0] as Feature<Point>;
      const coordinates = feature.geometry.coordinates;
      const properties = feature.properties;

      const metricName = state.mapFilters.metricName;

      if (!properties || !metricName || !isLngLatTuple(coordinates)) return;

      const metricValue = properties[metricName];
      const metricLabel = getMetricLabel(metricName, flowUnit);

      if (popup.current)
        popup.current
          .setLngLat(coordinates)
          .setHTML(
            `
          <div style="padding: 8px; font-size: 0.85rem;">
            <div style="font-weight: 600; margin-bottom: 4px; color: #495057;">${properties.name}</div>
            <div style="margin: 2px 0;"><strong>ID:</strong> ${properties.location_id}</div>
            <div style="margin: 2px 0;"><strong>Lat:</strong> ${coordinates[1].toFixed(4)}</div>
            <div style="margin: 2px 0;"><strong>Lon:</strong> ${coordinates[0].toFixed(4)}</div>
            <div style="margin: 2px 0;"><strong>${metricLabel}:</strong> ${metricValue !== null && metricValue !== undefined ? Number(metricValue).toFixed(3) : 'N/A'}</div>
            <div style="margin-top: 4px; font-size: 0.75rem; color: #6c757d;">Click to select</div>
          </div>
        `
          )
          .addTo(mapInstance);
    };

    const handleLocationLeave = () => {
      mapInstance.getCanvas().style.cursor = '';
      if (popup.current) popup.current.remove();
    };

    try {
      // Remove existing layers and sources
      if (mapInstance.getLayer('locations-layer')) {
        mapInstance.removeLayer('locations-layer');
      }
      if (mapInstance.getLayer('locations-selected')) {
        mapInstance.removeLayer('locations-selected');
      }
      if (mapInstance.getSource('locations')) {
        mapInstance.removeSource('locations');
      }

      // Validate GeoJSON format before adding to map
      const validFeatures: Feature<Point>[] = [];
      const invalidFeatures: InvalidFeature[] = [];
      const clampedMetrics: MapMetricClamped[] = [];

      locations.data.features.forEach((feature: Feature<Point>, index) => {
        // Basic structure validation
        if (
          !feature.type ||
          feature.type !== 'Feature' ||
          !feature.geometry ||
          !feature.geometry.coordinates ||
          !Array.isArray(feature.geometry.coordinates)
        ) {
          invalidFeatures.push({ index, reason: 'invalid structure', feature });
          return;
        }

        const coords = feature.geometry.coordinates;
        const lon = coords[0];
        const lat = coords[1];

        // Coordinate validation
        if (typeof lon !== 'number' || typeof lat !== 'number') {
          invalidFeatures.push({ index, reason: 'non-numeric coordinates', feature });
          return;
        }

        // Check for valid coordinate ranges
        if (lon < -180 || lon > 180) {
          invalidFeatures.push({ index, reason: `longitude out of range: ${lon}`, feature });
          return;
        }

        if (lat < -90 || lat > 90) {
          invalidFeatures.push({ index, reason: `latitude out of range: ${lat}`, feature });
          return;
        }

        // Round coordinates to 8 decimal places (~1mm precision) to avoid varint issues
        // while preserving location accuracy
        feature.geometry.coordinates[0] = Math.round(lon * 1e8) / 1e8;
        feature.geometry.coordinates[1] = Math.round(lat * 1e8) / 1e8;

        // Check for NaN or Infinity
        if (!isFinite(lon) || !isFinite(lat)) {
          invalidFeatures.push({
            index,
            reason: `infinite or NaN coordinates: lon=${lon}, lat=${lat}`,
            feature,
          });
          return;
        }

        // Validate and clamp ALL numeric properties that might cause varint issues
        if (feature.properties) {
          const metricName = state.mapFilters.metricName;

          Object.keys(feature.properties).forEach((key) => {
            if (!feature.properties) return;
            const value = feature.properties[key];
            if (typeof value === 'number') {
              if (!isFinite(value)) {
                feature.properties[key] = null;
              } else if (Math.abs(value) > 1e6) {
                if (metricName && key === metricName) {
                  clampedMetrics.push({
                    index,
                    metric: metricName,
                    original: value,
                    clamped: Math.sign(value) * 1e6,
                  });
                }
                feature.properties[key] = Math.sign(value) * 1e6;
              }
            }
          });
        }

        validFeatures.push(feature);
      });

      // Log validation results in a single message
      if (invalidFeatures.length > 0 || clampedMetrics.length > 0) {
        console.warn('MapComponent: Data validation results:', {
          totalFeatures: locations.data.features.length,
          validFeatures: validFeatures.length,
          invalidFeatures: invalidFeatures.length,
          clampedMetrics: clampedMetrics.length,
          invalidDetails: invalidFeatures.map((f) => ({ index: f.index, reason: f.reason })),
          clampedDetails: clampedMetrics,
        });
      }

      const geojsonData: FeatureCollection<Point> = {
        type: 'FeatureCollection',
        features: validFeatures,
      };

      // Unlikely edge case, but handled here.
      if (geojsonData.features.length === 0) {
        console.warn('MapComponent: All location features were filtered out due to invalid format');
        dispatch({
          type: ActionTypes.SET_ERROR,
          payload: 'Location data format is invalid - no valid features found',
        });
        return;
      }

      // Add new source with error handling
      try {
        mapInstance.addSource('locations', {
          type: 'geojson',
          data: geojsonData,
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error('MapComponent: Error adding GeoJSON source:', error);
        dispatch({
          type: ActionTypes.SET_ERROR,
          payload: `Map source error: ${message}`,
        });
        return;
      }

      // Get color expression for metric-based coloring
      const colorExpression = getMetricColorExpression(
        state.mapFilters.metricName ?? 'relative_bias',
        flowUnit
      );

      // Add locations layer with error handling
      try {
        mapInstance.addLayer({
          id: 'locations-layer',
          type: 'circle',
          source: 'locations',
          paint: {
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, 6, 8, 9, 12, 12],
            'circle-color': colorExpression,
            'circle-stroke-width': 1,
            'circle-stroke-color': 'black',
            'circle-opacity': 0.8,
          },
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error('MapComponent: Error adding locations layer:', error);
        dispatch({
          type: ActionTypes.SET_ERROR,
          payload: `Map layer error: ${message}`,
        });
        return;
      }

      // Add selected location layer with error handling
      try {
        mapInstance.addLayer({
          id: 'locations-selected',
          type: 'circle',
          source: 'locations',
          paint: {
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, 8, 8, 11, 12, 14],
            'circle-color': colorExpression,
            'circle-stroke-width': 2,
            'circle-stroke-color': 'black',
            'circle-opacity': 1,
          },
          filter: ['==', 'location_id', ''],
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error('MapComponent: Error adding selected locations layer:', error);
        dispatch({
          type: ActionTypes.SET_ERROR,
          payload: `Map selected layer error: ${message}`,
        });
        return;
      }

      // Add event listeners
      mapInstance.on('click', 'locations-layer', handleLocationClick);
      mapInstance.on('mouseenter', 'locations-layer', handleLocationHover);
      mapInstance.on('mouseleave', 'locations-layer', handleLocationLeave);

      // If overlay layers already exist, move them below the new locations layers
      if (mapInstance.getLayer('overlay-fill'))
        mapInstance.moveLayer('overlay-fill', 'locations-layer');
      if (mapInstance.getLayer('overlay-line'))
        mapInstance.moveLayer('overlay-line', 'locations-layer');

      // Fit map to the extent of the loaded features
      if (validFeatures.length > 0) {
        const lons = validFeatures.map((f) => f.geometry.coordinates[0]);
        const lats = validFeatures.map((f) => f.geometry.coordinates[1]);
        const minLon = Math.min(...lons);
        const maxLon = Math.max(...lons);
        const minLat = Math.min(...lats);
        const maxLat = Math.max(...lats);
        if (isFinite(minLon) && isFinite(minLat) && isFinite(maxLon) && isFinite(maxLat)) {
          visibleLocationBounds.current = [
            [minLon, minLat],
            [maxLon, maxLat],
          ];

          if (lastAutoFitConfiguration.current !== currentConfiguration) {
            zoomToVisibleLocations();
            lastAutoFitConfiguration.current = currentConfiguration;
          }
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error('MapComponent: Error adding locations to map:', error);
      dispatch({
        type: ActionTypes.SET_ERROR,
        payload: `Failed to add locations to map: ${message}`,
      });
      return;
    }

    // Cleanup function
    return () => {
      try {
        if (mapInstance && mapInstance.getLayer && mapInstance.getLayer('locations-layer')) {
          mapInstance.off('click', 'locations-layer', handleLocationClick);
          mapInstance.off('mouseenter', 'locations-layer', handleLocationHover);
          mapInstance.off('mouseleave', 'locations-layer', handleLocationLeave);
        }
      } catch {
        // Silent cleanup - don't log in production
      }
    };
  }, [
    locations.data,
    state.mapLoaded,
    state.mapFilters.configuration,
    state.mapFilters.metricName,
    flowUnit,
    selectLocation,
    dispatch,
    ActionTypes,
    selectFeatureOnMap,
    zoomToVisibleLocations,
  ]);

  // Emit viewport bounds whenever map extent changes.
  useEffect(() => {
    const hasLocationFeatures = (locations.data?.features?.length ?? 0) > 0;
    if (!onViewportBoundsChange || !map.current || !state.mapLoaded || !hasLocationFeatures) {
      return;
    }

    const mapInstance = map.current;
    const handleViewportChanged = () => {
      emitViewportBounds();
    };

    mapInstance.on('moveend', handleViewportChanged);
    mapInstance.on('zoomend', handleViewportChanged);

    return () => {
      mapInstance.off('moveend', handleViewportChanged);
      mapInstance.off('zoomend', handleViewportChanged);
    };
  }, [emitViewportBounds, onViewportBoundsChange, state.mapLoaded, locations.data]);

  // Overlay layer (e.g. huc8 polygons) at 50% opacity
  useEffect(() => {
    if (!map.current || !state.mapLoaded) return;
    const mapInstance = map.current;

    const removeOverlay = () => {
      if (mapInstance.getLayer('overlay-highlight')) mapInstance.removeLayer('overlay-highlight');
      if (mapInstance.getLayer('overlay-fill')) mapInstance.removeLayer('overlay-fill');
      if (mapInstance.getLayer('overlay-line')) mapInstance.removeLayer('overlay-line');
      if (mapInstance.getSource('overlay-locations')) mapInstance.removeSource('overlay-locations');
    };

    removeOverlay();

    const features = overlayLocations?.features;
    if (!features || features.length === 0) return;

    mapInstance.addSource('overlay-locations', { type: 'geojson', data: overlayLocations });

    const geomType = features[0]?.geometry?.type;
    const beforeLayer = mapInstance.getLayer('locations-layer') ? 'locations-layer' : undefined;
    if (geomType === 'Polygon' || geomType === 'MultiPolygon') {
      mapInstance.addLayer(
        {
          id: 'overlay-fill',
          type: 'fill',
          source: 'overlay-locations',
          layout: { visibility: 'none' },
          paint: { 'fill-color': '#4a90d9', 'fill-opacity': 0.3 },
        },
        beforeLayer
      );
      mapInstance.addLayer(
        {
          id: 'overlay-line',
          type: 'line',
          source: 'overlay-locations',
          layout: { visibility: 'none' },
          paint: { 'line-color': '#2c5f8a', 'line-width': 0.8, 'line-opacity': 0.7 },
        },
        beforeLayer
      );
      mapInstance.addLayer(
        {
          id: 'overlay-highlight',
          type: 'fill',
          source: 'overlay-locations',
          layout: { visibility: 'none' },
          paint: { 'fill-color': '#ff9800', 'fill-opacity': 0.7 },
          filter: ['any', ['==', ['get', 'id'], ''], ['==', ['id'], -1]],
        },
        beforeLayer
      );
    } else {
      mapInstance.addLayer(
        {
          id: 'overlay-fill',
          type: 'circle',
          source: 'overlay-locations',
          paint: {
            'circle-radius': 5,
            'circle-color': '#4a90d9',
            'circle-opacity': 0.5,
            'circle-stroke-width': 1,
            'circle-stroke-color': '#2c5f8a',
          },
        },
        beforeLayer
      );
    }

    return () => {
      try {
        removeOverlay();
      } catch {
        /* silent */
      }
    };
  }, [overlayLocations, state.mapLoaded]);

  // Update overlay layer visibility
  useEffect(() => {
    if (!map.current || !state.mapLoaded) return;
    const visibility = overlayVisible ? 'visible' : 'none';
    ['overlay-fill', 'overlay-line', 'overlay-highlight'].forEach((id) => {
      if (!map.current) return;
      if (map.current.getLayer(id)) map.current.setLayoutProperty(id, 'visibility', visibility);
    });
  }, [overlayVisible, state.mapLoaded]);

  // Update highlight filter when hovered overlay ID changes
  useEffect(() => {
    if (!map.current || !state.mapLoaded) return;
    if (!map.current.getLayer('overlay-highlight')) return;
    const filter: FilterSpecification = hoveredOverlayId
      ? ['any', ['==', ['get', 'id'], hoveredOverlayId], ['==', ['id'], hoveredOverlayId]]
      : ['any', ['==', ['get', 'id'], ''], ['==', ['id'], -1]];
    map.current.setFilter('overlay-highlight', filter);
  }, [hoveredOverlayId, state.mapLoaded]);

  return (
    <div className="position-relative h-100 w-100">
      <div ref={mapContainer} className="h-100 w-100">
        {!state.mapLoaded && (
          <div className="position-absolute top-50 start-50 translate-middle text-center">
            <output className="spinner-border text-primary mb-2">
              <span className="visually-hidden">Loading map...</span>
            </output>
            <div className="small text-muted">Initializing MapLibre GL...</div>
          </div>
        )}

        {/* Loading overlay for fetching locations */}
        {state.mapLoaded && (isLoading || locations.isLoading) && (
          <div
            className="position-absolute top-0 start-0 w-100 h-100 d-flex align-items-center justify-content-center"
            style={{
              backgroundColor: 'rgba(255, 255, 255, 0.7)',
              zIndex: 1000,
              pointerEvents: 'none',
            }}
          >
            <div className="text-center">
              <output className="spinner-border text-primary mb-2">
                <span className="visually-hidden">Loading map data...</span>
              </output>
              <div className="small text-muted">Loading map data...</div>
            </div>
          </div>
        )}

        {/* The map's read failed: say so (cleared by the next read that works) */}
        {state.mapLoaded && locations.error && !locations.isLoading && (
          <div
            className="position-absolute bottom-0 start-50 translate-middle-x mb-4 px-3"
            style={{ zIndex: 1100, maxWidth: '90%' }}
          >
            <div className="alert alert-danger shadow-sm small mb-0 py-2" role="alert">
              Couldn&apos;t load the map&apos;s results: {locations.error.message}
            </div>
          </div>
        )}

        {/* Location search, and the map's controls beside it (the search spans the rest) */}
        {state.mapLoaded && (showSearch || mapFilterControls) && (
          <div
            className="position-absolute top-0 start-0 end-0 px-3 pt-3 d-flex align-items-start gap-2"
            style={{ zIndex: 1200, pointerEvents: 'none' }}
          >
            <div className="flex-grow-1" style={{ pointerEvents: 'auto' }}>
              {showSearch && (
                <>
                  <div className="input-group shadow-sm" style={{ height: '38px' }}>
                    <span
                      className="input-group-text bg-white border-end-0 rounded-start-3"
                      aria-hidden="true"
                    >
                      🔎
                    </span>
                    <input
                      type="text"
                      className="form-control border-start-0"
                      placeholder="Search by primary ID, secondary ID, or name"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      aria-label="Search map locations"
                      style={{ height: '38px' }}
                    />
                    {searchTerm && (
                      <button
                        type="button"
                        className="btn rounded-end-3"
                        onClick={() => setSearchTerm('')}
                        aria-label="Clear search"
                        style={{
                          height: '38px',
                          backgroundColor: '#ffffff',
                          borderColor: '#ced4da',
                          color: '#6c757d',
                        }}
                      >
                        Clear
                      </button>
                    )}
                  </div>

                  {searchTerm.trim() && (
                    <div
                      className="list-group shadow-sm"
                      style={{ maxHeight: '260px', overflowY: 'auto' }}
                    >
                      {matchedLocations.length > 0 ? (
                        matchedLocations.map((feature: Feature<Point>) => {
                          const props = feature.properties || {};
                          return (
                            <button
                              key={`${props.location_id}-${props.secondary_location_id || ''}`}
                              type="button"
                              className="list-group-item list-group-item-action"
                              aria-label={props.name || 'Unnamed location'}
                              onClick={() => {
                                selectFeatureOnMap(feature, { flyTo: true });
                                setSearchTerm('');
                              }}
                            >
                              <div className="d-flex justify-content-between align-items-start gap-2">
                                <div className="text-start">
                                  <div className="fw-semibold">
                                    {props.name || 'Unnamed location'}
                                  </div>
                                  <div className="small text-muted">
                                    Location: {props.location_id || 'N/A'}
                                  </div>
                                  <div className="small text-muted">
                                    Secondary: {props.secondary_location_id || 'N/A'}
                                  </div>
                                </div>
                              </div>
                            </button>
                          );
                        })
                      ) : (
                        <div className="list-group-item small text-muted">
                          No matching locations found.
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
            {mapFilterControls && <div style={{ pointerEvents: 'auto' }}>{mapFilterControls}</div>}
          </div>
        )}

        {/* Map Legend */}
        {state.mapLoaded && <MapLegend metric={state.mapFilters.metricName ?? undefined} />}

        {/* Zoom control for current visible locations */}
        {state.mapLoaded && (
          <div className="position-absolute bottom-0 end-0 p-3" style={{ zIndex: 1200 }}>
            <button
              type="button"
              className="btn btn-sm btn-light shadow-sm"
              onClick={zoomToVisibleLocations}
              aria-label="Zoom to visible locations"
              title="Zoom to visible locations"
            >
              Fit Locations
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default ResultsMap;
