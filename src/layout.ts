import { z } from 'zod';
import type { BatchAction } from './desktop.js';

const xy = z.tuple([z.number().finite(), z.number().finite()]);
const row = {
  count: z.number().int().min(1).max(20),
  start: xy,
  step: xy,
};

export const layout = z
  .array(
    z.discriminatedUnion('kind', [
      z
        .object({ kind: z.literal('place'), ...row, select: xy.optional(), pickup: xy.optional() })
        .strict(),
      z
        .object({
          kind: z.literal('wire'),
          ...row,
          end: xy,
          endStep: xy,
          bend: z.enum(['horizontal', 'vertical']).optional(),
        })
        .strict(),
    ]),
  )
  .min(1)
  .max(20);

const pin = z.string().regex(/^[^\s.]+\.[^\s]+$/);
export const signalPairs = z
  .array(z.tuple([pin, pin]))
  .min(1)
  .max(20);

export function validateSignalPlan(
  groups: z.infer<typeof layout>,
  pairs: z.infer<typeof signalPairs>,
) {
  if (
    groups.some((g) => g.kind !== 'wire') ||
    groups.reduce((n, g) => n + g.count, 0) !== pairs.length
  )
    throw new Error('Require one signal pair per wire and no placements');
  const pins = pairs.flat().map((p) => p.toUpperCase());
  if (new Set(pins).size !== pins.length) throw new Error('Independent signals cannot reuse a pin');
  const points = new Set<string>();
  const actions = expandLayout(groups);
  for (const a of actions) {
    if (a.kind !== 'click') continue;
    const key = `${a.x},${a.y}`;
    if (points.has(key)) throw new Error('Independent signals cannot reuse an endpoint or bend');
    points.add(key);
  }
  return actions;
}

// Always round from the original anchor, never accumulate fractional grid errors.
export function expandLayout(groups: z.infer<typeof layout>): BatchAction[] {
  const actions: BatchAction[] = [];
  function point([x, y]: number[], [dx, dy] = [0, 0], i = 0) {
    return { kind: 'click' as const, x: Math.round(x + i * dx), y: Math.round(y + i * dy) };
  }
  const key = (p: ReturnType<typeof point>) => `${p.x},${p.y}`;
  const occupied = new Set<string>();
  const pickups = new Set<string>();
  for (const g of groups) {
    if (g.kind === 'place' && g.select) actions.push(point(g.select));
    for (let i = 0; i < g.count; i++) {
      const a = point(g.start, g.step, i);
      if (g.kind === 'place') {
        if (occupied.has(key(a))) throw new Error('Duplicate placement position');
        occupied.add(key(a));
        // A separate blank pickup point starts preview mode. Otherwise keep the guarded pair.
        const pickup = g.pickup ? point(g.pickup) : { ...a };
        if (g.pickup) pickups.add(key(pickup));
        actions.push(pickup, a);
      } else {
        const b = point(g.end, g.endStep, i);
        if (key(a) === key(b)) throw new Error('Wire endpoints coincide');
        actions.push(a);
        if (g.bend && a.x !== b.x && a.y !== b.y) {
          actions.push(g.bend === 'vertical' ? { ...a, y: b.y } : { ...a, x: b.x });
        }
        actions.push(b);
      }
    }
    if (g.kind === 'place') actions.push({ kind: 'escape' });
  }
  for (const pos of pickups)
    if (occupied.has(pos)) throw new Error('Pickup point overlaps a placement');
  if (actions.length > 40) throw new Error('Layout exceeds 40 actions; split into smaller groups');
  return actions;
}

export function expandLabels(specs: string[]): string[] {
  const out: string[] = [];
  for (const raw of specs) {
    const spec = raw.trim();
    if (!spec) throw new Error('Empty label specification');
    const rangeMatch = spec.match(/^(.+?)(\d+)\.\.(.+?)?(\d+)$/);
    if (!rangeMatch) {
      out.push(spec);
    } else {
      const [, prefix1, startStr, prefix2, endStr] = rangeMatch;
      if (prefix2 && prefix2 !== prefix1) {
        throw new Error(`Mismatched range prefixes in "${spec}" (${prefix1} vs ${prefix2})`);
      }
      const start = Number(startStr);
      const end = Number(endStr);
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) {
        throw new Error(`Invalid numeric range in "${spec}"`);
      }
      const padWidth =
        startStr.length > 1 && startStr.startsWith('0')
          ? startStr.length
          : endStr.length > 1 && endStr.startsWith('0')
            ? endStr.length
            : 0;
      const step = start <= end ? 1 : -1;
      for (let i = start; step > 0 ? i <= end : i >= end; i += step) {
        const numStr = padWidth > 0 ? String(i).padStart(padWidth, '0') : String(i);
        out.push(`${prefix1}${numStr}`);
        if (out.length > 64) {
          throw new Error(`Expanded label list exceeds 64 items at "${spec}"`);
        }
      }
    }
    if (out.length > 64) {
      throw new Error(`Expanded label list exceeds 64 items`);
    }
  }
  return out;
}

