/**
 * The docs' pages, in the order the sidebar lists them. Each is a Markdown file under
 * content/, copied from the repo that owns it by `npm run sync:docs` (teehr's guide:
 * the web app's pages, cli/* and mcp; metrics: teehr-core's reference). Edit them there.
 */

export interface DocPage {
  /** Its path under /docs, and its file under content/ (without .md). */
  slug: string;
  title: string;
}

export interface DocSection {
  title: string;
  pages: DocPage[];
}

export const SECTIONS: DocSection[] = [
  {
    title: 'Getting started',
    pages: [
      { slug: 'overview', title: 'Overview' },
      { slug: 'cli/concepts', title: 'Concepts' },
    ],
  },
  {
    title: 'Using the web app',
    pages: [
      { slug: 'projects', title: 'Projects and members' },
      { slug: 'uploads', title: 'Uploading data' },
      { slug: 'evaluations', title: 'Evaluations and runs' },
      { slug: 'dashboards', title: 'Dashboards' },
    ],
  },
  {
    title: 'Metrics',
    pages: [{ slug: 'metrics', title: 'Metrics reference' }],
  },
  {
    title: 'Command line and Python',
    pages: [
      { slug: 'cli/getting-started', title: 'Install and sign in' },
      { slug: 'cli/tokens', title: 'Tokens and access' },
      { slug: 'cli/uploads', title: 'Uploading from the CLI' },
      { slug: 'cli/evaluations', title: 'Writing evaluation specs' },
      { slug: 'cli/reading', title: 'Reading data and results' },
      { slug: 'cli/dashboards', title: 'Dashboard specs' },
      { slug: 'cli/python', title: 'Python' },
      { slug: 'cli/jupyter', title: 'Jupyter' },
    ],
  },
  {
    title: 'AI assistants',
    pages: [{ slug: 'mcp', title: 'MCP server' }],
  },
];

export const PAGES: DocPage[] = SECTIONS.flatMap((s) => s.pages);
export const FIRST = PAGES[0].slug;

const files = import.meta.glob<string>('./content/**/*.md', {
  query: '?raw',
  import: 'default',
});

/** A page's Markdown (each page is its own chunk, loaded when it's opened). */
export function loadPage(slug: string): Promise<string> | null {
  const load = files[`./content/${slug}.md`];
  return load ? load() : null;
}

/**
 * Where a link in a page goes: another docs page (`cli/tokens#x` → `/docs/cli/tokens#x`),
 * an anchor on this page, or outside (unchanged).
 *
 * @example
 * docsHref('cli/tokens#revoking')  // '/docs/cli/tokens#revoking'
 * docsHref('#parameters')          // '#parameters'
 * docsHref('https://ucum.org/')    // 'https://ucum.org/'
 */
export function docsHref(href: string): string {
  if (/^([a-z]+:|#|\/)/i.test(href)) return href;
  return `/docs/${href}`;
}
