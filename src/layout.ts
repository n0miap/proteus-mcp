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

export type PowerGroundSide = 'left' | 'right' | 'top' | 'bottom';
export type PowerGroundOrientation =
  | 'default'
  | 'mirror_x'
  | 'mirror_y'
  | 'rotate_cw'
  | 'rotate_ccw';

/**
 * Pick the 0-bend terminal orientation so POWER/GROUND attaches straight to a pin.
 */
export function choosePowerGroundOrientation(
  pinSide: PowerGroundSide,
  terminalType: 'GROUND' | 'POWER',
): PowerGroundOrientation {
  if (terminalType === 'POWER') {
    if (pinSide === 'left') return 'rotate_ccw';
    if (pinSide === 'right') return 'rotate_cw';
    if (pinSide === 'bottom') return 'mirror_y';
    return 'default';
  }
  // GROUND stem normally points UP into a bottom-facing triangle.
  if (pinSide === 'left') return 'rotate_cw';
  if (pinSide === 'right') return 'rotate_ccw';
  if (pinSide === 'top') return 'mirror_y';
  return 'default';
}

export type XYPoint = { x: number; y: number };
export type PlannedBusRoute = {
  index: number;
  from: XYPoint;
  to: XYPoint;
  waypoints: XYPoint[];
};

/**
 * Order multi-bit orthogonal bus routes strictly inside-out so inner lanes are drawn
 * first without pre-aiming outer lanes. Level pins (same X or Y) stay 0-bend straight.
 */
export function planInsideOutBusRoutes(opts: {
  from: XYPoint[];
  to: XYPoint[];
  corridorStartX?: number;
  corridorStartY?: number;
  pitchPx?: number;
  order?: '0_to_n' | 'n_to_0' | 'auto';
}): PlannedBusRoute[] {
  const n = Math.min(opts.from.length, opts.to.length);
  if (n <= 0) return [];
  const pitch = Math.max(4, Math.round(opts.pitchPx ?? 12));
  const indices = Array.from({ length: n }, (_, i) => i);
  const resolvedOrder =
    opts.order === '0_to_n' || opts.order === 'n_to_0'
      ? opts.order
      : n >= 2 && opts.from[0].y <= opts.from[n - 1].y
        ? '0_to_n'
        : 'n_to_0';
  // 0->7 top-to-bottom: draw bit 7 (innermost) first down to bit 0 (outermost) last.
  const drawOrder = resolvedOrder === '0_to_n' ? [...indices].reverse() : indices;
  const routes: PlannedBusRoute[] = [];
  for (let lane = 0; lane < drawOrder.length; lane++) {
    const idx = drawOrder[lane];
    const a = opts.from[idx];
    const b = opts.to[idx];
    const wps: XYPoint[] = [];
    if (a.x !== b.x && a.y !== b.y) {
      if (opts.corridorStartX !== undefined) {
        const dir = b.x >= a.x ? 1 : -1;
        const cx = Math.round(opts.corridorStartX + dir * lane * pitch);
        wps.push({ x: cx, y: a.y }, { x: cx, y: b.y });
      } else if (opts.corridorStartY !== undefined) {
        const dir = b.y >= a.y ? 1 : -1;
        const cy = Math.round(opts.corridorStartY + dir * lane * pitch);
        wps.push({ x: a.x, y: cy }, { x: b.x, y: cy });
      } else {
        wps.push({ x: b.x, y: a.y });
      }
    }
    routes.push({ index: idx, from: a, to: b, waypoints: wps });
  }
  return routes;
}

export type WireOverlapConflict = {
  wireA: number;
  wireB: number;
  orientation: 'horizontal' | 'vertical';
  coord: number;
  overlapStart: number;
  overlapEnd: number;
};

/**
 * Detect collinear overlaps (length > 0) or duplicate endpoints between distinct orthogonal wires.
 */
