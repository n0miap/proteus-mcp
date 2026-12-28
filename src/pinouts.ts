import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export type PinSide = 'left' | 'right' | 'top' | 'bottom';

export type PinDef = {
  pin?: number;
  name: string;
  sdfName: string;
  side: PinSide;
  offset: number;
  activeLow?: boolean;
  bubble?: boolean;
};

export type PartDomain = 'digital' | 'analog' | 'mixed' | 'passive' | 'power' | 'instrument';
export type PowerPinStyle = 'hidden' | 'explicit_single' | 'explicit_dual' | 'none';

export type IcPinout = {
  part: string;
  aliases?: string[];
  domain?: PartDomain;
  category: string;
  package: string;
  verified?: boolean;
  powerPins?: PowerPinStyle;
  simModel?: boolean;
  boxW: number;
  boxH: number;
  pinLeadGrids: number;
  pinTipOffset?: { dxGrids?: number; dyGrids?: number };
  defaultOrientation?: 'default' | 'mirror_x' | 'mirror_y' | 'rotate_cw' | 'rotate_ccw';
  defaultProps?: Record<string, string>;
  multiUnit?: { count: number; subUnits: string[] };
  minPitchX: number;
  minPitchY: number;
  sdfPins: string[];
  pins: PinDef[];
  quirks?: string[];
};

export type PinoutCatalog = {
  version: string;
  source: string;
  parts: IcPinout[];
};

export type FootprintBox = {
  x: number;
  y: number;
  width: number;
  height: number;
  centerX: number;
  centerY: number;
};

let cachedCatalog: PinoutCatalog | undefined;

function resolveCatalogPath(): string {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 4; i++) {
    const candidate = path.join(dir, 'data', 'ic-pinouts.json');
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error('Could not locate data/ic-pinouts.json relative to src/pinouts');
}

export function loadPinouts(): PinoutCatalog {
  if (!cachedCatalog) {
    const raw = fs.readFileSync(resolveCatalogPath(), 'utf8');
    cachedCatalog = JSON.parse(raw) as PinoutCatalog;
  }
  return cachedCatalog;
}

export function listPinoutParts(): string[] {
  return loadPinouts().parts.map((p) => p.part);
}

export function listPinoutsByDomain(domain: PartDomain): IcPinout[] {
  return loadPinouts().parts.filter((p) => (p.domain ?? 'digital') === domain);
}

/**
 * Normalize interchangeable 74xx logic families (74HC/74HCT/74ALS/74F/74S/74AC/74ACT -> 74LS)
 * so catalog lookups match across equivalent pinouts without duplicating entries.
 */
export function normalize74Family(part: string): string {
  return part
    .trim()
    .toUpperCase()
    .replace(/^74(?:HCT|HC|ALS|ACT|AC|AS|LS|F|S)(\d+[A-Z]*)$/, '74LS$1');
}

export function getPinout(part: string): IcPinout | undefined {
  const key = part.trim().toUpperCase();
  const parts = loadPinouts().parts;
  // 1. Exact part match
  const exact = parts.find((p) => p.part.toUpperCase() === key);
  if (exact) return exact;
  // 2. Exact alias match
  const byAlias = parts.find((p) => p.aliases?.some((a) => a.toUpperCase() === key));
  if (byAlias) return byAlias;
  // 3. Normalized 74xx family equivalence (74HC <-> 74LS <-> 74HCT <-> 74ALS)
  const normKey = normalize74Family(key);
  if (normKey !== key || /^74LS\d+/i.test(key)) {
    return parts.find(
      (p) =>
        normalize74Family(p.part) === normKey ||
        Boolean(p.aliases?.some((a) => normalize74Family(a) === normKey)),
    );
  }
  return undefined;
}

