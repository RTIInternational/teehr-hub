/**
 * The dashboard editor (VeriRace's): the dashboard itself, with panels to drag and resize
 * on the grid, a form for each panel (its changes show on the grid as they're made), the
 * variables, and the YAML. Both views edit the same spec text; editing visually rewrites
 * the YAML (its comments aren't kept). Its own chunk, loaded when a dashboard is edited.
 */
import 'react-grid-layout/css/styles.css';
import 'react-resizable/css/styles.css';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Button, ButtonGroup, Form } from 'react-bootstrap';
import ReactGridLayout, { useContainerWidth, type Layout as GridLayout } from 'react-grid-layout';
import { stringify } from 'yaml';

import { api, call, type components, type Row } from '@/shared/v1';

import SpecEditor, { type Check } from '../../components/SpecEditor';
import { useDatasets, useEvaluations } from '../../queries';
import {
  duplicate,
  groupColumns,
  isBounds,
  newPanelId,
  placeBelow,
  unpinned,
  withLayout,
  type Bounds,
  type DashboardSpec,
  type PanelSpec,
  type PanelType,
  type ValuesSpec,
  type VariableSpec,
  type Where,
} from '../model/dashboard';
import { omitEmpty, renameVariable, rewrite, typedBound, variableFor } from '../model/editing';
import { cellText, label } from '../model/format';
import { metricColumns } from '../model/results';
import { fetchResults, type SourceRun } from '../queries';
import { parseSpecText } from '../specText';
import { DashboardView, GAP, ROW, type Cell } from './DashboardView';

const TYPES: { type: PanelType; name: string }[] = [
  { type: 'line', name: 'Line (metric across lead time, or a hydrograph)' },
  { type: 'bar', name: 'Bar (metric by category)' },
  { type: 'scatter', name: 'Scatter (one metric against another)' },
  { type: 'cdf', name: 'CDF (a metric’s distribution across gages)' },
  { type: 'map', name: 'Map (metric at each place)' },
  { type: 'table', name: 'Table' },
  { type: 'stat', name: 'Number' },
  { type: 'text', name: 'Text' },
];

type Update = (change: (d: DashboardSpec) => DashboardSpec) => void;

/** One object, so reporting it again doesn't change the page's state. */
const CHECKING: Check = { state: 'checking' };

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** The spec checked by the API, as the YAML editor reports it. */
async function checkSpec(project: string, spec: DashboardSpec): Promise<Check> {
  const r = await call(() =>
    api.POST('/v1/projects/{name}/dashboards/validate', {
      params: { path: { name: project } },
      body: spec as unknown as components['schemas']['DashboardSpec'],
    })
  );
  if (r.valid) return { state: 'valid', plan: null, warnings: r.warnings, sources: r.sources };
  return {
    state: 'invalid',
    problems: r.errors.map((e) => ({
      from: 0,
      line: 0,
      where: e.loc.slice(e.loc[0] === 'body' ? 1 : 0).join('.'),
      message: e.msg,
    })),
  };
}

