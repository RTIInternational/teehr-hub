/** A project's runs of every evaluation, newest first (polled while any is going). */

import { useState } from 'react';
import { Form, Table } from 'react-bootstrap';
import { Link } from 'react-router-dom';

import { ErrorAlert, Loading, PageHeader, StatusBadge } from '../components/common';
import { formatDateTime, shortId, took } from '../format';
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
        <div className="bg-white border rounded overflow-auto">
          <Table hover size="sm" className="mb-0 align-middle" style={{ fontSize: '0.88rem' }}>
            <thead className="table-light">
              <tr>
                <th>Run</th>
                <th>Evaluation</th>
                <th>Status</th>
                <th>Took</th>
                <th>By</th>
                <th>Started</th>
                <th>Rows</th>
              </tr>
            </thead>
            <tbody>
              {runs.data.map((r) => (
                <tr key={r.id}>
                  <td>
                    <Link to={r.id} aria-label={`Run ${shortId(r.id)}`}>
                      <code>{shortId(r.id)}</code>
                    </Link>
                  </td>
                  <td>
                    {r.evaluation ? (
                      <Link to={`../evaluations/${r.evaluation}`}>{r.evaluation}</Link>
                    ) : (
                      '—'
                    )}{' '}
                    <span className="text-muted">v{r.version}</span>
                  </td>
                  <td>
                    <StatusBadge status={r.status} />
                  </td>
                  <td>{took(r.started_at, r.finished_at)}</td>
                  <td>{r.created_by_name ?? r.created_by}</td>
                  <td>{formatDateTime(r.created_at)}</td>
                  <td>
                    {typeof r.result?.rows === 'number' ? r.result.rows.toLocaleString() : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      )}
    </>
  );
}
