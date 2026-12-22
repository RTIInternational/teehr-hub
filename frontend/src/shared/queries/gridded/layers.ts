import { queryOptions, useQuery } from '@tanstack/react-query';

import { api, call, keys } from '@/shared/v1';

// The control plane's public project: polygon layers and their mean areal values
export const PUBLIC = 'public';

export const publicDatasetsQueryOptions = queryOptions({
  queryKey: keys.datasets(PUBLIC),
  queryFn: () =>
    call(() => api.GET('/v1/projects/{name}/datasets', { params: { path: { name: PUBLIC } } })),
});

// Polygon layers whose vector tiles are built, with the shallowest zoom that has tiles
export const usePolygonLayers = () =>
  useQuery({
    ...publicDatasetsQueryOptions,
    select: (datasets) =>
      datasets
        .filter((d) => d.layer?.tiles?.kind === 'polygon')
        .map((d) => ({ id: d.name, minZoom: d.layer?.tile_settings?.min_zoom ?? 0 })),
  });