export function detectCollinearWireOverlaps(wires: XYPoint[][]): WireOverlapConflict[] {
  type Seg = {
    wire: number;
    orient: 'horizontal' | 'vertical';
    coord: number;
    lo: number;
    hi: number;
  };
  const segs: Seg[] = [];
  for (let w = 0; w < wires.length; w++) {
    const pts = wires[w];
    for (let i = 0; i + 1 < pts.length; i++) {
      const p0 = pts[i];
      const p1 = pts[i + 1];
      if (p0.x === p1.x && p0.y === p1.y) continue;
      if (p0.y === p1.y) {
        segs.push({
          wire: w,
          orient: 'horizontal',
          coord: p0.y,
          lo: Math.min(p0.x, p1.x),
          hi: Math.max(p0.x, p1.x),
        });
      } else if (p0.x === p1.x) {
        segs.push({
          wire: w,
          orient: 'vertical',
          coord: p0.x,
          lo: Math.min(p0.y, p1.y),
          hi: Math.max(p0.y, p1.y),
        });
      }
    }
  }
  const conflicts: WireOverlapConflict[] = [];
  for (let i = 0; i < segs.length; i++) {
    for (let j = i + 1; j < segs.length; j++) {
      const a = segs[i];
      const b = segs[j];
      if (a.wire === b.wire || a.orient !== b.orient || a.coord !== b.coord) continue;
      const start = Math.max(a.lo, b.lo);
      const end = Math.min(a.hi, b.hi);
      if (end > start) {
        conflicts.push({
          wireA: a.wire,
          wireB: b.wire,
          orientation: a.orient,
          coord: a.coord,
          overlapStart: start,
          overlapEnd: end,
        });
      }
    }
  }
  return conflicts;
}

/**
 * Compute 2-column staggered/interleaved placement coordinates with generous space-first margins.
 */
export function computeStaggeredColumnLayout(opts: {
  count: number;
  originX: number;
  originY: number;
  colGapPx: number;
  rowPitchPx: number;
  staggerYPx?: number;
}): { index: number; column: 0 | 1; x: number; y: number }[] {
  const half = Math.ceil(opts.count / 2);
  const stagger = Math.round(opts.staggerYPx ?? opts.rowPitchPx / 2);
  const out: { index: number; column: 0 | 1; x: number; y: number }[] = [];
  for (let i = 0; i < opts.count; i++) {
    const col: 0 | 1 = i < half ? 0 : 1;
    const row = col === 0 ? i : i - half;
    out.push({
      index: i,
      column: col,
      x: Math.round(opts.originX + col * opts.colGapPx),
      y: Math.round(opts.originY + row * opts.rowPitchPx + (col === 1 ? stagger : 0)),
    });
  }
  return out;
}

// ============================================================
// v2.7 Pure Layout, Calibration & Verification Helpers
// ============================================================

/**
 * Strict wire-draw pixel verification: ONLY green wire pixel growth counts.
 * Never accept `|| diff.changed`, which masks missed wires when highlights clear.
 */
export function isWirePixelVerified(
  diff: { greenDelta: number; changed?: boolean } | undefined,
): boolean {
  return Boolean(diff && diff.greenDelta > 0);
}

/**
 * Calibrated Proteus 8.17 A1 sheet viewport center Y (1920x1080 @ 125% DPI).
 * At zoom_in(2) (9.0 px/grid) CY=556; at zoom_in(3+) (13.5 px/grid) CY=551.
 */
export function calibrateViewportCenterY(zoomSteps: number): number {
  return zoomSteps <= 2 ? 556 : 551;
}

/**
 * Returns true when an expected bus specification represents Hi-Z / floating state.
 */
export function isHiZBusSpec(val: unknown): boolean {
  return typeof val === 'string' && /^(hiz|hi-z|z|gray)$/i.test(val.trim());
}

/**
 * Plan a 0-bend horizontal POWER or GROUND tie (matching the Sheet 3 Reg A golden layout).
 * Strict wire draw order: middle pin straight FIRST, then outer extraPinYs branching into the tie bar.
 */
