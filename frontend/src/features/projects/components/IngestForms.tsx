/**
 * Confirming an inspected upload: what inspect proposed, changed where needed, with the
 * dataset's metadata, then ingested (a job). One form per kind of upload: timeseries,
 * layer, crosswalk. The API reports everything wrong at once (422), shown with the form.
 */

import { useState } from 'react';
import { Button, Form } from 'react-bootstrap';

import { useDatasets } from '../queries';
import {
  previewOf,
  useAddVariable,
  usePeriods,
  useUnits,
  useUploadActions,
  useVariables,
  type IngestDataset,
  type IngestMapping,
  type Preview,
  type Upload,
} from '../uploadQueries';
import { ErrorAlert } from './common';

const NAME = '[a-z][a-z0-9_]{0,59}';

type FieldProps = { project: string; value: string; onChange: (v: string) => void };

/** A labelled field in the form's grid. */
const Field = ({ label, children, id }: React.PropsWithChildren<{ label: string; id: string }>) => (
  <Form.Group controlId={id} style={{ minWidth: 0 }}>
    <Form.Label className="small fw-semibold mb-1">{label}</Form.Label>
    {children}
  </Form.Group>
);

const Grid = ({ children }: React.PropsWithChildren) => (
  <div
    style={{
      display: 'grid',
      gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))',
      gap: 14,
    }}
  >
    {children}
  </div>
);

/** What inspecting noted, and what's still needed. */
function Notes({ preview }: { preview: Preview }) {
  if (!preview.notes.length && !preview.needed.length) return null;
  return (
    <ul className="small text-muted mb-0">
      {preview.needed.length > 0 && <li>Still needed: {preview.needed.join(', ')}</li>}
      {preview.notes.map((n, i) => (
        <li key={i}>{n}</li>
      ))}
    </ul>
  );
}

/** A column picker over the file's columns. */
function ColumnSelect({
  id,
  label,
  columns,
  value,
  onChange,
  none = '(none)',
}: {
  id: string;
  label: string;
  columns: string[];
  value: string | null | undefined;
  onChange: (v: string | null) => void;
  none?: string;
}) {
  return (
    <Field label={label} id={id}>
      <Form.Select value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
        <option value="">{none}</option>
        {columns.map((c) => (
          <option key={c}>{c}</option>
        ))}
      </Form.Select>
    </Field>
  );
}

/** The units the platform and project know (ingest refuses others), grouped by dimension. */
function UnitField({ project, value, onChange }: FieldProps) {
  const units = useUnits(project);
  const list = units.data ?? [];
  const known = list.some((u) => u.symbol === value);
  const dimensions = [...new Set(list.map((u) => u.dimension))];
  return (
    <Field label="Unit (of the file's values)" id="ingest-unit">
      <Form.Select
        value={known ? value : ''}
        onChange={(e) => onChange(e.target.value)}
        required
        disabled={units.isLoading}
      >
        <option value="">
          {units.isLoading
            ? 'loading…'
            : value && !known
              ? `unknown: ${value}; choose…`
              : 'choose…'}
        </option>
        {dimensions.map((d) => (
          <optgroup key={d} label={d.replaceAll('_', ' ')}>
            {list
              .filter((u) => u.dimension === d)
              .map((u) => (
                <option key={u.symbol} value={u.symbol}>
                  {u.symbol}
                  {u.description ? ` — ${u.description}` : ''}
                </option>
              ))}
          </optgroup>
        ))}
      </Form.Select>
    </Field>
  );
}

/** What each value covers (values other than readings, which cover an instant). */
function PeriodField({ project, value, onChange }: FieldProps) {
  const periods = usePeriods(project);
  const list = (periods.data ?? []).filter((p) => p.form !== 'instant');
  return (
    <Field label="Period" id="ingest-period">
      <Form.Select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required
        disabled={periods.isLoading}
      >
        <option value="">{periods.isLoading ? 'loading…' : 'what each value covers…'}</option>
        {list.map((p) => (
          <option key={p.name} value={p.name}>
            {p.name}
            {p.description ? ` — ${p.description}` : ''}
          </option>
        ))}
      </Form.Select>
    </Field>
  );
}

