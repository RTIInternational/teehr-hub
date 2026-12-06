/**
 * A new dashboard, in three steps: the evaluation it shows, what to start from (a
 * template built around that evaluation, or blank), then its name and panels (on the
 * grid, or as YAML) before saving.
 */

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useState } from 'react';
import { Button, Form } from 'react-bootstrap';
import { Link, Navigate, useNavigate } from 'react-router-dom';

import { atLeast } from '../access';
import { ErrorAlert, Loading, PageHeader } from '../components/common';
import type { Check } from '../components/SpecEditor';
import { STARTER } from '../dashboards/model/dashboard';
import { DASHBOARD_TEMPLATES } from '../dashboards/model/templates';
import { templateInput, useDashboards, useSaveDashboard } from '../dashboards/queries';
import { parseSpecText, specText } from '../dashboards/specText';
import { freeName } from '../naming';
import { useProjectContext } from '../ProjectLayout';
import { useEvaluations } from '../queries';

import '../dashboards/dashboards.css';

const DashboardEditor = lazy(() => import('../dashboards/components/DashboardEditor'));

const NAME = /^[a-z][a-z0-9_]{0,63}$/;
const BLANK = { id: 'blank', title: 'Blank', blurb: 'A note to start from: add panels yourself.' };

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="d-flex flex-column gap-2">
      <h2 className="h6 mb-0">
        <span className="badge rounded-pill text-bg-primary me-2">{n}</span>
        {title}
      </h2>
      {children}
    </section>
  );
}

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
  const existing = useDashboards(project.name);
  const taken = new Set((existing.data ?? []).map((d) => d.name));
  // Saving is a PUT: a taken name would quietly replace that dashboard.
  const clash = taken.has(name);
  const input = useQuery({
    queryKey: ['dashboard-template-input', project.name, evaluation],
    queryFn: () => templateInput(client, project.name, evaluation),
    enabled: Boolean(evaluation),
    staleTime: Infinity,
  });
  // Why each template doesn't fit the evaluation (absent: it fits, or isn't known yet).
  const unfit = new Map(
    input.data ? DASHBOARD_TEMPLATES.map((t) => [t.id, t.unfit(input.data)] as const) : []
  );
  const chosen = DASHBOARD_TEMPLATES.find((t) => t.id === template);
  const want = chosen ? `${template}|${evaluation}` : 'blank|';
  if (want !== built.from) {
    const next = !chosen
      ? STARTER
      : input.data && !unfit.get(template)
        ? specText(chosen.build(input.data))
        : null;
    if (next !== null) {
      const auto = chosen ? freeName(`${evaluation}_${template}`.toLowerCase(), taken) : '';
      setBuilt({ from: want, text: next, name: auto });
      setText(next);
      if (!name || name === built.name) setName(auto);
    }
  }
  if (!atLeast(role, 'write')) return <Navigate to=".." relative="path" replace />;

  const edited = text !== built.text;
  const pick = (id: string) => {
    if (id === template) return;
    if (edited && !window.confirm('Replace your edits with the template?')) return;
    setTemplate(id);
  };
  const chooseEvaluation = (ev: string) => {
    // A template follows the evaluation: rebuilt for the new one (edits are asked about).
    if (chosen && edited && !window.confirm('Rebuild the template for this evaluation?')) return;
    setEvaluation(ev);
    if (!ev) setTemplate('blank');
  };
  const spec = parseSpecText(text);
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    // Only the Save button saves: Enter in one of the editor's boxes doesn't.
    if ((e.nativeEvent as SubmitEvent).submitter === null || !spec) return;
    save.mutate({ name, spec }, { onSuccess: () => navigate(`../${name}`, { relative: 'path' }) });
  };
  const reading = Boolean(evaluation) && input.isFetching;

  return (
    <Form onSubmit={submit} className="dashboards d-flex flex-column gap-4">
      <div>
        <div className="small mb-1">
          <Link to=".." relative="path">
            ← Dashboards
          </Link>
        </div>
        <PageHeader
          title="New dashboard"
          subtitle="Pick the evaluation it shows and a template to start from, then change anything."
        />
      </div>

      <Step n={1} title="The evaluation it shows">
        <Form.Group controlId="new-dashboard-evaluation" style={{ maxWidth: 420 }}>
          <Form.Label visuallyHidden>Evaluation</Form.Label>
          <Form.Select value={evaluation} onChange={(e) => chooseEvaluation(e.target.value)}>
            <option value="">Choose an evaluation…</option>
            {(evaluations.data ?? []).map((e) => (
              <option key={e.slug} value={e.slug}>
                {e.slug} (v{e.version})
              </option>
            ))}
          </Form.Select>
          <Form.Text>Templates are built from its latest run’s results.</Form.Text>
        </Form.Group>
        {reading && <Loading label={`Reading ${evaluation}’s latest results…`} />}
        <ErrorAlert error={evaluation ? input.error : null} className="mb-0" />
      </Step>

      <Step n={2} title="Start from">
        <fieldset
          aria-label="Templates"
          className="border-0 p-0 m-0"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
            gap: 12,
          }}
        >
          {[BLANK, ...DASHBOARD_TEMPLATES].map((t) => {
            const isBlank = t.id === 'blank';
            const why = isBlank
              ? null
              : !evaluation
                ? 'Choose an evaluation first.'
                : (unfit.get(t.id) ?? null);
            const disabled = !isBlank && (!input.data || Boolean(why));
            const selected = template === t.id;
            return (
              <button
                key={t.id}
                type="button"
                aria-pressed={selected}
                disabled={disabled}
                onClick={() => pick(t.id)}
                className={`text-start bg-white border rounded p-3 ${
                  selected ? 'border-primary border-2' : ''
                } ${disabled ? 'opacity-50' : ''}`}
                style={{ minHeight: 96, cursor: disabled ? 'not-allowed' : 'pointer' }}
              >
                <div className="fw-semibold mb-1">{t.title}</div>
                <div className="small text-muted">{t.blurb}</div>
                {why && (
                  <div className="small mt-2 text-body-secondary fst-italic">
                    {why === 'Choose an evaluation first.'
                      ? why
                      : `Doesn’t fit ${evaluation}: ${why}.`}
                  </div>
                )}
              </button>
            );
          })}
        </fieldset>
      </Step>

      <Step n={3} title="Name it, change anything, save">
        <Form.Group controlId="new-dashboard-name" style={{ maxWidth: 420 }}>
          <Form.Label className="small fw-semibold">Name</Form.Label>
          <Form.Control
            value={name}
            onChange={(e) => setName(e.target.value)}
            isInvalid={(name !== '' && !NAME.test(name)) || clash}
            placeholder="e.g. gage_explorer"
            required
          />
          {clash && (
            <Form.Control.Feedback type="invalid">
              There’s already a dashboard called {name}:{' '}
              <Link to={`../${name}`} relative="path">
                open it
              </Link>{' '}
              to change it, or choose another name.
            </Form.Control.Feedback>
          )}
          <Form.Text>Lower case letters, digits and _, starting with a letter.</Form.Text>
        </Form.Group>
        <Suspense fallback={<Loading label="Loading the editor…" />}>
          <DashboardEditor
            key={built.from}
            project={project.name}
            text={text}
            setText={setText}
            sources={[]}
            onCheck={setCheck}
          />
        </Suspense>
        <ErrorAlert error={save.error} className="mb-0" />
        <div className="d-flex gap-2 align-items-center">
          <Button
            type="submit"
            disabled={
              !NAME.test(name) || clash || check.state !== 'valid' || !spec || save.isPending
            }
          >
            {save.isPending ? 'Saving…' : 'Save dashboard'}
          </Button>
          <span className="small text-muted">
            Comments in the YAML aren’t kept: dashboards are stored as JSON.
          </span>
        </div>
      </Step>
    </Form>
  );
}
