/** A project's evaluations: each one's latest version and its last run. */

import { Table } from 'react-bootstrap';
import { Link } from 'react-router-dom';

import { atLeast } from '../access';
import { ErrorAlert, Loading, PageHeader, StatusBadge } from '../components/common';
import { formatDateTime } from '../format';
import { useProjectContext } from '../ProjectLayout';
import { useEvaluations, useProjectRuns } from '../queries';

export default function Evaluations() {
  const { project, role } = useProjectContext();
  const evaluations = useEvaluations(project.name);
  const runs = useProjectRuns(project.name, 200);
  const lastRun = new Map<string, string>();
  for (const r of runs.data ?? []) {
    if (r.evaluation && !lastRun.has(r.evaluation)) lastRun.set(r.evaluation, r.status);
  }

  return (
    <>
      <PageHeader
        title="Evaluations"
        subtitle="Saved, versioned specs: what to compare, how to pair it and what to compute."
      >
        {atLeast(role, 'write') && (
          <Link className="btn btn-primary btn-sm" to="new">
            <i className="bi bi-plus-lg me-1" />
            New evaluation
          </Link>
        )}
      </PageHeader>
      {evaluations.isLoading && <Loading />}
      <ErrorAlert error={evaluations.error} />
      {evaluations.data && evaluations.data.length === 0 && (
        <p className="text-muted">No evaluations yet.</p>
      )}
      {evaluations.data && evaluations.data.length > 0 && (
        <div className="bg-white border rounded overflow-auto">
          <Table hover size="sm" className="mb-0 align-middle" style={{ fontSize: '0.88rem' }}>
            <thead className="table-light">
              <tr>
                <th>Evaluation</th>
                <th>Version</th>
                <th>Saved</th>
                <th>By</th>
                <th>Last run</th>
              </tr>
            </thead>
            <tbody>
              {evaluations.data.map((e) => (
                <tr key={e.slug}>
                  <td>
                    <Link to={e.slug} className="fw-semibold">
                      {e.slug}
                    </Link>
                  </td>
                  <td>v{e.version}</td>
                  <td>{formatDateTime(e.updated_at)}</td>
                  <td>{e.created_by_name ?? e.created_by}</td>
                  <td>
                    {lastRun.has(e.slug) ? (
                      <StatusBadge status={lastRun.get(e.slug)!} />
                    ) : (
                      <span className="text-muted">never run</span>
                    )}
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