const NEW_VARIABLE = '__new__';

/**
 * The dataset's variable: evaluations pair only datasets of the same variable, and its
 * unit must convert to the variable's canonical unit. A new one can be added here.
 */
function VariableField({ project, value, onChange }: FieldProps) {
  const variables = useVariables(project);
  const add = useAddVariable(project);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState({ name: '', canonical_unit: '', description: '' });
  const list = variables.data ?? [];
  const known = list.some((v) => v.name === value);
  return (
    <Field label="Variable" id="ingest-variable">
      <Form.Select
        value={adding ? NEW_VARIABLE : known ? value : ''}
        onChange={(e) => {
          if (e.target.value === NEW_VARIABLE) return setAdding(true);
          setAdding(false);
          onChange(e.target.value);
        }}
        required={!adding}
        disabled={variables.isLoading}
      >
        <option value="">
          {variables.isLoading
            ? 'loading…'
            : value && !known
              ? `unknown: ${value}; choose…`
              : 'choose…'}
        </option>
        {list.map((v) => (
          <option key={v.name} value={v.name}>
            {v.name} ({v.canonical_unit}){v.description ? ` — ${v.description}` : ''}
          </option>
        ))}
        <option value={NEW_VARIABLE}>+ a new variable…</option>
      </Form.Select>
      {adding && (
        <div className="d-flex flex-column gap-1 mt-2 p-2 border rounded bg-light">
          <Form.Control
            size="sm"
            aria-label="New variable's name"
            placeholder="name, e.g. wind_speed"
            pattern={NAME}
            value={draft.name}
            onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
          />
          <Form.Control
            size="sm"
            aria-label="Its canonical unit"
            placeholder="canonical unit, e.g. m/s"
            value={draft.canonical_unit}
            onChange={(e) => setDraft((d) => ({ ...d, canonical_unit: e.target.value }))}
          />
          <Form.Control
            size="sm"
            aria-label="Description"
            placeholder="what it is"
            value={draft.description}
            onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
          />
          <Button
            size="sm"
            variant="outline-primary"
            disabled={!draft.name || !draft.canonical_unit || add.isPending}
            onClick={() =>
              add.mutate(
                { ...draft, description: draft.description || null },
                {
                  onSuccess: (made) => {
                    onChange(made.name);
                    setAdding(false);
                    setDraft({ name: '', canonical_unit: '', description: '' });
                  },
                }
              )
            }
          >
            Add to the project
          </Button>
          <ErrorAlert error={add.error} className="mb-0" />
          <span className="small text-muted">
            Its datasets must be in units that convert to its canonical unit.
          </span>
        </div>
      )}
    </Field>
  );
}

/** The project's and public datasets of `kind` (public ones as `public.<name>`). */
function useChoices(
  project: string,
  keep: (d: { kind: string; timeseries?: { role: string } | null }) => boolean
) {
  const own = useDatasets(project);
  const pub = useDatasets('public');
  return [
    ...(own.data ?? []).filter(keep).map((d) => d.name),
    ...(project === 'public' ? [] : (pub.data ?? []).filter(keep).map((d) => `public.${d.name}`)),
  ];
}

function Submit({ upload, pending, label }: { upload: Upload; pending: boolean; label: string }) {
  return (
    <div className="d-flex align-items-center gap-2 flex-wrap">
      <Button type="submit" disabled={pending}>
        {upload.status === 'inspected' ? label : `${label} again`}
      </Button>
      <span className="small text-muted">
        Runs as a job; the whole file is checked before anything is written.
      </span>
    </div>
  );
}

/** Drop empty values: the API keeps what inspect proposed for a field left out. */
const compact = <T extends object>(o: T): T =>
  Object.fromEntries(
    Object.entries(o).filter(([, v]) => v !== '' && v !== null && v !== undefined)
  ) as T;

const TIME_COLUMNS: (keyof IngestMapping)[] = [
  'value_time',
  'series_key',
  'value',
  'reference_time',
  'member',
  'quantile',
  'qualifier',
  'location_key',
];

