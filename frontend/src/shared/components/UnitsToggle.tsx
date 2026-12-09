/**
 * The units dashboards show values in, US customary (the default) or metric: one of
 * the person's settings, kept by the control plane. Shown in the Profile menu.
 */

import { ToggleButton, ToggleButtonGroup } from 'react-bootstrap';

import { usePreferences, useSetUnitSystem, type UnitSystem } from '@/shared/preferences';

const CHOICES: { value: UnitSystem; label: string; title: string }[] = [
  { value: 'us', label: 'US', title: 'US customary: ft³/s, ft, °F' },
  { value: 'metric', label: 'Metric', title: 'Metric: m³/s, m, °C' },
];

const UnitsToggle = () => {
  const { data } = usePreferences();
  const save = useSetUnitSystem();
  const chosen = save.isPending ? save.variables : (data?.units ?? 'us');
  return (
    <div className="d-flex align-items-center justify-content-between gap-3">
      <span>Units</span>
      <ToggleButtonGroup
        type="radio"
        name="units"
        size="sm"
        value={chosen}
        onChange={(units: UnitSystem) => save.mutate(units)}
      >
        {CHOICES.map((c) => (
          <ToggleButton
            key={c.value}
            id={`units-${c.value}`}
            value={c.value}
            variant="outline-secondary"
            title={c.title}
            disabled={!data && !save.isPending}
          >
            {c.label}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
    </div>
  );
};

export default UnitsToggle;
