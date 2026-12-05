/**
 * A new dashboard: start from a template built around one of the project's evaluations
 * (or blank), name it, edit it (checked as you type, with a preview), save it.
 */

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Button, Form } from 'react-bootstrap';
import { Link, Navigate, useNavigate } from 'react-router-dom';

import { atLeast } from '../access';
import { ErrorAlert, Loading, PageHeader } from '../components/common';
import SpecEditor, { type Check } from '../components/SpecEditor';
import { DashboardView } from '../dashboards/components/DashboardView';
import { DASHBOARD_TEMPLATES, STARTER } from '../dashboards/model/dashboard';
import { templateInput, useSaveDashboard } from '../dashboards/queries';
import { parseSpecText, specText } from '../dashboards/specText';
import { useProjectContext } from '../ProjectLayout';
import { useEvaluations } from '../queries';

import '../dashboards/dashboards.css';

const NAME = /^[a-z][a-z0-9_]{0,63}$/;
const BLANK = { id: 'blank', title: 'Blank', blurb: 'A note to start from: add panels yourself.' };

export default function NewDashboard() {
  const { project, role } = useProjectContext();
  const navigate = useNavigate();
  const client = useQueryClient();
  const evaluations = useEvaluations(project.name);
  const [template, setTemplate] = useState('blank');
  const [evaluation, setEvaluation] = useState('');
  const [name, setName] = useState('');
  const [text, setText] = useState(STARTER);
  const [check, setCheck] = useState<Check>({ state: 'checking' });
  // What the text was last built from, and that text: edits since are asked about.
  const [built, setBuilt] = useState({ from: 'blank|', text: STARTER, name: '' });
  const save = useSaveDashboard(project.name);
  const chosen = DASHBOARD_TEMPLATES.find((t) => t.id === template);
  const input = useQuery({
    queryKey: ['dashboard-template-input', project.name, evaluation],
    queryFn: () => templateInput(client, project.name, evaluation),
    enabled: Boolean(chosen && evaluation),
    staleTime: Infinity,
  });
  const unfit = chosen && input.data ? chosen.unfit(input.data) : null;
  const want = chosen ? `${template}|${evaluation}` : 'blank|';
  if (want !== built.from) {
    const next = !chosen
      ? STARTER
      : input.data && !unfit
        ? specText(chosen.build(input.data))
        : null;
    if (next !== null) {
      const auto = chosen ? `${evaluation}_${template}`.toLowerCase() : '';
      setBuilt({ from: want, text: next, name: auto });
      setText(next);
      if (!name || name === built.name) setName(auto);
    }
  }
  if (!atLeast(role, 'write')) return <Navigate to=".." relative="path" replace />;

  const pick = (id: string, ev: string) => {
    if (text !== built.text && !window.confirm('Replace your edits with the template?')) return;
    setTemplate(id);
    setEvaluation(ev);
  };
  const spec = parseSpecText(text);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!spec) return;
    save.mutate({ name, spec }, { onSuccess: () => navigate(`../${name}`, { relative: 'path' }) });
  };

  return (
    <Form onSubmit={submit} className="dashboards d-flex flex-column gap-3">
      <div>
        <div className="small mb-1">
          <Link to=".." relative="path">
            ← Dashboards
          </Link>
        </div>
        <PageHeader
          title="New dashboard"
          subtitle="Start from a template built around one of your evaluations, then change anything."
        />
      </div>
      <div
        aria-label="Templates"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
          gap: 12,
        }}
      >
        {[BLANK, ...DASHBOARD_TEMPLATES].map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={template === t.id}
            onClick={() => pick(t.id, evaluation)}
            className={`text-start bg-white border rounded p-3 ${
              template === t.id ? 'border-primary border-2' : ''
            }`}
            style={{ minHeight: 96 }}
          >
            <div className="fw-semibold mb-1">{t.title}</div>
            <div className="small text-muted">{t.blurb}</div>
          </button>
        ))}
      </div>
      <div className="d-flex flex-wrap gap-3">
        {chosen && (
          <Form.Group controlId="new-dashboard-evaluation" style={{ minWidth: 280 }}>
            <Form.Label className="small fw-semibold">Evaluation</Form.Label>
            <Form.Select value={evaluation} onChange={(e) => pick(template, e.target.value)}>
              <option value="">Choose…</option>
              {(evaluations.data ?? []).map((e) => (
                <option key={e.slug} value={e.slug}>
                  {e.slug} (v{e.version})
                </option>
              ))}
            </Form.Select>
          </Form.Group>
        )}
        <Form.Group controlId="new-dashboard-name" style={{ minWidth: 280 }}>
          <Form.Label className="small fw-semibold">Name</Form.Label>
          <Form.Control
            value={name}
            onChange={(e) => setName(e.target.value)}
            isInvalid={name !== '' && !NAME.test(name)}
            placeholder="e.g. gage_explorer"
            required
          />
          <Form.Text>Lower case letters, digits and _, starting with a letter.</Form.Text>
        </Form.Group>
      </div>
      {chosen && !evaluation && <p className="text-muted mb-0">Choose the evaluation it shows.</p>}
      {chosen && evaluation && input.isFetching && (
        <Loading label={`Reading ${evaluation}’s latest results…`} />
      )}
      {chosen && evaluation && <ErrorAlert error={input.error} />}
      {unfit && (
        <Alert variant="warning" className="mb-0">
          {chosen?.title} doesn’t suit {evaluation}: {unfit}. Choose another template or evaluation.
        </Alert>
      )}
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
          type="submit"
          disabled={!NAME.test(name) || check.state !== 'valid' || !spec || save.isPending}
        >
          {save.isPending ? 'Saving…' : 'Save dashboard'}
        </Button>
        <span className="small text-muted">
          Comments in the YAML aren’t kept: dashboards are stored as JSON.
        </span>
      </div>
      {spec && check.state === 'valid' && (
        <section>
          <h2 className="h6 text-muted">Preview</h2>
          <DashboardView
            spec={spec}
            data={{ project: project.name, sources: check.sources ?? [] }}
          />
        </section>
      )}
    </Form>
  );
}