export default function DashboardEditor({
  project,
  text,
  setText,
  sources,
  onCheck,
}: {
  project: string;
  text: string;
  setText: (text: string) => void;
  /** The saved dashboard's runs, until the edited spec has been checked. */
  sources: SourceRun[];
  onCheck: (check: Check) => void;
}) {
  const draft = useMemo(() => parseSpecText(text), [text]);
  const [mode, setMode] = useState<'visual' | 'yaml'>(draft ? 'visual' : 'yaml');
  const [selected, setSelected] = useState<string | null>(null);
  const [yamlCheck, setYamlCheck] = useState<Check>(CHECKING);
  const checked = useDebounced(text, 400);
  const checkedSpec = useMemo(() => parseSpecText(checked), [checked]);
  const visual = mode === 'visual' && draft !== null;
  const check = useQuery({
    queryKey: ['dashboard-check', project, checked],
    queryFn: () => checkSpec(project, checkedSpec!),
    enabled: visual && checkedSpec !== null,
    staleTime: Infinity,
    // Keep the last check's runs while the next one runs: without them the panels would
    // lose their run and draw again from scratch, forgetting what the viewer chose.
    placeholderData: keepPreviousData,
  });
  const fresh = checked === text && !check.isPlaceholderData ? check.data : undefined;
  const current: Check = !visual ? yamlCheck : (fresh ?? CHECKING);
  useEffect(() => onCheck(current), [current, onCheck]);
  const checkedSources =
    (check.data?.state === 'valid' ? check.data.sources : undefined) ??
    (yamlCheck.state === 'valid' ? yamlCheck.sources : undefined);
  const shown = checkedSources?.length ? checkedSources : sources;

  const update: Update = (change) => {
    if (draft) setText(stringify(change(structuredClone(draft))));
  };
  const panels = draft?.panels ?? [];
  const setPanels = (next: PanelSpec[]) => update((d) => ({ ...d, panels: next }));
  const setPanel = (id: string, next: PanelSpec) => {
    setPanels(panels.map((p) => (p.id === id ? next : p)));
    if (next.id !== id) setSelected(next.id);
  };
  const evaluations = useEvaluationNames(project);
  // A table of an evaluation the dashboard already shows (else the project's first), or
  // a text panel in a project with no evaluations yet: either way, a valid panel.
  const addPanel = () => {
    const evaluation = shown[0]?.evaluation ?? evaluations[0];
    const id = newPanelId(panels, evaluation ? 'table' : 'text');
    const panel: PanelSpec = evaluation
      ? { id, type: 'table', source: { evaluation }, layout: placeBelow(panels) }
      : { id, type: 'text', text: '## Notes', layout: placeBelow(panels, 6, 3) };
    setPanels([...panels, panel]);
    setSelected(id);
  };
  const panel = panels.find((p) => p.id === selected);

  return (
    <div className="dash-edit d-flex flex-column gap-2">
      <ButtonGroup size="sm" aria-label="Edit as" className="align-self-start">
        <Button
          variant={visual ? 'primary' : 'outline-primary'}
          aria-pressed={visual}
          disabled={!draft}
          onClick={() => setMode('visual')}
        >
          Visual
        </Button>
        <Button
          variant={visual ? 'outline-primary' : 'primary'}
          aria-pressed={!visual}
          onClick={() => setMode('yaml')}
        >
          YAML
        </Button>
      </ButtonGroup>
      {!visual ? (
        <>
          {!draft && <p className="small text-muted mb-0">Fix the YAML to edit visually again.</p>}
          <section className="bg-white border rounded p-3">
            <SpecEditor
              kind="dashboard"
              project={project}
              text={text}
              setText={setText}
              onCheck={setYamlCheck}
            />
          </section>
          <p className="small text-muted mb-0">
            The visual editor rewrites the YAML: comments you add here aren’t kept once you edit
            visually.
          </p>
          {draft && yamlCheck.state === 'valid' && (
            <section>
              <h2 className="h6 text-muted">Preview</h2>
              <DashboardView spec={draft} data={{ project, sources: shown }} />
            </section>
          )}
        </>
      ) : (
        <>
          <Meta spec={draft} update={update} />
          <Variables project={project} spec={draft} update={update} sources={shown} />
          <div className="d-flex align-items-center gap-2">
            <Button size="sm" variant="outline-primary" onClick={addPanel}>
              <i className="bi bi-plus-lg me-1" />
              Add panel
            </Button>
            <span className="small text-muted">
              Drag a panel by its title; resize it from its lower right corner.
            </span>
          </div>
          <div className={panel ? 'dash-edit-body with-drawer' : 'dash-edit-body'}>
            <DashboardView
              spec={draft}
              data={{ project, sources: shown }}
              grid={(cells) => (
                <EditGrid
                  cells={cells}
                  onLayout={(l) => setPanels(withLayout(panels, l))}
                  selected={selected}
                />
              )}
              tools={(p) => (
                <span className="panel-tools">
                  <Button variant="link" size="sm" onClick={() => setSelected(p.id)}>
                    Edit
                  </Button>
                  <Button
                    variant="link"
                    size="sm"
                    onClick={() => setPanels(duplicate(panels, p.id))}
                  >
                    Duplicate
                  </Button>
                  <Button
                    variant="link"
                    size="sm"
                    className="text-danger"
                    onClick={() => {
                      if (window.confirm(`Remove panel ${p.title ?? p.id}?`)) {
                        setPanels(panels.filter((q) => q.id !== p.id));
                        if (selected === p.id) setSelected(null);
                      }
                    }}
                  >
                    Remove
                  </Button>
                </span>
              )}
            />
            {panel && (
              <PanelForm
                key={panel.id}
                project={project}
                spec={draft}
                panel={panel}
                sources={shown}
                onChange={(next) => setPanel(panel.id, next)}
                onShare={(column, evaluation, variable) =>
                  update((d) => {
                    const name = variable ?? variableFor(d, column);
                    const variables = variable
                      ? d.variables
                      : {
                          ...d.variables,
                          [name]: { label: label(column), from: { evaluation, column } },
                        };
                    const next = (d.panels ?? []).map((p) =>
                      p.id === panel.id ? { ...p, where: { ...p.where, [column]: `$${name}` } } : p
                    );
                    return { ...d, variables, panels: next };
                  })
                }
                onClose={() => setSelected(null)}
              />
            )}
          </div>
          <Problems check={current} />
        </>
      )}
    </div>
  );
}

function Problems({ check }: { check: Check }) {
  if (check.state === 'checking') return <p className="small text-muted mb-0">Checking…</p>;
  if (check.state === 'invalid')
    return (
      <div className="alert alert-danger small mb-0 py-2">
        <strong>
          {check.problems.length} problem{check.problems.length === 1 ? '' : 's'}
        </strong>
        <ul className="mb-0">
          {check.problems.map((p) => (
            <li key={`${p.where}|${p.message}`}>
              {p.where && <code className="me-1">{p.where}</code>}
              {p.message}
            </li>
          ))}
        </ul>
      </div>
    );
  return (
    <>
      {check.warnings.map((w) => (
        <div key={w} className="alert alert-warning small mb-0 py-2">
          {w}
        </div>
      ))}
      {check.warnings.length === 0 && <p className="small text-success mb-0">✓ Valid</p>}
    </>
  );
}

/** The panels on a grid that drags and resizes them (12 columns, rows of :data:`ROW`). */
function EditGrid({
  cells,
  onLayout,
  selected,
}: {
  cells: Cell[];
  onLayout: (layout: GridLayout) => void;
  selected: string | null;
}) {
  const { width, containerRef, mounted } = useContainerWidth();
  const layout = cells.map((c) => ({ i: c.panel.id, ...c.panel.layout }));
  return (
    <div ref={containerRef} className="dash-edit-grid">
      {mounted && (
        <ReactGridLayout
          layout={layout}
          width={width}
          gridConfig={{ cols: 12, rowHeight: ROW, margin: [GAP, GAP], containerPadding: [0, 0] }}
          dragConfig={{ handle: '.panel-grip' }}
          resizeConfig={{ handles: ['se'] }}
          onDragStop={(l) => onLayout(l)}
          onResizeStop={(l) => onLayout(l)}
        >
          {cells.map((c) => (
            <div
              key={c.panel.id}
              className={c.panel.id === selected ? 'dash-cell selected' : 'dash-cell'}
            >
              {c.node}
            </div>
          ))}
        </ReactGridLayout>
      )}
    </div>
  );
}

