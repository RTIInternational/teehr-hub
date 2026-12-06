import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';

import Markdown from '../components/Markdown';
import metrics from '../content/metrics.md?raw';

describe('docs math', () => {
  it('typesets every formula in the metrics reference', () => {
    const html = renderToString(
      <MemoryRouter>
        <Markdown text={metrics} />
      </MemoryRouter>
    );
    expect(html).not.toContain('katex-error');
    // One display formula per metric (and inline symbols in the notation table).
    expect(html.match(/class="katex-display"/g)?.length).toBe(62);
  });
});
