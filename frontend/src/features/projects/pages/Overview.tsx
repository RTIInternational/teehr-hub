/**
 * A project at a glance: its status (and retrying a failed provisioning), counts, its
 * recent runs and its evaluations.
 */

import { Alert, Button, Table } from 'react-bootstrap';
import { Link } from 'react-router-dom';

import { atLeast } from '../access';
import { ErrorAlert, PageHeader, RoleBadge, StatusBadge } from '../components/common';
import { formatDate, formatDateTime, shortId, took } from '../format';
import { useProjectContext } from '../ProjectLayout';
import { useDatasets, useEvaluations, useProjectRuns, useProvisionProject } from '../queries';

const RECENT = 10;

function Tile({ value, label }: { value: React.ReactNode; label: string }) {
  return (
    <div className="bg-white border rounded px-3 py-2" style={{ flex: '1 1 160px' }}>
      <div className="fs-3 fw-bold">{value}</div>
      <div className="text-muted small">{label}</div>
    </div>
  );
}

function Provisioning() {
  const { project, role } = useProjectContext();
  const provision = useProvisionProject(project.name);
  if (project.status === 'ready') return null;
  return (
    <Alert variant={project.status === 'failed' ? 'danger' : 'warning'}>
      {project.status === 'pending'
        ? 'Setting up the project’s catalog namespace, roles and storage…'
        : `Setting up the project failed${project.status_detail ? `: ${project.status_detail}` : '.'}`}
      {project.status === 'failed' && atLeast(role, 'admin') && (
        <div className="mt-2">
          <Button
            size="sm"
            variant="outline-danger"
            onClick={() => provision.mutate()}
            disabled={provision.isPending}
          >
            Try again
          </Button>
          <ErrorAlert error={provision.error} className="mt-2 mb-0" />
        </div>
      )}
    </Alert>
  );
}

export default function Overview() {
  const { project, role } = useProjectContext();
  const datasets = useDatasets(project.name);
  const evaluations = useEvaluations(project.name);
  const runs = useProjectRuns(project.name, 50);
  const active = runs.data?.filter((r) => r.status === 'queued' || r.status === 'running');
  const lastRun = new Map<string, string>();
  for (const r of runs.data ?? []) {
    if (r.evaluation && !lastRun.has(r.evaluation)) lastRun.set(r.evaluation, r.status);
  }

  return (
    <>
      <PageHeader
        title={project.display_name || project.name}
        subtitle={
          <span className="d-inline-flex gap-2 align-items-center flex-wrap">
            <span>{project.name}</span>·<span>{project.kind}</span>·<span>you are</span>
            <RoleBadge role={role} />·<StatusBadge status={project.status} />
          </span>
        }
      >
        {atLeast(role, 'write') && (
          <>
            <Link className="btn btn-primary btn-sm" to="evaluations/new">
              <i className="bi bi-plus-lg me-1" />
              New evaluation
            </Link>
            <Link className="btn btn-outline-secondary btn-sm" to="uploads">
              <i className="bi bi-upload me-1" />
              Upload data
            </Link>
          </>
        )}
        {project.name !== 'public' && (
          <Link className="btn btn-outline-secondary btn-sm" to="/projects/public/data">
            Browse public data
          </Link>
        )}
      </PageHeader>
      {project.description && <p className="text-muted">{project.description}</p>}
      <Provisioning />

      <div className="d-flex gap-3 flex-wrap mb-3">
        <Tile value={datasets.data?.length ?? '…'} label="datasets" />
        <Tile value={evaluations.data?.length ?? '…'} label="evaluations" />
        <Tile
          value={runs.data ? `${runs.data.length}${runs.data.length === 50 ? '+' : ''}` : '…'}
          label={`runs${active?.length ? ` · ${active.length} going` : ''}`}
        />
      </div>

      <div className="d-flex gap-3 flex-wrap align-items-start">
        <section
          className="bg-white border rounded overflow-hidden"
          style={{ flex: '3 1 480px', minWidth: 0 }}
        >
          <h2 className="h6 m-0 px-3 py-2 bg-light border-bottom">Recent runs</h2>
          <ErrorAlert error={runs.error} className="m-2" />
          {runs.data && runs.data.length === 0 && <p className="text-muted m-3">No runs yet.</p>}
          {runs.data && runs.data.length > 0 && (
            <div className="overflow-auto">
              <Table size="sm" className="mb-0 align-middle" style={{ fontSize: '0.88rem' }}>
                <thead className="table-light">
                  <tr>
                    <th>Run</th>
                    <th>Evaluation</th>
                    <th>Status</th>
                    <th>Took</th>
                    <th>By</th>
                    <th>Started</th>
                  </tr>
                </thead>
                <tbody>
                  {runs.data.slice(0, RECENT).map((r) => (
                    <tr key={r.id}>
                      <td>
                        <Link to={`runs/${r.id}`} aria-label={`Run ${shortId(r.id)}`}>
                          <code title={r.id}>{shortId(r.id)}</code>
                        </Link>
                      </td>
                      <td>
                        {r.evaluation ? (
                          <Link to={`evaluations/${r.evaluation}`}>{r.evaluation}</Link>
                        ) : (
                          '—'
                        )}{' '}
                        <span className="text-muted">v{r.version}</span>
                      </td>
                      <td>
                        <StatusBadge status={r.status} />
                      </td>
                      <td>{took(r.started_at, r.finished_at)}</td>
                      <td className="text-truncate" style={{ maxWidth: 140 }}>
                        {r.created_by_name ?? r.created_by}
                      </td>
                      <td>{formatDateTime(r.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
        </section>

        <section
          className="bg-white border rounded overflow-hidden"
          style={{ flex: '2 1 320px', minWidth: 0 }}
        >
          <h2 className="h6 m-0 px-3 py-2 bg-light border-bottom">Evaluations</h2>
          <ErrorAlert error={evaluations.error} className="m-2" />
          {evaluations.data && evaluations.data.length === 0 && (
            <p className="text-muted m-3">No evaluations yet.</p>
          )}
          {evaluations.data && evaluations.data.length > 0 && (
            <div className="overflow-auto">
              <Table size="sm" className="mb-0 align-middle" style={{ fontSize: '0.88rem' }}>
                <thead className="table-light">
                  <tr>
                    <th>Name</th>
                    <th>Version</th>
                    <th>Updated</th>
                    <th>Last run</th>
                  </tr>
                </thead>
                <tbody>
                  {evaluations.data.map((e) => (
                    <tr key={e.slug}>
                      <td>
                        <Link to={`evaluations/${e.slug}`}>{e.slug}</Link>
                      </td>
                      <td>v{e.version}</td>
                      <td>{formatDate(e.updated_at)}</td>
                      <td>
                        {lastRun.has(e.slug) ? (
                          <StatusBadge status={lastRun.get(e.slug)!} />
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