// -- the dashboard's own settings --------------------------------------------------------------

function Meta({ spec, update }: { spec: DashboardSpec; update: Update }) {
  const set = (key: 'title' | 'description' | 'unit', value: string) =>
    update((d) => {
      const next = { ...d, [key]: value };
      if (!value && key !== 'title') delete next[key];
      return next;
    });
  return (
    <div className="d-flex flex-wrap gap-2 align-items-end">
      <Form.Group controlId="dash-title" style={{ minWidth: 220 }}>
        <Form.Label className="small fw-semibold mb-0">Title</Form.Label>
        <Form.Control
          size="sm"
          value={spec.title ?? ''}
          onChange={(e) => set('title', e.target.value)}
          required
        />
      </Form.Group>
      <Form.Group controlId="dash-description" className="flex-grow-1" style={{ minWidth: 240 }}>
        <Form.Label className="small fw-semibold mb-0">Description</Form.Label>
        <Form.Control
          size="sm"
          value={spec.description ?? ''}
          onChange={(e) => set('description', e.target.value)}
        />
      </Form.Group>
      <Form.Group controlId="dash-unit" style={{ width: 140 }}>
        <Form.Label className="small fw-semibold mb-0">Unit</Form.Label>
        <Form.Control
          size="sm"
          value={spec.unit ?? ''}
          onChange={(e) => set('unit', e.target.value)}
          placeholder="each run’s"
        />
      </Form.Group>
    </div>
  );
}

function Variables({
  project,
  spec,
  update,
  sources,
}: {
  project: string;
  spec: DashboardSpec;
  update: Update;
  sources: SourceRun[];
}) {
  const variables = spec.variables ?? {};
  const names = Object.keys(variables);
  const set = (name: string, v: VariableSpec) =>
    update((d) => ({ ...d, variables: { ...d.variables, [name]: v } }));
  const add = () => {
    let n = 1;
    while (`choice${n === 1 ? '' : n}` in variables) n++;
    set(`choice${n === 1 ? '' : n}`, { options: ['a', 'b'] });
  };
  return (
    <details className="dash-edit-vars border rounded px-3 py-2 bg-white" open={names.length > 0}>
      <summary className="fw-semibold">
        Variables{' '}
        <span className="small text-muted fw-normal">
          (choices at the top; panels use them as $name)
        </span>
      </summary>
      {names.map((name) => (
        <VariableRow
          key={name}
          project={project}
          name={name}
          spec={variables[name]}
          sources={sources}
          onRename={(next) => {
            if (next && next !== name && !(next in variables))
              update((d) => renameVariable(d, name, next));
          }}
          onChange={(v) => set(name, v)}
          onRemove={() =>
            update((d) => {
              const rest = { ...d.variables };
              delete rest[name];
              return { ...d, variables: rest };
            })
          }
        />
      ))}
      <Button size="sm" variant="outline-secondary" className="my-2" onClick={add}>
        Add variable
      </Button>
    </details>
  );
}

