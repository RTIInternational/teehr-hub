import { skipToken, useQuery } from '@tanstack/react-query';

import {
  getConfigurationsByLocationId,
  type ConfigurationsTableResponse,
} from '@/shared/api/configurations';

export const useConfigurationsByLocationId = (locationId: string | null) =>
  useQuery({
    queryKey: ['configurationsByLocationId', locationId],
    queryFn: locationId ? () => getConfigurationsByLocationId(locationId) : skipToken,
    select: (data: ConfigurationsTableResponse) => data.items,
  });
