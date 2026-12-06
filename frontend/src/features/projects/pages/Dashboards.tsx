/** A project's saved dashboards: what each shows, which evaluations it reads, and who
 * changed it last. */

import { Link } from 'react-router-dom';

import DataTable from '@/shared/components/DataTable';

import { atLeast } from '../access';
import { ErrorAlert, Loading, PageHeader } from '../components/common';
import { useDashboards } from '../dashboards/queries';
import { formatDateTime } from '../format';
import { useProjectContext } from '../ProjectLayout';

export default function Dashboards() {
  const { project, role } = useProjectContext();
  const dashboards = useDashboards(project.name);

  return (
    <>
      <PageHeader
        title="Dashboards"
        subtitle="Saved views of this project’s evaluation results: charts, maps and tables that follow each evaluation’s latest run."
      >
        {atLeast(role, 'write') && (
          <Link className="btn btn-primary btn-sm" to="new">
            <i className="bi bi-plus-lg me-1" />
            New dashboard
          </Link>
        )}
      </PageHeader>
      {dashboards.isLoading && <Loading />}
      <ErrorAlert error={dashboards.error} />
      {dashboards.data && dashboards.data.length === 0 && (
        <p className="text-muted">
          No dashboards yet.{' '}
          {atLeast(role, 'write')
            ? 'Start one from an evaluation that has run.'
            : 'Writers in this project can make them.'}
        </p>
      )}
      {dashboards.data && dashboards.data.length > 0 && (
        <div className="border rounded overflow-hidden">
          <DataTable
            rows={dashboards.data}
            rowKey={(d) => d.name}
            columns={[
              {
                key: 'title',
                label: 'Dashboard',
                wrap: true,
                render: (d) => (
                  <>
                    <Link to={d.name} className="fw-semibold">
                      {d.title}
                    </Link>
                    <div className="small text-muted">{d.name}</div>
                  </>
                ),
              },
              {
                key: 'evaluations',
                label: 'Reads',
                sortValue: (d) => d.evaluations.join(', '),
                render: (d) => d.evaluations.join(', ') || '—',
              },
              { key: 'version', label: 'Version', align: 'end', render: (d) => `v${d.version}` },
              {
                key: 'updated_at',
                label: 'Saved',
                render: (d) => formatDateTime(d.updated_at),
              },
              {
                key: 'by',
                label: 'By',
                sortValue: (d) => d.updated_by_name ?? d.updated_by,
                render: (d) => d.updated_by_name ?? d.updated_by,
              },
            ]}
          />
        </div>
      )}
    </>
  );
}
