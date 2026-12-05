/**
 * One dashboard: drawn over each evaluation's latest succeeded run (or the run a panel
 * pins). Writers edit it (YAML, checked as you type, with a preview) or delete it.
 */

import { useState } from 'react';
import { Alert, Button } from 'react-bootstrap';
import { Link, useNavigate, useParams } from 'react-router-dom';

import { atLeast } from '../access';
import { ErrorAlert, Loading } from '../components/common';
import SpecEditor, { type Check } from '../components/SpecEditor';
import { DashboardView } from '../dashboards/components/DashboardView';
import type { DashboardSpec } from '../dashboards/model/dashboard';
import { useDashboard, useDeleteDashboard, useSaveDashboard } from '../dashboards/queries';
import { parseSpecText, specText } from '../dashboards/specText';
import { formatDateTime } from '../format';
import { useProjectContext } from '../ProjectLayout';

import '../dashboards/dashboards.css';

export default function Dashboard() {
  const { project, role } = useProjectContext();
  const { dashboard: name = '' } = useParams();
  const navigate = useNavigate();
  const q = useDashboard(project.name, name);
  const save = useSaveDashboard(project.name);
  const remove = useDeleteDashboard(project.name);
  const [text, setText] = useState<string | null>(null);
  const [check, setCheck] = useState<Check>({ state: 'checking' });
  if (q.isLoading) return <Loading />;
  if (q.error || !q.data) return <ErrorAlert error={q.error} />;
  const d = q.data;
  const spec = d.spec as unknown as DashboardSpec;
  const writer = atLeast(role, 'write');
  const editing = text !== null;
  const edited = editing ? parseSpecText(text) : null;

  const destroy = () => {
    if (!window.confirm(`Delete the dashboard “${d.title}”? Its evaluations and runs stay.`))
      return;
    remove.mutate(d.name, { onSuccess: () => navigate('..', { relative: 'path' }) });
  };

  return (
    <div className="dashboards d-flex flex-column gap-3">
      <div>
        <div className="small mb-1">
          <Link to=".." relative="path">
            ← Dashboards
          </Link>
        </div>
        <div className="d-flex flex-wrap align-items-start gap-2">
          <div className="flex-grow-1" style={{ minWidth: 280 }}>
            <h1 className="h4 mb-1">{editing ? (edited?.title ?? d.title) : spec.title}</h1>
            {!editing && spec.description && <p className="text-muted mb-1">{spec.description}</p>}
            <div className="small text-muted">
              {d.name} · v{d.version} · saved {formatDateTime(d.updated_at)} by{' '}
              {d.updated_by_name ?? d.updated_by}
            </div>
          </div>
          {writer && !editing && (
            <>
              <Button size="sm" variant="outline-primary" onClick={() => setText(specText(d.spec))}>
                <i className="bi bi-pencil me-1" />
                Edit
              </Button>
              <Button
                size="sm"
                variant="outline-danger"
                onClick={destroy}
                disabled={remove.isPending}
              >
                Delete
              </Button>
            </>
          )}
        </div>
      </div>
      <ErrorAlert error={remove.error} />
      {editing ? (
        <>
          <section className="bg-white border rounded p-3">
            <SpecEditor
              kind="dashboard"
              project={project.name}
              text={text}
              setText={setText}
              onCheck={setCheck}
            />
          </section>
          <ErrorAlert error={save.error} className="mb-0" />
          <div className="d-flex gap-2 align-items-center">
            <Button
              disabled={check.state !== 'valid' || !edited || save.isPending}
              onClick={() =>
                edited &&
                save.mutate({ name: d.name, spec: edited }, { onSuccess: () => setText(null) })
              }
            >
              {save.isPending ? 'Saving…' : `Save as v${d.version + 1}`}
            </Button>
            <Button variant="outline-secondary" onClick={() => setText(null)}>
              Cancel
            </Button>
            <span className="small text-muted">
              Saving a spec that means the same keeps the version.
            </span>
          </div>
          {edited && check.state === 'valid' && (
            <section>
              <h2 className="h6 text-muted">Preview</h2>
              <DashboardView
                spec={edited}
                data={{ project: project.name, sources: check.sources ?? d.sources ?? [] }}
              />
            </section>
          )}
        </>
      ) : d.sources && d.sources.length === 0 && d.evaluations.length > 0 ? (
        <Alert variant="warning">
          This dashboard shows nothing: the evaluations it reads are gone, or it was saved in terms
          that no longer check out. Edit it to fix it.
        </Alert>
      ) : (
        <DashboardView spec={spec} data={{ project: project.name, sources: d.sources ?? [] }} />
      )}
    </div>
  );
}
