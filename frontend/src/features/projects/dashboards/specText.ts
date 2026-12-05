/**
 * A dashboard spec as YAML text, and back. Comments in the YAML aren't kept: specs are
 * saved as JSON (as evaluations are).
 */

import { parse, stringify } from 'yaml';

import type { DashboardSpec } from './model/dashboard';

export const specText = (spec: unknown): string => stringify(spec);

/** The text's spec, or null when it doesn't parse as a mapping with panels. */
export function parseSpecText(text: string): DashboardSpec | null {
  try {
    const parsed: unknown = parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const spec = parsed as DashboardSpec;
    return Array.isArray(spec.panels ?? []) ? spec : null;
  } catch {
    return null;
  }
}
