/**
 * One evaluation: what its spec does (in plain words), the spec in the editor (writers
 * save changes as the next version), its versions and what changed, runs of it, and
 * deleting it.
 */

import { useEffect, useMemo, useState } from 'react';
import { Alert, Button, Form } from 'react-bootstrap';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { parse } from 'yaml';

import DataTable from '@/shared/components/DataTable';

import { atLeast } from '../access';
import { ErrorAlert, Loading, PageHeader, StatusBadge } from '../components/common';
import SpecEditor, { type Check } from '../components/SpecEditor';
import {
  useEvaluation,
  useEvaluationChanges,
  useEvaluationRuns,
  useVersion,
  type Spec,
} from '../evaluationQueries';
import { formatDateTime, shortId, took } from '../format';
import { useProjectContext } from '../ProjectLayout';
import { hunks, lineDiff, parseSpec, specText, summarize, type Words } from '../specEditing';

function WordsOf({ words }: { words: Words }) {
  return (
    <>
      {words.map((w, i) =>
        typeof w === 'string' ? <span key={i}>{w}</span> : <code key={i}>{w.code}</code>
      )}
    </>
  );
}

/** What the spec in the editor does, in plain words (it may be half written). */
function Summary({ text }: { text: string }) {
  const lines = useMemo(() => {
    try {
      return summarize(parse(text));
    } catch {
      return [];
    }
  }, [text]);
  if (!lines.length) return null;
  return (
    <dl
      className="small mb-0"
      style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '2px 12px' }}
    >
      {lines.map((l, i) => (
        <div key={i} style={{ display: 'contents' }}>
          <dt className="text-muted fw-normal">{l.label}</dt>
          <dd className="mb-0">
            <WordsOf words={l.words} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Diff({ before, after }: { before: string; after: string }) {
  const lines = hunks(lineDiff(before, after));
  if (!lines.length) return <p className="text-muted small m-3">No changes.</p>;
  return (
    <pre className="m-0 p-3 small" style={{ background: '#fbfcfd', overflowX: 'auto' }}>
      {lines.map((l, i) =>
        l === null ? (
          <div key={i} className="text-muted">
            ⋯
          </div>
        ) : (
          <div
            key={i}
            style={{
              background: l.op === '+' ? '#dafbe1' : l.op === '-' ? '#ffebe9' : undefined,
            }}
          >
            {l.op} {l.text}
          </div>
        )
      )}
    </pre>
  );
}

function Runs({ project, slug }: { project: string; slug: string }) {
  const runs = useEvaluationRuns(project, slug);
  return (
    <section className="bg-white border rounded overflow-hidden">
      <h2 className="h6 m-0 px-3 py-2 bg-light border-bottom">Runs</h2>
      <ErrorAlert error={runs.error} className="m-2" />
      {runs.data && runs.data.length === 0 && <p className="text-muted small m-3">Not run yet.</p>}
      {runs.data && runs.data.length > 0 && (
        <DataTable
          rows={runs.data.slice(0, 20)}
          rowKey={(r) => r.id}
          columns={[
            {
              key: 'id',
              label: 'Run',
              sortValue: (r) => r.created_at,
              render: (r) => (
                <Link to={`../../runs/${r.id}`} relative="path" aria-label={`Run ${shortId(r.id)}`}>
                  <code>{shortId(r.id)}</code>
                </Link>
              ),
            },
            { key: 'version', label: 'Ver.', align: 'end', render: (r) => `v${r.version}` },
            { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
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
          ]}
        />
      )}
    </section>
  );
}

export default function Evaluation() {
  const { project, role } = useProjectContext();
  const { slug = '' } = useParams();
  const navigate = useNavigate();
  const evaluation = useEvaluation(project.name, slug);
  const { save, run, remove } = useEvaluationChanges(project.name, slug);
  const writer = atLeast(role, 'write');
  const latest = evaluation.data?.version ?? null;
  const [viewing, setViewing] = useState<number | null>(null); // null: the latest
  const older = useVersion(
    project.name,
    slug,
    viewing !== null && viewing !== latest ? viewing : null
  );
  const saved = evaluation.data ? specText(evaluation.data.spec) : '';
  const [text, setText] = useState<string | null>(null);
  const [showDiff, setShowDiff] = useState(false);
  const [check, setCheck] = useState<Check>({ state: 'checking' });
  const [full, setFull] = useState(false);
  const [keepResults, setKeepResults] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  const onOlder = viewing !== null && viewing !== latest;
  const shown = onOlder ? (older.data ? specText(older.data) : '') : (text ?? saved);
  const changed = text !== null && text !== saved;

  // Warn before leaving the page with unsaved changes.
  useEffect(() => {
    if (!changed) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [changed]);

  if (evaluation.isLoading) return <Loading />;
  if (evaluation.error || !evaluation.data) return <ErrorAlert error={evaluation.error} />;
  const e = evaluation.data;

  const doSave = () => {
    let spec: Spec;
    try {
      spec = parseSpec(text ?? saved) as Spec;
    } catch {
      return;
    }
    save.mutate(
      { slug, spec },
      {
        onSuccess: (out) => {
          setText(null);
          setNotice(out.changed ? `Saved as version ${out.version}.` : 'No changes to save.');
        },
      }
    );
  };

  const doRun = () =>
    run.mutate(full ? { full: true } : {}, {
      onSuccess: (r) => navigate(`../../runs/${r.id}`, { relative: 'path' }),
    });

  const doDelete = () => {
    if (
      !window.confirm(
        `Delete ${slug}, its versions and runs${keepResults ? '' : ' and their results'}?`
      )
    )
      return;
    remove.mutate(keepResults, { onSuccess: () => navigate('..', { relative: 'path' }) });
  };

  return (
    <div className="d-flex flex-column gap-3">
      <div>
        <div className="small mb-1">
          <Link to=".." relative="path">
            ← Evaluations
          </Link>
        </div>
        <PageHeader
          title={slug}
          subtitle={`version ${e.version} of ${e.versions.length} · created by ${e.created_by_name ?? e.created_by}, ${formatDateTime(e.created_at)}`}
        >
          <Form.Select
            size="sm"
            aria-label="Version"
            value={viewing ?? e.version}
            onChange={(ev) => {
              setViewing(Number(ev.target.value));
              setShowDiff(false);
            }}
            style={{ width: 'auto' }}
          >
            {[...e.versions].reverse().map((v) => (
              <option key={v.version} value={v.version}>
                v{v.version}
                {v.version === e.version ? ' (latest)' : ''} · {formatDateTime(v.created_at)} ·{' '}
                {v.created_by_name ?? v.created_by}
              </option>
            ))}
          </Form.Select>
          <Button
            size="sm"
            variant="outline-secondary"
            onClick={() => setShowDiff((d) => !d)}
            disabled={!onOlder && !changed}
          >
            {showDiff
              ? 'Back to the spec'
              : onOlder
                ? `Diff with v${e.version}`
                : 'Diff with saved'}
          </Button>
        </PageHeader>
      </div>

      {writer && !onOlder && (
        <div className="bg-white border rounded px-3 py-2 d-flex gap-3 align-items-center flex-wrap">
          <Button variant="success" size="sm" onClick={doRun} disabled={run.isPending}>
            <i className="bi bi-play-fill me-1" />
            Run v{e.version}
          </Button>
          <Form.Check
            id="run-full"
            label="Recompute everything"
            checked={full}
            onChange={(ev) => setFull(ev.target.checked)}
          />
          {changed && (
            <span className="small text-warning-emphasis">
              Runs the saved version, not your edits.
            </span>
          )}
          <ErrorAlert error={run.error} className="mb-0 w-100" />
        </div>
      )}

      {notice && (
        <Alert variant="info" dismissible onClose={() => setNotice(null)} className="mb-0">
          {notice}
        </Alert>
      )}

      <div className="d-flex gap-3 flex-wrap align-items-start">
        <section
          className="bg-white border rounded overflow-hidden"
          style={{ flex: '3 1 560px', minWidth: 0 }}
        >
          <div className="px-3 py-2 bg-light border-bottom">
            <Summary text={shown} />
          </div>
          {showDiff ? (
            <Diff before={onOlder ? shown : saved} after={onOlder ? saved : (text ?? saved)} />
          ) : onOlder && older.isLoading ? (
            <Loading />
          ) : (
            <div className="p-3">
              <SpecEditor
                key={onOlder ? `v${viewing}` : 'latest'}
                project={project.name}
                text={shown}
                setText={onOlder ? () => undefined : setText}
                onCheck={setCheck}
                readOnly={!writer || onOlder}
              />
            </div>
          )}
          {writer && (
            <div className="px-3 py-2 border-top d-flex gap-2 flex-wrap align-items-center">
              {onOlder ? (
                <Button
                  size="sm"
                  variant="outline-primary"
                  onClick={() => {
                    setText(shown);
                    setViewing(null);
                  }}
                >
                  Edit from v{viewing}
                </Button>
              ) : (
                <>
                  <Button
                    size="sm"
                    onClick={doSave}
                    disabled={!changed || check.state !== 'valid' || save.isPending}
                  >
                    {save.isPending ? 'Saving…' : `Save as v${e.versions.length + 1}`}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline-secondary"
                    disabled={!changed}
                    onClick={() => {
                      setText(null);
                      setShowDiff(false);
                    }}
                  >
                    Discard changes
                  </Button>
                </>
              )}
              <span className="flex-grow-1" />
              {atLeast(role, 'admin') && (
                <>
                  <Form.Check
                    id="delete-keep-results"
                    className="small"
                    label="Keep results as datasets"
                    checked={keepResults}
                    onChange={(ev) => setKeepResults(ev.target.checked)}
                  />
                  <Button
                    size="sm"
                    variant="outline-danger"
                    onClick={doDelete}
                    disabled={remove.isPending}
                  >
                    Delete evaluation
                  </Button>
                </>
              )}
            </div>
          )}
          <ErrorAlert error={save.error ?? remove.error ?? older.error} className="m-2" />
        </section>
        <div style={{ flex: '1 1 280px', minWidth: 0 }}>
          <Runs project={project.name} slug={slug} />
        </div>
      </div>
    </div>
  );
}
