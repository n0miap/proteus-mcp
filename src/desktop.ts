import fs from 'node:fs/promises';
import path from 'node:path';
import { PersistentHelper, HELPER_TIMEOUT } from './helper.js';
import { ROOT, ARTIFACTS, config, run, id, getCustomKey } from './common.js';
export type Control = {
  name: string;
  automationId: string;
  type: string;
  class: string;
  value: string | null;
  enabled: boolean;
  offscreen: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
};
export type Inspection = {
  pid: number;
  title: string;
  bounds: { x: number; y: number; width: number; height: number };
  controls: Control[];
};
let helper: PersistentHelper | undefined;
let desktopQueue: Promise<unknown> = Promise.resolve();
export function closeDesktopHelper() {
  helper?.close();
  helper = undefined;
}
process.once('exit', closeDesktopHelper);
process.once('beforeExit', closeDesktopHelper);
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.once(signal, () => {
    closeDesktopHelper();
    process.exit(0);
  });
export function desktop(
  action: string,
  args: Record<string, unknown> = {},
  app = 'proteus',
): Promise<any> {
  const next = desktopQueue.then(() => runDesktopRaw(action, args, app));
  desktopQueue = next.catch(() => {});
  return next;
}
async function runDesktopRaw(
  action: string,
  args: Record<string, unknown> = {},
  app = 'proteus',
): Promise<any> {
  const started = Date.now(),
    input = { action, app, ...args };
  let v: any;
  const mode = process.env.EDA_MCP_HELPER === 'oneshot' ? 'oneshot' : 'persistent';
  if (mode === 'oneshot') {
    const request = Buffer.from(JSON.stringify(input)).toString('base64');
    const r = await run(
      'powershell.exe',
      [
        '-NoProfile',
        '-STA',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        path.join(ROOT, 'scripts', 'desktop.ps1'),
        '-Request',
        request,
      ],
      config.desktopTimeoutMs,
    );
    if (r.timedOut) throw new Error(HELPER_TIMEOUT);
    try {
      v = JSON.parse(r.stdout.replace(/^\uFEFF/, ''));
    } catch {
      throw new Error(
        `Desktop helper failed (exit ${r.code}): ${r.stderr.slice(0, 1000)} stdout=${r.stdout.slice(0, 500)}`,
      );
    }
    if (r.code !== 0 || v.error) throw new Error(v.error || r.stderr);
  } else {
    helper ??= new PersistentHelper('powershell.exe', [
      '-NoProfile',
      '-STA',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      path.join(ROOT, 'scripts', 'desktop.ps1'),
      '-Persistent',
      '-ParentPid',
      String(process.pid),
    ]);
    v = await helper.request(input, config.desktopTimeoutMs);
    if (v?.error) throw new Error(v.error);
  }
  if (v && !Array.isArray(v)) {
    v.helperElapsedMs = Date.now() - started;
    v.helperMode = mode;
  }
  return v;
}
export function compileSafeRegex(pattern: string, label = 'pattern'): RegExp {
  if (typeof pattern !== 'string' || pattern.length === 0 || pattern.length > 128) {
    throw new Error(`Invalid ${label} regex length (expected 1..128 chars)`);
  }
  if (/\([^)]*[+*][^)]*\)[+*{]|([+*]|\{\d+,\d*\})\s*([+*]|\{\d+)/.test(pattern)) {
    throw new Error(`Unsafe ${label} regex pattern (nested quantifiers rejected)`);
  }
  try {
    return new RegExp(pattern, 'i');
  } catch (e) {
    throw new Error(
      `Invalid ${label} regex "${pattern}": ${e instanceof Error ? e.message : String(e)}`,
    );
  }
}
export function filterInspection(
  res: Inspection,
  opts?: { filter?: string; maxItems?: number; verbose?: boolean; scope?: string },
) {
  if (opts?.verbose || opts?.scope === 'dialogs') return res;
  const totalControls = res.controls.length;
  let controls = res.controls;
  if (opts?.filter) {
    const re = compileSafeRegex(opts.filter, 'filter');
    controls = controls.filter(
      (c) =>
        re.test(c.name || '') ||
        re.test(c.automationId || '') ||
        re.test(c.class || '') ||
        re.test(c.value || '') ||
        re.test(c.type || ''),
    );
  }
  const maxItems = Math.max(1, Math.min(500, opts?.maxItems ?? 60));
  const truncated = controls.length > maxItems;
  return {
    ...res,
    controls: controls.slice(0, maxItems),
    totalControls,
    truncated,
  };
}
export function compactScanResult(scan: any, includePinTips = false) {
  const out: any = {
    pid: scan.pid,
    snapshotId: scan.snapshotId,
    gridPitchPx: scan.gridPitchPx,
    bounds: scan.bounds,
    returnImage: Boolean(scan.returnImage),
  };
  if (scan.path) out.path = scan.path;
  if (Array.isArray(scan.icBoxes)) {
    out.icBoxes = scan.icBoxes.map((b: any) => ({
      x: b.x,
      y: b.y,
      width: b.width,
      height: b.height,
      centerX: b.centerX,
      centerY: b.centerY,
      ...(includePinTips && b.pins ? { pins: b.pins } : {}),
    }));
  }
  if (scan.logicDots) {
    const ld: any = {
      redHigh: scan.logicDots.redHigh,
      blueLow: scan.logicDots.blueLow,
      grayHiZ: scan.logicDots.grayHiZ,
      yellowContention: scan.logicDots.yellowContention,
    };
    if (scan.logicDots.contentionPoints?.length) {
      ld.contentionPoints = scan.logicDots.contentionPoints.slice(0, 10);
    }
    out.logicDots = ld;
  }
  if (scan.probeValues) out.probeValues = scan.probeValues;
  if (scan.sheetBorder) out.sheetBorder = scan.sheetBorder;
  if (scan.wires) out.wires = scan.wires;
  if (scan.logicControls) out.logicControls = scan.logicControls;
  return out;
}
export const inspect = (
  pid?: number,
  scope?: 'dialogs' | 'export' | 'devices',
): Promise<Inspection> =>
  desktop('inspect', { pid, scope }).catch((err: unknown) => {
    // A transient Qt window may disappear during enumeration. Refresh only
    // this read, once, and only when pinned to the original process.
    if (!pid || !(err instanceof Error) || !err.message.startsWith('STALE_UIA:')) throw err;
    return desktop('inspect', { pid, scope });
  });
