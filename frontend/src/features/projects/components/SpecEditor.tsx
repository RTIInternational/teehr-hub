/**
 * An evaluation spec editor (YAML): syntax highlighting, completion of keys and values
 * from the spec's JSON Schema (plus metric and dataset names), descriptions on hover,
 * and checking as you type: YAML syntax at once, then the spec planned against the
 * project's data (`POST .../runs/plan`), which also says what a run would read.
 * Ported from VeriRace's `SpecEditor`.
 */

import {
  autocompletion,
  type CompletionContext,
  type CompletionResult,
} from '@codemirror/autocomplete';
import { indentWithTab } from '@codemirror/commands';
import { yaml } from '@codemirror/lang-yaml';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { linter, lintGutter, type Diagnostic } from '@codemirror/lint';
import { EditorView, hoverTooltip, keymap } from '@codemirror/view';
import { tags as t } from '@lezer/highlight';
import { useQuery } from '@tanstack/react-query';
import { basicSetup } from 'codemirror';
import { useEffect, useRef, useState } from 'react';
import { parseDocument } from 'yaml';

import { ApiError, api, call, keys, type components } from '@/shared/v1';
import specSchema from '@/shared/v1/spec.schema.json';

import { useDatasets } from '../queries';
import {
  cleanErrors,
  describeAt,
  keysAt,
  placeAt,
  rangeOf,
  unknownMetrics,
  valuesAt,
  type Schema,
} from '../specEditing';

export type Plan = components['schemas']['PlanOut'];
type Metric = components['schemas']['MetricOut'];

const SCHEMA = specSchema as Schema;
const GUIDE = 'https://github.com/RTIInternational/teehr-core/blob/main/docs/spec/README.md';
/** Keys whose values name datasets. */
const DATASET_KEYS = new Set(['dataset', 'relation', 'like', 'from']);

/** What the editor knows for completions: kept in a ref so the editor (made once) sees the latest. */
interface Context {
  project: string;
  metrics: Metric[];
  datasets: string[];
}

interface Problem {
  from: number;
  line: number;
  where: string;
  message: string;
}

export type Check =
  | { state: 'checking' }
  | { state: 'valid'; plan: Plan | null; warnings: string[] }
  | { state: 'invalid'; problems: Problem[] };

function useLatest<T>(value: T) {
  const ref = useRef(value);
  useEffect(() => {
    ref.current = value;
  });
  return ref;
}