function VariableRow({
  project,
  name,
  spec,
  sources,
  onRename,
  onChange,
  onRemove,
}: {
  project: string;
  name: string;
  spec: VariableSpec;
  sources: SourceRun[];
  onRename: (name: string) => void;
  onChange: (v: VariableSpec) => void;
  onRemove: () => void;
}) {
  const [typed, setTyped] = useState(name);
  const evaluations = useEvaluationNames(project);
  const fromRows = useSample(project, sources, spec.from?.evaluation)?.rows;
  const columns = fromRows ? groupColumns(fromRows) : [];
  const from = spec.from;
  return (
    <div className="dash-var-row d-flex flex-wrap gap-2 align-items-center py-2 border-bottom small">
      <Form.Group controlId={`var-${name}-name`} className="d-flex gap-1 align-items-center">
        <Form.Label className="mb-0">Name</Form.Label>
        <Form.Control
          size="sm"
          value={typed}
          style={{ width: 110 }}
          pattern="[A-Za-z_][A-Za-z0-9_]*"
          onChange={(e) => setTyped(e.target.value)}
          onBlur={() => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(typed) ? onRename(typed) : setTyped(name))}
        />
      </Form.Group>
      <Form.Group controlId={`var-${name}-label`} className="d-flex gap-1 align-items-center">
        <Form.Label className="mb-0">Label</Form.Label>
        <Form.Control
          size="sm"
          value={spec.label ?? ''}
          style={{ width: 130 }}
          placeholder={label(name)}
          onChange={(e) => onChange(omitEmpty({ ...spec, label: e.target.value }))}
        />
      </Form.Group>
      <Form.Group
        controlId={`var-${name}-choices-from`}
        className="d-flex gap-1 align-items-center"
      >
        <Form.Label className="mb-0">Choices from</Form.Label>
        <Form.Select
          size="sm"
          style={{ width: 'auto' }}
          value={from ? 'from' : 'options'}
          onChange={(e) =>
            onChange(
              e.target.value === 'from'
                ? omitEmpty({
                    ...spec,
                    options: undefined,
                    from: { evaluation: evaluations[0] ?? '', column: 'primary_series_key' },
                  })
                : omitEmpty({ ...spec, from: undefined, options: ['a', 'b'] })
            )
          }
        >
          <option value="options">a list</option>
          <option value="from">an evaluation’s results</option>
        </Form.Select>
      </Form.Group>
      {from ? (
        <>
          <Form.Select
            size="sm"
            style={{ width: 'auto' }}
            aria-label="Evaluation"
            value={from.evaluation}
            onChange={(e) => onChange({ ...spec, from: { ...from, evaluation: e.target.value } })}
          >
            {withCurrent(evaluations, from.evaluation).map((e) => (
              <option key={e}>{e}</option>
            ))}
          </Form.Select>
          <Form.Select
            size="sm"
            style={{ width: 'auto' }}
            aria-label="Column"
            value={from.column}
            onChange={(e) => onChange({ ...spec, from: { ...from, column: e.target.value } })}
          >
            {withCurrent(columns, from.column).map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Form.Select>
        </>
      ) : (
        <Form.Group
          controlId={`var-${name}-options`}
          className="d-flex gap-1 align-items-center flex-grow-1"
          style={{ minWidth: 200 }}
        >
          <Form.Label className="mb-0">Options</Form.Label>
          <Form.Control
            size="sm"
            value={(spec.options ?? []).join(', ')}
            onChange={(e) =>
              onChange({
                ...spec,
                options: e.target.value
                  .split(',')
                  .map((o) => o.trim())
                  .filter(Boolean),
              })
            }
            placeholder="kling_gupta_efficiency, nash_sutcliffe_efficiency"
          />
        </Form.Group>
      )}
      <Form.Group controlId={`var-${name}-default`} className="d-flex gap-1 align-items-center">
        <Form.Label className="mb-0">Default</Form.Label>
        <Form.Control
          size="sm"
          style={{ width: 110 }}
          value={Array.isArray(spec.default) ? spec.default.join(', ') : (spec.default ?? '')}
          onChange={(e) => onChange(omitEmpty({ ...spec, default: e.target.value }))}
        />
      </Form.Group>
      <Form.Check
        id={`var-multi-${name}`}
        label="several"
        checked={Boolean(spec.multi)}
        onChange={(e) => onChange(omitEmpty({ ...spec, multi: e.target.checked || undefined }))}
      />
      <Button variant="link" size="sm" className="text-danger" onClick={onRemove}>
        Remove
      </Button>
    </div>
  );
}

// -- a panel's form ----------------------------------------------------------------------------

/** ``list``, with ``value`` added when it isn't there (so a select shows what the spec says). */
function withCurrent(list: string[], value: string | undefined): string[] {
  return value && !list.includes(value) ? [value, ...list] : list;
}

function useEvaluationNames(project: string): string[] {
  const q = useEvaluations(project);
  return useMemo(() => (q.data ?? []).map((e) => e.slug), [q.data]);
}

function useDatasetNames(project: string): string[] {
  const own = useDatasets(project);
  const pub = useDatasets('public');
  return [
    ...(project === 'public' ? [] : (own.data ?? []).map((d) => d.name)),
    ...(pub.data ?? []).map((d) => `public.${d.name}`),
  ];
}

interface Sample {
  rows: Row[];
  /** The column a map places rows by, if any. */
  place: string | null;
}

/** An evaluation's latest results (the ones its panels show): its columns and their values. */
function useSample(
  project: string,
  sources: SourceRun[],
  evaluation: string | undefined
): Sample | undefined {
  const run = sources.find((s) => s.evaluation === evaluation)?.run_id;
  const q = useQuery({
    // The panels' own read of the run, so the form doesn't read it again.
    queryKey: ['dashboard-results', `${project}|${run}|`],
    queryFn: () => fetchResults(project, run!),
    enabled: Boolean(run),
    staleTime: Infinity,
  });
  return useMemo(() => {
    if (!q.data) return undefined;
    const rows = q.data.rows;
    return {
      rows,
      place: groupColumns(rows).includes('primary_series_key') ? 'primary_series_key' : null,
    };
  }, [q.data]);
}

/** The types whose source may be time series values rather than an evaluation's results. */
const VALUES_TYPES = new Set<PanelType>(['line', 'scatter', 'table']);

