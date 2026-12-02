import { apiCallJson } from '@/shared/api/client';
import type { OgcResponse } from '@/shared/api/ogc';

export type ConfigurationsTableItem = {
  [property: string]: unknown;
  configuration_name: string;
  variable_name: string;
};

export type ConfigurationsTableResponse = OgcResponse<ConfigurationsTableItem>;

// Get configurations_by_location rows for a specific location_id (all rows for that location)
// f=json skips the GeoJSON encoding and the geometry column, which this table view does not need
export const getConfigurationsByLocationId = (locationId: string) => {
  const params = new URLSearchParams();
  params.append('location_id', locationId);
  params.append('f', 'json');
  return apiCallJson<ConfigurationsTableResponse>(
    `/collections/configurations_by_location/items?${params.toString()}`
  );
};
