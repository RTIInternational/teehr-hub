// The evaluation spec's JSON Schema, from the control plane's OpenAPI document (which
// embeds teehr-core's: EvaluationSpec and its definitions under components.schemas),
// relinked to stand alone (#/$defs), for the spec editor's completion and help.
// Usage: node scripts/spec-schema.mjs <openapi.json> <out.json>
import { readFileSync, writeFileSync } from 'node:fs';

const [source, out] = process.argv.slice(2);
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

const root = relink(schemas.EvaluationSpec);
const names = Object.keys(defs).sort();
writeFileSync(
  out,
  `${JSON.stringify({ ...root, $defs: Object.fromEntries(names.map((n) => [n, defs[n]])) }, null, 2)}\n`
);
