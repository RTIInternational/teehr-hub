/** A project's evaluations: each one's latest version and its last run. */

import { Link } from 'react-router-dom';

import DataTable from '@/shared/components/DataTable';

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
        <div className="border rounded overflow-hidden">
          <DataTable
            rows={evaluations.data}
            rowKey={(e) => e.slug}
            columns={[
              {
                key: 'slug',
                label: 'Evaluation',
                render: (e) => (
                  <Link to={e.slug} className="fw-semibold">
                    {e.slug}
                  </Link>
                ),
              },
              { key: 'version', label: 'Version', align: 'end', render: (e) => `v${e.version}` },
              { key: 'updated_at', label: 'Saved', render: (e) => formatDateTime(e.updated_at) },
              {
                key: 'by',
                label: 'By',
                sortValue: (e) => e.created_by_name ?? e.created_by,
                render: (e) => e.created_by_name ?? e.created_by,
              },
              {
                key: 'last',
                label: 'Last run',
                sortValue: (e) => lastRun.get(e.slug) ?? null,
                render: (e) =>
                  lastRun.has(e.slug) ? (
                    <StatusBadge status={lastRun.get(e.slug)!} />
                  ) : (
                    <span className="text-muted">never run</span>
                  ),
              },
            ]}
          />
        </div>
      )}
    </>
  );
}
