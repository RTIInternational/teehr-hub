import { describe, expect, it } from 'vitest';
import { parse, parseDocument } from 'yaml';

import {
  cleanErrors,
  describeAt,
  hunks,
  keysAt,
  lineDiff,
  placeAt,
  rangeOf,
  specName,
  summarize,
  unknownMetrics,
  valuesAt,
  withName,
  type Schema,
  type Words,
} from '../specEditing';

const SPEC = `version: 1
name: demo
inputs:
  primary: {dataset: public.usgs_streamflow}
  secondary:
    - dataset: public.nwm31_short_range
    - generate: persistence
      like: public.nwm31_short_range
aggregate:
  - group_by: [primary_series_key]
    metrics:
      - rmse
      - name: mae
        as: err
`;

/** Where the cursor is when it sits just after ``marker`` (the first one in the text). */
const at = (text: string, marker: string) => placeAt(text, text.indexOf(marker) + marker.length);

describe('placeAt', () => {
  it('finds keys being typed at each level', () => {
    expect(at(SPEC, '  secondary')).toMatchObject({ path: ['inputs'], mode: 'key' });
    expect(at(SPEC, '  secondary:')).toMatchObject({
      path: ['inputs', 'secondary'],
      mode: 'value',
    });
    expect(at(SPEC, '      lik')).toMatchObject({ path: ['inputs', 'secondary', 0], mode: 'key' });
    expect(at(SPEC, '        as')).toMatchObject({
      path: ['aggregate', 0, 'metrics', 0],
      mode: 'key',
    });
    expect(at(SPEC, '      - rms')).toMatchObject({
      path: ['aggregate', 0, 'metrics', 0],
      mode: 'key',
      item: true,
    });
  });
  it('finds values, including in flow sequences', () => {
    expect(at(SPEC, '- generate: pers')).toMatchObject({
      path: ['inputs', 'secondary', 0, 'generate'],
      mode: 'value',
    });
    expect(at(SPEC, 'group_by: [prim')).toMatchObject({
      path: ['aggregate', 0, 'group_by', 0],
      mode: 'value',
    });
    const p = at(SPEC, '- generate: pers');
    expect(SPEC.slice(p.from, p.from + 4)).toBe('pers');
  });
  it('works on half-typed text', () => {
    const text = 'inputs:\n  secondary:\n    - generate: per';
    expect(placeAt(text, text.length)).toMatchObject({
      path: ['inputs', 'secondary', 0, 'generate'],
      mode: 'value',
    });
  });
});

const SCHEMA: Schema = {
  type: 'object',
  properties: {
    inputs: { $ref: '#/$defs/Inputs' },
    flag: { anyOf: [{ type: 'boolean' }, { type: 'null' }], description: 'A flag.' },
  },
  $defs: {
    Inputs: {
      type: 'object',
      properties: {
        secondary: {
          type: 'array',
          items: { anyOf: [{ $ref: '#/$defs/InputRef' }, { $ref: '#/$defs/GeneratedInput' }] },
        },
      },
    },
    InputRef: {
      type: 'object',
      properties: { dataset: { type: 'string', description: 'A dataset.' } },
    },
    GeneratedInput: {
      type: 'object',
      properties: { generate: { enum: ['persistence', 'climatology'] }, like: { type: 'string' } },
    },
  },
};

describe('schema lookups', () => {
  it('follows references and unions', () => {
    expect(keysAt(SCHEMA, ['inputs', 'secondary', 0]).map((k) => k.key)).toEqual([
      'dataset',
      'generate',
      'like',
    ]);
    expect(valuesAt(SCHEMA, ['inputs', 'secondary', 0, 'generate'])).toEqual([
      'persistence',
      'climatology',
    ]);
    expect(valuesAt(SCHEMA, ['flag'])).toEqual(['true', 'false']);
    expect(describeAt(SCHEMA, ['inputs', 'secondary', 3, 'dataset'])).toBe('A dataset.');
  });
});

describe('errors', () => {
  const data = { inputs: { secondary: [{ datasett: 'x' }] } };
  it('keeps the union branch that fits and drops branch names', () => {
    const errors = [
      {
        loc: ['inputs', 'secondary', '0', 'InputRef', 'dataset'],
        msg: 'Field required',
        type: 'missing',
      },
      {
        loc: ['inputs', 'secondary', '0', 'InputRef', 'datasett'],
        msg: 'Extra inputs are not permitted',
        type: 'x',
      },
      {
        loc: ['inputs', 'secondary', '0', 'function-after[_check(), GeneratedInput]', 'generate'],
        msg: 'Field required',
        type: 'missing',
      },
      {
        loc: ['inputs', 'secondary', '0', 'function-after[_check(), GeneratedInput]', 'datasett'],
        msg: 'Extra inputs are not permitted',
        type: 'x',
      },
    ];
    expect(cleanErrors(errors, SCHEMA, data)).toEqual([
      { path: ['inputs', 'secondary', 0, 'dataset'], msg: 'Field required' },
      { path: ['inputs', 'secondary', 0, 'datasett'], msg: 'Extra inputs are not permitted' },
    ]);
  });
  it('points at values, keys, or the nearest ancestor of a missing key', () => {
    const doc = parseDocument(SPEC);
    const text = (path: (string | number)[]) => SPEC.slice(...rangeOf(doc, path));
    expect(text(['inputs', 'secondary', 1, 'generate'])).toBe('persistence');
    expect(text(['aggregate', 0, 'metrics'])).toBe('metrics');
    expect(text(['inputs', 'secondary', 0, 'missing'])).toBe('d'); // the item's first key
    expect(text(['pair'])).toBe('v'); // nothing to point at: the start
  });
});