export function planHorizontalPowerGnd(opts: {
  pinX: number;
  pinY: number;
  side: 'left' | 'right';
  terminalType: 'GROUND' | 'POWER';
  termOffsetGrids?: number;
  tieBarOffsetGrids?: number;
  extraPinYs?: number[];
  pitchPx: number;
}): {
  terminal: {
    x: number;
    y: number;
    orientation: PowerGroundOrientation;
    type: 'GROUND' | 'POWER';
  };
  pinTip: XYPoint;
  tieBarX: number;
  wires: { from: XYPoint; to: XYPoint; waypoints: XYPoint[] }[];
} {
  const dir = opts.side === 'left' ? -1 : 1;
  const termOffset = opts.termOffsetGrids ?? 7;
  const tieOffset = opts.tieBarOffsetGrids ?? 3;
  const pitch = opts.pitchPx;
  const orientation = choosePowerGroundOrientation(opts.side, opts.terminalType);
  const termX = Math.round(opts.pinX + dir * termOffset * pitch);
  const pinTipX = Math.round(termX - dir * pitch); // rotate_cw/ccw extends 1g toward IC
  const tieBarX = Math.round(opts.pinX + dir * tieOffset * pitch);

  const wires: { from: XYPoint; to: XYPoint; waypoints: XYPoint[] }[] = [
    // Middle pin straight into horizontal terminal FIRST
    { from: { x: opts.pinX, y: opts.pinY }, to: { x: pinTipX, y: opts.pinY }, waypoints: [] },
  ];
  for (const ey of opts.extraPinYs ?? []) {
    if (ey === opts.pinY) continue;
    wires.push({
      from: { x: opts.pinX, y: ey },
      to: { x: tieBarX, y: opts.pinY },
      waypoints: [{ x: tieBarX, y: ey }],
    });
  }
  return {
    terminal: { x: termX, y: opts.pinY, orientation, type: opts.terminalType },
    pinTip: { x: pinTipX, y: opts.pinY },
    tieBarX,
    wires,
  };
}

/**
 * Plan a symmetric 0-crossing `> <` chevron fan-in (e.g. 2x 74LS173 Q0..3 -> 74LS245 A0..7).
 * Top half going down uses decreasing bendX; bottom half going up uses increasing bendX.
 */
export function planChevronFanIn(opts: {
  topFrom: XYPoint[];
  bottomFrom: XYPoint[];
  to: XYPoint[];
  innerBendX: number;
  pitchPx: number;
}): {
  index: number;
  half: 'top' | 'bottom';
  bendX: number;
  from: XYPoint;
  to: XYPoint;
  waypoints: XYPoint[];
}[] {
  const k = opts.topFrom.length;
  const m = opts.bottomFrom.length;
  if (opts.to.length < k + m) {
    throw new Error(`planChevronFanIn expected >= ${k + m} target pins, got ${opts.to.length}`);
  }
  const pitch = opts.pitchPx;
  const routes: {
    index: number;
    half: 'top' | 'bottom';
    bendX: number;
    from: XYPoint;
    to: XYPoint;
    waypoints: XYPoint[];
  }[] = [];

  // Top half (going down): decreasing bendX (bit 0 farthest right)
  for (let i = 0; i < k; i++) {
    const a = opts.topFrom[i];
    const b = opts.to[i];
    const bendX = Math.round(opts.innerBendX + (k - 1 - i) * pitch);
    const waypoints =
      a.y === b.y
        ? []
        : [
            { x: bendX, y: a.y },
            { x: bendX, y: b.y },
          ];
    routes.push({ index: i, half: 'top', bendX, from: a, to: b, waypoints });
  }
  // Bottom half (going up): increasing bendX (MSB farthest right)
  for (let j = 0; j < m; j++) {
    const a = opts.bottomFrom[j];
    const b = opts.to[k + j];
    const bendX = Math.round(opts.innerBendX + j * pitch);
    const waypoints =
      a.y === b.y
        ? []
        : [
            { x: bendX, y: a.y },
            { x: bendX, y: b.y },
          ];
    routes.push({ index: k + j, half: 'bottom', bendX, from: a, to: b, waypoints });
  }
  return routes;
}

/**
 * Plan a compact 1-grid-spaced vertical bus spine with bottom-left (or top-left) DEFAULT header.
 * Eliminates wasted trunk above the highest connected IC and avoids crossings on right-side taps.
 */
