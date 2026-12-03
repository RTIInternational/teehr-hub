import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import specSchema from '@/shared/v1/spec.schema.json';

import { TEMPLATES } from '../templates';

const ROOT = join(__dirname, '..', 'templates');
const PLATFORM = join(__dirname, '..', '..', '..', '..', '..', 'evaluations', 'platform');

/** Every `public.<name>` a text names. */
const publicNames = (text: string) => new Set(text.match(/public\.[a-z0-9_]+/g) ?? []);

/** The public datasets the platform's own evaluations use: known to exist here. */
const known = new Set(
  readdirSync(PLATFORM).flatMap((f) => [...publicNames(readFileSync(join(PLATFORM, f), 'utf8'))])
);

describe('evaluation templates', () => {
  it('lists every template file', () => {
    expect(TEMPLATES.map((t) => `${t.id}.yaml`).sort()).toEqual(
      readdirSync(ROOT)
        .filter((f) => f.endsWith('.yaml'))
        .sort()
    );
  });

  it.each(TEMPLATES.filter((t) => t.id !== 'blank'))('$id is a whole spec', (t) => {
    const spec = parse(t.text) as Record<string, unknown>;
    for (const key of specSchema.required) expect(spec).toHaveProperty(key);
    expect(spec.name).toBe(t.id.replaceAll('-', '_'));
  });

  it.each(TEMPLATES)('$id names only public datasets this deployment has', (t) => {
    for (const name of publicNames(t.text)) expect(known).toContain(name);
  });
});