export function TimeseriesForm({ project, upload }: { project: string; upload: Upload }) {
  const preview = previewOf(upload)!;
  const { ingest } = useUploadActions(project, upload.id);
  const columns = preview.columns.map((c) => c.name);
  const held = (upload.mapping as IngestMapping | null) ?? preview.mapping;
  const [mapping, setMapping] = useState<IngestMapping>(held);
  // Follow the mapping the upload holds when it changes (inspected again, or ingested).
  const [heldBefore, setHeldBefore] = useState(held);
  if (held !== heldBefore) {
    setHeldBefore(held);
    setMapping(held);
  }
  const [dataset, setDataset] = useState<IngestDataset>({
    time_partition: 'month',
    ...preview.dataset,
    ...(upload.dataset as IngestDataset | null),
  });
  const layers = useChoices(project, (d) => d.kind === 'layer');
  const setM = (k: keyof IngestMapping, v: unknown) =>
    setMapping((m) => ({ ...m, [k]: v ?? null }));
  const setD = (k: keyof IngestDataset, v: string) => setDataset((d) => ({ ...d, [k]: v || null }));
  const wide = mapping.layout === 'wide';

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    // Readings cover an instant: a period chosen before switching to inst doesn't apply.
    const { period, ...rest } = dataset;
    ingest.mutate({
      mapping,
      dataset: compact(dataset.statistic === 'inst' ? rest : { ...rest, period }),
    });
  };

  return (
    <Form onSubmit={submit} className="d-flex flex-column gap-3">
      <Notes preview={preview} />
      <h3 className="h6 m-0">Dataset</h3>
      <Grid>
        <Field label="Name" id="ingest-name">
          <Form.Control
            value={dataset.name ?? ''}
            onChange={(e) => setD('name', e.target.value)}
            required
            pattern={NAME}
          />
        </Field>
        <Field label="Role" id="ingest-role">
          <Form.Select
            value={dataset.role ?? ''}
            onChange={(e) => setD('role', e.target.value)}
            required
          >
            <option value="">choose…</option>
            <option value="observed">observed</option>
            <option value="simulated">simulated</option>
            <option value="forecast">forecast</option>
          </Form.Select>
        </Field>
        <VariableField
          project={project}
          value={dataset.variable ?? ''}
          onChange={(v) => setD('variable', v)}
        />
        <UnitField project={project} value={dataset.unit ?? ''} onChange={(v) => setD('unit', v)} />
        <Field label="Statistic" id="ingest-statistic">
          <Form.Select
            value={dataset.statistic ?? ''}
            onChange={(e) => setD('statistic', e.target.value)}
            required
          >
            <option value="">choose…</option>
            <option value="inst">inst (a reading at each time)</option>
            <option value="mean">mean over its period</option>
            <option value="sum">sum over its period</option>
            <option value="min">min over its period</option>
            <option value="max">max over its period</option>
          </Form.Select>
        </Field>
        {dataset.statistic && dataset.statistic !== 'inst' && (
          <PeriodField
            project={project}
            value={dataset.period ?? ''}
            onChange={(v) => setD('period', v)}
          />
        )}
        <Field label="Locations layer" id="ingest-layer">
          <Form.Select
            value={dataset.location_layer ?? ''}
            onChange={(e) => setD('location_layer', e.target.value)}
          >
            <option value="">(none)</option>
            {layers.map((l) => (
              <option key={l}>{l}</option>
            ))}
          </Form.Select>
        </Field>
        <Field label="Time partitions" id="ingest-partition">
          <Form.Select
            value={dataset.time_partition ?? 'month'}
            onChange={(e) => setD('time_partition', e.target.value)}
          >
            <option value="month">month</option>
            <option value="year">year (long, sparse series)</option>
          </Form.Select>
        </Field>
        <Field label="Description" id="ingest-description">
          <Form.Control
            value={dataset.description ?? ''}
            onChange={(e) => setD('description', e.target.value)}
          />
        </Field>
      </Grid>

      <h3 className="h6 m-0">Mapping</h3>
      <Grid>
        <Field label="Layout" id="ingest-layout">
          <Form.Select
            value={mapping.layout ?? 'long'}
            onChange={(e) => setM('layout', e.target.value)}
          >
            <option value="long">long: one row per value, a series key column</option>
            <option value="wide">wide: a column per series</option>
          </Form.Select>
        </Field>
        {TIME_COLUMNS.filter((f) => !wide || !['series_key', 'value'].includes(f)).map((f) => (
          <ColumnSelect
            key={f}
            id={`ingest-${f}`}
            label={f}
            columns={columns}
            value={mapping[f] as string | null}
            onChange={(v) => setM(f, v)}
          />
        ))}
        {!mapping.series_key && !wide && (
          <Field label="One series key for every row" id="ingest-series-key-value">
            <Form.Control
              value={mapping.series_key_value ?? ''}
              onChange={(e) => setM('series_key_value', e.target.value || null)}
            />
          </Field>
        )}
        <Field label="Time zone (times without one)" id="ingest-timezone">
          <Form.Control
            value={mapping.timezone ?? ''}
            onChange={(e) => setM('timezone', e.target.value || null)}
            placeholder="IANA name, e.g. America/New_York"
            required={preview.needed.includes('mapping.timezone')}
          />
        </Field>
        <Field label="Time format (text times not in ISO 8601)" id="ingest-time-format">
          <Form.Control
            value={mapping.time_format ?? ''}
            onChange={(e) => setM('time_format', e.target.value || null)}
            placeholder="e.g. %m/%d/%Y %H:%M"
            required={preview.needed.includes('mapping.time_format')}
          />
        </Field>
      </Grid>
      {wide && (
        <fieldset>
          <legend className="small fw-semibold">Series columns</legend>
          <div className="d-flex gap-3 flex-wrap">
            {columns.map((c) => (
              <Form.Check
                key={c}
                id={`ingest-series-${c}`}
                label={c}
                checked={(mapping.series_columns ?? []).includes(c)}
                onChange={(e) =>
                  setM(
                    'series_columns',
                    e.target.checked
                      ? [...(mapping.series_columns ?? []), c]
                      : (mapping.series_columns ?? []).filter((x) => x !== c)
                  )
                }
              />
            ))}
          </div>
        </fieldset>
      )}
      <Submit upload={upload} pending={ingest.isPending} label="Ingest" />
      <ErrorAlert error={ingest.error} className="mb-0" />
    </Form>
  );
}