function PanelForm({
  project,
  spec,
  panel,
  sources,
  onChange,
  onShare,
  onClose,
}: {
  project: string;
  spec: DashboardSpec;
  panel: PanelSpec;
  sources: SourceRun[];
  onChange: (p: PanelSpec) => void;
  /** Choose ``column`` with a page variable (a new one, or ``variable``) rather than on the panel. */
  onShare: (column: string, evaluation: string, variable?: string) => void;
  onClose: () => void;
}) {
  const evaluations = useEvaluationNames(project);
  const datasets = useDatasetNames(project);
  const evaluation =
    panel.source && 'evaluation' in panel.source ? panel.source.evaluation : undefined;
  const sample = useSample(project, sources, evaluation);
  const rows = sample?.rows;
  const groups = rows ? groupColumns(rows) : [];
  const metrics = rows ? metricColumns(rows, groups) : [];
  const vars = Object.keys(spec.variables ?? {}).map((v) => `$${v}`);
  const set = (change: Partial<PanelSpec>) => onChange(omitEmpty({ ...panel, ...change }));
  const values = panel.source && 'values' in panel.source ? panel.source.values : null;
  const sourceKind = panel.type === 'text' ? 'none' : values ? 'values' : 'evaluation';
  const [id, setId] = useState(panel.id);
  const missing = evaluation && !sources.find((s) => s.evaluation === evaluation)?.run_id;
  const observed = datasets.includes('public.usgs_inst_streamflow')
    ? 'public.usgs_inst_streamflow'
    : datasets[0];

  return (
    <aside
      className="dash-drawer bg-white border rounded p-3 d-flex flex-column gap-2"
      aria-label={`Panel ${panel.id}`}
    >
      <div className="d-flex justify-content-between align-items-center">
        <strong>Panel</strong>
        <Button size="sm" onClick={onClose}>
          Done
        </Button>
      </div>
      <Field label="Type">
        <Form.Select
          size="sm"
          value={panel.type}
          onChange={(e) => {
            const type = e.target.value as PanelType;
            // Keys only some types have go; so does a values source on a type that needs results.
            const only = {
              select: type === 'map' ? panel.select : undefined,
              color: type === 'map' ? panel.color : undefined,
              over: type === 'cdf' ? panel.over : undefined,
              value: type === 'stat' ? panel.value : undefined,
            };
            const results = evaluations[0] ? { evaluation: evaluations[0] } : undefined;
            const source =
              panel.source && !(!VALUES_TYPES.has(type) && 'values' in panel.source)
                ? panel.source
                : results;
            set(
              type === 'text'
                ? { type, ...only, source: undefined, text: panel.text ?? '## Notes' }
                : { type, ...only, text: undefined, source }
            );
          }}
        >
          {TYPES.map((t) => (
            <option key={t.type} value={t.type}>
              {t.name}
            </option>
          ))}
        </Form.Select>
      </Field>
      <Field label="Title">
        <Form.Control
          size="sm"
          value={panel.title ?? ''}
          onChange={(e) => set({ title: e.target.value })}
          placeholder="e.g. $metric by gage"
        />
      </Field>
      <Field label="ID">
        <Form.Control
          size="sm"
          value={id}
          onChange={(e) => setId(e.target.value)}
          onBlur={() =>
            /^[A-Za-z0-9_.-]+$/.test(id) &&
            !(spec.panels ?? []).some((p) => p.id === id && p !== panel)
              ? set({ id })
              : setId(panel.id)
          }
        />
      </Field>

      {panel.type === 'text' && (
        <Field label="Text (Markdown)">
          <Form.Control
            as="textarea"
            size="sm"
            rows={8}
            value={panel.text ?? ''}
            onChange={(e) => set({ text: e.target.value })}
          />
        </Field>
      )}

      {sourceKind !== 'none' && (
        <Field label="Shows">
          <Form.Select
            size="sm"
            value={sourceKind}
            onChange={(e) =>
              set({
                source:
                  e.target.value === 'values'
                    ? { values: { primary: observed, secondary: [], series: vars[0] ?? '' } }
                    : evaluations[0]
                      ? { evaluation: evaluations[0] }
                      : undefined,
                type: e.target.value === 'values' ? 'line' : panel.type,
              })
            }
            disabled={panel.type !== 'line' && sourceKind === 'evaluation'}
          >
            <option value="evaluation">an evaluation’s results</option>
            <option value="values">time series values (hydrograph)</option>
          </Form.Select>
        </Field>
      )}

      {sourceKind === 'evaluation' && (
        <>
          <Field label="Evaluation">
            <Form.Select
              size="sm"
              value={evaluation ?? ''}
              onChange={(e) => set({ source: { evaluation: e.target.value } })}
            >
              {withCurrent(evaluations, evaluation).map((e) => (
                <option key={e}>{e}</option>
              ))}
            </Form.Select>
          </Field>
          {missing && (
            <p className="small text-muted mb-0">
              It has no succeeded run yet, so its columns aren’t known.
            </p>
          )}
          {(panel.type === 'line' || panel.type === 'bar' || panel.type === 'scatter') && (
            <>
              <Field label={panel.type === 'bar' ? 'Categories (x)' : 'Across (x)'}>
                <Choice
                  value={panel.x}
                  options={panel.type === 'scatter' ? metrics : groups}
                  vars={vars}
                  onChange={(x) => set({ x })}
                />
              </Field>
              {panel.type === 'scatter' ? (
                <Field label="Up (y)">
                  <Choice
                    value={typeof panel.y === 'string' ? panel.y : panel.y?.[0]}
                    options={metrics}
                    vars={vars}
                    onChange={(y) => set({ y })}
                  />
                </Field>
              ) : (
                <Field label="Metrics (y)" group>
                  <Several
                    value={Array.isArray(panel.y) ? panel.y : panel.y ? [panel.y] : []}
                    options={[...vars, ...metrics]}
                    onChange={(ys) => set({ y: ys.length === 1 ? ys[0] : ys })}
                  />
                </Field>
              )}
              <Field label="Lines or colours by">
                <Choice
                  value={panel.series}
                  options={groups}
                  vars={vars}
                  onChange={(series) => set({ series })}
                />
              </Field>
              {panel.type === 'line' && (
                <Form.Check
                  id={`interval-${panel.id}`}
                  className="small"
                  label="bootstrap bands, when the results have them"
                  checked={panel.interval !== false}
                  onChange={(e) => set({ interval: e.target.checked ? undefined : false })}
                />
              )}
            </>
          )}
          {panel.type === 'cdf' && (
            <>
              <Field label="Metric (x)">
                <Choice
                  value={panel.x}
                  options={metrics}
                  vars={vars}
                  onChange={(x) => set({ x })}
                />
              </Field>
              <Field label="Curves by">
                <Choice
                  value={panel.series}
                  options={groups}
                  vars={vars}
                  onChange={(series) => set({ series })}
                />
              </Field>
              <Field label="Each curve pools (default: the gage)" group>
                <Several
                  value={panel.over ?? []}
                  options={groups}
                  onChange={(over) => set({ over: over.length ? over : undefined })}
                />
              </Field>
              <RangeChecks panel={panel} set={set} />
            </>
          )}
          {panel.type === 'map' && (
            <>
              <Field label="Colour by">
                <Choice
                  value={panel.color}
                  options={metrics}
                  vars={vars}
                  onChange={(color) => set({ color })}
                />
              </Field>
              <RangeChecks panel={panel} set={set} />
              <Field label="Clicking a place chooses">
                <Form.Select
                  size="sm"
                  value={panel.select ?? ''}
                  onChange={(e) => set({ select: e.target.value || undefined })}
                >
                  <option value="">nothing (it shows the place’s values)</option>
                  {withCurrent(vars, panel.select).map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </Form.Select>
              </Field>
              {panel.select &&
                panel.where &&
                Object.values(panel.where).flat().includes(panel.select) && (
                  <p className="small text-muted mb-0">
                    This map also keeps only rows of {panel.select}, so it shows just the chosen
                    place.
                  </p>
                )}
            </>
          )}
          {panel.type === 'table' && (
            <>
              <Field label="Columns" group>
                <Several
                  value={panel.columns ?? []}
                  options={[...groups, ...metrics]}
                  onChange={(columns) => set({ columns })}
                  hint="all, when none are chosen"
                />
              </Field>
              <Field label="Sort by" group>
                <span className="d-flex gap-1">
                  <Choice
                    value={panel.sort ? Object.keys(panel.sort)[0] : undefined}
                    options={[...groups, ...metrics]}
                    vars={vars}
                    onChange={(c) =>
                      set({
                        sort: c
                          ? { [c]: panel.sort ? Object.values(panel.sort)[0] : 'desc' }
                          : undefined,
                      })
                    }
                  />
                  {panel.sort && (
                    <Form.Select
                      size="sm"
                      aria-label="Direction"
                      value={Object.values(panel.sort)[0]}
                      onChange={(e) =>
                        set({
                          sort: {
                            [Object.keys(panel.sort ?? {})[0]]: e.target.value as 'asc' | 'desc',
                          },
                        })
                      }
                    >
                      <option value="desc">highest first</option>
                      <option value="asc">lowest first</option>
                    </Form.Select>
                  )}
                </span>
              </Field>
              <Field label="At most (rows)">
                <Form.Control
                  size="sm"
                  type="number"
                  min={1}
                  value={panel.limit ?? ''}
                  onChange={(e) =>
                    set({ limit: e.target.value ? Number(e.target.value) : undefined })
                  }
                />
              </Field>
            </>
          )}
          {panel.type === 'stat' && (
            <Field label="Number" group>
              <span className="d-flex gap-1 align-items-center">
                <Form.Select
                  size="sm"
                  aria-label="Reduce"
                  style={{ width: 'auto' }}
                  value={panel.value?.reduce ?? 'median'}
                  onChange={(e) =>
                    set({
                      value: {
                        ...panel.value,
                        column: panel.value?.column ?? '',
                        reduce: e.target.value as 'median',
                      },
                    })
                  }
                >
                  {['median', 'mean', 'min', 'max', 'sum', 'count', 'first'].map((r) => (
                    <option key={r}>{r}</option>
                  ))}
                </Form.Select>
                of
                <Choice
                  value={panel.value?.column}
                  options={metrics}
                  vars={vars}
                  onChange={(column) =>
                    set({ value: column ? omitEmpty({ ...panel.value, column }) : undefined })
                  }
                />
              </span>
            </Field>
          )}
          {panel.type === 'stat' && panel.value && (
            <Field label="Pooled over" group>
              <Several
                value={
                  panel.value.over ??
                  (groups.includes('primary_series_key') ? ['primary_series_key'] : [])
                }
                options={groups}
                onChange={(over) => panel.value && set({ value: { ...panel.value, over } })}
                hint="the number is over these; anything else that varies is chosen on the panel"
              />
            </Field>
          )}
          {rows && evaluation && (
            <Left
              spec={spec}
              panel={panel}
              rows={rows}
              place={panel.type === 'map' ? (sample?.place ?? null) : null}
              onFix={(column, value) => set({ where: { ...panel.where, [column]: value } })}
              onShare={(column, variable) => onShare(column, evaluation, variable)}
            />
          )}
          <Field label="Keep rows where" group>
            <WhereForm
              where={panel.where}
              columns={groups}
              vars={vars}
              onChange={(where) => set({ where })}
            />
          </Field>
          <Field label="Keep values in range" group>
            <RangeForm
              where={panel.where}
              columns={metrics}
              vars={vars}
              onChange={(where) => set({ where })}
            />
          </Field>
        </>
      )}

      {values && (
        <ValuesForm
          datasets={datasets}
          values={values}
          onChange={(v) => set({ source: { values: v } })}
        />
      )}

      {panel.type !== 'text' && (
        <Field label="Unit">
          <Form.Control
            size="sm"
            value={panel.unit ?? ''}
            onChange={(e) => set({ unit: e.target.value })}
            placeholder={spec.unit ?? 'the results’'}
          />
        </Field>
      )}
      <datalist id="dash-vars">
        {vars.map((v) => (
          <option key={v} value={v}>
            {v}
          </option>
        ))}
      </datalist>
    </aside>
  );
}

/** What a panel still chooses itself (it varies within a mark), with ways to fix or share each. */
function Left({
  spec,
  panel,
  rows,
  place,
  onFix,
  onShare,
}: {
  spec: DashboardSpec;
  panel: PanelSpec;
  rows: Row[];
  place: string | null;
  onFix: (column: string, value: string) => void;
  onShare: (column: string, variable?: string) => void;
}) {
  const left = unpinned(rows, panel, {}, place);
  if (!left.length) return null;
  const marks: Record<string, string> = { line: 'point', bar: 'bar', map: 'place', stat: 'number' };
  const mark = marks[panel.type] ?? 'mark';
  return (
    <fieldset className="dash-left border rounded px-2 py-1 small">
      <legend className="visually-hidden">Chosen on the panel</legend>
      <p className="text-muted mb-1">
        These vary within each {mark}, so the panel offers a choice of each. Fix one here, or choose
        it at the top of the page for every panel:
      </p>
      {left.map((column) => {
        const values = [...new Set(rows.map((r) => cellText(r[column])))].sort();
        const existing = Object.entries(spec.variables ?? {}).find(
          ([, v]) => v.from?.column === column
        )?.[0];
        return (
          <div key={column} className="d-flex gap-1 align-items-center my-1">
            <code>{column}</code>
            <Form.Select
              size="sm"
              style={{ width: 'auto' }}
              aria-label={`Fix ${column}`}
              value=""
              onChange={(e) => e.target.value && onFix(column, e.target.value)}
            >
              <option value="">fix to…</option>
              {values.map((v) => (
                <option key={v}>{v}</option>
              ))}
            </Form.Select>
            <Button variant="link" size="sm" onClick={() => onShare(column, existing)}>
              {existing ? `use $${existing}` : 'make a variable'}
            </Button>
          </div>
        );
      })}
    </fieldset>
  );
}

/** A labelled control; ``group`` for several controls (checkboxes, a select and an input). */
function Field({
  label: text,
  group,
  children,
}: {
  label: string;
  group?: boolean;
  children: ReactNode;
}) {
  if (group)
    return (
      <fieldset className="dash-field">
        <legend className="small text-muted mb-0 fs-6">{text}</legend>
        {children}
      </fieldset>
    );
  return (
    <label className="dash-field">
      <span className="small text-muted">{text}</span>
      {children}
    </label>
  );
}

/** One column (or variable), or automatic. */
function Choice({
  value,
  options,
  vars,
  onChange,
}: {
  value?: string;
  options: string[];
  vars: string[];
  onChange: (v: string | undefined) => void;
}) {
  const all = withCurrent([...options, ...vars], value);
  return (
    <Form.Select
      size="sm"
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value || undefined)}
    >
      <option value="">(automatic)</option>
      {all.map((o) => (
        <option key={o} value={o}>
          {o.startsWith('$') ? `${o} (variable)` : o}
        </option>
      ))}
    </Form.Select>
  );
}

