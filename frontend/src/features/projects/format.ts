/** Display formats for the projects pages. */

/** `Dec 3, 2026` (UTC dates show in the viewer's time zone). */
export const formatDate = (iso: string | null | undefined): string =>
  iso
    ? new Date(iso).toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      })
    : '—';

/** `Dec 3, 2026, 09:10`. */
export const formatDateTime = (iso: string | null | undefined): string =>
  iso
    ? new Date(iso).toLocaleString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';

/**
 * How long from `start` to `end` (or now): `48s`, `3m 12s`, `2h 5m`.
 *
 * @example
 * took('2026-12-03T09:10:00Z', '2026-12-03T09:13:12Z')  // '3m 12s'
 */
export function took(start: string | null | undefined, end?: string | null): string {
  if (!start) return '—';
  const seconds = Math.max(
    0,
    Math.round(((end ? Date.parse(end) : Date.now()) - Date.parse(start)) / 1000)
  );
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

/** A run's or upload's id, short enough to read: its first 8 characters. */
export const shortId = (id: string): string => id.slice(0, 8);

export type RunMode = { mode: 'full' | 'incremental'; detail: string };

/**
 * Whether a finished run recomputed everything or only some months, and why or which
 * (from its `result`); null before it has finished.
 *
 * @example
 * runMode({ mode: 'full', why: 'the datasets it reads changed' })
 * // { mode: 'full', detail: 'the datasets it reads changed' }
 * runMode({ mode: 'incremental', months: ['2026-12'] })
 * // { mode: 'incremental', detail: '2026-12' }
 */
export function runMode(result: Record<string, unknown> | null | undefined): RunMode | null {
  if (result?.mode === 'full') {
    return { mode: 'full', detail: typeof result.why === 'string' ? result.why : '' };
  }
  if (result?.mode === 'incremental') {
    const months = Array.isArray(result.months) ? result.months.map(String) : [];
    return {
      mode: 'incremental',
      detail: months.length ? months.join(', ') : 'nothing changed',
    };
  }
  return null;
}
