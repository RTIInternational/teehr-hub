import { GRIDDED_API_BASE_URL, griddedApiCall } from './client';

// Continuous color legend from the tiles legend endpoint (f=application/json)
export type TilesLegendResponse = {
  colorscalerange: [number, number];
  stops: { value: number; color: string }[];
  units?: string | null;
  abovemaxcolor?: string | null;
};

export const getTilesLegend = (
  datasetId: string,
  variable: string,
  colorRamp = 'raster/plasma',
  min = 0,
  max = 100
) => {
  const params = new URLSearchParams({
    variables: variable,
    style: colorRamp,
    colorscalerange: `${min},${max}`,
    belowmincolor: 'transparent',
    f: 'application/json',
  });
  return griddedApiCall<TilesLegendResponse>(
    `/api/datasets/${encodeURIComponent(datasetId)}/tiles/legend?${params.toString()}`
  );
};

// Note: {z}/{y}/{x} order (y before x) is required by TilesPlugin. ``selectors`` pick the map by
// dimension: { time } for analysis datasets, { reference_time, lead_time, member? } for forecasts.
export const buildGriddedTileUrl = (
  datasetId: string,
  variable: string,
  selectors: Record<string, string>,
  colorRamp = 'raster/plasma',
  min = 0,
  max = 100
) => {
  const params = new URLSearchParams({
    variables: variable,
    style: colorRamp,
    colorscalerange: `${min},${max}`,
    belowmincolor: 'transparent',
    width: '256',
    height: '256',
    f: 'image/png',
    ...selectors,
  });
  return `${GRIDDED_API_BASE_URL}/api/datasets/${encodeURIComponent(datasetId)}/tiles/WebMercatorQuad/{z}/{y}/{x}?${params.toString()}`;
};
