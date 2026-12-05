/**
 * A viewer's range on a panel's metric: "from [ ] to [ ]", leaving out the values past it
 * (outliers, or values that look wrong) and saying how many. Kept per metric, so switching
 * metrics and back keeps each one's range; not saved with the dashboard (its ``where`` is).
 */
import { useLayoutEffect, useMemo, useState } from 'react';

import { quantile } from '../model/colorScale';
import { inRange, limits, type Range } from '../model/dashboard';

/** What the viewer typed, as text (so "-" or "1e" can be typed on the way to a number). */
interface Typed {
  min: string;
  max: string;
}

const EMPTY: Typed = { min: '', max: '' };

function parse(text: string): number | undefined {
  const n = text.trim() === '' ? NaN : Number(text);
  return Number.isFinite(n) ? n : undefined;
}

/** Each metric's range, as typed and as numbers. */
export function useValueRanges(column: string) {
  const [typed, setTyped] = useState<Record<string, Typed>>({});
  const mine = typed[column] ?? EMPTY;
  const range = useMemo(
    (): Range => ({ min: parse(mine.min), max: parse(mine.max) }),
    [mine.min, mine.max]
  );
  return { typed: mine, range, set: (t: Typed) => setTyped({ ...typed, [column]: t }) };
}

/** An element's height, kept current as it changes (controls that wrap onto more rows). */
export function useHeight<T extends HTMLElement>() {
  const [el, measure] = useState<T | null>(null); // a callback ref: <div ref={measure}>
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    if (!el) return;
    const observer = new ResizeObserver(() => setHeight(el.offsetHeight));
    observer.observe(el); // reports the first size too
    return () => observer.disconnect();
  }, [el]);
  return { measure, height };
}

/**
 * Rows whose ``column`` is in ``range`` (all of them when it limits nothing), how many of
 * those with a value it left out, and the column's values in order (for the slider).
 */
export function keepInRange<R extends Record<string, unknown>>(
  rows: R[],
  column: string,
  range: Range
): { rows: R[]; left: number; of: number; values: number[] } {
  const values = rows
    .map((r) => r[column])
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
    .sort((a, b) => a - b);
  if (!limits(range)) return { rows, left: 0, of: values.length, values };
  const kept = rows.filter((r) => inRange(r[column], range));
  return { rows: kept, left: values.length - kept.length, of: values.length, values };
}

/** Slider steps: positions are percentiles of the values, so a long tail takes no room. */
const STEPS = 1000;

/** The value at slider position ``pos`` (a percentile of sorted ``values``). */
export function valueAt(values: number[], pos: number): number {
  return quantile(values, pos / STEPS);
}

/** The slider position of value ``v``: the share of ``values`` below it. */
export function positionOf(values: number[], v: number): number {
  if (values.length < 2) return v <= (values[0] ?? 0) ? 0 : STEPS;
  let lo = 0;
  let hi = values.length - 1;
  if (v <= values[lo]) return 0;
  if (v >= values[hi]) return STEPS;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (values[mid] <= v) lo = mid;
    else hi = mid;
  }
  const frac = (v - values[lo]) / (values[hi] - values[lo] || 1); // between neighbours, as quantile is
  return Math.round(((lo + frac) / (values.length - 1)) * STEPS);
}

/** A value at a slider's end, shown when there are no boxes. */
const fmtValue = (v: number) => String(Number(v.toPrecision(4)));

/** A slider value as typed text: a handle at an end limits nothing. */
const asText = (values: number[], pos: number, end: number) =>
  pos === end ? '' : String(Number(valueAt(values, pos).toPrecision(4)));

export function ValueRange({
  what,
  typed,
  onChange,
  left,
  of,
  values,
  boxes = false,
  slider = false,
}: {
  what: string;
  typed: Typed;
  onChange: (t: Typed) => void;
  left: number;
  of: number;
  values: number[];
  /** The from and to boxes (a panel's ``range_boxes``). */
  boxes?: boolean;
  /** A slider by percentile (a panel's ``range_slider``). */
  slider?: boolean;
}) {
  if (!boxes && !slider) return null;
  const lo = parse(typed.min);
  const hi = parse(typed.max);
  const from = lo === undefined ? 0 : positionOf(values, lo);
  const to = hi === undefined ? STEPS : positionOf(values, hi);
  const track = `linear-gradient(to right, var(--line) ${from / 10}%, var(--accent) ${from / 10}%, var(--accent) ${to / 10}%, var(--line) ${to / 10}%)`;
  return (
    <span className="value-range">
      {!boxes && <span>{what}</span>}
      {!boxes && slider && values.length > 1 && (
        <span className="range-end">{lo === undefined ? fmtValue(values[0]) : typed.min}</span>
      )}
      {boxes && (
        <label>
          {what} from{' '}
          <input
            type="number"
            step="any"
            value={typed.min}
            placeholder="min"
            onChange={(e) => onChange({ ...typed, min: e.target.value })}
            aria-label={`${what} from`}
          />
        </label>
      )}
      {slider && values.length > 1 && (
        <span
          className="dual-range"
          style={{ background: track }}
          title="Positions are percentiles of the values"
        >
          <input
            type="range"
            min={0}
            max={STEPS}
            value={from}
            style={{ zIndex: from > STEPS / 2 ? 2 : 1 }} // on top near the right, where the handles meet
            aria-label={`${what} from (percentile)`}
            aria-valuetext={lo === undefined ? 'no lower limit' : `${what} from ${typed.min}`}
            onChange={(e) =>
              onChange({ ...typed, min: asText(values, Math.min(Number(e.target.value), to), 0) })
            }
          />
          <input
            type="range"
            min={0}
            max={STEPS}
            value={to}
            aria-label={`${what} to (percentile)`}
            aria-valuetext={hi === undefined ? 'no upper limit' : `${what} to ${typed.max}`}
            onChange={(e) =>
              onChange({
                ...typed,
                max: asText(values, Math.max(Number(e.target.value), from), STEPS),
              })
            }
          />
        </span>
      )}
      {!boxes && slider && values.length > 1 && (
        <span className="range-end">
          {hi === undefined ? fmtValue(values[values.length - 1]) : typed.max}
        </span>
      )}
      {boxes && (
        <label>
          to{' '}
          <input
            type="number"
            step="any"
            value={typed.max}
            placeholder="max"
            onChange={(e) => onChange({ ...typed, max: e.target.value })}
            aria-label={`${what} to`}
          />
        </label>
      )}
      {left > 0 && (
        <span className="muted">
          {left.toLocaleString('en-US')} of {of.toLocaleString('en-US')} left out
        </span>
      )}
      {(typed.min !== '' || typed.max !== '') && (
        <button type="button" className="link" onClick={() => onChange(EMPTY)}>
          clear
        </button>
      )}
    </span>
  );
}
