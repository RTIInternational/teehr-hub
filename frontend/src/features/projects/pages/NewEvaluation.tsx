/**
 * A new evaluation: start from a template, name it, edit the spec (checked as you type),
 * save it as version 1.
 */

import { useState } from 'react';
import { Button, Form } from 'react-bootstrap';
import { Link, Navigate, useNavigate } from 'react-router-dom';

import { atLeast } from '../access';
import { ErrorAlert, PageHeader } from '../components/common';
import SpecEditor, { type Check } from '../components/SpecEditor';
import { useEvaluationChanges, type Spec } from '../evaluationQueries';
import { useProjectContext } from '../ProjectLayout';
import { parseSpec, withName } from '../specEditing';
import { TEMPLATES } from '../templates';

const SLUG = /^[a-z][a-z0-9_]{0,44}$/;

export default function NewEvaluation() {
  const { project, role } = useProjectContext();
  const navigate = useNavigate();
  const [template, setTemplate] = useState(TEMPLATES[0].id);
  const [name, setName] = useState(TEMPLATES[0].id.replaceAll('-', '_'));
  const [text, setText] = useState(TEMPLATES[0].text);
  const [check, setCheck] = useState<Check>({ state: 'checking' });
  const { save } = useEvaluationChanges(project.name, name);
  if (!atLeast(role, 'write')) return <Navigate to=".." relative="path" replace />;

  const pick = (id: string) => {
    const chosen = TEMPLATES.find((t) => t.id === id)!;
    const as = id === 'blank' ? 'my_evaluation' : id.replaceAll('-', '_');
    setTemplate(id);
    setName(as);
    setText(withName(chosen.text, as));
  };

  const rename = (as: string) => {
    setName(as);
    if (SLUG.test(as)) setText((t) => withName(t, as));
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    let spec: Spec;
    try {
      spec = parseSpec(withName(text, name)) as Spec;
    } catch {
      return;
    }
    save.mutate(
      { slug: name, spec },
      { onSuccess: () => navigate(`../${name}`, { relative: 'path' }) }
    );
  };

  return (
    <Form onSubmit={submit} className="d-flex flex-column gap-3">
      <div>
        <div className="small mb-1">
          <Link to=".." relative="path">
            ← Evaluations
          </Link>
        </div>
        <PageHeader title="New evaluation" subtitle="Start from a template, then make it yours." />
      </div>
      <div
        aria-label="Templates"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
          gap: 12,
        }}
      >
        {TEMPLATES.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={template === t.id}
            onClick={() => pick(t.id)}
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
      <Form.Group controlId="new-evaluation-name" style={{ maxWidth: 420 }}>
        <Form.Label className="small fw-semibold">Name</Form.Label>
        <Form.Control
          value={name}
          onChange={(e) => rename(e.target.value)}
          isInvalid={!SLUG.test(name)}
          required
        />
        <Form.Text>
          Lower case letters, digits and _, starting with a letter. Results go in{' '}
          <code>results_{name || '…'}_v1</code>.
        </Form.Text>
      </Form.Group>
      <section className="bg-white border rounded p-3">
        <SpecEditor project={project.name} text={text} setText={setText} onCheck={setCheck} />
      </section>
      <ErrorAlert error={save.error} className="mb-0" />
      <div className="d-flex gap-2 align-items-center">
        <Button
          type="submit"
          disabled={!SLUG.test(name) || check.state !== 'valid' || save.isPending}
        >
          {save.isPending ? 'Saving…' : 'Save as version 1'}
        </Button>
        <span className="small text-muted">
          You can run it once it’s saved. Comments in the YAML aren’t kept: specs are stored as
          JSON.
        </span>
      </div>
    </Form>
  );
}
