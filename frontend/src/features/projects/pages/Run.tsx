/**
 * One run: its status (polled while it goes), cancelling it, why it failed, its results
 * a page at a time with a filter, and its log.
 */

import { useState } from 'react';
import { Alert, Button, Form, Nav, Table } from 'react-bootstrap';
import { Link, useParams } from 'react-router-dom';

import { formatUnknownValueForDisplay } from '@/shared/utils/formatters';

import { atLeast } from '../access';
import { ErrorAlert, Loading, PageHeader, StatusBadge } from '../components/common';
import {
  ACTIVE,
  useCancelRun,
  useResultPages,
  useRun,
  useRunLogs,
  type RunOut,
} from '../evaluationQueries';
import { formatDateTime, shortId, took } from '../format';
import { useProjectContext } from '../ProjectLayout';

function Results({ run }: { run: RunOut }) {
  const { project } = useProjectContext();
  const [draft, setDraft] = useState('');
  const [filter, setFilter] = useState('');
  const pages = useResultPages(project.name, run.id, filter, run.status === 'succeeded');
  const rows = pages.data?.pages.flatMap((p) => p.rows) ?? [];
  const total = pages.data?.pages[0]?.total;
  const columns = rows.length
    ? Object.keys(rows[0]).filter((c) => c !== 'geometry' && c !== 'run_id')
    : [];

  if (run.status !== 'succeeded')
    return <p className="text-muted m-3">Results appear here once the run has succeeded.</p>;
  return (
    <div className="d-flex flex-column">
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
          placeholder="Filter, e.g. primary_series_key = 'usgs-01347000'"
          aria-label="Filter results"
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
            {total != null ? ` of ${total.toLocaleString()}` : ''} rows{filter ? ' matching' : ''}
            {run.results_dataset && (
              <>
                {' '}
                · all runs’ results are in{' '}
                <Link to={`../../data/${run.results_dataset}`} relative="path">
                  {run.results_dataset}
                </Link>
              </>
            )}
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

function Logs({ run }: { run: RunOut }) {
  const { project } = useProjectContext();
  const logs = useRunLogs(project.name, run.id, ACTIVE.includes(run.status));
  return (
    <>
      <ErrorAlert error={logs.error} className="m-2" />
      <pre
        className="m-0 p-3 bg-dark text-light"
        style={{ fontSize: '0.8rem', maxHeight: 480, overflow: 'auto' }}
      >
        {(logs.data?.lines ?? [])
          .map(
            (l) =>
              `${new Date(l.at).toLocaleTimeString()} ${l.level.padEnd(7)} ${l.pod ? `[${l.pod}] ` : ''}${l.message}`
          )
          .join('\n') || (logs.isLoading ? 'Loading…' : 'No log lines yet.')}
      </pre>
    </>
  );
}

export default function Run() {
  const { project, role } = useProjectContext();
  const { run: id = '' } = useParams();
  const run = useRun(project.name, id);
  const cancel = useCancelRun(project.name, id);
  const [tab, setTab] = useState<'results' | 'logs'>('results');

  if (run.isLoading) return <Loading />;
  if (run.error || !run.data) return <ErrorAlert error={run.error} />;
  const r = run.data;
  const going = ACTIVE.includes(r.status);
  const shownTab = r.status === 'succeeded' ? tab : 'logs';

  return (
    <div className="d-flex flex-column gap-3">
      <div>
        <div className="small mb-1">
          <Link to=".." relative="path">
            ← Runs
          </Link>
        </div>
        <PageHeader
          title={
            <>
              Run <code>{shortId(r.id)}</code>
            </>
          }
          subtitle={<StatusBadge status={r.status} />}
        >
          {going && atLeast(role, 'write') && (
            <Button
              size="sm"
              variant="outline-danger"
              onClick={() => cancel.mutate()}
              disabled={cancel.isPending}
            >
              Cancel
            </Button>
          )}
        </PageHeader>
      </div>
      <ErrorAlert error={cancel.error} />
      <section className="bg-white border rounded p-3">
        <dl
          className="mb-0"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))',
            gap: '10px 24px',
          }}
        >
          <div>
            <dt className="small text-muted fw-normal">Evaluation</dt>
            <dd className="mb-0">
              {r.evaluation ? (
                <Link to={`../../evaluations/${r.evaluation}`} relative="path">
                  {r.evaluation}
                </Link>
              ) : (
                '—'
              )}{' '}
              v{r.version}
            </dd>
          </div>
          <div>
            <dt className="small text-muted fw-normal">Started by</dt>
            <dd className="mb-0">
              {r.created_by_name ?? r.created_by}, {formatDateTime(r.created_at)}
            </dd>
          </div>
          <div>
            <dt className="small text-muted fw-normal">{going ? 'Running for' : 'Took'}</dt>
            <dd className="mb-0">{took(r.started_at, r.finished_at)}</dd>
          </div>
          {typeof r.result?.rows === 'number' && (
            <div>
              <dt className="small text-muted fw-normal">Result rows</dt>
              <dd className="mb-0">{r.result.rows.toLocaleString()}</dd>
            </div>
          )}
          <div>
            <dt className="small text-muted fw-normal">Run id</dt>
            <dd className="mb-0">
              <code className="small">{r.id}</code>
            </dd>
          </div>
        </dl>
      </section>
      {r.error && (
        <Alert variant="danger" className="mb-0">
          <strong>The run failed</strong>
          <pre className="mb-0 mt-2 small" style={{ whiteSpace: 'pre-wrap' }}>
            {r.error}
          </pre>
        </Alert>
      )}
      <section className="bg-white border rounded overflow-hidden">
        <Nav variant="tabs" className="px-2 pt-2 bg-light" activeKey={shownTab}>
          <Nav.Item>
            <Nav.Link
              eventKey="results"
              disabled={r.status !== 'succeeded'}
              onClick={() => setTab('results')}
            >
              Results
            </Nav.Link>
          </Nav.Item>
          <Nav.Item>
            <Nav.Link eventKey="logs" onClick={() => setTab('logs')}>
              Log
            </Nav.Link>
          </Nav.Item>
        </Nav>
        {shownTab === 'results' ? <Results run={r} /> : <Logs run={r} />}
      </section>
    </div>
  );
}