export function planCompactBusSpine(opts: {
  width: number;
  spineStartX: number;
  topY: number;
  bottomY: number;
  pitchPx: number;
  headerAnchor?: 'bottom_left' | 'top_left';
  headerGapGrids?: number;
  labelPrefix?: string;
}): {
  laneSpacingPx: number;
  lanes: { bit: number; x: number; topY: number; bottomY: number }[];
  header: { bit: number; x: number; y: number; label: string; elbowX: number }[];
} {
  if (!Number.isInteger(opts.width) || opts.width < 1 || opts.width > 32) {
    throw new Error(`Invalid bus spine width: ${opts.width}`);
  }
  const pitch = opts.pitchPx;
  const anchor = opts.headerAnchor ?? 'bottom_left';
  const gap = opts.headerGapGrids ?? 6;
  const prefix = opts.labelPrefix ?? 'BUS';
  const minY = Math.min(opts.topY, opts.bottomY);
  const maxY = Math.max(opts.topY, opts.bottomY);

  const lanes = Array.from({ length: opts.width }, (_, bit) => ({
    bit,
    x: Math.round(opts.spineStartX + bit * pitch),
    topY: Math.round(minY),
    bottomY: Math.round(maxY),
  }));

  const headerX = Math.round(opts.spineStartX - gap * pitch);
  const header = Array.from({ length: opts.width }, (_, k) => {
    // MSB on top, LSB on bottom for natural reading
    const bit = opts.width - 1 - k;
    const y =
      anchor === 'bottom_left' ? Math.round(maxY - bit * pitch) : Math.round(minY + k * pitch);
    return {
      bit,
      x: headerX,
      y,
      label: `${prefix}${bit}`,
      elbowX: lanes[bit].x,
    };
  });

  return { laneSpacingPx: Math.round(pitch), lanes, header };
}

/**
 * Compute uniform translation (dx, dy) between expected testbench control coordinates
 * and live detected logicControls using consensus voting + median of inliers.
 */
export function computeCalibrationOffset(
  expectedControls: Record<string, { x: number; y: number; kind?: string }>,
  detectedControls: { kind?: string; centerX: number; centerY: number }[],
  opts?: { maxShiftPx?: number; tolerancePx?: number },
): {
  dx: number;
  dy: number;
  matched: number;
  total: number;
  confidence: number;
  maxResidualPx: number;
} {
  const expected = Object.values(expectedControls);
  if (!expected.length) throw new Error('expectedControls is empty');
  const maxShift = opts?.maxShiftPx ?? 600;
  const tol = opts?.tolerancePx ?? 10;
  const preferred = detectedControls.filter((d) => d.kind !== 'probe');
  const pool = preferred.length >= Math.min(2, expected.length) ? preferred : detectedControls;
  if (!pool.length) {
    throw new Error('No live logicControls detected on canvas for calibration');
  }

  let bestInliers: { dx: number; dy: number; err: number }[] = [];
  const seenBuckets = new Set<string>();

  for (const exp of expected) {
    for (const det of pool) {
      const cdx = Math.round(det.centerX - exp.x);
      const cdy = Math.round(det.centerY - exp.y);
      if (Math.abs(cdx) > maxShift || Math.abs(cdy) > maxShift) continue;
      const bucket = `${Math.round(cdx / 4)},${Math.round(cdy / 4)}`;
      if (seenBuckets.has(bucket)) continue;
      seenBuckets.add(bucket);

      // Enforce 1-to-1 matching so a single detected control cannot satisfy multiple expected ones
      const usedDet = new Set<number>();
      const inliers: { dx: number; dy: number; err: number }[] = [];
      for (const e2 of expected) {
        let bestErr = Infinity;
        let bestIdx = -1;
        let bd = 0;
        let by = 0;
        for (let di = 0; di < pool.length; di++) {
          if (usedDet.has(di)) continue;
          const d2 = pool[di];
          const ex = e2.x + cdx;
          const ey = e2.y + cdy;
          const err = Math.hypot(d2.centerX - ex, d2.centerY - ey);
          if (err < bestErr) {
            bestErr = err;
            bestIdx = di;
            bd = d2.centerX - e2.x;
            by = d2.centerY - e2.y;
          }
        }
        if (bestIdx !== -1 && bestErr <= tol) {
          usedDet.add(bestIdx);
          inliers.push({ dx: bd, dy: by, err: bestErr });
        }
      }
      if (
        inliers.length > bestInliers.length ||
        (inliers.length === bestInliers.length &&
          inliers.reduce((s, r) => s + r.err, 0) < bestInliers.reduce((s, r) => s + r.err, 0))
      ) {
        bestInliers = inliers;
      }
    }
  }

  const minRequired = Math.max(1, Math.ceil(expected.length * 0.5));
  if (bestInliers.length < minRequired) {
    throw new Error(
      `Calibration matched only ${bestInliers.length}/${expected.length} controls (need >= ${minRequired})`,
    );
  }

  const median = (arr: number[]) => {
    const s = [...arr].sort((a, b) => a - b);
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
  };
  const dx = Math.round(median(bestInliers.map((r) => r.dx)));
  const dy = Math.round(median(bestInliers.map((r) => r.dy)));
  const maxResidualPx = +Math.max(
    0,
    ...bestInliers.map((r) => Math.hypot(r.dx - dx, r.dy - dy)),
  ).toFixed(2);
  return {
    dx,
    dy,
    matched: bestInliers.length,
    total: expected.length,
    confidence: +(bestInliers.length / expected.length).toFixed(3),
    maxResidualPx,
  };
}

