/** A project's runs of every evaluation, newest first (polled while any is going). */

import { useState } from 'react';
import { Form } from 'react-bootstrap';
import { Link } from 'react-router-dom';

import DataTable from '@/shared/components/DataTable';

import { ErrorAlert, Loading, PageHeader, StatusBadge } from '../components/common';
import { formatDateTime, runMode, shortId, took } from '../format';
import { useProjectContext } from '../ProjectLayout';
import { useProjectRuns, type RunStatus } from '../queries';

const FILTERS: { label: string; statuses?: RunStatus[] }[] = [
  { label: 'All' },
  { label: 'Going', statuses: ['queued', 'running'] },
  { label: 'Succeeded', statuses: ['succeeded'] },
  { label: 'Failed', statuses: ['failed'] },
  { label: 'Cancelled', statuses: ['cancelled'] },
];

export default function Runs() {
  const { project } = useProjectContext();
  const [filter, setFilter] = useState(0);
  const runs = useProjectRuns(project.name, 200, FILTERS[filter].statuses);

  return (
    <>
      <PageHeader title="Runs" subtitle="Every evaluation’s runs, newest first.">
        <Form.Select
          size="sm"
          aria-label="Show runs"
          value={filter}
          onChange={(e) => setFilter(Number(e.target.value))}
          style={{ width: 'auto' }}
        >
          {FILTERS.map((f, i) => (
            <option key={f.label} value={i}>
              {f.label}
            </option>
          ))}
        </Form.Select>
      </PageHeader>
      {runs.isLoading && <Loading />}
      <ErrorAlert error={runs.error} />
      {runs.data && runs.data.length === 0 && <p className="text-muted">No runs.</p>}
      {runs.data && runs.data.length > 0 && (
        <div className="border rounded overflow-hidden">
          <DataTable
            rows={runs.data}
            rowKey={(r) => r.id}
            columns={[
              {
                key: 'id',
                label: 'Run',
                sortValue: (r) => r.created_at,
                render: (r) => (
                  <Link to={r.id} aria-label={`Run ${shortId(r.id)}`}>
                    <code>{shortId(r.id)}</code>
                  </Link>
                ),
              },
              {
                key: 'evaluation',
                label: 'Evaluation',
                render: (r) => (
                  <>
                    {r.evaluation ? (
                      <Link to={`../evaluations/${r.evaluation}`}>{r.evaluation}</Link>
                    ) : (
                      '—'
                    )}{' '}
                    <span className="text-muted">v{r.version}</span>
                  </>
                ),
              },
              { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
              {
                key: 'mode',
                label: 'Recomputed',
                sortValue: (r) => runMode(r.result)?.mode,
                render: (r) => {
                  const mode = runMode(r.result);
                  if (!mode) return '—';
                  return (
                    <span title={mode.detail}>
                      {mode.mode === 'full' ? 'Everything' : 'Changed months'}
                    </span>
                  );
                },
              },
              {
                key: 'took',
                label: 'Took',
                align: 'end',
                sortValue: (r) =>
                  r.started_at
                    ? (r.finished_at ? Date.parse(r.finished_at) : Date.now()) -
                      Date.parse(r.started_at)
                    : null,
                render: (r) => took(r.started_at, r.finished_at),
              },
              {
                key: 'by',
                label: 'By',
                maxWidth: 160,
                sortValue: (r) => r.created_by_name ?? r.created_by,
                render: (r) => r.created_by_name ?? r.created_by,
              },
              { key: 'created_at', label: 'Started', render: (r) => formatDateTime(r.created_at) },
              {
                key: 'rows',
                label: 'Rows',
                align: 'end',
                sortValue: (r) => (typeof r.result?.rows === 'number' ? r.result.rows : null),
                render: (r) =>
                  typeof r.result?.rows === 'number' ? r.result.rows.toLocaleString() : '—',
              },
            ]}
          />
        </div>
      )}
    </>
  );
}