describe('unknownMetrics', () => {
  it('checks the first stage against metrics and later ones against summaries', () => {
    const data = {
      aggregate: [
        { metrics: ['rmse', 'cr', { name: 'mae' }, { name: 'rmsee' }] },
        {
          metrics: [
            { name: 'mean', of: 'rmse' },
            { name: 'rmse', of: 'rmse' },
          ],
        },
      ],
    };
    expect(unknownMetrics(data, ['rmse', 'mae'], ['mean'])).toEqual([
      { path: ['aggregate', 0, 'metrics', 1], msg: "Unknown metric 'cr'" },
      { path: ['aggregate', 0, 'metrics', 3, 'name'], msg: "Unknown metric 'rmsee'" },
      { path: ['aggregate', 1, 'metrics', 1, 'name'], msg: "Unknown summary 'rmse'" },
    ]);
    expect(unknownMetrics(data, [], [])).toEqual([]); // not loaded yet: nothing to say
    // No list of summaries (the control plane has none): later stages aren't checked.
    expect(unknownMetrics(data, ['rmse', 'mae'], [])).toEqual([
      { path: ['aggregate', 0, 'metrics', 1], msg: "Unknown metric 'cr'" },
      { path: ['aggregate', 0, 'metrics', 3, 'name'], msg: "Unknown metric 'rmsee'" },
    ]);
  });
});

describe('names', () => {
  it("reads and sets the spec's name, keeping comments", () => {
    const text = 'version: 1\nname: old  # its name\ninputs: {}\n';
    expect(specName(text)).toBe('old');
    expect(withName(text, 'new')).toBe('version: 1\nname: new # its name\ninputs: {}\n');
    expect(specName('name: [')).toBe('');
    expect(withName('a: [', 'x')).toBe('a: ['); // unparsable: left alone
  });
});

const plain = (w: Words) => w.map((x) => (typeof x === 'string' ? x : `\`${x.code}\``)).join('');

describe('summarize', () => {
  it('says what a spec compares, how it pairs and what it scores', () => {
    const lines = summarize(parse(SPEC_FULL));
    expect(lines.map((l) => `${l.label}: ${plain(l.words)}`)).toEqual([
      'Compares: `public.f`, `persistence` (persistence from public.f) against `public.obs`',
      'Pairs: on matching `series_key`; every forecast on the same hours',
      'Keeps: `value_time > reference_time`',
      'Adds: `lead` (lead_time_bins, every PT6H)',
      'Scores: by lead × secondary dataset: count, rmse; skill against `persistence` (rmse), with a Diebold–Mariano test',
      'Then: by secondary dataset: median of rmse',
      'Results in: `MW`',
    ]);
  });
  it("leaves out what a partial spec doesn't have", () => {
    expect(summarize({ inputs: { primary: { dataset: 'o' } } }).map((l) => plain(l.words))).toEqual(
      ['? against `o`']
    );
    const fields = summarize({
      fields: [
        { name: 'state', fn: 'attribute', attribute: 'state_code', of: 'location' },
        { name: 'basin', fn: 'within', layer: 'my_basins', attribute: 'HUC8' },
      ],
    });
    expect(plain(fields[0].words)).toBe(
      '`state` (attribute, state_code of each location), `basin` (within, polygons of my_basins, labelled by HUC8)'
    );
    expect(summarize(null)).toEqual([]);
  });
});

const SPEC_FULL = `
inputs:
  primary: {dataset: public.obs}
  secondary:
    - dataset: public.f
    - {generate: persistence, like: public.f, name: persistence}
pair: {on_attribute: series_key, common_sample: true}
filter: value_time > reference_time
fields: [{name: lead, fn: lead_time_bins, width: PT6H}]
aggregate:
  - group_by: [lead, secondary_dataset]
    metrics: [count, rmse]
    skill: {reference: persistence, metrics: [rmse], test: dm}
  - group_by: [secondary_dataset]
    metrics: [{name: median, of: rmse}]
output: {unit: MW}
`;

describe('diff', () => {
  it('marks added and removed lines, with context around them', () => {
    const d = lineDiff('a\nb\nc\nd\ne\nf\ng', 'a\nb\nC\nd\ne\nf\ng\nh');
    expect(d.filter((x) => x.op !== ' ')).toEqual([
      { op: '-', text: 'c' },
      { op: '+', text: 'C' },
      { op: '+', text: 'h' },
    ]);
    expect(hunks(d, 1).map((x) => (x ? x.op + x.text : '…'))).toEqual([
      ' b',
      '-c',
      '+C',
      ' d',
      '…',
      ' g',
      '+h',
    ]);
  });
});