export type AnalogReading = {
  valid: boolean;
  value?: number;
  unit?: string;
  raw: string;
  normalized: string;
};

/**
 * Parse analog meter OCR text (e.g. "-12.0V", "+4.98", "350 mV", "-1.25mA", "O.00V").
 * Normalizes numeric OCR glitches inside the number token and scales SI prefixes to base V/A/Ohm/Hz.
 */
export function parseAnalogReading(rawText: string): AnalogReading {
  const raw = String(rawText ?? '').trim();
  if (!raw) return { valid: false, raw, normalized: '' };
  let norm = raw.replace(/[−–—]/g, '-').replace(/,/g, '.').replace(/\s+/g, ' ').trim();
  // Require word start (no match inside words like "NO"), at least one real digit [0-9],
  // and use (?![A-Za-z]) so Unicode units like Ω (\W) are preserved.
  const m = norm.match(
    /(?<![A-Za-z])([+-]?\s*(?=[0-9OoIl.]*[0-9])[0-9OoIl]+(?:\.[0-9OoIl]+)?)\s*([munµkM]?)\s*([VvAaΩ]|Ohm|Hz)?(?![A-Za-z])/,
  );
  if (!m) return { valid: false, raw, normalized: norm };
  const numStr = m[1].replace(/\s+/g, '').replace(/[Oo]/g, '0').replace(/[Il]/g, '1');
  const num = Number.parseFloat(numStr);
  if (!Number.isFinite(num)) return { valid: false, raw, normalized: norm };
  const prefix = m[2] ?? '';
  const unitRaw = (m[3] ?? '').toUpperCase();
  const scaleMap: Record<string, number> = {
    '': 1,
    m: 1e-3,
    u: 1e-6,
    µ: 1e-6,
    n: 1e-9,
    k: 1e3,
    M: 1e6,
  };
  const scale = scaleMap[prefix] ?? 1;
  const value = +(num * scale).toPrecision(10);
  const unit = unitRaw === 'V' || unitRaw === 'A' ? unitRaw : m[3] ? m[3] : undefined;
  return {
    valid: true,
    value,
    ...(unit ? { unit } : {}),
    raw,
    normalized: `${numStr}${prefix}${m[3] ?? ''}`,
  };
}

export type AnalogFeedbackPlan = {
  sumX: number;
  feedbackDropOutX: number;
  segments: { from: XYPoint; to: XYPoint; label: string }[];
};

