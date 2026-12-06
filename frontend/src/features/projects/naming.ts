/**
 * Names for new things in a project (evaluations, dashboards). Saving one is a PUT, so a
 * name that's taken would quietly make a new version of the existing one: pages offer a
 * free name and refuse a taken one.
 */

/**
 * `base`, or the first of `base_2`, `base_3`, … that isn't taken.
 *
 * @example
 * freeName('gage_skill', new Set(['gage_skill']))  // 'gage_skill_2'
 * freeName('gage_skill', new Set())                // 'gage_skill'
 */
export function freeName(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base}_${n}`)) return `${base}_${n}`;
}