export function LayerForm({ project, upload }: { project: string; upload: Upload }) {
  const preview = previewOf(upload)!;
  const { ingest, inspect } = useUploadActions(project, upload.id);
  const columns = preview.columns.map((c) => c.name).filter((c) => c !== 'geometry');
  const [mapping, setMapping] = useState<IngestMapping>({
    ...preview.mapping,
    ...(upload.mapping as IngestMapping | null),
  });
  const given = (upload.dataset as IngestDataset | null) ?? {};
  const [name, setName] = useState(given.name ?? preview.dataset.name ?? '');
  const [description, setDescription] = useState(given.description ?? '');
  const table = upload.format === 'csv' || upload.format === 'parquet';
  const set = (k: keyof IngestMapping) => (v: string | null) =>
    setMapping((m) => ({ ...m, [k]: v }));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    ingest.mutate({ mapping, dataset: compact({ name, description }) });
  };

  return (
    <Form onSubmit={submit} className="d-flex flex-column gap-3">
      <div className="small text-muted">
        {preview.rows?.toLocaleString()} features
        {preview.geometry_types?.length ? ` (${preview.geometry_types.join(', ')})` : ''}
      </div>
      <Notes preview={preview} />
      <Grid>
        <Field label="Name" id="layer-name">
          <Form.Control
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            pattern={NAME}
          />
        </Field>
        <ColumnSelect
          id="layer-key"
          label="Location key column"
          columns={columns}
          value={mapping.location_key}
          onChange={set('location_key')}
          none="(choose)"
        />
        <ColumnSelect
          id="layer-name-column"
          label="Name column"
          columns={columns}
          value={mapping.name}
          onChange={set('name')}
        />
        {table && (
          <ColumnSelect
            id="layer-geometry"
            label="Geometry column (WKT or WKB)"
            columns={columns}
            value={mapping.geometry}
            onChange={set('geometry')}
          />
        )}
        {table && !mapping.geometry && (
          <ColumnSelect
            id="layer-lon"
            label="Longitude column"
            columns={columns}
            value={mapping.longitude}
            onChange={set('longitude')}
          />
        )}
        {table && !mapping.geometry && (
          <ColumnSelect
            id="layer-lat"
            label="Latitude column"
            columns={columns}
            value={mapping.latitude}
            onChange={set('latitude')}
          />
        )}
        {preview.layers && preview.layers.length > 1 && (
          <Field label="GeoPackage layer" id="layer-source">
            <Form.Select
              value={mapping.source_layer ?? ''}
              onChange={(e) => inspect.mutate(e.target.value)}
            >
              {preview.layers.map((l) => (
                <option key={l.name} value={l.name}>
                  {l.name} ({l.features} features{l.crs ? `, ${l.crs}` : ''})
                </option>
              ))}
            </Form.Select>
          </Field>
        )}
        {upload.format !== 'geojson' && (
          <Field label="Coordinate system" id="layer-crs">
            <Form.Control
              value={mapping.crs ?? ''}
              onChange={(e) => set('crs')(e.target.value || null)}
              placeholder="EPSG:4326"
              required={preview.needed.includes('mapping.crs')}
            />
          </Field>
        )}
        <Field label="Description" id="layer-description">
          <Form.Control value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
      </Grid>
      <Submit upload={upload} pending={ingest.isPending} label="Load layer" />
      <ErrorAlert error={ingest.error ?? inspect.error} className="mb-0" />
    </Form>
  );
}

