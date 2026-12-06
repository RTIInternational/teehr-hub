/**
 * A docs page's Markdown: GitHub-flavoured (tables), headings with ids (`#anchor` links
 * work), links to other pages kept in the app, ```mermaid blocks drawn as diagrams, and
 * math (`$…$`, `$$…$$`) typeset with KaTeX.
 */

import { isValidElement, lazy, Suspense, type ReactElement, type ReactNode } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import { Link } from 'react-router-dom';
import rehypeKatex from 'rehype-katex';
import rehypeSlug from 'rehype-slug';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';

import { docsHref } from '../pages';

import 'katex/dist/katex.min.css';

const Mermaid = lazy(() => import('./Mermaid'));

/** The text of a ```mermaid block, or null for any other block. */
function mermaidCode(children: ReactNode): string | null {
  const code = Array.isArray(children) ? children[0] : children;
  if (!isValidElement(code)) return null;
  const props = (code as ReactElement<{ className?: string; children?: ReactNode }>).props;
  if (props.className !== 'language-mermaid') return null;
  const text = props.children;
  return typeof text === 'string' ? text.trimEnd() : null;
}

const COMPONENTS: Components = {
  a: ({ href = '', children }) => {
    const to = docsHref(href);
    if (to.startsWith('/')) return <Link to={to}>{children}</Link>;
    if (to.startsWith('#')) return <a href={to}>{children}</a>;
    return (
      <a href={to} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    );
  },
  pre: ({ children }) => {
    const diagram = mermaidCode(children);
    if (diagram === null) return <pre>{children}</pre>;
    return (
      <Suspense fallback={<div className="docs-diagram text-muted small">Drawing…</div>}>
        <Mermaid code={diagram} />
      </Suspense>
    );
  },
  table: ({ children }) => (
    <div className="table-responsive">
      <table className="table table-sm table-bordered align-top">{children}</table>
    </div>
  ),
};

export default function Markdown({ text }: { text: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm, remarkMath]}
      rehypePlugins={[rehypeSlug, rehypeKatex]}
      components={COMPONENTS}
      skipHtml
    >
      {text}
    </ReactMarkdown>
  );
}
