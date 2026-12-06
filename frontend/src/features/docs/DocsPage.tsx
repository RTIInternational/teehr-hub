/**
 * The docs: a sidebar of pages by section, and the open page's Markdown. Pages live at
 * /docs/<slug> (e.g. /docs/cli/tokens), so a heading's link (#anchor) can be shared.
 */

import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Alert, Spinner } from 'react-bootstrap';
import { Link, Navigate, NavLink, useLocation, useParams } from 'react-router-dom';

import Markdown from './components/Markdown';
import { FIRST, loadPage, PAGES, SECTIONS } from './pages';

import './docs.css';

function Sidebar() {
  return (
    <nav aria-label="Docs" className="docs-sidebar">
      {SECTIONS.map((section) => (
        <div key={section.title} className="mb-3">
          <div className="docs-section-title">{section.title}</div>
          <ul className="list-unstyled mb-0">
            {section.pages.map((p) => (
              <li key={p.slug}>
                <NavLink
                  to={`/docs/${p.slug}`}
                  end
                  className={({ isActive }) => `docs-link${isActive ? ' active' : ''}`}
                >
                  {p.title}
                </NavLink>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export default function DocsPage() {
  const slug = useParams()['*'] ?? '';
  const { hash } = useLocation();
  const at = PAGES.findIndex((p) => p.slug === slug);
  const page = useQuery({
    queryKey: ['docs-page', slug],
    queryFn: () => loadPage(slug) ?? Promise.reject(new Error(`No page ${slug}`)),
    enabled: at >= 0,
    staleTime: Infinity,
  });
  const text = page.data;

  // Once the page is drawn: to the heading the link names, else the top.
  useEffect(() => {
    if (text === undefined) return;
    const target = hash ? document.getElementById(decodeURIComponent(hash.slice(1))) : null;
    if (target) target.scrollIntoView();
    else window.scrollTo(0, 0);
  }, [text, hash, slug]);

  if (!slug) return <Navigate to={`/docs/${FIRST}`} replace />;
  const prev = at > 0 ? PAGES[at - 1] : null;
  const next = at >= 0 && at < PAGES.length - 1 ? PAGES[at + 1] : null;

  return (
    <div className="docs container-xl py-4">
      <div className="row g-4">
        <div className="col-md-3">
          <Sidebar />
        </div>
        <article className="col-md-9 docs-content">
          {at < 0 ? (
            <Alert variant="warning">
              There’s no page here. <Link to={`/docs/${FIRST}`}>Start at the overview.</Link>
            </Alert>
          ) : page.isLoading ? (
            <Spinner animation="border" size="sm" />
          ) : page.error ? (
            <Alert variant="danger">This page didn’t load: {String(page.error)}</Alert>
          ) : (
            <Markdown text={text ?? ''} />
          )}
          {at >= 0 && (
            <div className="d-flex justify-content-between border-top mt-5 pt-3 small">
              <span>{prev && <Link to={`/docs/${prev.slug}`}>← {prev.title}</Link>}</span>
              <span>{next && <Link to={`/docs/${next.slug}`}>{next.title} →</Link>}</span>
            </div>
          )}
        </article>
      </div>
    </div>
  );
}