/**
 * Plan a strictly 1-axis analog Op-Amp summing node and overhead feedback loop (Rules A & B).
 * Emits the primary R_in.2 -> (sumX, minusPinY) -> (-IP) wire FIRST so subsequent feedback/branch
 * wires land on an existing wire/pin (obeying Proteus 8.17's open-space wire rule with zero 1g jogs).
 */
export function planAnalogFeedbackLoop(opts: {
  opampLeftX: number;
  minusPinY: number;
  outPinX: number;
  outPinY: number;
  feedbackLeftX: number;
  feedbackRightX: number;
  feedbackY: number;
  gridPitchPx: number;
  inputResistors: { rightPinX: number; y: number; name?: string }[];
  summingNodeOffsetGrids?: number;
}): AnalogFeedbackPlan {
  if (!opts.inputResistors.length) {
    throw new Error('planAnalogFeedbackLoop requires at least 1 input resistor');
  }
  const pitch = opts.gridPitchPx;
  const sumOffset = opts.summingNodeOffsetGrids ?? 3;
  const sumX = Math.round(opts.opampLeftX - sumOffset * pitch);
  const outX = Math.round(opts.outPinX);
  const fbY = Math.round(opts.feedbackY);
  const minusY = Math.round(opts.minusPinY);
  const outY = Math.round(opts.outPinY);
  const fbLX = Math.round(opts.feedbackLeftX);
  const fbRX = Math.round(opts.feedbackRightX);
  const segments: { from: XYPoint; to: XYPoint; label: string }[] = [];
  const pushSeg = (from: XYPoint, to: XYPoint, label: string) => {
    const f = { x: Math.round(from.x), y: Math.round(from.y) };
    const t = { x: Math.round(to.x), y: Math.round(to.y) };
    if (f.x === t.x && f.y === t.y) return;
    segments.push({ from: f, to: t, label });
  };

  // 1. Primary summing trunk + direct path from feedback left down to -IP (anchor wire first).
  const firstIn = opts.inputResistors[0];
  pushSeg(
    { x: firstIn.rightPinX, y: firstIn.y },
    { x: sumX, y: firstIn.y },
    `${firstIn.name ?? 'R_in0'}_to_sum`,
  );
  pushSeg({ x: sumX, y: firstIn.y }, { x: sumX, y: minusY }, 'sum_trunk_to_minus_y');
  pushSeg({ x: sumX, y: minusY }, { x: opts.opampLeftX, y: minusY }, 'sum_to_minus_ip');

  // 2. Remaining input resistors land strictly perpendicular on the SAME sumX axis (0 overshoot).
  for (let i = 1; i < opts.inputResistors.length; i++) {
    const r = opts.inputResistors[i];
    const ry = Math.round(r.y);
    pushSeg({ x: r.rightPinX, y: ry }, { x: sumX, y: ry }, `${r.name ?? `R_in${i}`}_to_sum`);
    if (ry > minusY) {
      pushSeg({ x: sumX, y: ry }, { x: sumX, y: minusY }, `${r.name ?? `R_in${i}`}_up_to_sum`);
    } else if (ry < Math.round(firstIn.y)) {
      pushSeg(
        { x: sumX, y: ry },
        { x: sumX, y: Math.round(firstIn.y) },
        `${r.name ?? `R_in${i}`}_down_to_sum`,
      );
    }
  }

  // 3. Feedback left drop connects strictly on sumX axis (no 1g offset).
  pushSeg({ x: fbLX, y: fbY }, { x: sumX, y: fbY }, 'fb_left_horiz');
  const topSumY = Math.min(minusY, ...opts.inputResistors.map((r) => Math.round(r.y)));
  pushSeg({ x: sumX, y: fbY }, { x: sumX, y: topSumY }, 'fb_left_drop');

  // 4. Feedback right drop down to Op-Amp output pin.
  pushSeg({ x: fbRX, y: fbY }, { x: outX, y: fbY }, 'fb_right_horiz');
  pushSeg({ x: outX, y: fbY }, { x: outX, y: outY }, 'fb_right_drop');

  return { sumX, feedbackDropOutX: outX, segments };
}