/** Several columns, in the order chosen. */
function Several({
  value,
  options,
  onChange,
  hint,
}: {
  value: string[];
  options: string[];
  onChange: (v: string[]) => void;
  hint?: string;
}) {
  const all = [...value.filter((v) => !options.includes(v)), ...options];
  return (
    <div className="dash-several border rounded px-2 py-1">
      {all.map((o) => (
        <Form.Check
          key={o}
          id={`several-${o}`}
          className="small"
          label={o.startsWith('$') ? `${o} (variable)` : o}
          checked={value.includes(o)}
          onChange={(e) =>
            onChange(e.target.checked ? [...value, o] : value.filter((v) => v !== o))
          }
        />
      ))}
      {!all.length && (
        <span className="small text-muted">No columns yet{hint ? `: ${hint}` : ''}.</span>
      )}
      {hint && all.length > 0 && <span className="small text-muted">{hint}</span>}
    </div>
  );
}

/** A CDF's or map's options: from/to boxes and a slider (by percentile) on its metric. */
function RangeChecks({
  panel,
  set,
}: {
  panel: PanelSpec;
  set: (change: Partial<PanelSpec>) => void;
}) {
  return (
    <>
      <Form.Check
        id={`range-boxes-${panel.id}`}
        className="small"
        label="from/to boxes that leave out values while viewing"
        checked={panel.range_boxes === true}
        onChange={(e) => set({ range_boxes: e.target.checked || undefined })}
      />
      <Form.Check
        id={`range-slider-${panel.id}`}
        className="small"
        label="a slider for the same range (by percentile)"
        checked={panel.range_slider === true}
        onChange={(e) => set({ range_slider: e.target.checked || undefined })}
      />
    </>
  );
}

