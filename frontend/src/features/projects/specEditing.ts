/**
 * Spec editing helpers, independent of the editor: where the cursor is in a YAML spec,
 * what the spec's JSON Schema allows there, where the API's validation errors point,
 * a plain-words summary and a line diff. Ported from VeriRace's web app (`src/spec.ts`).
 */
import { Document, isMap, isScalar, isSeq, type Node, parse, parseDocument, stringify } from 'yaml';

import type { ErrorEntry } from '@/shared/v1';

/** A name as words: `kling_gupta_efficiency` → `kling gupta efficiency`. */
const label = (name: string) => name.replaceAll('_', ' ');

type ValidationError = Pick<ErrorEntry, 'loc' | 'msg'>;

export interface Schema {
  type?: string | string[];
  $ref?: string;
  anyOf?: Schema[];
  oneOf?: Schema[];
  allOf?: Schema[];
  properties?: Record<string, Schema>;
  items?: Schema;
  enum?: unknown[];
  const?: unknown;
  description?: string;
  title?: string;
  $defs?: Record<string, Schema>;
}

export type Path = (string | number)[];

/** The concrete (non-null) schemas a schema can be: references followed, unions flattened. */
export function variants(root: Schema, s: Schema | undefined, seen = 0): Schema[] {
  if (!s || seen > 20) return [];
  if (s.$ref) {
    const name = s.$ref.split('/').pop() ?? '';
    return variants(root, root.$defs?.[name], seen + 1);
  }
  const union = s.anyOf ?? s.oneOf ?? s.allOf;
  if (union) return union.flatMap((u) => variants(root, u, seen + 1));
  if (s.type === 'null') return [];
  return [s];
}

/** Every schema the value at ``path`` can follow. */
export function schemasAt(root: Schema, path: Path): Schema[] {
  let current = variants(root, root);
  for (const seg of path) {
    current = current.flatMap((s) =>
      typeof seg === 'number' ? variants(root, s.items) : variants(root, s.properties?.[seg])
    );
  }
  return current;
}

export interface KeyInfo {
  key: string;
  description?: string;
}

/** The keys a mapping at ``path`` can have (all variants'), with their descriptions. */
export function keysAt(root: Schema, path: Path): KeyInfo[] {
  const out = new Map<string, KeyInfo>();
  for (const s of schemasAt(root, path)) {
    for (const [key, prop] of Object.entries(s.properties ?? {})) {
      if (!out.has(key)) out.set(key, { key, description: describe(root, prop) });
    }
  }
  return [...out.values()];
}

/** The fixed values allowed at ``path``: enums, constants and booleans. */
export function valuesAt(root: Schema, path: Path): string[] {
  const out = new Set<string>();
  for (const s of schemasAt(root, path)) {
    for (const v of s.enum ?? []) out.add(String(v));
    if (typeof s.const === 'string' || typeof s.const === 'number' || typeof s.const === 'boolean')
      out.add(String(s.const));
    if (s.type === 'boolean') ['true', 'false'].forEach((v) => out.add(v));
  }
  return [...out];
}

function describe(root: Schema, s: Schema): string | undefined {
  return s.description ?? variants(root, s).find((v) => v.description)?.description ?? s.title;
}

/** What the schema says about the key at the end of ``path``. */
export function describeAt(root: Schema, path: Path): string | undefined {
  const last = path[path.length - 1];
  if (typeof last !== 'string') return undefined;
  for (const s of schemasAt(root, path.slice(0, -1))) {
    const prop = s.properties?.[last];
    if (prop) return describe(root, prop);
  }
  return undefined;
}

interface Line {
  /** Column of the line's first dash (or content). */
  col0: number;
  /** Columns of its leading ``- `` sequence markers. */
  dashes: number[];
  /** Column where its key (or scalar) starts. */
  keyCol: number;
  key?: string;
  blank: boolean;
}