export default function SpecEditor({
  project,
  text,
  setText,
  onCheck,
  readOnly = false,
}: {
  project: string;
  text: string;
  setText: (t: string) => void;
  /** Called with each check's outcome. */
  onCheck?: (check: Check) => void;
  readOnly?: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const [check, setCheck] = useState<Check>({ state: 'checking' });
  const metrics = useQuery({
    queryKey: keys.metrics(),
    queryFn: () => call(() => api.GET('/v1/domains/metrics')),
    staleTime: Infinity,
  });
  const own = useDatasets(project);
  const pub = useDatasets('public');
  const ctx = useLatest<Context>({
    project,
    metrics: metrics.data ?? [],
    datasets: [
      ...(project === 'public' ? [] : (own.data ?? []).map((d) => d.name)),
      ...(pub.data ?? []).map((d) => `public.${d.name}`),
    ],
  });
  const textRef = useLatest(setText);
  const onCheckRef = useLatest(onCheck);
  useEffect(() => onCheckRef.current?.(check), [check, onCheckRef]);

  useEffect(() => {
    if (!host.current) return;
    const v = new EditorView({
      parent: host.current,
      doc: text,
      extensions: [
        basicSetup,
        keymap.of([indentWithTab]),
        yaml(),
        syntaxHighlighting(highlight),
        theme,
        EditorView.editable.of(!readOnly),
        EditorView.contentAttributes.of({ 'aria-label': 'Evaluation spec (YAML)' }),
        autocompletion({ override: [(c) => complete(c, ctx.current)] }),
        hoverTooltip((v, pos) => hover(v, pos)),
        lintGutter(),
        linter((v) => validate(v, ctx.current, setCheck), { delay: 600 }),
        EditorView.updateListener.of((u) => {
          if (!u.docChanged) return;
          setCheck({ state: 'checking' });
          textRef.current(u.state.doc.toString());
        }),
      ],
    });
    view.current = v;
    return () => v.destroy();
    // The editor is made once; text changes from outside are applied below.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const v = view.current;
    if (v && v.state.doc.toString() !== text)
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: text } });
  }, [text]);

  const jump = (from: number) => {
    const v = view.current;
    if (!v) return;
    v.dispatch({ selection: { anchor: from }, scrollIntoView: true });
    v.focus();
  };

  return (
    <div className="d-flex flex-column gap-2">
      <div ref={host} className="border rounded overflow-hidden" />
      <div className="small d-flex gap-2 flex-wrap align-items-center">
        {check.state === 'checking' && <span className="text-muted">Checking…</span>}
        {check.state === 'valid' && <span className="text-success">✓ Valid</span>}
        {check.state === 'valid' && check.warnings.length > 0 && (
          <span className="text-warning-emphasis">
            {check.warnings.length} warning{check.warnings.length === 1 ? '' : 's'}
          </span>
        )}
        {check.state === 'invalid' && (
          <span className="text-danger">
            {check.problems.length} problem{check.problems.length === 1 ? '' : 's'}
          </span>
        )}
        <span className="text-muted">
          YAML · Ctrl-Space completes · hover a key for help ·{' '}
          <a href={GUIDE} target="_blank" rel="noreferrer">
            spec guide
          </a>
        </span>
      </div>
      {check.state === 'valid' && check.warnings.length > 0 && (
        <div className="alert alert-warning small mb-0 py-2">
          <strong>Valid, but check this</strong>
          <ul className="mb-0">
            {check.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}
      {check.state === 'invalid' && (
        <div className="alert alert-danger small mb-0 py-2">
          <strong>Invalid spec</strong>
          <ul className="mb-0">
            {check.problems.map((p, i) => (
              <li key={i}>
                <button
                  type="button"
                  className="btn btn-link btn-sm p-0 align-baseline"
                  onClick={() => jump(p.from)}
                >
                  line {p.line}
                </button>{' '}
                {p.where && <code>{p.where}</code>}
                {p.where && ': '}
                {p.message}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** YAML syntax first (no request); then the spec planned against the project's data. */
async function validate(
  view: EditorView,
  ctx: Context,
  report: (c: Check) => void
): Promise<Diagnostic[]> {
  const text = view.state.doc.toString();
  const doc = parseDocument(text);
  const end = text.length;
  const clamp = (n: number) => Math.max(0, Math.min(end, n));
  const invalid = (diagnostics: Diagnostic[], where: string[] = []) => {
    report({
      state: 'invalid',
      problems: diagnostics.map((d, i) => ({
        from: d.from,
        line: view.state.doc.lineAt(d.from).number,
        where: where[i] ?? '',
        message: d.message,
      })),
    });
    return diagnostics;
  };
  if (doc.errors.length) {
    return invalid(
      doc.errors.map((e) => ({
        from: clamp(e.pos[0]),
        to: clamp(Math.max(e.pos[1], e.pos[0] + 1)),
        severity: 'error',
        message: e.message.split('\n')[0],
      }))
    );
  }
  const data: unknown = doc.toJS();
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return invalid([
      {
        from: 0,
        to: clamp(1),
        severity: 'error',
        message: 'A spec is a mapping (version, name, inputs, pair, aggregate, …).',
      },
    ]);
  }
  const names = ctx.metrics.flatMap((m) => [m.name, ...m.aliases]);
  const typos = unknownMetrics(data, names, []);
  let plan: Plan | null = null;
  let errors = typos;
  try {
    plan = await call(() =>
      api.POST('/v1/projects/{name}/runs/plan', {
        params: { path: { name: ctx.project } },
        body: data as components['schemas']['EvaluationSpec'],
      })
    );
  } catch (e) {
    if (!(e instanceof ApiError) || e.status !== 422) {
      report({ state: 'valid', plan: null, warnings: [] });
      return [
        {
          from: 0,
          to: clamp(1),
          severity: 'warning',
          message: `Couldn't check the spec: ${e instanceof Error ? e.message : 'unknown error'}`,
        },
      ];
    }
    const located = e.errors
      .filter((x) => x.loc[0] === 'body')
      .map((x) => ({ ...x, loc: x.loc.slice(1) }));
    errors = [
      ...cleanErrors(located, SCHEMA, data),
      ...(located.length ? [] : [{ path: [], msg: e.detail }]),
      ...typos,
    ];
  }
  const diagnostics = errors.map((err): Diagnostic => {
    const [from, to] = rangeOf(doc, err.path);
    return {
      from: clamp(from),
      to: clamp(Math.max(to, from + 1)),
      severity: 'error',
      message: err.msg,
    };
  });
  if (diagnostics.length)
    return invalid(
      diagnostics,
      errors.map((x) => x.path.join('.'))
    );
  const warnings = plan?.warnings ?? [];
  report({ state: 'valid', plan, warnings });
  const [wFrom, wTo] = rangeOf(doc, ['inputs', 'secondary']);
  return warnings.map((message) => ({
    from: clamp(wFrom),
    to: clamp(Math.max(wTo, wFrom + 1)),
    severity: 'warning',
    message,
  }));
}

function complete(c: CompletionContext, ctx: Context): CompletionResult | null {
  const place = placeAt(c.state.doc.toString(), c.pos);
  const word = c.state.sliceDoc(place.from, c.pos);
  if (!word && !c.explicit) return null;
  const options = [];
  if (place.mode === 'key') {
    for (const k of keysAt(SCHEMA, place.path)) {
      options.push({ label: k.key, type: 'property', info: k.description, apply: `${k.key}: ` });
    }
  }
  if (place.mode === 'value' || place.item) {
    const names = place.path.filter((s): s is string => typeof s === 'string');
    const last = names[names.length - 1];
    for (const v of valuesAt(SCHEMA, place.path)) options.push({ label: v, type: 'enum' });
    if (DATASET_KEYS.has(last))
      for (const d of ctx.datasets) options.push({ label: d, type: 'variable' });
    if (names.includes('metrics') && (last === 'metrics' || last === 'name')) {
      for (const m of ctx.metrics) {
        options.push({ label: m.name, type: 'function', detail: m.family, info: m.description });
        for (const alias of m.aliases) {
          options.push({
            label: alias,
            type: 'function',
            detail: `alias of ${m.name}`,
            info: m.description,
          });
        }
      }
    }
  }
  return options.length ? { from: place.from, options, validFor: /^[\w.-]*$/ } : null;
}

function hover(view: EditorView, pos: number) {
  const line = view.state.doc.lineAt(pos);
  const m = /^(\s*(?:-\s+)*)([^\s:#'"[{][^:#]*?):/.exec(line.text);
  if (!m) return null;
  const start = line.from + m[1].length;
  const end = start + m[2].length;
  if (pos < start || pos > end) return null;
  const place = placeAt(view.state.doc.toString(), end + 1);
  const text = describeAt(SCHEMA, place.path);
  if (!text) return null;
  return {
    pos: start,
    end,
    above: true,
    create: () => {
      const dom = document.createElement('div');
      dom.style.maxWidth = '28rem';
      dom.style.padding = '0.4rem 0.6rem';
      dom.style.fontSize = '0.82rem';
      dom.textContent = text;
      return { dom };
    },
  };
}

const theme = EditorView.theme({
  '&': { backgroundColor: '#fff', fontSize: '13px', minHeight: '360px' },
  '.cm-content': { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' },
  '.cm-scroller': { minHeight: '360px' },
  '.cm-gutters': { backgroundColor: '#f8f9fa', color: '#6c757d', borderRight: '1px solid #dee2e6' },
  '.cm-activeLine': { backgroundColor: '#f1f6ff' },
  '.cm-activeLineGutter': { backgroundColor: '#e7f1ff' },
  '.cm-tooltip': { border: '1px solid #ced4da', borderRadius: '6px' },
  '.cm-completionInfo': { maxWidth: '28rem', padding: '0.4rem 0.6rem' },
});

const highlight = HighlightStyle.define([
  { tag: [t.propertyName, t.definition(t.propertyName)], color: '#0550ae' },
  { tag: [t.string, t.special(t.string), t.content], color: '#0a3069' },
  { tag: [t.number, t.integer, t.float], color: '#953800' },
  { tag: [t.bool, t.null, t.keyword, t.atom], color: '#8250df' },
  { tag: [t.comment, t.lineComment], color: '#6e7781', fontStyle: 'italic' },
  { tag: [t.punctuation, t.separator, t.squareBracket, t.brace], color: '#6e7781' },
]);
