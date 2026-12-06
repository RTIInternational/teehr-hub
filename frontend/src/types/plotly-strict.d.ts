/**
 * Plotly's strict bundle: the same API as plotly.js, with WebGL traces (scattergl) that
 * draw with precompiled shaders instead of compiling them with `Function`, which the
 * deployed Content-Security-Policy (no 'unsafe-eval') blocks.
 */
declare module 'plotly.js-strict-dist-min' {
  import * as Plotly from 'plotly.js';
  export = Plotly;
}