export function CrosswalkForm({ project, upload }: { project: string; upload: Upload }) {
  const preview = previewOf(upload)!;
  const { ingest } = useUploadActions(project, upload.id);
  const columns = preview.columns.map((c) => c.name);
  const [mapping, setMapping] = useState<IngestMapping>({
    ...preview.mapping,
    ...(upload.mapping as IngestMapping | null),
  });
  const given = (upload.dataset as IngestDataset | null) ?? {};
  const [name, setName] = useState(given.name ?? preview.dataset.name ?? '');
  const [left, setLeft] = useState(given.left ?? '');
  const [right, setRight] = useState(given.right ?? '');
  const [description, setDescription] = useState(given.description ?? '');
  const primaries = useChoices(project, (d) => d.timeseries?.role === 'observed');
  const secondaries = useChoices(
    project,
    (d) => d.timeseries?.role === 'forecast' || d.timeseries?.role === 'simulated'
  );
  const set = (k: keyof IngestMapping) => (v: string | null) =>
    setMapping((m) => ({ ...m, [k]: v }));
  const pick = (
    id: string,
    label: string,
    value: string,
    onChange: (v: string) => void,
    options: string[]
  ) => (
    <Field label={label} id={id}>
      <Form.Select value={value} onChange={(e) => onChange(e.target.value)} required>
        <option value="">choose…</option>
        {options.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </Form.Select>
    </Field>
  );

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    ingest.mutate({ mapping, dataset: compact({ name, left, right, description }) });
  };

  return (
    <Form onSubmit={submit} className="d-flex flex-column gap-3">
      <div className="small text-muted">{preview.rows?.toLocaleString()} links</div>
      <Notes preview={preview} />
      <Grid>
        <Field label="Name" id="crosswalk-name">
          <Form.Control
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            pattern={NAME}
          />
        </Field>
        <ColumnSelect
          id="crosswalk-left-key"
          label="Primary key column"
          columns={columns}
          value={mapping.left_key}
          onChange={set('left_key')}
          none="(choose)"
        />
        <ColumnSelect
          id="crosswalk-right-key"
          label="Secondary key column"
          columns={columns}
          value={mapping.right_key}
          onChange={set('right_key')}
          none="(choose)"
        />
        {pick(
          'crosswalk-left',
          'Primary dataset (its keys are series of)',
          left,
          setLeft,
          primaries
        )}
        {pick('crosswalk-right', 'Secondary dataset', right, setRight, secondaries)}
        <Field label="Description" id="crosswalk-description">
          <Form.Control value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
      </Grid>
      <Submit upload={upload} pending={ingest.isPending} label="Load crosswalk" />
      <ErrorAlert error={ingest.error} className="mb-0" />
    </Form>
  );
}
