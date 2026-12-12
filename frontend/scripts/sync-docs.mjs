// Copy docs written next to the code they describe into the in-app docs
// (src/features/docs/content/), each from a pinned commit:
//
// - teehr's user guide (the web app, the CLI, Python, agents), from TEEHR_REF below:
//   edit it in teehr, then move TEEHR_REF and run `npm run sync:docs`.
// - teehr-core's metrics reference, from the commit the control plane pins (its
//   pyproject.toml, in the teehr-cloud-core submodule), so it describes the deployed
//   engine. Bumping the submodule and rerunning `npm run sync:docs` keeps them together.
//
// Links between copied pages become docs links; links to anything else in those repos
// become GitHub links at the same commit.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// teehr's v1 branch (TEEHR 1.0: the SDK and CLI for TEEHR Cloud).
const TEEHR_REF = '9bd8265a1fb91c5e2c22feb36c8b1754f23ef89e';

const here = path.dirname(fileURLToPath(import.meta.url));
const content = path.join(here, '..', 'src', 'features', 'docs', 'content');
const CONTROL_PLANE = path.join(here, '..', '..', 'teehr-cloud-core', 'control-plane');

/** The teehr-core commit the control plane installs. */
async function coreRef() {
  const pyproject = await readFile(path.join(CONTROL_PLANE, 'pyproject.toml'), 'utf8');
  const pin = pyproject.match(/teehr-core\/archive\/([0-9a-f]{40})\.zip/);
  if (!pin) throw new Error('no teehr-core archive pin in control-plane/pyproject.toml');
  return pin[1];
}

/**
 * Each copied file: where it comes from, and its docs page (`page`, a path under
 * content/ without `.md`).
 */
async function sources() {
  const guide = [
    'concepts',
    'getting-started',
    'tokens',
    'uploads',
    'evaluations',
    'reading',
    'dashboards',
    'python',
    'jupyter',
  ].map((p) => ({
    repo: 'RTIInternational/teehr',
    ref: TEEHR_REF,
    file: `docs/guide/${p}.md`,
    page: `cli/${p}`,
  }));
  // The web app's guide: the docs' own pages.
  const web = ['overview', 'projects', 'uploads', 'evaluations', 'dashboards'].map((p) => ({
    repo: 'RTIInternational/teehr',
    ref: TEEHR_REF,
    file: `docs/guide/web/${p}.md`,
    page: p,
  }));
  // How to connect an AI assistant (teehr mcp): the docs' MCP page.
  const agents = {
    repo: 'RTIInternational/teehr',
    ref: TEEHR_REF,
    file: 'docs/guide/agents.md',
    page: 'mcp',
  };
  const core = { repo: 'RTIInternational/teehr-core', ref: await coreRef() };
  return [...web, ...guide, agents, { ...core, file: 'docs/metrics.md', page: 'metrics' }];
}

/**
 * A link in a copied file: a docs page if it names one (copied, or one the docs have
 * their own of), else a GitHub link at the source's commit.
 */
export function relink(target, source, all) {
  const [file, anchor] = target.split('#');
  const tail = anchor ? `#${anchor}` : '';
  const ownedBy = (repo, f) => all.find((s) => s.repo === repo && s.file === f);
  const github = target.match(/^https:\/\/github\.com\/([^/]+\/[^/]+)\/blob\/[^/]+\/([^#]+)/);
  if (github) {
    const found = ownedBy(github[1], github[2]);
    return found ? found.page + tail : target;
  }
  if (/^([a-z]+:|#|\/)/i.test(target)) return target; // absolute, or an anchor
  const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(source.file), file));
  const found = ownedBy(source.repo, resolved);
  if (found) return found.page + tail;
  // teehr's guide overview: the docs' own Overview stands in for it.
  if (source.repo === 'RTIInternational/teehr' && resolved === 'docs/guide/overview.md') {
    return `overview${tail}`;
  }
  const kind = resolved.endsWith('/') || !path.posix.extname(resolved) ? 'tree' : 'blob';
  return `https://github.com/${source.repo}/${kind}/${source.ref}/${resolved}${tail}`;
}

/** Rewrite a file's Markdown links (`[text](target)`), leaving code alone. */
export function relinkAll(markdown, source, all) {
  const parts = markdown.split(/(```[\s\S]*?```|`[^`\n]*`)/);
  return parts
    .map((part, i) =>
      i % 2
        ? part
        : part.replace(/\]\(([^)\s]+)\)/g, (_, target) => `](${relink(target, source, all)})`),
    )
    .join('');
}

async function main() {
  const all = await sources();
  for (const s of all) {
    const url = `https://raw.githubusercontent.com/${s.repo}/${s.ref}/${s.file}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    const origin = `https://github.com/${s.repo}/blob/${s.ref}/${s.file}`;
    const banner = `<!-- Copied from ${origin} by npm run sync:docs: edit it there. -->\n\n`;
    const out = path.join(content, `${s.page}.md`);
    await mkdir(path.dirname(out), { recursive: true });
    await writeFile(out, banner + relinkAll(await res.text(), s, all));
    console.log(`${s.page}.md`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