function WhereForm({
  where,
  columns,
  vars,
  onChange,
}: {
  where?: Where;
  columns: string[];
  vars: string[];
  onChange: (w: Where | undefined) => void;
}) {
  const entries = Object.entries(where ?? {}).filter(
    (e): e is [string, string | string[]] => !isBounds(e[1])
  );
  const write = (next: [string, string | string[]][]) => onChange(rewrite(where, false, next));
  const free = columns.filter((c) => !(c in (where ?? {})));
  return (
    <div className="d-flex flex-column gap-1">
      {entries.map(([column, value], i) => (
        <span key={column} className="d-flex gap-1 align-items-center small">
          <code>{column}</code> =
          <Form.Control
            size="sm"
            list="dash-vars"
            value={Array.isArray(value) ? value.join(', ') : value}
            onChange={(e) => {
              const parts = e.target.value.split(',').map((s) => s.trim());
              const v = parts.length > 1 ? parts : e.target.value;
              write(entries.map((en, j) => (j === i ? [column, v] : en)));
            }}
          />
          <Button variant="link" size="sm" onClick={() => write(entries.filter((_, j) => j !== i))}>
            remove
          </Button>
        </span>
      ))}
      {free.length > 0 && (
        <Form.Select
          size="sm"
          value=""
          aria-label="Add a filter"
          onChange={(e) => e.target.value && write([...entries, [e.target.value, vars[0] ?? '']])}
        >
          <option value="">add a filter…</option>
          {free.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </Form.Select>
      )}
    </div>
  );
}

/** Ranges on metrics (``where: {kge: {min: -10}}``): rows outside them are left out. */
function RangeForm({
  where,
  columns,
  vars,
  onChange,
}: {
  where?: Where;
  columns: string[];
  vars: string[];
  onChange: (w: Where | undefined) => void;
}) {
  const entries = Object.entries(where ?? {}).filter((e): e is [string, Bounds] => isBounds(e[1]));
  const write = (next: [string, Bounds][]) => onChange(rewrite(where, true, next));
  const edit = (i: number, side: 'min' | 'max', text: string) =>
    write(
      entries.map(([c, b], j): [string, Bounds] =>
        j === i ? [c, omitEmpty({ ...b, [side]: typedBound(text) })] : [c, b]
      )
    );
  const free = columns.filter((c) => !(c in (where ?? {})));
  return (
    <div className="d-flex flex-column gap-1">
      {entries.map(([column, b], i) => (
        <span key={column} className="d-flex gap-1 align-items-center small">
          <code>{column}</code> from
          <Form.Control
            size="sm"
            list="dash-vars"
            value={b.min ?? ''}
            placeholder="min"
            aria-label={`${column} from`}
            onChange={(e) => edit(i, 'min', e.target.value)}
          />
          to
          <Form.Control
            size="sm"
            list="dash-vars"
            value={b.max ?? ''}
            placeholder="max"
            aria-label={`${column} to`}
            onChange={(e) => edit(i, 'max', e.target.value)}
          />
          <Button variant="link" size="sm" onClick={() => write(entries.filter((_, j) => j !== i))}>
            remove
          </Button>
        </span>
      ))}
      {free.length > 0 && (
        <Form.Select
          size="sm"
          value=""
          aria-label="Add a range"
          onChange={(e) => e.target.value && write([...entries, [e.target.value, {}]])}
        >
          <option value="">add a range…</option>
          {free.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </Form.Select>
      )}
      {vars.length > 0 && (
        <span className="small text-muted">a bound may be a number or a variable</span>
      )}
    </div>
  );
}

function ValuesForm({
  datasets,
  values,
  onChange,
}: {
  datasets: string[];
  values: ValuesSpec;
  onChange: (v: ValuesSpec) => void;
}) {
  const set = (change: Partial<ValuesSpec>) => onChange(omitEmpty({ ...values, ...change }));
  const secondary = Array.isArray(values.secondary)
    ? values.secondary
    : values.secondary
      ? [values.secondary]
      : [];
  return (
    <>
      <Field label="Primary (usually observations)">
        <Form.Select
          size="sm"
          value={values.primary ?? ''}
          onChange={(e) => set({ primary: e.target.value || undefined })}
        >
          <option value="">(none)</option>
          {withCurrent(datasets, values.primary).map((d) => (
            <option key={d}>{d}</option>
          ))}
        </Form.Select>
      </Field>
      <Field label="Secondary" group>
        <Several
          value={secondary}
          options={datasets.filter((d) => d !== values.primary)}
          onChange={(p) => set({ secondary: p })}
        />
      </Field>
      <Field label="Matched through (a crosswalk)">
        <Form.Select
          size="sm"
          value={values.relation ?? ''}
          onChange={(e) =>
            set({
              relation: e.target.value || undefined,
              on_attribute: e.target.value ? undefined : values.on_attribute,
            })
          }
        >
          <option value="">(none)</option>
          {withCurrent(datasets, values.relation).map((d) => (
            <option key={d}>{d}</option>
          ))}
        </Form.Select>
      </Field>
      {!values.relation && (
        <Field label="…or on a series attribute">
          <Form.Control
            size="sm"
            value={values.on_attribute ?? ''}
            onChange={(e) => set({ on_attribute: e.target.value })}
            placeholder="e.g. series_key"
          />
        </Field>
      )}
      <Field label="Series (primary key)">
        <Form.Control
          size="sm"
          list="dash-vars"
          value={values.series}
          onChange={(e) => set({ series: e.target.value })}
          placeholder="$gage"
        />
      </Field>
      <Field label="Period (back from the record’s end)">
        <Form.Control
          size="sm"
          value={values.period ?? ''}
          onChange={(e) => set({ period: e.target.value })}
          placeholder="P30D"
        />
      </Field>
      <Field label="Forecast issues">
        <Form.Control
          size="sm"
          type="number"
          min={1}
          max={20}
          value={values.issues ?? 1}
          onChange={(e) => set({ issues: Number(e.target.value) || undefined })}
        />
      </Field>
    </>
  );
}
