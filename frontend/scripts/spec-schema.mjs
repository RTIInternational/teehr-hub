// A spec's JSON Schema from the control plane's OpenAPI document, which embeds the
// evaluation spec (teehr-core's EvaluationSpec) and the dashboard spec (DashboardSpec)
// with their definitions under components.schemas, relinked to stand alone (#/$defs),
// for the spec editors' completion and help.
// Usage: node scripts/spec-schema.mjs <openapi.json> <out.json> [root, default EvaluationSpec]
import { readFileSync, writeFileSync } from 'node:fs';

const [source, out, rootName = 'EvaluationSpec'] = process.argv.slice(2);
const schemas = JSON.parse(readFileSync(source, 'utf8')).components.schemas;
const PREFIX = '#/components/schemas/';
const defs = {};

const relink = (node) => {
  if (Array.isArray(node)) return node.map(relink);
  if (node && typeof node === 'object') {
    const copy = {};
    for (const [k, v] of Object.entries(node)) {
      if (k === '$ref' && typeof v === 'string' && v.startsWith(PREFIX)) {
        const name = v.slice(PREFIX.length);
        if (!(name in defs)) {
          defs[name] = null; // claimed before walking it: definitions refer to each other
          defs[name] = relink(schemas[name]);
        }
        copy[k] = `#/$defs/${name}`;
      } else copy[k] = relink(v);
    }
    return copy;
  }
  return node;
};

const root = relink(schemas[rootName]);
const names = Object.keys(defs).sort();
writeFileSync(
  out,
  `${JSON.stringify({ ...root, $defs: Object.fromEntries(names.map((n) => [n, defs[n]])) }, null, 2)}\n`
);
