/**
 * One dataset: what it is and holds (from table metadata, read without scanning data),
 * its rows a page at a time with a filter, its columns, and its write history.
 */

import { useState } from 'react';
import { Button, Form, Nav, Table } from 'react-bootstrap';
import { Link, useNavigate, useParams } from 'react-router-dom';

import DatasetCoverageChart from '@/features/data_management/components/DatasetCoverageChart';
import { formatUnknownValueForDisplay } from '@/shared/utils/formatters';

import { atLeast } from '../access';
import { ErrorAlert, Loading, PageHeader } from '../components/common';
import {
  describe,
  useCoverage,
  useDataset,
  useDeleteDataset,
  useRowPages,
  useWrites,
  type Dataset as DatasetOut,
} from '../dataQueries';
import { formatDateTime } from '../format';
import { useProjectContext } from '../ProjectLayout';

type Tab = 'overview' | 'rows' | 'columns' | 'writes';
const TABS: { key: Tab; label: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'rows', label: 'Rows' },
  { key: 'columns', label: 'Columns' },
  { key: 'writes', label: 'Writes' },
];

const bytes = (n: number) => {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v.toFixed(v >= 10 || i === 0 ? 0 : 1)} ${units[i]}`;
};

function Details({ items }: { items: [string, React.ReactNode][] }) {
  return (
    <dl
      className="mb-0"
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
        gap: '10px 24px',
      }}
    >
      {items
        .filter(([, v]) => v !== null && v !== undefined && v !== '')
        .map(([k, v]) => (
          <div key={k}>
            <dt className="small text-muted fw-normal">{k}</dt>
            <dd className="mb-0" style={{ overflowWrap: 'anywhere' }}>
              {v}
            </dd>
          </div>
        ))}
    </dl>
  );
}

function Overview({ dataset }: { dataset: DatasetOut }) {
  const { project } = useProjectContext();
  const coverage = useCoverage(project.name, dataset.name);
  const ts = dataset.timeseries;
  const ranges = coverage.data?.time_ranges ?? {};
  const range = (column: string) => {
    const r = ranges[column];
    return r?.first ? `${formatDateTime(r.first)} → ${formatDateTime(r.last)}` : null;
  };
  const link = (name: string | null | undefined) => {
    if (!name) return null;
    const [ns, table] = name.includes('.') ? name.split('.', 2) : [project.name, name];
    return ns === project.name ? (
      <Link to={`../${table}`} relative="path">
        {name}
      </Link>
    ) : (
      name
    );
  };
  return (
    <div className="d-flex flex-column gap-3 p-3">
      <Details
        items={[
          ['Table', <code key="t">{dataset.table}</code>],
          ['Key columns', dataset.key_columns?.join(', ')],
          ['Role', ts?.role],
          ['Variable', ts?.variable],
          ['Unit', ts?.unit],
          ['Statistic', ts?.statistic],
          ['Period', ts?.period],
          ['Series table', link(ts?.series_table)],
          ['Inventory', link(ts?.inventory)],
          ['Locations layer', ts?.location_layer],
          ['Source', ts?.source ?? dataset.crosswalk?.source ?? dataset.layer?.source],
          ['Primary (left)', link(dataset.crosswalk?.left)],
          ['Secondary (right)', link(dataset.crosswalk?.right)],
          ['Of timeseries', link(dataset.inventory?.timeseries)],
          [
            'Created',
            `${formatDateTime(dataset.created_at)}${dataset.created_by ? ` · ${dataset.created_by_name ?? dataset.created_by}` : ''}`,
          ],
        ]}
      />
      <hr className="my-0" />
      {coverage.isLoading && <Loading label="Reading what it holds…" />}
      <ErrorAlert error={coverage.error} />
      {coverage.data && (
        <Details
          items={[
            ['Rows', coverage.data.rows.toLocaleString()],
            [
              'Size',
              `${bytes(coverage.data.bytes)} in ${coverage.data.files.toLocaleString()} files`,
            ],
            ['Value times', range('value_time')],
            ['Reference times', range('reference_time')],
            ['Last written', formatDateTime(coverage.data.updated_at)],
          ]}
        />
      )}
      {ts && coverage.data && coverage.data.partitions.length > 0 && (
        <div style={{ height: 110 }}>
          <DatasetCoverageChart
            datasets={[{ name: dataset.name, partitions: coverage.data.partitions }]}
          />
        </div>
      )}
    </div>
  );
}

function Rows({ dataset }: { dataset: DatasetOut }) {
  const { project } = useProjectContext();
  const [draft, setDraft] = useState('');
  const [filter, setFilter] = useState('');
  const pages = useRowPages(project.name, dataset.name, filter);
  const rows = pages.data?.pages.flatMap((p) => p.rows) ?? [];
  const total = pages.data?.pages[0]?.total;
  const columns = dataset.columns.map((c) => c.name).filter((c) => c !== 'geometry');

  return (
    <div className="d-flex flex-column" style={{ minHeight: 0 }}>
      <Form
        className="d-flex gap-2 p-2 border-bottom flex-wrap"
        onSubmit={(e) => {
          e.preventDefault();
          setFilter(draft.trim());
        }}
      >
        <Form.Control
          size="sm"
          className="font-monospace"
          placeholder={`Filter, e.g. ${columns.includes('series_key') ? "series_key = 'usgs-01010000'" : `${columns[0]} = '…'`}`}
          aria-label="Filter rows"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          style={{ flex: '1 1 320px' }}
        />
        <Button size="sm" type="submit" variant="outline-primary">
          Apply
        </Button>
        {filter && (
          <Button
            size="sm"
            variant="outline-secondary"
            onClick={() => {
              setDraft('');
              setFilter('');
            }}
          >
            Clear
          </Button>
        )}
      </Form>
      <ErrorAlert error={pages.error} className="m-2" />
      {pages.isLoading && <Loading />}
      {pages.data && rows.length === 0 && <p className="text-muted m-3">No rows.</p>}
      {rows.length > 0 && (
        <div className="overflow-auto">
          <Table size="sm" className="mb-0" style={{ fontSize: '0.84rem' }}>
            <thead className="table-light">
              <tr>
                {columns.map((c) => (
                  <th key={c} style={{ whiteSpace: 'nowrap' }}>
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  {columns.map((c) => (
                    <td key={c} style={{ whiteSpace: 'nowrap' }}>
                      {formatUnknownValueForDisplay(r[c])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      )}
      {pages.data && (
        <div className="d-flex align-items-center justify-content-between p-2 border-top flex-wrap gap-2">
          <span className="small text-muted">
            {rows.length.toLocaleString()}
            {total != null ? ` of ${total.toLocaleString()}` : ''} rows
            {filter ? ' matching' : ''}
          </span>
          {pages.hasNextPage && (
            <Button
              size="sm"
              variant="outline-secondary"
              onClick={() => void pages.fetchNextPage()}
              disabled={pages.isFetchingNextPage}
            >
              {pages.isFetchingNextPage ? 'Loading…' : 'Load more'}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function Columns({ dataset }: { dataset: DatasetOut }) {
  return (
    <div className="overflow-auto">
      <Table size="sm" className="mb-0" style={{ fontSize: '0.88rem' }}>
        <thead className="table-light">
          <tr>
            <th>Column</th>
            <th>Type</th>
            <th>Required</th>
            <th>Description</th>
          </tr>
        </thead>
        <tbody>
          {dataset.columns.map((c) => (
            <tr key={c.name}>
              <td>
                <code>{c.name}</code>
              </td>
              <td>{c.type}</td>
              <td>{c.required ? 'yes' : ''}</td>
              <td>{c.doc ?? ''}</td>
            </tr>
          ))}
        </tbody>
      </Table>
    </div>
  );
}

function Writes({ dataset }: { dataset: DatasetOut }) {
  const { project } = useProjectContext();
  const writes = useWrites(project.name, dataset.name);
  if (writes.isLoading) return <Loading />;
  if (writes.error) return <ErrorAlert error={writes.error} className="m-2" />;
  if (!writes.data?.length)
    return <p className="text-muted m-3">No writes recorded through the API.</p>;
  return (
    <div className="overflow-auto">
      <Table size="sm" className="mb-0 align-middle" style={{ fontSize: '0.86rem' }}>
        <thead className="table-light">
          <tr>
            <th>When</th>
            <th>By</th>
            <th>Mode</th>
            <th>Rows</th>
            <th>New series</th>
            <th>Months</th>
            <th>Notes</th>
          </tr>
        </thead>
        <tbody>
          {writes.data.map((w) => (
            <tr key={w.id}>
              <td style={{ whiteSpace: 'nowrap' }}>{formatDateTime(w.written_at)}</td>
              <td className="text-truncate" style={{ maxWidth: 160 }} title={w.written_by}>
                {w.written_by_name ?? w.written_by}
              </td>
              <td>{w.mode}</td>
              <td>{w.rows.toLocaleString()}</td>
              <td>{w.series_added ?? ''}</td>
              <td className="text-truncate" style={{ maxWidth: 200 }} title={w.months?.join(', ')}>
                {w.months?.length
                  ? `${w.months[0]}${w.months.length > 1 ? ` … ${w.months[w.months.length - 1]} (${w.months.length})` : ''}`
                  : ''}
              </td>
              <td className="small">{w.notes?.join('; ')}</td>
            </tr>
          ))}
        </tbody>
      </Table>
    </div>
  );
}

export default function Dataset() {
  const { project, role } = useProjectContext();
  const { dataset: name = '' } = useParams();
  const dataset = useDataset(project.name, name);
  const remove = useDeleteDataset(project.name);
  const navigate = useNavigate();
  const [tab, setTab] = useState<Tab>('overview');

  if (dataset.isLoading) return <Loading />;
  if (dataset.error || !dataset.data) return <ErrorAlert error={dataset.error} />;
  const d = dataset.data;

  const del = () => {
    if (!window.confirm(`Delete ${d.name} and all its data? This can't be undone.`)) return;
    remove.mutate(d.name, { onSuccess: () => navigate('..', { relative: 'path' }) });
  };

  return (
    <>
      <div className="small mb-1">
        <Link to=".." relative="path">
          ← Data
        </Link>
      </div>
      <PageHeader title={d.name} subtitle={describe(d)}>
        {atLeast(role, 'admin') && project.kind !== 'system' && (
          <Button size="sm" variant="outline-danger" onClick={del} disabled={remove.isPending}>
            Delete
          </Button>
        )}
      </PageHeader>
      {d.description && <p className="text-muted">{d.description}</p>}
      <ErrorAlert error={remove.error} />
      <section className="bg-white border rounded overflow-hidden">
        <Nav variant="tabs" className="px-2 pt-2 bg-light" activeKey={tab}>
          {TABS.map((t) => (
            <Nav.Item key={t.key}>
              <Nav.Link eventKey={t.key} onClick={() => setTab(t.key)}>
                {t.label}
              </Nav.Link>
            </Nav.Item>
          ))}
        </Nav>
        {tab === 'overview' && <Overview dataset={d} />}
        {tab === 'rows' && <Rows dataset={d} />}
        {tab === 'columns' && <Columns dataset={d} />}
        {tab === 'writes' && <Writes dataset={d} />}
      </section>
    </>
  );
}