export type LabelSeriesSpec = {
  startX: number;
  startY: number;
  dx?: number;
  dy?: number;
  labels: string[];
  labelOffsetX?: number;
  labelOffsetY?: number;
};

export function expandSeries(series: LabelSeriesSpec[]): {
  x: number;
  y: number;
  label: string;
  labelOffsetX?: number;
  labelOffsetY?: number;
}[] {
  const out: {
    x: number;
    y: number;
    label: string;
    labelOffsetX?: number;
    labelOffsetY?: number;
  }[] = [];
  for (const s of series) {
    const expanded = expandLabels(s.labels);
    const dx = s.dx ?? 0;
    const dy = s.dy ?? 0;
    for (let i = 0; i < expanded.length; i++) {
      out.push({
        x: Math.round(s.startX + i * dx),
        y: Math.round(s.startY + i * dy),
        label: expanded[i],
        ...(s.labelOffsetX !== undefined ? { labelOffsetX: s.labelOffsetX } : {}),
        ...(s.labelOffsetY !== undefined ? { labelOffsetY: s.labelOffsetY } : {}),
      });
    }
  }
  return out;
}

export function visibleLabelLength(label: string): number {
  return label.replace(/~/g, '').trim().length;
}

export type LabelSpacingMode = 'wired_bus' | 'facing_terminals' | 'testbench_col';

export function computeLabelSpacingGrids(
  labels: string[],
  mode: LabelSpacingMode,
  opts?: { otherSideLabels?: string[]; partWidthGrids?: number },
): { grids: number; maxChars: number; otherMaxChars?: number; mode: LabelSpacingMode } {
  const expanded = expandLabels(labels);
  const maxChars = Math.max(1, ...expanded.map(visibleLabelLength));
  if (mode === 'wired_bus') {
    return { grids: Math.max(4, Math.ceil(maxChars * 0.85 + 3.5)), maxChars, mode };
  }
  if (mode === 'facing_terminals') {
    const otherExpanded = opts?.otherSideLabels?.length ? expandLabels(opts.otherSideLabels) : [];
    const otherMaxChars = otherExpanded.length
      ? Math.max(1, ...otherExpanded.map(visibleLabelLength))
      : 0;
    return {
      grids: Math.max(5, Math.ceil((maxChars + otherMaxChars) * 0.85 + 4.5)),
      maxChars,
      otherMaxChars,
      mode,
    };
  }
  const partWidthGrids = opts?.partWidthGrids ?? 4;
  return { grids: partWidthGrids + Math.ceil(maxChars * 0.85) + 3, maxChars, mode };
}

export function parseBusValue(val: string | number, width: number): (0 | 1)[] {
  if (!Number.isInteger(width) || width < 1 || width > 32) {
    throw new Error(`Invalid bus width: ${width} (expected 1..32)`);
  }
  let n: number;
  if (typeof val === 'number') {
    if (!Number.isInteger(val) || val < 0) {
      throw new Error(`Invalid bus numeric value: ${val}`);
    }
    n = val;
  } else {
    const s = val.trim();
    if (/^0x[0-9a-f]+$/i.test(s)) {
      n = parseInt(s.slice(2), 16);
    } else if (/^0b[01]+$/i.test(s)) {
      n = parseInt(s.slice(2), 2);
    } else if (/^\d+$/.test(s)) {
      n = parseInt(s, 10);
    } else {
      throw new Error(`Invalid bus value "${val}" (use 0x.., 0b.., or non-negative integer)`);
    }
  }
  const max = 2 ** width;
  if (!Number.isSafeInteger(n) || n < 0 || n >= max) {
    throw new Error(`Bus value ${val} out of range for ${width}-bit bus (0..${max - 1})`);
  }
  const bits: (0 | 1)[] = [];
  for (let i = width - 1; i >= 0; i--) {
    bits.push(((n >>> i) & 1) as 0 | 1);
  }
  return bits;
}

export function formatBusValue(
  bits: Record<string, 0 | 1 | 'HIZ' | 'CONTENTION' | 'UNKNOWN'>,
  orderedNames: string[],
): {
  valid: boolean;
  hex: string | null;
  bin: string;
  dec: number | null;
  bits: (0 | 1 | 'HIZ' | 'CONTENTION' | 'UNKNOWN')[];
} {
  if (!orderedNames.length) {
    return { valid: false, hex: null, bin: '', dec: null, bits: [] };
  }
  const values = orderedNames.map((name) => bits[name] ?? 'UNKNOWN');
  const allBinary = values.every((v) => v === 0 || v === 1);
  const bin = values
    .map((v) =>
      v === 1 ? '1' : v === 0 ? '0' : v === 'HIZ' ? 'Z' : v === 'CONTENTION' ? 'X' : '?',
    )
    .join('');
  if (!allBinary) {
    return { valid: false, hex: null, bin, dec: null, bits: values };
  }
  let dec = 0;
  for (const v of values) dec = dec * 2 + (v as 0 | 1);
  const hexDigits = Math.ceil(orderedNames.length / 4);
  const hex = '0x' + dec.toString(16).toUpperCase().padStart(hexDigits, '0');
  return { valid: true, hex, bin, dec, bits: values };
}