export function transformSide(
  side: PinSide,
  orientation: 'default' | 'mirror_x' | 'mirror_y' | 'rotate_cw' | 'rotate_ccw' = 'default',
): PinSide {
  if (orientation === 'mirror_x') {
    if (side === 'left') return 'right';
    if (side === 'right') return 'left';
    return side;
  }
  if (orientation === 'mirror_y') {
    if (side === 'top') return 'bottom';
    if (side === 'bottom') return 'top';
    return side;
  }
  if (orientation === 'rotate_cw') {
    const map: Record<PinSide, PinSide> = {
      left: 'top',
      top: 'right',
      right: 'bottom',
      bottom: 'left',
    };
    return map[side];
  }
  if (orientation === 'rotate_ccw') {
    const map: Record<PinSide, PinSide> = {
      left: 'bottom',
      bottom: 'right',
      right: 'top',
      top: 'left',
    };
    return map[side];
  }
  return side;
}

export function computeExpectedFootprint(
  part: string,
  cx: number,
  cy: number,
  gridPitchPx: number,
  orientation: 'default' | 'mirror_x' | 'mirror_y' | 'rotate_cw' | 'rotate_ccw' = 'default',
): FootprintBox {
  const info = getPinout(part);
  const wGrids = info ? info.boxW + info.pinLeadGrids * 2 : 10;
  const hGrids = info ? info.boxH + 1 : 12;
  const rotated = orientation === 'rotate_cw' || orientation === 'rotate_ccw';
  const width = Math.round((rotated ? hGrids : wGrids) * gridPitchPx);
  const height = Math.round((rotated ? wGrids : hGrids) * gridPitchPx);
  return {
    x: Math.round(cx - width / 2),
    y: Math.round(cy - height / 2),
    width,
    height,
    centerX: Math.round(cx),
    centerY: Math.round(cy),
  };
}

export function detectBoxOverlap(
  candidate: FootprintBox,
  existingBoxes: {
    x: number;
    y: number;
    width: number;
    height: number;
    centerX?: number;
    centerY?: number;
  }[],
  marginPx = 0,
  minPitchPx?: { dx: number; dy: number },
): {
  overlaps: boolean;
  conflicts: { x: number; y: number; width: number; height: number }[];
  suggestedX?: number;
  suggestedY?: number;
} {
  const cLeft = candidate.x - marginPx;
  const cRight = candidate.x + candidate.width + marginPx;
  const cTop = candidate.y - marginPx;
  const cBottom = candidate.y + candidate.height + marginPx;
  const conflicts = existingBoxes
    .filter((b) => {
      const bRight = b.x + b.width;
      const bBottom = b.y + b.height;
      return cLeft < bRight && cRight > b.x && cTop < bBottom && cBottom > b.y;
    })
    .map((b) => ({ x: b.x, y: b.y, width: b.width, height: b.height }));
  if (!conflicts.length) return { overlaps: false, conflicts: [] };
  const shiftX = minPitchPx?.dx ?? Math.round(candidate.width + marginPx * 2);
  const maxConflictRight = Math.max(...conflicts.map((b) => b.x + b.width));
  const suggestedX = Math.max(
    candidate.centerX + shiftX,
    Math.round(maxConflictRight + candidate.width / 2 + Math.max(marginPx, 12)),
  );
  return {
    overlaps: true,
    conflicts,
    suggestedX,
    suggestedY: candidate.centerY,
  };
}

export type PinTipPoint = { x: number; y: number; inverted?: boolean };

export type MappedPinTip = {
  requestedKey: string;
  pin: PinDef;
  side: PinSide;
  x: number;
  y: number;
  source: 'scan' | 'computed';
};

function normalizePinToken(name: string): string {
  return name.trim().toUpperCase().replace(/\$/g, '').replace(/^~/, '');
}

export function resolvePinDef(pinout: IcPinout, rawKey: string): PinDef | undefined {
  const trimmed = rawKey.trim();
  const upper = trimmed.toUpperCase();
  const exact = pinout.pins.find(
    (p) =>
      p.sdfName.toUpperCase() === upper ||
      p.name.toUpperCase() === upper ||
      (p.pin !== undefined && String(p.pin) === trimmed),
  );
  if (exact) return exact;
  const norm = normalizePinToken(trimmed);
  return pinout.pins.find(
    (p) => normalizePinToken(p.sdfName) === norm || normalizePinToken(p.name) === norm,
  );
}

