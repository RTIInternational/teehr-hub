/**
 * A dashboard drawn (VeriRace's ``DashboardView``): its variables as controls (their
 * choices in the page's address), then its panels on a 12-column grid. Every (run, unit)
 * the variables and panels read is fetched once and kept for the session (a run's
 * results never change), shared by every panel that reads it; filtering and reducing
 * happen here. An editor passes ``grid`` to place the panels itself and ``tools`` for
 * each panel's buttons.
 */

import { useQueries, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { memo, useCallback, useMemo, useState, type ReactNode } from 'react';
import { Form } from 'react-bootstrap';
import { Link, useSearchParams } from 'react-router-dom';

import DataTable, { type Column } from '@/shared/components/DataTable';
import type { LayerTiles } from '@/shared/pmtiles';
import type { Row } from '@/shared/v1';

import { ErrorAlert, Loading } from '../../components/common';
import { took } from '../../format';
import { axisRange, RANGE_MODES, type RangeMode } from '../model/colorScale';
import {
  cdfColumn,
  cdfCurves,
  choose,
  describeRange,
  fill,
  filterRows,
  groupColumns,
  linesOf,
  markdown,
  plotRows,
  pooled,
  reduce,
  resolveWhere,
  sortRows,
  splitWhere,
  unpinned,
  type Block,
  type Choices,
  type DashboardSpec,
  type Inline,
  type PanelSpec,
  type ValuesSpec,
  type VariableSpec,
} from '../model/dashboard';
import { cdfFigure, scatterFigure, type Theme } from '../model/figures';
import { cellText, decimalsFor, kindOf, label, show } from '../model/format';
import { facets } from '../model/results';
import {
  fetchPlaces,
  fetchResults,
  fetchValues,
  type Places,
  type Results,
  type SourceRun,
} from '../queries';
import { BarChart, LineChart } from './Chart';
import { Plot } from './Plot';
import { geometryKey, ResultsMap } from './ResultsMap';
import { useLatest } from './useLatest';
import { keepInRange, useHeight, useValueRanges, ValueRange } from './ValueRange';

/** Height of one grid row, in pixels (a panel's ``h`` counts these). */
export const ROW = 44;
export const GAP = 12;

/** Where a dashboard's rows come from: its project and the run each evaluation shows. */
export interface Data {
  project: string;
  sources: SourceRun[];
}

/** One read of results: which run, in which unit. */
interface ResultsRead {
  key: string;
  runId: string;
  finishedAt: string | null;
  unit?: string;
}

function resultsRead(
  data: Data,
  evaluation: string,
  pinned: string | undefined,
  unit?: string
): ResultsRead | null {
  const source = data.sources.find((s) => s.evaluation === evaluation);
  const runId = pinned ?? source?.run_id ?? null;
  if (!runId) return null;
  return {
    key: `${data.project}|${runId}|${unit ?? ''}`,
    runId,
    finishedAt: pinned ? null : (source?.finished_at ?? null),
    unit,
  };
}

/** One panel, drawn: for an editor's grid to place. */
export interface Cell {
  panel: PanelSpec;
  node: ReactNode;
}

export function DashboardView({
  spec,
  data,
  grid,
  tools,
}: {
  spec: DashboardSpec;
  data: Data;
  grid?: (cells: Cell[]) => ReactNode;
  tools?: (panel: PanelSpec) => ReactNode;
}) {
  const [params, setParams] = useSearchParams();
  const client = useQueryClient();
  const variables = useMemo(() => spec.variables ?? {}, [spec.variables]);
  const panels = useMemo(() => spec.panels ?? [], [spec.panels]);
  const reads = useMemo(() => {
    const out = new Map<string, ResultsRead>();
    const add = (r: ResultsRead | null) => r && out.set(r.key, r);
    for (const v of Object.values(variables))
      if (v.from) add(resultsRead(data, v.from.evaluation, undefined));
    for (const p of panels) {
      if (p.source && 'evaluation' in p.source)
        add(resultsRead(data, p.source.evaluation, p.source.run, p.unit ?? spec.unit));
    }
    return [...out.values()];
  }, [variables, panels, data, spec.unit]);
  const queries = useQueries({
    queries: reads.map((r) => ({
      queryKey: ['dashboard-results', r.key],
      queryFn: () => fetchResults(data.project, r.runId, r.unit),
      staleTime: Infinity,
    })),
  });
  // Where each mapped evaluation's results are (its primary dataset's places).
  const mapped = useMemo(
    () => [
      ...new Set(
        panels.flatMap((p) =>
          p.type === 'map' && p.source && 'evaluation' in p.source ? [p.source.evaluation] : []
        )
      ),
    ],
    [panels]
  );
  const placeQueries = useQueries({
    queries: mapped.map((evaluation) => ({
      queryKey: ['dashboard-places', data.project, evaluation],
      queryFn: () => fetchPlaces(client, data.project, evaluation),
      staleTime: Infinity,
    })),
  });
  const placesOf = new Map(mapped.map((e, i) => [e, placeQueries[i]]));
  const results = new Map(reads.map((r, i) => [r.key, queries[i]]));
  const rowsOf = (evaluation: string) => {
    const r = resultsRead(data, evaluation, undefined);
    return r ? results.get(r.key)?.data?.rows : undefined;
  };
  const picked: Choices = Object.fromEntries(
    Object.keys(variables).map((n) => [n, params.getAll(n)])
  );
  const { choices, options } = choose(variables, rowsOf, picked);
  const pickNow = (name: string, values: string[]) => {
    const next = new URLSearchParams(params);
    next.delete(name);
    for (const v of values) next.append(name, v);
    setParams(next, { replace: true });
  };
  // One function for good, so panels that don't change needn't draw again (PanelBody).
  const pickRef = useLatest(pickNow);
  const pick = useCallback(
    (name: string, values: string[]) => pickRef.current(name, values),
    [pickRef]
  );
  return (
    <div className="dashboard">
      {Object.keys(variables).length > 0 && (
        <div className="dash-vars">
          {Object.entries(variables).map(([name, v]) => (
            <VariableControl
              key={name}
              name={name}
              spec={v}
              options={options[name]}
              chosen={choices[name]}
              onPick={(vs) => pick(name, vs)}
            />
          ))}
        </div>
      )}
      {(grid ?? cssGrid)(
        panels.map((p) => {
          const unit = p.unit ?? spec.unit;
          const evaluation = p.source && 'evaluation' in p.source ? p.source : null;
          const r = evaluation
            ? resultsRead(data, evaluation.evaluation, evaluation.run, unit)
            : null;
          const live = evaluation
            ? data.sources.find((s) => s.evaluation === evaluation.evaluation)
            : undefined;
          return {
            panel: p,
            node: (
              <PanelFrame
                key={p.id}
                panel={p}
                choices={choices}
                project={data.project}
                read={r}
                live={live}
                tools={tools?.(p)}
              >
                <PanelBody
                  panel={p}
                  choices={choices}
                  data={data}
                  read={r}
                  query={r ? results.get(r.key) : undefined}
                  places={evaluation ? placesOf.get(evaluation.evaluation)?.data : undefined}
                  unit={unit}
                  height={panelHeight(p)}
                  onChoose={pick}
                />
              </PanelFrame>
            ),
          };
        })
      )}
    </div>
  );
}

/** The page's grid: each panel at its place, in CSS grid rows of :data:`ROW` pixels. */
function cssGrid(cells: Cell[]): ReactNode {
  return (
    <div className="dash-grid" style={{ gridAutoRows: `${ROW}px`, gap: `${GAP}px` }}>
      {cells.map((c) => c.node)}
    </div>
  );
}

/** Pixels for a panel's content: its rows, less the title and footer. */
function panelHeight(p: PanelSpec): number {
  return Math.max(120, p.layout.h * ROW + (p.layout.h - 1) * GAP - 68);
}

function VariableControl({
  name,
  spec,
  options,
  chosen,
  onPick,
}: {
  name: string;
  spec: VariableSpec;
  options: string[];
  chosen: string[];
  onPick: (values: string[]) => void;
}) {
  const text = spec.label ?? label(name);
  if (spec.multi) {
    return (
      <details className="dash-multi">
        <summary className="small">
          {text}: <strong>{chosen.length ? chosen.join(', ') : 'none'}</strong>
        </summary>
        <div className="dash-multi-options">
          {options.map((o) => (
            <Form.Check
              key={o}
              id={`var-${name}-${o}`}
              label={o}
              checked={chosen.includes(o)}
              onChange={(e) =>
                onPick(e.target.checked ? [...chosen, o] : chosen.filter((c) => c !== o))
              }
            />
          ))}
        </div>
      </details>
    );
  }
  return (
    <Form.Group controlId={`var-${name}`} className="d-flex flex-column gap-1">
      <Form.Label className="small fw-semibold text-secondary mb-0">{text}</Form.Label>
      <Form.Select
        size="sm"
        value={chosen[0] ?? ''}
        onChange={(e) => onPick([e.target.value])}
        disabled={!options.length}
        style={{ minWidth: 180 }}
      >
        {options.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </Form.Select>
    </Form.Group>
  );
}

function PanelFrame({
  panel,
  choices,
  project,
  read,
  live,
  tools,
  children,
}: {
  panel: PanelSpec;
  choices: Choices;
  project: string;
  read: ResultsRead | null;
  live?: SourceRun;
  tools?: ReactNode;
  children: ReactNode;
}) {
  const { x, y, w, h } = panel.layout;
  const pinned = panel.source && 'evaluation' in panel.source && panel.source.run;
  const title = panel.title ? fill(panel.title, choices) : undefined;
  return (
    <section
      className={`dash-panel dash-${panel.type}`}
      style={{
        gridColumn: `${x + 1} / span ${w}`,
        gridRow: `${y + 1} / span ${h}`,
        ['--panel-h' as string]: `${h * ROW + (h - 1) * GAP}px`,
      }}
      aria-label={title ?? panel.id}
    >
      {tools ? (
        <div className="panel-bar d-flex align-items-baseline gap-2">
          <h3 className="panel-grip flex-grow-1 text-truncate" title="Drag to move">
            {title ?? <span className="text-muted">{panel.id}</span>}
          </h3>
          {tools}
        </div>
      ) : (
        title && <h3>{title}</h3>
      )}
      <div className="panel-body">{children}</div>
      {panel.source && 'evaluation' in panel.source && (
        <p className="panel-foot">
          {panel.source.evaluation}
          {read && (
            <>
              {' · '}
              <Link to={`/projects/${project}/runs/${read.runId}`}>
                run {read.runId.slice(0, 8)}
              </Link>
              {pinned
                ? ' (pinned)'
                : read.finishedAt
                  ? ` · ${took(read.finishedAt, new Date().toISOString())} ago`
                  : ''}
              {!pinned &&
                live &&
                live.run_version != null &&
                live.run_version < live.evaluation_version && (
                  <>
                    {' '}
                    · from v{live.run_version}; v{live.evaluation_version} hasn’t run yet
                  </>
                )}
            </>
          )}
        </p>
      )}
    </section>
  );
}

interface BodyProps {
  panel: PanelSpec;
  choices: Choices;
  data: Data;
  read: ResultsRead | null;
  query: UseQueryResult<Results> | undefined;
  places: Places | null | undefined;
  unit?: string;
  height: number;
  onChoose: (name: string, values: string[]) => void;
}

/** What a panel's body draws from, as a string (its spec less title and layout, the
 * choices, which run, the unit, the height): editing re-parses the spec on each key. */
function bodyKey(p: BodyProps): string {
  const { title: _title, layout: _layout, ...panel } = p.panel;
  return JSON.stringify([
    panel,
    p.choices,
    p.data.project,
    p.read?.key ?? null,
    p.unit ?? null,
    p.height,
  ]);
}

/** A panel's body, drawn again only when what it shows changes. */
const PanelBody = memo(
  PanelBodyNow,
  (a, b) =>
    a.query?.data === b.query?.data &&
    a.query?.status === b.query?.status &&
    a.query?.error === b.query?.error &&
    a.places === b.places &&
    a.onChoose === b.onChoose &&
    bodyKey(a) === bodyKey(b)
);

function PanelBodyNow({
  panel,
  choices,
  data,
  read,
  query,
  places,
  unit,
  height,
  onChoose,
}: BodyProps) {
  if (panel.type === 'text') return <Markdown blocks={markdown(fill(panel.text ?? '', choices))} />;
  if (!panel.source) return null;
  if ('values' in panel.source)
    return (
      <Hydrograph
        project={data.project}
        panel={panel}
        spec={panel.source.values}
        choices={choices}
        unit={unit}
        height={height}
      />
    );
  if (!read)
    return (
      <p className="text-muted small">
        {panel.source.evaluation} hasn’t a succeeded run yet (or isn’t saved).
      </p>
    );
  if (!query || query.isPending) return <Loading />;
  if (query.isError) return <ErrorAlert error={query.error} />;
  const { equal, ranges } = splitWhere(resolveWhere(panel.where, choices));
  const matched = filterRows(query.data.rows, equal);
  const rows = filterRows(matched, ranges);
  if (rows.length === 0) return <p className="text-muted small">No results match.</p>;
  const left = matched.length - rows.length;
  const note = left > 0 && (
    <p className="text-muted small panel-note">
      {left.toLocaleString('en-US')} of {matched.length.toLocaleString('en-US')} rows left out:{' '}
      {Object.entries(ranges)
        .map(([c, r]) => `${label(c)} ${describeRange(r)}`)
        .join('; ')}
    </p>
  );
  return (
    <>
      <Pinned
        panel={panel}
        choices={choices}
        rows={rows}
        places={places}
        height={note ? height - 22 : height}
        onChoose={onChoose}
      />
      {note}
      {query.data.more && (
        <p className="text-muted small panel-note">Showing the run’s first 100,000 result rows.</p>
      )}
    </>
  );
}

/** Rows with their places: each primary series' geometry, location name and (as
 * ``_place``, to join to tiled features) location key. */
function placed(rows: Row[], places: Places | null | undefined): Row[] {
  if (!places) return rows;
  return rows.map((r) => {
    const place = places.at.get(cellText(r.primary_series_key));
    return place
      ? { ...r, geometry: place.geometry, location_name: place.name, _place: place.locationKey }
      : r;
  });
}

/**
 * A panel's rows down to one per mark: a choice on the panel of each grouping that still
 * varies within a point, bar, place or number (and that its ``where`` doesn't fix), so
 * nothing is mixed or pooled unasked.
 */
function Pinned({
  panel,
  choices,
  rows: given,
  places,
  height,
  onChoose,
}: {
  panel: PanelSpec;
  choices: Choices;
  rows: Row[];
  places: Places | null | undefined;
  height: number;
  onChoose: (name: string, values: string[]) => void;
}) {
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const rows = useMemo(
    () => (panel.type === 'map' ? placed(given, places) : given),
    [panel.type, given, places]
  );
  const place = useMemo(
    () => (panel.type === 'map' ? geometryKey(rows, groupColumns(rows)) : null),
    [panel.type, rows]
  );
  const keys = useMemo(() => unpinned(rows, panel, choices, place), [rows, panel, choices, place]);
  const shown = facets(rows, keys, chosen);
  if (panel.type === 'map' && places === undefined) return <Loading />;
  if (panel.type === 'map' && places === null)
    return (
      <p className="text-muted small">
        This evaluation’s primary dataset has no locations layer, so its results can’t be mapped.
      </p>
    );
  return (
    <>
      {keys.length > 0 && (
        <div className="chart-controls panel-facets">
          {keys.map((k) => (
            <label key={k} className="d-inline-flex align-items-center gap-1">
              {label(k)}
              <Form.Select
                size="sm"
                value={shown.selected[k]}
                onChange={(e) => setChosen({ ...chosen, [k]: e.target.value })}
                style={{ width: 'auto' }}
              >
                {shown.options[k].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </Form.Select>
            </label>
          ))}
        </div>
      )}
      <ResultsPanel
        panel={panel}
        choices={choices}
        rows={shown.rows}
        tiles={places?.tiles ?? null}
        height={height - (keys.length ? 40 : 0)}
        onChoose={onChoose}
      />
    </>
  );
}

function ResultsPanel({
  panel,
  choices,
  rows,
  tiles = null,
  height,
  onChoose,
}: {
  panel: PanelSpec;
  choices: Choices;
  rows: Row[];
  /** A map's places' layer's vector tiles, to draw its shapes from. */
  tiles?: LayerTiles | null;
  height: number;
  onChoose: (name: string, values: string[]) => void;
}) {
  const groupBy = groupColumns(rows);
  const select = panel.select?.replace(/^\$/, '');
  switch (panel.type) {
    case 'line': {
      const p = plotRows(rows, panel, choices);
      return (
        <LineChart
          x={p.x}
          positions={p.positions}
          xLabel={p.xLabel}
          series={p.series}
          yLabel={p.yLabel}
          height={height}
        />
      );
    }
    case 'bar': {
      const p = plotRows(rows, panel, choices);
      return <BarChart categories={p.x} series={p.series} yLabel={p.yLabel} height={height} />;
    }
    case 'scatter':
      return (
        <ScatterPanel
          panel={panel}
          choices={choices}
          rows={rows}
          groupBy={groupBy}
          height={height}
        />
      );
    case 'cdf':
      return <CdfPanel panel={panel} choices={choices} rows={rows} height={height} />;
    case 'map':
      return (
        <ResultsMap
          rows={rows}
          groupBy={groupBy}
          tiles={tiles}
          metric={panel.color ? fill(panel.color, choices) : undefined}
          fixed={Boolean(panel.color)}
          height={Math.max(160, height - 50)}
          rangeBoxes={panel.range_boxes}
          rangeSlider={panel.range_slider}
          onPick={select ? (key) => onChoose(select, [key]) : undefined}
          picked={select ? choices[select]?.[0] : undefined}
        />
      );
    case 'table': {
      const sort =
        panel.sort &&
        Object.fromEntries(Object.entries(panel.sort).map(([c, d]) => [fill(c, choices), d]));
      const columns = panel.columns?.map((c) => fill(c, choices));
      const shown = sortRows(rows, sort, panel.limit).map((r) => {
        const { geometry: _geometry, ...rest } = r;
        return rest;
      });
      return <RowsTable rows={shown} columns={columns} />;
    }
    case 'stat': {
      const column = fill(panel.value?.column ?? '', choices);
      const how = panel.value?.reduce ?? 'median';
      const v = reduce(
        rows.map((r) => r[column]),
        how
      );
      const over = pooled(panel, rows, choices);
      return (
        <div className="stat">
          <div className="stat-value">
            {v === null ? '–' : show(column, v, how === 'count' ? 'int' : 'float', 3).text}
          </div>
          <div className="text-muted small">
            {how} of {label(column)} over {rows.length.toLocaleString('en-US')}{' '}
            {rows.length === 1 ? 'row' : 'rows'}
            {over.length > 0 && `, one per ${over.map(label).join(' × ').toLowerCase()}`}
          </div>
        </div>
      );
    }
    default:
      return null;
  }
}

/** A table panel's rows, through the projects pages' sortable table. */
function RowsTable({ rows, columns }: { rows: Row[]; columns?: string[] }) {
  const names = columns ?? Object.keys(rows[0] ?? {});
  const kinds = Object.fromEntries(
    names.map((c) => [
      c,
      kindOf(
        c,
        rows.map((r) => r[c])
      ),
    ])
  );
  const decimals = Object.fromEntries(names.map((c) => [c, decimalsFor(rows.map((r) => r[c]))]));
  const cols: Column<Row>[] = names.map((c) => {
    const numeric = kinds[c] === 'int' || kinds[c] === 'float';
    return {
      key: c,
      label: label(c),
      align: numeric ? 'end' : 'start',
      sortValue: (r) => {
        const v = r[c];
        return typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean' ? v : null;
      },
      render: (r) => show(c, r[c], kinds[c], decimals[c] ?? 3).text || '–',
    };
  });
  return (
    <DataTable
      rows={rows}
      rowKey={(_, i) => i}
      columns={cols}
      empty={<p className="text-muted small">No rows.</p>}
    />
  );
}

function ScatterPanel({
  panel,
  choices,
  rows,
  groupBy,
  height,
}: {
  panel: PanelSpec;
  choices: Choices;
  rows: Row[];
  groupBy: string[];
  height: number;
}) {
  const x = fill(panel.x ?? '', choices);
  const y = fill(Array.isArray(panel.y) ? (panel.y[0] ?? '') : (panel.y ?? ''), choices);
  const by = panel.series
    ? fill(panel.series, choices)
    : groupBy.includes('secondary_dataset')
      ? 'secondary_dataset'
      : null;
  const build = useMemo(() => {
    const names = by ? [...new Set(rows.map((r) => cellText(r[by])))].sort() : [''];
    const keys = groupBy.filter((g) => g !== by);
    const groups = names.map((name) => {
      const mine = rows.filter(
        (r) =>
          (by ? cellText(r[by]) === name : true) &&
          typeof r[x] === 'number' &&
          typeof r[y] === 'number'
      );
      return {
        name: name || label(y),
        x: mine.map((r) => r[x] as number),
        y: mine.map((r) => r[y] as number),
        text: mine.map((r) => keys.map((k) => cellText(r[k])).join(' · ')),
      };
    });
    return (theme: Theme) =>
      scatterFigure(theme, { groups, xLabel: label(x), yLabel: label(y), height });
  }, [rows, x, y, by, groupBy, height]);
  if (!x || !y) return <p className="text-muted small">A scatter panel needs x and y columns.</p>;
  return (
    <figure className="chart">
      <Plot build={build} label={`${label(y)} against ${label(x)}`} />
    </figure>
  );
}

function CdfPanel({
  panel,
  choices,
  rows,
  height,
}: {
  panel: PanelSpec;
  choices: Choices;
  rows: Row[];
  height: number;
}) {
  const column = cdfColumn(rows, panel, choices);
  const ranges = useValueRanges(column);
  const kept = useMemo(() => keepInRange(rows, column, ranges.range), [rows, column, ranges.range]);
  const { curves } = useMemo(
    () => cdfCurves(kept.rows, panel, choices),
    [kept.rows, panel, choices]
  );
  const [mode, setMode] = useState<RangeMode>('auto');
  const { measure, height: controlsHeight } = useHeight<HTMLDivElement>();
  const over = pooled(panel, rows, choices);
  const of = over.length ? over.map(label).join(' × ').toLowerCase() : 'rows';
  const range = useMemo(
    () =>
      axisRange(
        column,
        curves.flatMap((c) => c.x).sort((a, b) => a - b),
        mode
      ),
    [column, curves, mode]
  );
  const build = useMemo(
    () => (theme: Theme) =>
      cdfFigure(theme, {
        curves,
        xLabel: label(column),
        of,
        height: Math.max(160, height - controlsHeight - 8),
        range,
      }),
    [curves, column, of, height, range, controlsHeight]
  );
  if (!column) return <p className="text-muted small">A CDF panel needs a metric (x).</p>;
  return (
    <figure className="chart">
      <div className="chart-controls" ref={measure}>
        <ValueRange
          what={label(column)}
          typed={ranges.typed}
          onChange={ranges.set}
          left={kept.left}
          of={kept.of}
          values={kept.values}
          boxes={panel.range_boxes}
          slider={panel.range_slider}
        />
        <label className="d-inline-flex align-items-center gap-1 small">
          Scale
          <Form.Select
            size="sm"
            value={mode}
            onChange={(e) => setMode(e.target.value as RangeMode)}
            aria-label="CDF scale"
            style={{ width: 'auto' }}
          >
            {RANGE_MODES.map(([m, text]) => (
              <option key={m} value={m}>
                {text}
              </option>
            ))}
          </Form.Select>
        </label>
      </div>
      {curves.length ? (
        <Plot build={build} label={`Cumulative distribution of ${label(column)}`} />
      ) : (
        <p className="text-muted small">No values of {label(column)} to show.</p>
      )}
    </figure>
  );
}

// -- hydrographs ----------------------------------------------------------------------

function Hydrograph({
  project,
  panel,
  spec,
  choices,
  unit,
  height,
}: {
  project: string;
  panel: PanelSpec;
  spec: ValuesSpec;
  choices: Choices;
  unit?: string;
  height: number;
}) {
  const key = fill(spec.series, choices);
  const q = useQuery({
    queryKey: ['dashboard-values', project, panel.id, spec, key, unit],
    queryFn: () => fetchValues(project, spec, key, unit),
    enabled: !key.includes('$'),
  });
  const lines = useMemo(
    () => (q.data ? linesOf(q.data.rows as Row[], spec) : null),
    [q.data, spec]
  );
  if (key.includes('$')) return <p className="text-muted small">Waiting for a choice of {key}.</p>;
  if (q.isPending) return <Loading />;
  if (q.isError) return <ErrorAlert error={q.error} />;
  if (!lines || !lines.series.length)
    return <p className="text-muted small">No values for {key} in this period.</p>;
  return (
    <>
      <LineChart
        x={lines.x}
        positions={lines.positions}
        xLabel="Value time (UTC)"
        series={lines.series}
        yLabel={q.data.unit ? `Value (${q.data.unit})` : lines.yLabel}
        height={height - (q.data.thinned ? 18 : 0)}
      />
      {q.data.thinned && (
        <p className="text-muted small mb-0">
          Long period: each time bucket’s lowest and highest values are drawn.
        </p>
      )}
    </>
  );
}

// -- text panels ----------------------------------------------------------------------

function InlineText({ parts }: { parts: Inline[] }) {
  return (
    <>
      {parts.map((s, i) => {
        const key = `${i}-${s.text}`;
        if (s.href)
          return (
            <a key={key} href={s.href} target="_blank" rel="noreferrer">
              {s.text}
            </a>
          );
        if (s.code) return <code key={key}>{s.text}</code>;
        if (s.bold) return <strong key={key}>{s.text}</strong>;
        if (s.italic) return <em key={key}>{s.text}</em>;
        return <span key={key}>{s.text}</span>;
      })}
    </>
  );
}

function Markdown({ blocks }: { blocks: Block[] }) {
  return (
    <div className="dash-text">
      {blocks.map((b, i) => {
        const key = `${i}-${b.kind}`;
        if (b.kind === 'h') {
          const Tag = (['h3', 'h4', 'h5', 'h6'] as const)[b.level - 1];
          return (
            <Tag key={key}>
              <InlineText parts={b.inline} />
            </Tag>
          );
        }
        if (b.kind === 'ul')
          return (
            <ul key={key}>
              {b.items.map((item, j) => (
                <li key={`${key}-${j}`}>
                  <InlineText parts={item} />
                </li>
              ))}
            </ul>
          );
        return (
          <p key={key}>
            <InlineText parts={b.inline} />
          </p>
        );
      })}
    </div>
  );
}