const SNAPSHOT_TTL_MS = 300000;
const MAX_SCREENSHOTS = 40;
export type CropRect = { x: number; y: number; width: number; height: number };
export const PROTEUS_KEY_MAP = {
  escape: '{ESC}',
  enter: '{ENTER}',
  tab: '{TAB}',
  delete: '{DEL}',
  backspace: '{BS}',
  space: ' ',
  undo: '^z',
  redo: '^y',
  copy: '^c',
  paste: '^v',
  cut: '^x',
  select_all: '^a',
  find_component: 'e',
  pick_devices: 'p',
  save: '^s',
  edit_properties: '^e',
  rotate_cw: '{SUBTRACT}',
  rotate_ccw: '{ADD}',
  mirror_x: '^m',
  zoom_fit: '{F8}',
  zoom_in: '{F6}',
  zoom_out: '{F7}',
  center_cursor: '{F5}',
  page_up: '{PGUP}',
  page_down: '{PGDN}',
  pat: 'a',
  property_assignment: 'a',
  toggle_grid: 'g',
  set_origin: 'o',
  toggle_war: 'w',
  redraw: 'r',
  send_to_back: '^b',
  bring_to_front: '^f',
  run_sim: '{F12}',
  pause_sim: '{BREAK}',
  stop_sim: '+{BREAK}',
  up: '{UP}',
  down: '{DOWN}',
  left: '{LEFT}',
  right: '{RIGHT}',
} as const;
export type ProteusKey = keyof typeof PROTEUS_KEY_MAP;
async function pruneArtifactGroup(pattern: RegExp, maxKeep: number) {
  const entries = (await fs.readdir(ARTIFACTS))
    .filter((f) => pattern.test(f))
    .map((f) => path.join(ARTIFACTS, f));
  if (entries.length <= maxKeep) return;
  const withStat = await Promise.all(
    entries.map(async (p) => ({ p, m: (await fs.stat(p).catch(() => null))?.mtimeMs ?? 0 })),
  );
  withStat.sort((a, b) => b.m - a.m);
  await Promise.all(withStat.slice(maxKeep).map((x) => fs.unlink(x.p).catch(() => {})));
}
export async function pruneOldArtifacts() {
  try {
    await Promise.all([
      pruneArtifactGroup(/^screen-[0-9a-f-]+\.png$/i, MAX_SCREENSHOTS),
      pruneArtifactGroup(/^netlist-[0-9a-f-]+\.SDF$/i, MAX_SCREENSHOTS),
      pruneArtifactGroup(/^simulation-[0-9a-f-]+\.json$/i, MAX_SCREENSHOTS),
      pruneArtifactGroup(/^component-[0-9a-f-]+\.json$/i, MAX_SCREENSHOTS),
      pruneArtifactGroup(/^firmware-[0-9a-f-]+\.json$/i, MAX_SCREENSHOTS),
      pruneArtifactGroup(/^toolwin-[0-9a-f-]+\.png$/i, MAX_SCREENSHOTS),
    ]);
  } catch {
    // Best-effort artifact hygiene
  }
}
const snapshots = new Map<
  string,
  { pid: number; title: string; bounds: Inspection['bounds']; time: number; path: string }