function readLine(text: string): Line {
  const m = /^(\s*)((?:-\s+)*)(.*)$/.exec(text) ?? ['', '', '', ''];
  const col0 = m[1].length;
  const dashes: number[] = [];
  let col = col0;
  for (const d of m[2].match(/-\s+/g) ?? []) {
    dashes.push(col);
    col += d.length;
  }
  const key = /^([^\s:#'"[{][^:#]*?):(\s|$)/.exec(m[3])?.[1];
  return {
    col0,
    dashes,
    keyCol: col,
    key,
    blank: !m[2] && (!m[3].trim() || m[3].trim().startsWith('#')),
  };
}

export interface CursorPlace {
  /** Path of the mapping (or sequence item) the cursor is in, or of the key whose value it is in. */
  path: Path;
  mode: 'key' | 'value';
  /** Whether the cursor's line is a sequence item (``- ...``): a scalar item or a mapping's first key. */
  item: boolean;
  /** Where the word being typed starts. */
  from: number;
}

/**
 * Where ``pos`` is in a block-style YAML spec, from indentation alone (it works while the
 * text is half typed and doesn't parse). Sequence items are index 0: any item has the
 * same schema.
 */
export function placeAt(text: string, pos: number): CursorPlace {
  const lineStart = text.lastIndexOf('\n', pos - 1) + 1;
  const before = text.slice(lineStart, pos);
  const line = readLine(before);
  const rest = before.slice(line.keyCol);
  let mode: 'key' | 'value' = 'key';
  let tail: Path = line.dashes.map(() => 0);
  let from: number;
  const value = /^([^\s:#'"[{][^:#]*?):\s*(.*)$/.exec(rest);
  if (value) {
    mode = 'value';
    tail = [...tail, value[1]];
    const v = value[2];
    // A flow sequence: ``metrics: [count, rm``.
    const flow = v.lastIndexOf('[') >= 0 && !v.includes(']');
    if (flow) tail = [...tail, 0];
    const word = /[^\s,[\]{}'"]*$/.exec(v)?.[0] ?? '';
    from = pos - word.length;
  } else {
    from = pos - (/[^\s:,[\]{}'"]*$/.exec(rest)?.[0].length ?? 0);
  }
  const lines = text.slice(0, lineStart).split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  const path = ancestors(
    lines.map(readLine),
    line.dashes.length ? { dash: line.dashes[line.dashes.length - 1] } : { col: line.keyCol }
  );
  return { path: [...path, ...tail], mode, item: line.dashes.length > 0 && mode === 'key', from };
}

/** Keys and indices of the lines above that contain a mapping at ``col`` (or an item at ``dash``). */
function ancestors(lines: Line[], start: { col: number } | { dash: number }): Path {
  const path: Path = [];
  let state = start;
  // A line's own sequence markers put indices before its key; then look for what holds it.
  const enter = (l: Line, key?: string) => {
    path.unshift(...l.dashes.map(() => 0), ...(key === undefined ? [] : [key]));
    state = l.dashes.length ? { dash: l.dashes[0] } : { col: l.col0 };
  };
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i];
    if (l.blank) continue;
    if ('col' in state) {
      if (l.key && l.keyCol < state.col)
        enter(l, l.key); // the key holding this mapping
      else if (l.dashes.length && l.keyCol === state.col) enter(l); // this mapping is a sequence item
    } else if (l.key && l.keyCol <= state.dash && !l.dashes.includes(state.dash)) {
      enter(l, l.key); // the key holding this sequence
    }
  }
  return path;
}

/** A validation error with the union-branch names taken out of its location. */
export interface SpecError {
  path: Path;
  msg: string;
}

/**
 * Make the API's errors point into the spec as written. Pydantic reports a union's
 * errors once per branch, naming the branch in the location (``InputRef``,
 * ``function-after[..., GeneratedInput]``); keep the branch that best fits what was
 * written and drop the names, so each error is a path into the document.
 */
export function cleanErrors(errors: ValidationError[], root: Schema, data: unknown): SpecError[] {
  const walked = errors.map((e) => walk(e.loc.map(String), data));
  const best = new Map<string, string>();
  for (const w of walked) {
    for (const { at, tag, value } of w.tags) {
      const key = JSON.stringify(at);
      const score = fit(root, tag, value);
      const prev = best.get(key);
      if (prev === undefined || score > fit(root, prev, value)) best.set(key, tag);
    }
  }
  const out: SpecError[] = [];
  const seen = new Set<string>();
  walked.forEach((w, i) => {
    if (w.tags.some(({ at, tag }) => best.get(JSON.stringify(at)) !== tag)) return;
    const id = JSON.stringify([w.path, errors[i].msg]);
    if (seen.has(id)) return;
    seen.add(id);
    out.push({ path: w.path, msg: errors[i].msg });
  });
  return out;
}

function walk(
  loc: string[],
  data: unknown
): { path: Path; tags: { at: Path; tag: string; value: unknown }[] } {
  const path: Path = [];
  const tags: { at: Path; tag: string; value: unknown }[] = [];
  let cur: unknown = data;
  loc.forEach((seg, i) => {
    const last = i === loc.length - 1;
    if (Array.isArray(cur) && /^\d+$/.test(seg)) {
      path.push(Number(seg));
      cur = cur[Number(seg)];
    } else if (cur && typeof cur === 'object' && !Array.isArray(cur) && seg in cur) {
      path.push(seg);
      cur = (cur as Record<string, unknown>)[seg];
    } else if (last) {
      path.push(seg); // a missing key
    } else {
      tags.push({ at: [...path], tag: seg, value: cur }); // a union branch, not in the document
    }
  });
  return { path, tags };
}

/** How well a union branch fits a value: shared keys count for, unknown keys against. */
function fit(root: Schema, tag: string, value: unknown): number {
  if (value === null || typeof value !== 'object') {
    const scalar = { string: 'str', number: 'float', boolean: 'bool' }[typeof value as string];
    return tag === scalar || (scalar === 'float' && tag === 'int') ? 10 : 0;
  }
  const model = /([A-Z][A-Za-z0-9]*)\]?$/.exec(tag)?.[1];
  const props = model ? root.$defs?.[model]?.properties : undefined;
  if (!props) return -100;
  const keys = Object.keys(value as object);
  return keys.filter((k) => k in props).length - keys.filter((k) => !(k in props)).length;
}

/** Where ``path`` is in the document: the value of a scalar, the key of a collection,
 * or (for a missing key) the key of its nearest ancestor. Offsets into the text. */
export function rangeOf(doc: Document, path: Path): [number, number] {
  for (let n = path.length; n >= 1; n--) {
    const sub = path.slice(0, n);
    const node = doc.getIn(sub, true) as Node | undefined;
    if (node === undefined) continue;
    if (isScalar(node) && node.range) return [node.range[0], node.range[1]];
    const key = keyRange(doc, sub);
    if (key) return key;
    if (node.range) return [node.range[0], node.range[0] + 1];
  }
  const first = doc.contents?.range?.[0] ?? 0;
  return [first, first + 1];
}

function keyRange(doc: Document, path: Path): [number, number] | null {
  const parent = path.length > 1 ? doc.getIn(path.slice(0, -1), true) : doc.contents;
  const last = path[path.length - 1];
  if (isMap(parent)) {
    const pair = parent.items.find((p) => isScalar(p.key) && p.key.value === last);
    if (pair && isScalar(pair.key) && pair.key.range) return [pair.key.range[0], pair.key.range[1]];
  }
  if (isSeq(parent) && typeof last === 'number') {
    const item = parent.items[last] as Node | undefined;
    if (item?.range) return [item.range[0], item.range[0] + 1];
  }
  return null;
}

/** Parse YAML (or JSON, which is YAML) into a spec object; throws on bad syntax. */
export function parseSpec(text: string): Record<string, unknown> {
  const value = parse(text);
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('a spec is a mapping (name, inputs, pair, aggregate, …)');
  }
  return value as Record<string, unknown>;
}

export function specText(spec: unknown): string {
  return stringify(spec, { lineWidth: 0 });
}

/**
 * Metric names the platform doesn't have: the first aggregation stage's against the
 * metrics, later stages' against the summaries. The spec model doesn't check names (a
 * run's planning does), so the editor does, to catch typos before a run.
 */
export function unknownMetrics(data: unknown, metrics: string[], summaries: string[]): SpecError[] {
  const stages = (data as { aggregate?: unknown })?.aggregate;
  if (!Array.isArray(stages) || metrics.length === 0) return [];
  const out: SpecError[] = [];
  stages.forEach((stage, s) => {
    if (s > 0 && summaries.length === 0) return; // no list of summaries to check against
    const known = new Set(s === 0 ? metrics : summaries);
    const list = (stage as { metrics?: unknown })?.metrics;
    if (!Array.isArray(list)) return;
    list.forEach((m, i) => {
      const name = typeof m === 'string' ? m : (m as { name?: unknown })?.name;
      if (typeof name !== 'string' || known.has(name)) return;
      const path: Path =
        typeof m === 'string'
          ? ['aggregate', s, 'metrics', i]
          : ['aggregate', s, 'metrics', i, 'name'];
      out.push({ path, msg: `Unknown ${s === 0 ? 'metric' : 'summary'} '${name}'` });
    });
  });
  return out;
}

/** The spec's ``name``, or "" when the text doesn't parse or has none. */
export function specName(text: string): string {
  try {
    const name = (parse(text) as { name?: unknown } | null)?.name;
    return typeof name === 'string' ? name : '';
  } catch {
    return '';
  }
}

/** The text with the spec's ``name`` set, keeping its comments and layout. */
export function withName(text: string, name: string): string {
  const doc = parseDocument(text);
  if (doc.errors.length || !isMap(doc.contents)) return text;
  doc.set('name', name);
  return doc.toString({ lineWidth: 0 });
}

/** A piece of summary text: plain words, or a name to show as code. */
export type Words = (string | { code: string })[];

export interface SummaryLine {
  label: string;
  words: Words;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {};
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

function joined(items: Words[], sep = ', '): Words {
  return items.flatMap((w, i) => (i ? [sep, ...w] : w));
}

function metricName(m: unknown): string {
  if (typeof m === 'string') return label(m);
  const o = obj(m);
  const name = str(o.as) ?? str(o.name) ?? '?';
  return str(o.of) ? `${name} of ${label(String(o.of))}` : label(name);
}

/**
 * What a spec does, in plain words: what it compares, how it pairs, what it adds and
 * scores. Works on partial specs (missing parts are left out).
 */
export function summarize(data: unknown): SummaryLine[] {
  const spec = obj(data);
  const out: SummaryLine[] = [];
  const inputs = obj(spec.inputs);
  const primary = str(obj(inputs.primary).dataset);
  const secondary = list(inputs.secondary).map((p): Words => {
    const o = obj(p);
    if (str(o.dataset)) return [{ code: String(o.dataset) }];
    const gen = str(o.generate);
    if (!gen) return ['?'];
    const source = str(o.like) ?? str(o.from);
    const name = str(o.name) ?? gen;
    return [{ code: name }, ` (${gen}${source ? ` from ${source}` : ''})`];
  });
  if (secondary.length || primary) {
    out.push({
      label: 'Compares',
      words: [
        ...joined(secondary.length ? secondary : [['?']]),
        ' against ',
        primary ? { code: primary } : '?',
      ],
    });
  }
  const pair = obj(spec.pair);
  const pairing: Words = str(pair.relation)
    ? ['through ', { code: String(pair.relation) }]
    : str(pair.on_attribute)
      ? ['on matching ', { code: String(pair.on_attribute) }]
      : [];
  if (pairing.length) {
    out.push({
      label: 'Pairs',
      words: [...pairing, ...(pair.common_sample ? ['; every forecast on the same hours'] : [])],
    });
  }
  if (str(spec.filter)) out.push({ label: 'Keeps', words: [{ code: String(spec.filter) }] });
  const reduce = obj(spec.reduce);
  if (list(reduce.by).length) {
    const stats = list(reduce.stats).map(String).join(', ');
    out.push({
      label: 'Reduces',
      words: [`each window of ${list(reduce.by).map(String).join(' × ')} to its ${stats || '?'}`],
    });
  }
  const fields = list(spec.fields).map((f): Words => {
    const o = obj(f);
    const detail = [
      str(o.width) && `every ${str(o.width)}`,
      str(o.window) && `over ${str(o.window)}`,
      str(o.side),
      o.fn === 'attribute' && `${str(o.attribute) ?? '?'} of each ${str(o.of) ?? 'series'}`,
      o.fn === 'conditions' &&
        `levels ${[...(o.all === false ? [] : ['all']), ...Object.keys(obj(o.levels))].join(', ')}`,
      o.fn === 'calendar' &&
        `${str(o.part)?.replace('_', ' ') ?? '?'} of ${str(o.of) === 'reference_time' ? 'the reference time' : 'the value time'}`,
      o.fn === 'within' && `polygons of ${str(o.layer) ?? '?'}`,
      o.fn === 'within' && str(o.attribute) && `labelled by ${str(o.attribute)}`,
    ]
      .filter(Boolean)
      .join(', ');
    return [
      { code: str(o.name) ?? '?' },
      ` (${str(o.fn) ?? 'expr'}${detail ? `, ${detail}` : ''})`,
    ];
  });
  if (fields.length) out.push({ label: 'Adds', words: joined(fields) });
  const stages = list(spec.aggregate);
  stages.forEach((st, i) => {
    const o = obj(st);
    const by = list(o.group_by).map((g) => label(String(g)));
    const metrics = list(o.metrics).map(metricName);
    const shown =
      metrics.length > 8
        ? `${metrics.slice(0, 8).join(', ')} and ${metrics.length - 8} more`
        : metrics.join(', ');
    const words: Words = [by.length ? `by ${by.join(' × ')}: ` : 'overall: ', shown || '?'];
    const skill = obj(o.skill);
    if (str(skill.reference)) {
      const sm = list(skill.metrics).map(metricName);
      words.push(
        '; skill against ',
        { code: String(skill.reference) },
        sm.length ? ` (${sm.join(', ')})` : ''
      );
      if (skill.test === 'dm') words.push(', with a Diebold–Mariano test');
    }
    if (o.bootstrap) words.push('; bootstrap intervals');
    out.push({ label: stages.length > 1 ? (i === 0 ? 'Scores' : 'Then') : 'Scores', words });
  });
  const unit = str(obj(spec.output).unit);
  if (unit) out.push({ label: 'Results in', words: [{ code: unit }] });
  return out;
}

export interface DiffLine {
  op: ' ' | '+' | '-';
  text: string;
}

/** A line diff (longest common subsequence): what changed between two texts. */
export function lineDiff(before: string, after: string): DiffLine[] {
  const a = before.split('\n');
  const b = after.split('\n');
  const n = a.length;
  const m = b.length;
  const lcs: number[][] = Array.from({ length: n + 1 }, () =>
    Array.from<number>({ length: m + 1 }).fill(0)
  );
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--)
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      out.push({ op: ' ', text: a[i++] });
      j++;
    } else if (i < n && (j === m || lcs[i + 1][j] >= lcs[i][j + 1]))
      out.push({ op: '-', text: a[i++] });
    else out.push({ op: '+', text: b[j++] });
  }
  return out;
}

/** The changed lines with ``context`` lines around them; gaps become null. */
export function hunks(diff: DiffLine[], context = 2): (DiffLine | null)[] {
  const keep = diff.map((_, i) =>
    diff.slice(Math.max(0, i - context), i + context + 1).some((x) => x.op !== ' ')
  );
  const out: (DiffLine | null)[] = [];
  diff.forEach((d, i) => {
    if (keep[i]) out.push(d);
    else if (out.length && out[out.length - 1] !== null) out.push(null);
  });
  if (out[out.length - 1] === null) out.pop();
  return out;
}