export function matchPinsToTips(
  pinout: IcPinout,
  icBox: {
    x: number;
    y: number;
    width: number;
    height: number;
    pins?: {
      left?: PinTipPoint[];
      right?: PinTipPoint[];
      top?: PinTipPoint[];
      bottom?: PinTipPoint[];
    };
  },
  requestedPins: string[],
  gridPitchPx: number,
  orientation: 'default' | 'mirror_x' | 'mirror_y' | 'rotate_cw' | 'rotate_ccw' = 'default',
): { matched: MappedPinTip[]; unknownPins: string[] } {
  const matched: MappedPinTip[] = [];
  const unknownPins: string[] = [];
  const leadPx = Math.round(pinout.pinLeadGrids * gridPitchPx);

  for (const rawKey of requestedPins) {
    const def = resolvePinDef(pinout, rawKey);
    if (!def) {
      unknownPins.push(rawKey);
      continue;
    }
    const side = transformSide(def.side, orientation);
    let x0 = 0;
    let y0 = 0;
    if (def.side === 'left') {
      x0 = 0;
      y0 = def.offset;
    } else if (def.side === 'right') {
      x0 = pinout.boxW;
      y0 = def.offset;
    } else if (def.side === 'top') {
      x0 = def.offset;
      y0 = 0;
    } else {
      x0 = def.offset;
      y0 = pinout.boxH;
    }
    let x1 = x0;
    let y1 = y0;
    if (orientation === 'mirror_x') {
      x1 = pinout.boxW - x0;
      y1 = y0;
    } else if (orientation === 'mirror_y') {
      x1 = x0;
      y1 = pinout.boxH - y0;
    } else if (orientation === 'rotate_cw') {
      x1 = pinout.boxH - y0;
      y1 = x0;
    } else if (orientation === 'rotate_ccw') {
      x1 = y0;
      y1 = pinout.boxW - x0;
    }
    let compX = icBox.x;
    let compY = icBox.y;
    const tipDx = Math.round((pinout.pinTipOffset?.dxGrids ?? 0) * gridPitchPx);
    const tipDy = Math.round((pinout.pinTipOffset?.dyGrids ?? 0) * gridPitchPx);
    if (side === 'left') {
      compX = icBox.x - leadPx + tipDx;
      compY = Math.round(icBox.y + y1 * gridPitchPx) + tipDy;
    } else if (side === 'right') {
      compX = icBox.x + icBox.width + leadPx + tipDx;
      compY = Math.round(icBox.y + y1 * gridPitchPx) + tipDy;
    } else if (side === 'top') {
      compX = Math.round(icBox.x + x1 * gridPitchPx) + tipDx;
      compY = icBox.y - leadPx + tipDy;
    } else {
      compX = Math.round(icBox.x + x1 * gridPitchPx) + tipDx;
      compY = icBox.y + icBox.height + leadPx + tipDy;
    }
    const sideTips = icBox.pins?.[side] ?? [];
    let best: PinTipPoint | undefined;
    let bestDist = Infinity;
    const maxSnapDist = Math.max(10, Math.round(gridPitchPx * 0.9));
    for (const tip of sideTips) {
      const d = Math.hypot(tip.x - compX, tip.y - compY);
      if (d < bestDist && d <= maxSnapDist) {
        bestDist = d;
        best = tip;
      }
    }
    if (best) {
      matched.push({ requestedKey: rawKey, pin: def, side, x: best.x, y: best.y, source: 'scan' });
    } else {
      matched.push({
        requestedKey: rawKey,
        pin: def,
        side,
        x: compX,
        y: compY,
        source: 'computed',
      });
    }
  }
  return { matched, unknownPins };
}
