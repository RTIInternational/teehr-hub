/**
 * A Mermaid diagram. Mermaid is large, so it loads (its own chunk) with the first page
 * that has a diagram.
 */

import { useEffect, useId, useState } from 'react';

type MermaidApi = (typeof import('mermaid'))['default'];
let loading: Promise<MermaidApi> | null = null;

function loadMermaid(): Promise<MermaidApi> {
  loading ??= import('mermaid').then((m) => {
    m.default.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'neutral' });
    return m.default;
  });
  return loading;
}

export default function Mermaid({ code }: { code: string }) {
  const id = `mermaid-${useId().replace(/[^a-zA-Z0-9-]/g, '')}`;
  const [svg, setSvg] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    loadMermaid()
      .then((m) => m.render(id, code))
      .then(({ svg: drawn }) => live && setSvg(drawn))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [id, code]);
  if (failed) return <pre>{code}</pre>;
  if (svg === null) return <div className="docs-diagram text-muted small">Drawing…</div>;
  // Mermaid's output, rendered with securityLevel 'strict' (no scripts, no HTML labels).
  return <div className="docs-diagram" dangerouslySetInnerHTML={{ __html: svg }} />;
}
