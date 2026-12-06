import { describe, expect, it } from 'vitest';

import { docsHref, PAGES } from '../pages';

const files = import.meta.glob<string>('../content/**/*.md', {
  query: '?raw',
  import: 'default',
  eager: true,
});
const text = (slug: string) => files[`../content/${slug}.md`];

describe('docs pages', () => {
  it('has a file for every page in the sidebar', () => {
    expect(PAGES.filter((p) => text(p.slug) === undefined).map((p) => p.slug)).toEqual([]);
  });

  it('links only to pages that exist', () => {
    const slugs = new Set(PAGES.map((p) => p.slug));
    const broken: string[] = [];
    for (const page of PAGES) {
      const markdown = (text(page.slug) ?? '').replace(/```[\s\S]*?```|`[^`\n]*`/g, '');
      for (const [, href] of markdown.matchAll(/\]\(([^)\s]+)\)/g)) {
        const to = docsHref(href);
        if (!to.startsWith('/docs/')) continue;
        const slug = to.slice('/docs/'.length).split('#')[0];
        if (!slugs.has(slug)) broken.push(`${page.slug} → ${href}`);
      }
    }
    expect(broken).toEqual([]);
  });

  it('keeps links to other pages in the app', () => {
    expect(docsHref('cli/tokens#revoking')).toBe('/docs/cli/tokens#revoking');
    expect(docsHref('metrics')).toBe('/docs/metrics');
    expect(docsHref('#parameters')).toBe('#parameters');
    expect(docsHref('https://ucum.org/')).toBe('https://ucum.org/');
  });
});