>();
function registerSnapshot(pid: number, title: string, bounds: Inspection['bounds'], shotPath = '') {
  const snapshotId = id();
  const now = Date.now();
  for (const [key, old] of snapshots) if (now - old.time > SNAPSHOT_TTL_MS) snapshots.delete(key);
  snapshots.set(snapshotId, { pid, title, bounds, time: now, path: shotPath });
  return snapshotId;
}
export function resolveProteusKey(key: ProteusKey): string {
  return getCustomKey(key) ?? PROTEUS_KEY_MAP[key];
}
export function isSnapshotValid(snapshotId: string): boolean {
  const s = snapshots.get(snapshotId);
  return Boolean(s && Date.now() - s.time <= SNAPSHOT_TTL_MS);
}
export function snapshotTarget(snapshotId: string) {
  const s = snapshots.get(snapshotId);
  if (!s || Date.now() - s.time > SNAPSHOT_TTL_MS)
    throw new Error('Screenshot expired; capture again or call proteus_scan_canvas');
  return s;
}
export async function screenshot(
  pid?: number,
  maximize = false,
  captureMode: 'screen' | 'window' = 'window',
  crop?: CropRect,
  returnImage = true,
) {
  const output = path.join(ARTIFACTS, `screen-${id()}.png`);
  const r = await desktop('screenshot', { pid, output, maximize, captureMode, crop });
  const snapshotId = registerSnapshot(r.pid, r.title, r.bounds, output);
  void pruneOldArtifacts();
  return { ...r, snapshotId, returnImage };
}
export type OcrRoiSpec = {
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
};
export type OcrRoiResult = {
  name: string;
  lines: string[];
  text: string;
  region: CropRect;
};
export async function ocrRois(
  pid: number | undefined,
  rois: OcrRoiSpec[],
): Promise<{ ok: boolean; pid: number; results: OcrRoiResult[] }> {
  if (!rois.length || rois.length > 32) {
    throw new Error('Expected 1..32 ROIs for ocrRois');
  }
  return desktop('ocr_rois', { pid, rois });
}
export type ProbePoint = { name: string; x: number; y: number; dotX?: number; dotY?: number };
export type ScanCanvasOptions = {
  pid?: number;
  region?: CropRect;
  scanX?: number[];
  scanY?: number[];
  icBoxes?: boolean;
  pinTips?: boolean;
  logicDots?: boolean;
  logicControls?: boolean;
  slim?: boolean;
  probePoints?: ProbePoint[];
  captureMode?: 'screen' | 'window';
  returnImage?: boolean;
};
export type IcBox = {
  x: number;
  y: number;
  width: number;
  height: number;
  centerX: number;
  centerY: number;
  pins?: {
    left: { x: number; y: number; inverted?: boolean }[];
    right: { x: number; y: number; inverted?: boolean }[];
    top: { x: number; y: number; inverted?: boolean }[];
    bottom: { x: number; y: number; inverted?: boolean }[];
  };
};
export function captureCanvasAnchor(icBoxes: IcBox[] | undefined): IcBox[] {
  if (!Array.isArray(icBoxes)) return [];
  return [...icBoxes]
    .sort((a, b) => b.width * b.height - a.width * a.height)
    .slice(0, 12)
    .map((b) => ({
      x: b.x,
      y: b.y,
      width: b.width,
      height: b.height,
      centerX: b.centerX,
      centerY: b.centerY,
    }));
}
export function checkCanvasDrift(
  beforeBoxes: IcBox[] | undefined,
  afterBoxes: IcBox[] | undefined,
  tolerancePx = 3,
): { drifted: boolean; dx: number; dy: number; matchedCount: number } {
  if (!beforeBoxes?.length || !afterBoxes?.length) {
    return { drifted: false, dx: 0, dy: 0, matchedCount: 0 };
  }
  const used = new Set<number>();
  const deltas: { dx: number; dy: number }[] = [];
  for (const b of beforeBoxes) {
    let bestIdx = -1;
    let bestDist = Infinity;
    for (let i = 0; i < afterBoxes.length; i++) {
      if (used.has(i)) continue;
      const a = afterBoxes[i];
      if (Math.abs(a.width - b.width) <= 2 && Math.abs(a.height - b.height) <= 2) {
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
    }
    if (bestIdx !== -1) {
      used.add(bestIdx);
      const a = afterBoxes[bestIdx];
      deltas.push({ dx: a.x - b.x, dy: a.y - b.y });
    }
  }
  if (!deltas.length) return { drifted: false, dx: 0, dy: 0, matchedCount: 0 };
  const dxs = deltas.map((d) => d.dx).sort((a, b) => a - b);
  const dys = deltas.map((d) => d.dy).sort((a, b) => a - b);
  const mid = Math.floor(deltas.length / 2);
  const dx = dxs[mid];
  const dy = dys[mid];
  const drifted = Math.abs(dx) > tolerancePx || Math.abs(dy) > tolerancePx;
  return { drifted, dx, dy, matchedCount: deltas.length };
}
export async function statusBar(pid?: number): Promise<{
  pid: number;
  title: string;
  statusTexts: string[];
  messageCount: number | null;
  sheetName: string | null;
}> {
  return desktop('status_bar', { pid });
}
export async function readSimLogWindow(
  pid?: number,
  opts:
    | { openTab?: boolean; titlePattern?: string; saveImage?: boolean; closeAfter?: boolean }
    | boolean = false,
): Promise<{
  pid: number;
  found: boolean;
  title: string | null;
  source?: string;
  ocr?: boolean;
  path?: string;
  lines: string[];
  availableToolWindows?: string[];
  closedAfter?: boolean;
  closedCount?: number;
}> {
  const o = typeof opts === 'boolean' ? { openTab: opts } : opts;
  if (o.titlePattern) compileSafeRegex(o.titlePattern, 'titlePattern');
  const output = o.saveImage ? path.join(ARTIFACTS, `toolwin-${id()}.png`) : undefined;
  const res = await desktop('read_sim_log', {
    pid,
    openTab: Boolean(o.openTab),
    ...(o.titlePattern ? { titlePattern: o.titlePattern } : {}),
    ...(o.closeAfter !== undefined ? { closeAfter: Boolean(o.closeAfter) } : {}),
    ...(output ? { output } : {}),
  });
  if (output) void pruneOldArtifacts();
  return res;
}
export async function closeToolWindows(
  pid?: number,
  titlePattern?: string,
  hideFallback = true,
): Promise<{
  pid: number;
  closedCount: number;
  closedTitles: string[];
  remainingVisible: string[];
}> {
  if (titlePattern) compileSafeRegex(titlePattern, 'titlePattern');
  return desktop('close_tool_windows', {
    pid,
    ...(titlePattern ? { titlePattern } : {}),
    hideFallback,
  });
}
export async function scanCanvas(opts: ScanCanvasOptions = {}) {
  const output = opts.returnImage ? path.join(ARTIFACTS, `screen-${id()}.png`) : undefined;
  const probeXY = opts.probePoints?.length
    ? opts.probePoints.flatMap((p) => [p.x, p.y])
    : undefined;
  const r = await desktop('scan_canvas', {
    pid: opts.pid,
    region: opts.region,
    scanX: opts.scanX,
    scanY: opts.scanY,
    icBoxes: opts.icBoxes ?? true,
    pinTips: opts.pinTips ?? opts.icBoxes ?? true,
    logicDots: opts.logicDots ?? true,
    logicControls: opts.logicControls ?? false,
    probeXY,
    captureMode: opts.captureMode ?? 'window',
    output,
  });
  const snapshotId = registerSnapshot(r.pid, r.title, r.bounds, output ?? '');
  if (output) void pruneOldArtifacts();
  let probes: any[] | undefined;
  let probeValues: Record<string, 0 | 1 | 'HIZ' | 'CONTENTION' | 'UNKNOWN'> | undefined;
  if (opts.probePoints?.length && Array.isArray(r.probes)) {
    probes = opts.probePoints.map((pt, idx) => ({
      name: pt.name,
      ...(r.probes[idx] ?? { x: pt.x, y: pt.y, state: 'UNKNOWN', value: null }),
    }));
    probeValues = {};
    for (const p of probes) {
      probeValues[p.name] =
        p.state === 'HIGH'
          ? 1
          : p.state === 'LOW'
            ? 0
            : (p.state as 'HIZ' | 'CONTENTION' | 'UNKNOWN');
    }
  }
  const slim = opts.slim !== false;
  const out: any = {
    pid: r.pid,
    title: r.title,
    bounds: r.bounds,
    region: r.region,
    capture: r.capture,
    dpiAware: r.dpiAware,
    snapshotId,
    returnImage: Boolean(opts.returnImage),
  };
  if (r.path) out.path = r.path;
  if (!slim) out.clipRect = r.clipRect;
  const hasWireScan = Boolean(opts.scanX?.length || opts.scanY?.length);
  if (!slim || hasWireScan) out.wires = r.wires;
  if (opts.icBoxes !== false && r.icBoxes !== undefined) out.icBoxes = r.icBoxes;
  if (r.sheetBorder !== undefined) out.sheetBorder = r.sheetBorder;
  if (r.gridPitchPx !== undefined) out.gridPitchPx = r.gridPitchPx;
  if (opts.logicDots !== false && r.logicDots !== undefined) {
    if (slim) {
      const ld: any = {
        redHigh: r.logicDots.redHigh,
        blueLow: r.logicDots.blueLow,
        grayHiZ: r.logicDots.grayHiZ,
        yellowContention: r.logicDots.yellowContention,
      };
      if (r.logicDots.contentionPoints?.length) ld.contentionPoints = r.logicDots.contentionPoints;
      if (r.logicDots.hiZPoints?.length) ld.hiZPoints = r.logicDots.hiZPoints;
      out.logicDots = ld;
    } else {
      out.logicDots = r.logicDots;
    }
  }
  if (opts.logicControls && r.logicControls !== undefined) out.logicControls = r.logicControls;
  if (probes) {
    out.probes = probes;
    out.probeValues = probeValues;
  }
  return out;
}
export function assertSafeCanvasPoint(
  x: number,
  y: number,
  bounds: Inspection['bounds'],
  margin = 20,
) {
  checkPoint(x, y, bounds);
  if (bounds.width >= 600 && bounds.height >= 400) {
    const minX = 163 + margin;
    const maxX = bounds.width - 24 - margin;
    const minY = 130 + margin;
    const maxY = bounds.height - 54 - margin;
    if (x < minX || x > maxX || y < minY || y > maxY) {
      throw new Error(
        `Point (${x},${y}) is too close to Proteus canvas edge (safe box: x=${minX}..${maxX}, y=${minY}..${maxY}) and risks triggering auto-pan; pan/zoom canvas first or set guardCanvasEdge=false`,
      );
    }
  }
}
export const captureRoi = (
  pid: number,
  region: { x: number; y: number; width: number; height: number },
) =>
  desktop('capture_roi', { pid, region }) as Promise<{
    token: string;
    pid: number;
    x: number;
    y: number;
    width: number;
    height: number;
    hash: string;
    greenPx: number;
    darkPx: number;
  }>;
export const diffRoi = (
  pid: number,
  token: string,
  region?: { x: number; y: number; width: number; height: number },
  keep = false,
) =>
  desktop('diff_roi', { pid, token, region, keep }) as Promise<{
    token: string;
    pid: number;
    totalPixels: number;
    changedPixels: number;
    changedRatio: number;
    greenDelta: number;
    darkDelta: number;
    changed: boolean;
  }>;
export const checkFit = (pid?: number) =>
  desktop('check_fit', { pid }) as Promise<{
    pid: number;
    isFit: boolean;
    sheetBorder: { left: number; right: number; top: number; bottom: number; isFit: boolean };
  }>;
export const dismissModal = (pid?: number) =>
  desktop('dismiss_modal', { pid }) as Promise<{
    pid: number;
    closed: boolean;
    method: string;
    title: string;
  }>;
export const listWindows = () =>
  desktop('list_windows') as Promise<{ pid: number; title: string }[]>;
export const closeWindow = (pid: number, force = false) =>
  desktop('close_window', { pid, force }) as Promise<{
    closed: boolean;
    pid: number;
    method?: string;
  }>;
export async function labelPoints(
  snapshotId: string,
  items: { x: number; y: number; label: string; double?: boolean; clearAll?: boolean }[],
  opts: { dialogPattern?: string; settleMs?: number; clearAll?: boolean } = {},
) {
  if (!items.length || items.length > 50) throw new Error('Expected 1..50 label items');
  const s = snapshotTarget(snapshotId);
  for (const it of items) checkPoint(it.x, it.y, s.bounds);
  const res = await desktop('label_points', {
    pid: s.pid,
    items,
    dialogPattern: opts.dialogPattern ?? 'Label|Terminal|Wire|标号',
    settleMs: opts.settleMs ?? 50,
    ...(opts.clearAll !== undefined ? { clearAll: Boolean(opts.clearAll) } : {}),
    expectedX: s.bounds.x,
    expectedY: s.bounds.y,
    expectedWidth: s.bounds.width,
    expectedHeight: s.bounds.height,
  });
  if (res.failedAt === -1) s.time = Date.now();
  return { ...res, snapshotId };
}
export type BatchAction =
  | { kind: 'click'; x: number; y: number; button?: 'left' | 'right'; double?: boolean }
  | {
      kind: 'drag';
      x: number;
      y: number;
      toX: number;
      toY: number;
      button?: 'left' | 'right';
      steps?: number;
    }
  | { kind: 'key'; keys: string }
  | { kind: 'type'; text: string }
  | { kind: 'wait'; ms: number }
  | { kind: 'escape' };
export function checkPoint(x: number, y: number, bounds: Inspection['bounds']) {
  if (
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    x < 0 ||
    y < 0 ||
    x >= bounds.width ||
    y >= bounds.height
  )
    throw new Error('Coordinates outside application window');
}
export function validateBatch(actions: BatchAction[], bounds: Inspection['bounds']) {
  if (!actions.length || actions.length > 40) throw new Error('Expected 1..40 actions');
  for (const a of actions) {
    if (a.kind === 'escape') continue;
    if (a.kind === 'click') {
      checkPoint(a.x, a.y, bounds);
    } else if (a.kind === 'drag') {
      checkPoint(a.x, a.y, bounds);
      checkPoint(a.toX, a.toY, bounds);
      if (a.steps !== undefined && (!Number.isInteger(a.steps) || a.steps < 2 || a.steps > 25))
        throw new Error('Invalid drag steps (2..25)');
    } else if (a.kind === 'wait') {
      if (!Number.isInteger(a.ms) || a.ms < 10 || a.ms > 3000)
        throw new Error('Invalid wait ms (10..3000)');
    } else if (a.kind === 'key') {
      if (!a.keys || typeof a.keys !== 'string') throw new Error('Invalid key sequence');
    } else if (a.kind === 'type') {
      if (typeof a.text !== 'string' || a.text.length > 512) throw new Error('Invalid type text');
    } else {
      throw new Error('Unknown batch action kind');
    }
  }
}
export async function batch(
  snapshotId: string,
  actions: BatchAction[],
  settleMs = 40,
  preview = false,
  opts: { returnImage?: boolean; allowDialog?: boolean; rescanAfter?: boolean } = {},
) {
  const s = snapshotTarget(snapshotId);
  validateBatch(actions, s.bounds);
  if (!Number.isInteger(settleMs) || settleMs < 15 || settleMs > 1000)
    throw new Error('Invalid settleMs');
  if (preview) return { inputSent: false, preview: true, actions };
  const result = await desktop('batch', {
    pid: s.pid,
    actions,
    settleMs,
    allowDialog: Boolean(opts.allowDialog),
    expectedX: s.bounds.x,
    expectedY: s.bounds.y,
    expectedWidth: s.bounds.width,
    expectedHeight: s.bounds.height,
  });
  if (!result.partial) s.time = Date.now();
  if (opts.rescanAfter && !result.partial) {
    try {
      const wantImage = Boolean(opts.returnImage);
      const rescan = await scanCanvas({
        pid: s.pid,
        icBoxes: true,
        pinTips: false,
        logicDots: true,
        returnImage: wantImage,
      });
      return {
        ...result,
        snapshotId: rescan.snapshotId,
        returnImage: wantImage,
        ...(wantImage && rescan.path ? { path: rescan.path } : {}),
        rescan,
      };
    } catch (e) {
      return { ...result, snapshotId, returnImage: false, rescanError: String(e) };
    }
  }
  if (opts.returnImage === false) {
    return { ...result, snapshotId, returnImage: false };
  }
  // A partial sequence must never be retried automatically.
  try {
    return { ...result, snapshotId, screenshot: await screenshot(s.pid) };
  } catch (e) {
    return { ...result, snapshotId, captureError: String(e) };
  }
}
export async function click(
  snapshotId: string,
  x: number,
  y: number,
  button = 'left',
  double = false,
  inspectAfter = false,
) {
  const s = snapshotTarget(snapshotId);
  const result = await desktop('click', {
    pid: s.pid,
    x,
    y,
    button,
    double,
    expectedX: s.bounds.x,
    expectedY: s.bounds.y,
    expectedWidth: s.bounds.width,
    expectedHeight: s.bounds.height,
  });
  if (!result.partial) s.time = Date.now();
  if (!inspectAfter) return { ...result, snapshotId };
  return { ...result, snapshotId, after: await inspect(s.pid) };
}
export const keys = (keys: string, pid?: number) => desktop('keys', { keys, pid });
export const selector = (c: Control) => ({
  name: c.name || undefined,
  automationId: c.automationId || undefined,
  type: c.type,
});
