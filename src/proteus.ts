import fs, { constants as fsConstants } from 'node:fs/promises';
import path from 'node:path';
import {
  allowed,
  allowedDir,
  config,
  launch,
  record,
  hash,
  id,
  delay,
  run,
  ARTIFACTS,
  getCustomKey,
  getSettleMs,
} from './common.js';
import {
  desktop,
  inspect,
  screenshot,
  scanCanvas,
  ocrRois,
  statusBar,
  readSimLogWindow,
  closeToolWindows,
  captureCanvasAnchor,
  checkCanvasDrift,
  captureRoi,
  diffRoi,
  checkFit,
  isSnapshotValid,
  resolveProteusKey,
  keys,
  Control,
  Inspection,
  IcBox,
  batch,
  snapshotTarget,
  checkPoint,
  assertSafeCanvasPoint,
  listWindows,
  closeWindow,
  labelPoints,
  pruneOldArtifacts,
  PROTEUS_KEY_MAP,
  ProteusKey,
  BatchAction,
  ProbePoint,
} from './desktop.js';
import {
  expandLayout,
  validateSignalPlan,
  expandLabels,
  expandSeries,
  LabelSeriesSpec,
  computeLabelSpacingGrids,
  LabelSpacingMode,
  parseBusValue,
  formatBusValue,
  choosePowerGroundOrientation,
  planInsideOutBusRoutes,
  detectCollinearWireOverlaps,
  isWirePixelVerified,
  isHiZBusSpec,
  computeCalibrationOffset,
  parseAnalogReading,
} from './layout.js';
import { expandTemplate } from './templates.js';
import { pollState } from './poll.js';
import { checkArtifact } from './keil.js';
import type { Netlist, AuditNetlistOptions, AuditVerifySpec } from './netlist.js';
import {
  getPinout,
  computeExpectedFootprint,
  detectBoxOverlap,
  matchPinsToTips,
} from './pinouts.js';
type Menu = { name: string; path: string; command: number; enabled: boolean; checked: boolean };
const cleanMenuName = (name: string) => (name || '').replace(/&/g, '');
const menuPatterns = {
  find: /查找并编辑元件|Find\/?.*Edit Component/i,
  start: /^(开始仿真|Run Simulation|Start Simulation)(?:\t|$)/i,
  pause: /^(暂停仿真|Pause Simulation|Pause VSM Debugging)(?:\t|$)/i,
  stop: /^(停止仿真|Stop Simulation|Stop VSM Debugging)(?:\t|$)/i,
  save: /^(保存工程|Save Project)(?:\t|$)/i,
};
export const menus = (pid?: number): Promise<Menu[]> => desktop('menus', { pid });
export function deviceItems(s: Inspection) {
  noDialog(s);
  return s.controls
    .filter((c) => c.type === 'ControlType.ListItem' && c.enabled && !c.offscreen)
    .map((c) => ({
      name: c.name.toUpperCase(),
      x: Math.round(c.x - s.bounds.x + c.width / 2),
      y: Math.round(c.y - s.bounds.y + c.height / 2),
    }));
}
export async function pickDevices(pid: number, devices: string[]) {
  const requested = [...new Set(devices.map((d) => d.toUpperCase()))];
  let s = await inspect(pid, 'devices');
  let items = deviceItems(s);
  const current = await menus(pid);
  const pick = current.filter(
    (m) => m.enabled && /^(Pick Parts|选择器件|选择元件)(\t|$)/i.test(m.name.replace(/&/g, '')),
  );
  if (stateFromMenus(current) !== 'stopped' || pick.length !== 1)
    throw new Error('Need a stopped schematic with one enabled Pick Parts command');
  const added: string[] = [];
  const unique = (name: string) => items.filter((item) => item.name === name).length === 1;
  for (const device of requested) {
    if (unique(device)) continue;
    try {
      await desktop('menu', { pid, command: pick[0].command });
      await desktop('pick_input', { pid, device });
      const after = await pollState(
        () => inspect(pid, 'devices'),
        (v) => dialogsClosed(v),
        1800,
        80,
      );
      if (!after.matched || after.value.title !== s.title)
        throw new Error('Unexpected dialog or schematic title change');
      s = after.value;
      items = deviceItems(s);
      if (!unique(device))
        throw new Error('Requested model not uniquely visible in the device list');
      added.push(device);
    } catch (e) {
      return {
        verified: false,
        added,
        failed: device,
        error: String(e),
        note: 'Inspect before continuing. Do not replay automatically.',
      };
    }
  }
  return { verified: requested.every(unique), added, items, bounds: s.bounds };
}
export function stateFromMenus(m: Menu[]) {
  const norm = m.map((x) => ({ ...x, clean: cleanMenuName(x.name) }));
  const pause = norm.find((x) => menuPatterns.pause.test(x.clean)),
    stop = norm.find((x) => menuPatterns.stop.test(x.clean)),
    start =
      norm.find((x) => menuPatterns.start.test(x.clean)) ??
      norm.find((x) => /^Start VSM Debugging(?:\t|$)/i.test(x.clean));
  if (!pause || !stop || !start) return 'unknown';
  if (stop.enabled && pause.enabled) return 'running';
  if (stop.enabled && !pause.enabled) return 'paused';
  if (!stop.enabled && start.enabled) return 'stopped';
  return 'unknown';
}
async function menu(action: keyof typeof menuPatterns, pid?: number, current?: Menu[]) {
  const all = current ?? (await menus(pid));
  let matches = all.filter((x) => menuPatterns[action].test(cleanMenuName(x.name)));
  // F12 runs the loaded firmware. Ctrl+F12 starts the VSM Studio build/debug flow.
  if (action === 'start') {
    const run = all.filter((x) =>
      /^运行仿真(?:\t|$)|^Run Simulation(?:\t|$)/i.test(cleanMenuName(x.name)),
    );
    if (run.length === 1) matches = run;
    else if (!matches.length)
      matches = all.filter((x) => /^Start VSM Debugging(?:\t|$)/i.test(cleanMenuName(x.name)));
  }
  if (matches.length !== 1 || !matches[0].enabled)
    throw new Error(`Cannot uniquely access enabled ${action} menu`);
  return desktop('menu', { pid, command: matches[0].command });
}
export function noDialog(s: Inspection) {
  if (
    s.controls.some((c) => c.class === '#32770' && c.enabled) ||
    s.controls.find((c) => c.type === 'ControlType.Window')?.enabled === false
  )
    throw new Error('Unexpected dialog open; inspect and resolve before continuing');
  if (!s.controls.some((c) => c.type === 'ControlType.Window'))
    throw new Error('Unable to verify application window');
}
async function set(c: Control, value: string, pid: number) {
  const r = await desktop('set_value', {
    pid,
    automationId: c.automationId,
    class: c.class,
    value,
  });
  if (!r.verified) throw new Error('Control value readback failed');
}
function dialogsClosed(s: Inspection) {
  try {
    noDialog(s);
    return true;
  } catch {
    return false;
  }
}
function dialogIdentity(s: Inspection) {
  return s.controls
    .filter((c) => c.class === '#32770' && c.enabled)
    .map((c) => c.name)
    .join('|');
}
async function ok(pid: number, ready: (s: Inspection) => boolean = dialogsClosed) {
  await desktop('invoke', { pid, automationId: '1', class: 'Button' });
  const r = await pollState(() => inspect(pid), ready, 250);
  if (!r.matched) throw new Error('Dialog transition unverified; inspect before continuing');
  return r.value;
}
async function cancel(pid: number) {
  await desktop('invoke', { pid, automationId: '2', class: 'Button' });
  const r = await pollState(() => inspect(pid), dialogsClosed, 150);
  noDialog(r.value);
}
export async function componentOpen(ref: string, pid?: number) {
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(ref)) throw new Error('Invalid component reference');
  const before = await inspect(pid, 'dialogs');
  noDialog(before);
  const current = await menus(before.pid);
  if (stateFromMenus(current) !== 'stopped')
    throw new Error('Stop simulation before editing components');
  await menu('find', before.pid, current);
  const find = (
    await pollState(
      () => inspect(before.pid),
      (s) => s.controls.some((c) => c.automationId === '257' && c.class === 'Edit' && c.enabled),
      250,
    )
  ).value;
  const input = find.controls.find(
    (c) => c.automationId === '257' && c.class === 'Edit' && c.enabled,
  );
  if (!input) throw new Error('Find component dialog not recognized');
  await set(input, ref, before.pid);
  const result = await ok(before.pid, (s) => dialogIdentity(s) !== dialogIdentity(find));
  const reference = result.controls.find(
    (c) => c.automationId === '257' && c.class === 'Edit' && c.enabled,
  );
  if (reference?.value !== ref) throw new Error('Component reference could not be verified');
  return result;
}
function pairedEdit(s: Inspection, l: Control): Control | undefined {
  const lCy = l.y + l.height / 2;
  const rightEdits = s.controls
    .filter(
      (c) =>
        (c.class === 'Edit' || c.class === 'ComboBox' || c.type === 'ControlType.ComboBox') &&
        c.enabled &&
        !c.offscreen &&
        Math.abs(c.y + c.height / 2 - lCy) < 14 &&
        c.x >= l.x + l.width - 10,
    )
    .sort(
      (a, b) =>
        Math.abs(a.y + a.height / 2 - lCy) - Math.abs(b.y + b.height / 2 - lCy) || a.x - b.x,
    );
  if (rightEdits.length >= 1) return rightEdits[0];
  // Multiline "Other Properties:" edit (id 1025) sits directly beneath its static header (id 1024).
  if (/other properties|其他属性/i.test(l.name || '')) {
    return s.controls.find(
      (c) =>
        c.class === 'Edit' &&
        c.enabled &&
        !c.offscreen &&
        c.y >= l.y + l.height - 2 &&
        c.y - (l.y + l.height) < 30 &&
        Math.abs(c.x - l.x) < 16,
    );
  }
  return undefined;
}
function property(s: Inspection, label: RegExp) {
  const labels = s.controls.filter(
    (c) =>
      c.class === 'Static' &&
      c.enabled &&
      !c.offscreen &&
      c.width >= 10 &&
      !(c.name || '').startsWith('?=') &&
      label.test(c.name || ''),
  );
  if (labels.length !== 1) throw new Error('Property label not uniquely found');
  const input = pairedEdit(s, labels[0]);
  if (!input) throw new Error('Property input not uniquely found');
  return input;
}
export function listComponentProperties(s: Inspection) {
  const out: { label: string; value: string; automationId: string; class: string }[] = [];
  const usedEdits = new Set<string>();
  const labels = s.controls
    .filter(
      (c) =>
        c.class === 'Static' &&
        c.enabled &&
        !c.offscreen &&
        c.width >= 10 &&
        c.name &&
        !c.name.startsWith('?='),
    )
    .sort((a, b) => a.y - b.y || a.x - b.x);
  for (const l of labels) {
    const edit = pairedEdit(s, l);
    if (!edit) continue;
    const key = `${edit.automationId}:${edit.x}:${edit.y}`;
    if (usedEdits.has(key)) continue;
    usedEdits.add(key);
    out.push({
      label: l.name.replace(/:\s*$/, '').trim(),
      value: edit.value ?? '',
      automationId: edit.automationId,
      class: edit.class,
    });
  }
  return out;
}
export async function readComponentProperties(ref: string, pid?: number) {
  const s = await componentOpen(ref, pid);
  try {
    return { reference: ref, pid: s.pid, properties: listComponentProperties(s) };
  } finally {
    await cancel(s.pid);
  }
}
function matchPropertyControl(s: Inspection, key: string): { label: string; control: Control } {
  const norm = (str: string) => str.replace(/:\s*$/, '').trim().toLowerCase();
  const target = norm(key);
  if (!target) throw new Error('Empty property label');
  const candidates = s.controls
    .filter(
      (c) =>
        c.class === 'Static' &&
        c.enabled &&
        !c.offscreen &&
        c.width >= 10 &&
        c.name &&
        !c.name.startsWith('?='),
    )
    .map((l) => ({ l, label: l.name.replace(/:\s*$/, '').trim(), edit: pairedEdit(s, l) }))
    .filter((x): x is { l: Control; label: string; edit: Control } => !!x.edit);
  let hits = candidates.filter((x) => norm(x.label) === target);
  if (!hits.length) hits = candidates.filter((x) => norm(x.label).includes(target));
  if (hits.length !== 1)
    throw new Error(
      `Property "${key}" matched ${hits.length} editable fields (available: ${candidates.map((x) => x.label).join(', ')})`,
    );
  return { label: hits[0].label, control: hits[0].edit };
}
export async function setComponentProperties(
  ref: string,
  updates: Record<string, string>,
  pid?: number,
) {
  const entries = Object.entries(updates);
  if (!entries.length) throw new Error('At least one property update is required');
  let s = await componentOpen(ref, pid);
  const resolved: { key: string; label: string; value: string }[] = [];
  try {
    for (const [key, value] of entries) {
      const m = matchPropertyControl(s, key);
      await set(m.control, value, s.pid);
      resolved.push({ key, label: m.label, value });
    }
    await ok(s.pid);
  } catch (e) {
    await cancel(s.pid).catch(() => {});
    throw e;
  }
  s = await componentOpen(ref, s.pid);
  const readback: Record<string, { expected: string; actual: string; match: boolean }> = {};
  let verified = true;
  try {
    for (const item of resolved) {
      const m = matchPropertyControl(s, item.label);
      const actual = m.control.value ?? '';
      const normText = (v: string) => v.replace(/\r\n/g, '\n').trim();
      const match = normText(actual) === normText(item.value);
      if (!match) verified = false;
      readback[item.label] = { expected: item.value, actual, match };
    }
  } finally {
    await cancel(s.pid);
  }
  const result = { verified, reference: ref, updated: readback, pid: s.pid };
  const receipt = await record('component', result);
  if (!verified) throw new Error('Component property verification failed: ' + receipt);
  return { ...result, receipt };
}
export async function setComponentPropertiesAt(
  snapshotId: string,
  x: number,
  y: number,
  updates: Record<string, string>,
) {
  const entries = Object.entries(updates);
  if (!entries.length) throw new Error('At least one property update is required');
  const snap = snapshotTarget(snapshotId);
  checkPoint(x, y, snap.bounds);
  const before = await inspect(snap.pid, 'dialogs');
  noDialog(before);
  const current = await menus(snap.pid);
  if (stateFromMenus(current) !== 'stopped') {
    throw new Error('Stop simulation before editing components');
  }
  await ensureSelectionMode(snap.pid);
  const clickRes = await batch(
    snapshotId,
    [{ kind: 'click', x, y, button: 'left', double: true }],
    40,
    false,
    { returnImage: false, allowDialog: true },
  );
  if (clickRes.partial) {
    throw new Error(clickRes.failure || `Failed double-clicking component at (${x},${y})`);
  }
  const opened = await pollState(
    () => inspect(snap.pid, 'dialogs'),
    (d) => d.controls.some((c) => c.class === '#32770' && c.enabled),
    1500,
    40,
  );
  if (!opened.matched) {
    throw new Error(`Edit Component dialog did not open at (${x},${y})`);
  }
  const s = await inspect(snap.pid);
  const updated: Record<string, { expected: string; actual: string; match: boolean }> = {};
  let verified = true;
  try {
    for (const [key, value] of entries) {
      const m = matchPropertyControl(s, key);
      const res = await desktop('set_value', {
        pid: snap.pid,
        automationId: m.control.automationId,
        class: m.control.class,
        value,
      });
      const actual = String(res?.value ?? '');
      const match = actual.trim().toLowerCase() === value.trim().toLowerCase();
      if (!match) verified = false;
      updated[m.label] = { expected: value, actual, match };
    }
    if (!verified) {
      await cancel(snap.pid).catch(() => {});
    } else {
      await ok(snap.pid);
    }
  } catch (e) {
    await cancel(snap.pid).catch(() => {});
    throw e;
  }
  return { verified, x, y, pid: snap.pid, snapshotId, updated };
}
export async function validateFirmwareFile(firmwareFile: string) {
  const resolved = await allowed(firmwareFile);
  if (!/\.(hex|elf|cof|bin|omf)$/i.test(resolved))
    throw new Error('Unsupported firmware extension; expected .hex, .elf, .cof, .bin, or .omf');
  const st = await fs.stat(resolved);
  if (!st.isFile() || st.size <= 0) throw new Error('Firmware file is empty or not a regular file');
  const data = await fs.readFile(resolved);
  if (/\.hex$/i.test(resolved) && !data.toString('ascii').trimStart().startsWith(':'))
    throw new Error('Invalid Intel HEX file (missing leading colon)');
  return {
    path: resolved,
    sha256: hash(data),
    size: st.size,
    mtimeMs: st.mtimeMs,
    source: 'direct_file' as const,
  };
}
export async function setFirmware(
  ref: string,
  buildId: string | undefined,
  clockHz?: number,
  pid?: number,
  projectFile?: string,
  firmwareFile?: string,
) {
  if ((buildId ? 1 : 0) + (firmwareFile ? 1 : 0) !== 1)
    throw new Error('Provide exactly one of buildId or firmwareFile');
  const initial = await inspect(pid, 'dialogs');
  const project = await allowed(projectFile || projects.get(initial.pid) || '');
  if (!(initial.title ?? '').includes(path.basename(project, path.extname(project))))
    throw new Error('Project title does not match requested project');
  const artifact = buildId
    ? await checkArtifact(buildId)
    : await validateFirmwareFile(firmwareFile!);
  let s = await componentOpen(ref, pid);
  try {
    await set(property(s, /Program File|程序文件/i), artifact.path, s.pid);
    if (clockHz !== undefined)
      await set(property(s, /Clock Frequency|时钟频率/i), String(clockHz), s.pid);
    await ok(s.pid);
  } catch (e) {
    await cancel(s.pid).catch(() => {});
    throw e;
  }
  s = await componentOpen(ref, s.pid);
  let actual: string | null = null;
  let clock: string | null | undefined;
  let resolved = '';
  let verified = false;
  try {
    actual = property(s, /Program File|程序文件/i).value;
    if (clockHz !== undefined) {
      clock = property(s, /Clock Frequency|时钟频率/i).value;
    } else {
      try {
        clock = property(s, /Clock Frequency|时钟频率/i).value;
      } catch {
        clock = undefined;
      }
    }
    resolved = actual ? path.resolve(path.dirname(project), actual) : '';
    verified =
      resolved.toLowerCase() === artifact.path.toLowerCase() &&
      (clockHz === undefined || Number(clock) === clockHz);
  } finally {
    await cancel(s.pid);
  }
  const result = {
    verified,
    component: ref,
    buildId,
    firmwareFile,
    artifact,
    project,
    actualProgramFile: actual,
    resolvedProgramFile: resolved,
    clockHz: clock,
    pid: s.pid,
  };
  const receipt = await record('firmware', result);
  if (!verified) throw new Error('Firmware property verification failed: ' + receipt);
  projects.set(s.pid, project);
  return { ...result, receipt };
}
export async function simulation(
  action: 'start' | 'pause' | 'stop' | 'status',
  pid?: number,
  returnImage = true,
) {
  let s = await inspect(pid, 'dialogs');
  noDialog(s);
  let m = await menus(s.pid);
  const before = stateFromMenus(m);
  if (action !== 'status') {
    const expected = action === 'start' ? 'running' : action === 'pause' ? 'paused' : 'stopped';
    if (before !== expected) {
      await menu(action, s.pid, m);
      const status = await pollState(
        async () => {
          const next = await inspect(s.pid, 'dialogs');
          return { s: next, m: await menus(s.pid) };
        },
        (v) => !dialogsClosed(v.s) || stateFromMenus(v.m) === expected,
        800,
      );
      s = status.value.s;
      m = status.value.m;
      if (!dialogsClosed(s)) s = await inspect(s.pid);
    }
  }
  const state = dialogsClosed(s) ? stateFromMenus(m) : 'unknown';
  const expected =
    action === 'status'
      ? state
      : action === 'start'
        ? 'running'
        : action === 'pause'
          ? 'paused'
          : 'stopped';
  const shot = returnImage ? await screenshot(s.pid) : undefined;
  const result = {
    action,
    state,
    verified: state !== 'unknown' && state === expected,
    pid: s.pid,
    ...(shot ? { screenshot: shot } : { returnImage: false }),
    controls: s.controls.filter(
      (c) => c.class === '#32770' || /error|错误|warning|警告/i.test(c.name || ''),
    ),
    evidence: 'native_menu_enable_state',
  };
  void pruneOldArtifacts();
  return { ...result, receipt: await record('simulation', result) };
}
const projects = new Map<number, string>();
const patTouchedPids = new Set<number>();
export function canAutoRecoverPat(file: string | undefined): boolean {
  return Boolean(file && isSandboxProject(file));
}
export async function restartSandboxProject(
  targetFile: string,
  oldPid?: number,
  saveBefore = true,
) {
  if (oldPid !== undefined) clearMenuCommandCache(oldPid);
  const safeFile = await allowed(targetFile);
  if (!canAutoRecoverPat(safeFile)) {
    throw new Error(`Refusing restart on non-sandbox project: ${safeFile}`);
  }
  const stem = path.basename(safeFile, path.extname(safeFile));
  if (oldPid !== undefined) {
    const wins = await listWindows().catch(() => []);
    const win = wins.find((w) => w.pid === oldPid);
    if (!win) {
      throw new Error(`Expected open sandbox window pid=${oldPid} not found for ${safeFile}`);
    }
    const isSafeWin =
      SANDBOX_TITLE_RE.test(win.title || '') || titleMatchesProject(win.title, stem);
    if (!isSafeWin) {
      throw new Error(
        `Refusing to close pid=${oldPid} ("${win.title}"): does not match sandbox project ${safeFile}`,
      );
    }
    await simulation('stop', oldPid, false).catch(() => {});
    if (saveBefore) {
      await saveProject(safeFile, oldPid, false);
    }
    await closeWindow(oldPid, false).catch(() => {});
    let gone = await pollState(
      async () => !(await listWindows().catch(() => [])).some((w) => w.pid === oldPid),
      (v) => v,
      3000,
      100,
    );
    if (!gone.matched) {
      await closeWindow(oldPid, true).catch(() => {});
      gone = await pollState(
        async () => !(await listWindows().catch(() => [])).some((w) => w.pid === oldPid),
        (v) => v,
        2000,
        100,
      );
      if (!gone.matched) {
        throw new Error(
          `Failed to close sandbox window pid=${oldPid} before reopening ${safeFile}`,
        );
      }
    }
  }
  const reopened = await openProteus(safeFile, { autoRecovery: 'no', closeExisting: false });
  if (
    reopened.reused ||
    !reopened.verified ||
    reopened.pid === undefined ||
    (oldPid !== undefined && reopened.pid === oldPid)
  ) {
    throw new Error(
      `Sandbox restart did not open a fresh Proteus instance for ${safeFile} (reused=${String(reopened.reused)}, verified=${String(reopened.verified)}, pid=${String(reopened.pid)})`,
    );
  }
  if (oldPid !== undefined) patTouchedPids.delete(oldPid);
  patTouchedPids.delete(reopened.pid);
  pipelineSelectionMode.clear();
  return reopened;
}
const SANDBOX_TITLE_RE = /_ai_(exp|sandbox)_|_ram_opt_|_sandbox_/i;
const RECOVERY_DIALOG_RE = /recover|auto[- ]?save|backup|restore|crash|unsaved/i;

export function titleMatchesProject(title: string | undefined, baseName: string): boolean {
  if (!title || !baseName) return false;
  const trimmed = title.trim();
  const ideIdx = trimmed.search(/\s+-\s+Proteus\b/i);
  const projectPart = (ideIdx >= 0 ? trimmed.slice(0, ideIdx) : trimmed).trim();
  if (!projectPart) return false;
  const stem = path
    .basename(projectPart)
    .replace(/\.(pdsprj|dsn)$/i, '')
    .trim();
  return stem.toLowerCase() === baseName.trim().toLowerCase();
}

function isInsideDialog(c: Control, dlg: Control): boolean {
  return (
    c.x >= dlg.x - 2 &&
    c.y >= dlg.y - 2 &&
    c.x + c.width <= dlg.x + dlg.width + 2 &&
    c.y + c.height <= dlg.y + dlg.height + 2
  );
}

export type OpenProteusOptions = {
  autoRecovery?: 'yes' | 'no' | 'prompt';
  closeExisting?: boolean;
};

export async function openProteus(file: string, opts: OpenProteusOptions = {}) {
  file = await allowed(file);
  if (!/\.(pdsprj|dsn)$/i.test(file)) throw new Error('Expected Proteus project');
  const autoRecovery = opts.autoRecovery ?? 'yes';
  const closeExisting = opts.closeExisting ?? false;
  const baseName = path.basename(file, path.extname(file));
  const existing = await listWindows().catch(() => []);
  const alreadyOpen = existing.find((w) => titleMatchesProject(w.title, baseName));
  if (alreadyOpen) {
    projects.set(alreadyOpen.pid, file);
    clearMenuCommandCache(alreadyOpen.pid);
    const focused = await desktop('focus', { pid: alreadyOpen.pid }).catch(() => null);
    return {
      file,
      pid: alreadyOpen.pid,
      verified: Boolean(focused?.focused),
      title: focused?.title ?? alreadyOpen.title,
      reused: true,
      verification: 'reused_open_window',
    };
  }
  const closedExisting: { pid: number; title: string; method?: string }[] = [];
  const otherOpenWindows: { pid: number; title: string }[] = [];
  for (const w of existing) {
    const isSandboxWin = SANDBOX_TITLE_RE.test(w.title || '');
    if (closeExisting || isSandboxWin) {
      let res = await closeWindow(w.pid, false).catch(() => ({
        closed: false,
        pid: w.pid,
        method: 'wm_close',
      }));
      if (!res.closed && isSandboxWin) {
        res = await closeWindow(w.pid, true).catch(() => ({
          closed: false,
          pid: w.pid,
          method: 'force',
        }));
      }
      if (res.closed) closedExisting.push({ pid: w.pid, title: w.title, method: res.method });
      else otherOpenWindows.push(w);
    } else {
      otherOpenWindows.push(w);
    }
  }
  const pid = await launch(config.proteusExe, [file], path.dirname(file));
  let autoRecoveryHandled: string | null = null;
  let recoveryDialogPrompt: string | null = null;
  const opened = await pollState(
    async () => {
      let cur: Inspection | null = null;
      try {
        cur = await inspect(pid, 'dialogs');
      } catch (e) {
        if (!/Expected one visible .*found 0/.test(String(e))) throw e;
        try {
          const wins = await listWindows();
          const matchedWin = wins.find(
            (w) => w.pid === pid || titleMatchesProject(w.title, baseName),
          );
          if (matchedWin) cur = await inspect(matchedWin.pid, 'dialogs');
        } catch {
          return null;
        }
      }
      if (!cur) return null;
      const modalDlg = cur.controls.find((c) => c.class === '#32770' && c.enabled);
      if (modalDlg) {
        const full = await inspect(cur.pid).catch(() => cur);
        const insideModal = full.controls.filter((c) => isInsideDialog(c, modalDlg));
        const textBlob = insideModal.map((c) => `${c.name || ''} ${c.value || ''}`).join(' ');
        if (RECOVERY_DIALOG_RE.test(modalDlg.name || '') || RECOVERY_DIALOG_RE.test(textBlob)) {
          if (autoRecovery === 'prompt') {
            recoveryDialogPrompt = modalDlg.name || 'Auto-Recovery';
            return cur;
          }
          const btnPattern = autoRecovery === 'no' ? /^(&?No|否|Cancel)$/i : /^(&?Yes|&?OK|是)$/i;
          const btn = insideModal.find(
            (c) =>
              c.enabled &&
              !c.offscreen &&
              c.type === 'ControlType.Button' &&
              btnPattern.test((c.name || '').trim()),
          );
          if (btn) {
            await desktop('invoke', {
              pid: cur.pid,
              name: btn.name || undefined,
              automationId: btn.automationId || undefined,
              class: btn.class || undefined,
              type: btn.type,
            }).catch(async () => {
              await keys(autoRecovery === 'no' ? 'n' : '{ENTER}', cur!.pid);
            });
          } else {
            await keys(autoRecovery === 'no' ? 'n' : '{ENTER}', cur.pid);
          }
          autoRecoveryHandled = autoRecovery;
          await delay(250);
          return null;
        }
      }
      return cur;
    },
    (s) =>
      Boolean(recoveryDialogPrompt) ||
      (!!s && dialogsClosed(s) && titleMatchesProject(s.title, baseName)),
    30000,
    150,
  );
  if (recoveryDialogPrompt) {
    return {
      file,
      pid: opened.value?.pid ?? pid,
      verified: false,
      recoveryDialog: recoveryDialogPrompt,
      closedExisting,
      otherOpenWindows,
      note: 'Auto-Recovery dialog detected (autoRecovery="prompt"). Rerun with autoRecovery="yes" or "no".',
    };
  }
  if (opened.matched && opened.value) {
    if (pid !== undefined) patTouchedPids.delete(pid);
    patTouchedPids.delete(opened.value.pid);
    projects.set(opened.value.pid, file);
    return {
      file,
      pid: opened.value.pid,
      verified: true,
      title: opened.value.title,
      reused: false,
      autoRecoveryHandled,
      closedExisting,
      otherOpenWindows,
      verification: 'window_title_after_launch',
    };
  }
  return {
    file,
    pid,
    verified: false,
    autoRecoveryHandled,
    closedExisting,
    otherOpenWindows,
    note: 'Project launch requested; inspect UI for dialogs.',
  };
}
export function isSandboxProject(file: string): boolean {
  const base = path.basename(file);
  if (/_ai_(exp|sandbox|[a-z0-9-]+)_\d{8}-\d{6}\.(pdsprj|dsn)$/i.test(base)) return true;
  if (/_ai_(exp|sandbox)_|_sandbox_/i.test(base)) return true;
  const parts = path.resolve(file).split(path.sep);
  return parts.some((p) => /^(ai_sandbox|sandbox|ai_exp)$/i.test(p));
}
const pipelineSelectionMode = new Set<number>();
async function ensureSelectionMode(pid: number) {
  if (pipelineSelectionMode.has(pid)) return;
  const selKey = getCustomKey('mode_selection');
  if (selKey) {
    await keys(selKey, pid);
  } else {
    await desktop('click_control', {
      pid,
      name: 'Selection Mode',
      automationId: 'Item 4096',
    });
  }
  if (pipelineModeTracking) pipelineSelectionMode.add(pid);
}
async function restoreSelectionMode(pid: number) {
  pipelineSelectionMode.delete(pid);
  try {
    const selKey = getCustomKey('mode_selection');
    if (selKey) {
      await keys(selKey, pid);
    } else {
      await desktop('click_control', {
        pid,
        name: 'Selection Mode',
        automationId: 'Item 4096',
      });
    }
    if (pipelineModeTracking) pipelineSelectionMode.add(pid);
  } catch {
    // Keep cache cleared if restore failed
  }
}
let pipelineModeTracking = false;

export async function saveProject(file: string, pid?: number, allowOriginal = false) {
  file = await allowed(file);
  if (!isSandboxProject(file) && allowOriginal !== true) {
    throw new Error(
      'Refusing to overwrite original project directly; work on a clone/sandbox (*_ai_exp_* or *_ai_sandbox_*) and use proteus_promote_clone, or pass allowOriginal: true after explicit user confirmation',
    );
  }
  const s = await inspect(pid);
  noDialog(s);
  const baseName = path.basename(file, path.extname(file));
  if (projects.get(s.pid) !== file) {
    if (!projects.has(s.pid) && isSandboxProject(file) && titleMatchesProject(s.title, baseName)) {
      projects.set(s.pid, file);
    } else {
      throw new Error(
        'Open this exact project or verify its firmware through this MCP session before saving',
      );
    }
  }
  if (!titleMatchesProject(s.title, baseName)) throw new Error('Active project title changed');
  const old = await fs.stat(file);
  const parent = path.dirname(file);
  const rawBackupDir = /^(ai_exp|ai_sandbox|sandbox)$/i.test(path.basename(parent))
    ? path.join(parent, 'backups')
    : path.join(parent, 'ai_exp', 'backups');
  const backupDir = await allowedDir(rawBackupDir);
  await fs.mkdir(backupDir, { recursive: true });
  const backup = path.join(backupDir, `${path.basename(file)}.bak.${id()}`);
  await fs.copyFile(file, backup);
  await menu('save', s.pid);
  const saved = await pollState(
    async () => ({ after: await inspect(s.pid), st: await fs.stat(file) }),
    (v) => !dialogsClosed(v.after) || v.st.mtimeMs !== old.mtimeMs,
    400,
  );
  const { after, st } = saved.value;
  const verified =
    !after.controls.some((c) => c.class === '#32770' && c.enabled) && st.mtimeMs !== old.mtimeMs;
  return {
    file,
    backup,
    verified,
    sha256: hash(await fs.readFile(file)),
    note: verified
      ? 'File timestamp changed after save'
      : 'Save requested; file timestamp unchanged or dialog present',
  };
}
export async function proteusMenu(
  pid: number | undefined,
  action: 'list' | 'invoke',
  query?: string,
  command?: number,
) {
  const all = await menus(pid);
  const normalized = all.map((m) => ({
    ...m,
    name: cleanMenuName(m.name),
    path: cleanMenuName(m.path),
  }));
  if (action === 'list') {
    const q = query?.trim().toLowerCase();
    const filtered = q
      ? normalized.filter(
          (m) => m.name.toLowerCase().includes(q) || m.path.toLowerCase().includes(q),
        )
      : normalized.filter((m) => m.enabled);
    return { count: filtered.length, items: filtered };
  }
  let matches: Menu[];
  if (command !== undefined) {
    matches = normalized.filter((m) => m.command === command && m.enabled);
  } else if (query?.trim()) {
    const q = query.trim().toLowerCase();
    matches = normalized.filter(
      (m) => m.enabled && (m.path.toLowerCase() === q || m.name.toLowerCase() === q),
    );
    if (!matches.length) {
      matches = normalized.filter(
        (m) => m.enabled && (m.path.toLowerCase().includes(q) || m.name.toLowerCase().includes(q)),
      );
    }
  } else {
    throw new Error('Provide either command or query to invoke a Proteus menu item');
  }
  if (matches.length !== 1) {
    throw new Error(
      `Menu selector matched ${matches.length} enabled items: ${matches
        .slice(0, 8)
        .map((m) => `${m.path} (${m.command})`)
        .join(', ')}`,
    );
  }
  const selected = matches[0];
  if (/Save Project|Save As|Close Project|Exit|保存工程|另存为|退出/i.test(selected.path)) {
    throw new Error(
      `Refusing to invoke "${selected.path}" via proteus_menu; use proteus_save_project (which enforces sandbox guard and .bak backup)`,
    );
  }
  const dlgState = await inspect(pid, 'dialogs');
  noDialog(dlgState);
  await desktop('menu', { pid: dlgState.pid, command: selected.command });
  return { invoked: true, path: selected.path, name: selected.name, command: selected.command };
}
export function parseMemoryDumpLines(lines: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of lines) {
    const m = raw.match(
      /^\s*([0-9A-Fa-f]{4,8})\s*[:\-]\s+((?:[0-9A-Fa-f]{2}\s+){0,15}[0-9A-Fa-f]{2})\b/,
    );
    if (!m) continue;
    const base = parseInt(m[1], 16);
    if (!Number.isSafeInteger(base)) continue;
    const bytes = m[2].trim().split(/\s+/);
    for (let i = 0; i < bytes.length; i++) {
      const addr = '0x' + (base + i).toString(16).toUpperCase().padStart(4, '0');
      out[addr] = '0x' + bytes[i].toUpperCase();
    }
  }
  return out;
}

export function normalizeProteusOcrLine(line: string): string {
  return line
    .replace(/\bLogi\s+c\b/gi, 'Logic')
    .replace(/\bLO\s*ic\b/gi, 'Logic')
    .replace(/\bRAM\s+0(\d)\b/g, 'RAM_D$1')
    .replace(/\bBUSO\b/g, 'BUS0')
    .replace(/\bBUSI\b/g, 'BUS1')
    .replace(/\s+\./g, '.')
    .trim();
}

export async function logs(
  pid?: number,
  openSimLog = false,
  opts?: { titlePattern?: string; saveImage?: boolean; closeAfter?: boolean },
) {
  if (!openSimLog) {
    const s = await inspect(pid);
    const sb = await statusBar(s.pid).catch(() => null);
    return {
      pid: s.pid,
      source: 'accessible_window_text',
      complete: false,
      ...(sb ? { statusBar: sb } : {}),
      lines: s.controls.map((c) => c.value || c.name).filter(Boolean),
      note: 'Pass openSimLog: true to open and read the Proteus Simulation Log (QTool OCR/UIA) directly.',
    };
  }
  if (opts?.titlePattern) {
    try {
      new RegExp(opts.titlePattern, 'i');
    } catch (e) {
      throw new Error(
        `Invalid titlePattern regex "${opts.titlePattern}": ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }
  const initial = await inspect(pid, 'dialogs');
  noDialog(initial);
  const targetPid = initial.pid;
  const closeAfter = opts?.closeAfter !== false;
  const sb = await statusBar(targetPid).catch(() => null);
  let dialogTitle = '';
  let uniqueLines: string[] = [];
  let source = 'simulation_log_window';
  let ocr = false;
  let imagePath: string | undefined;
  let closedToolWindows = 0;
  try {
    const tabLog = await readSimLogWindow(targetPid, {
      openTab: true,
      titlePattern: opts?.titlePattern,
      saveImage: opts?.saveImage,
      closeAfter,
    }).catch(() => null);
    const availableToolWindows = tabLog?.availableToolWindows;
    if (tabLog?.closedCount) closedToolWindows += tabLog.closedCount;
    const customNonSimPattern = Boolean(
      opts?.titlePattern && !/Simulation Log|仿真日志/i.test(opts.titlePattern),
    );
    if (tabLog?.found) {
      source =
        tabLog.source === 'qtool_ocr'
          ? 'simulation_log_qtool_ocr'
          : tabLog.source === 'tab'
            ? 'simulation_log_tab'
            : 'simulation_log_window';
      ocr = Boolean(tabLog.ocr);
      imagePath = tabLog.path;
      dialogTitle = tabLog.title ?? 'Simulation Log';
      uniqueLines = ocr
        ? (tabLog.lines ?? []).map(normalizeProteusOcrLine).filter(Boolean)
        : (tabLog.lines ?? []);
    } else if (customNonSimPattern) {
      return {
        pid: targetPid,
        source: 'tool_window_not_found',
        ocr: false,
        complete: false,
        ...(sb ? { statusBar: sb } : {}),
        ...(availableToolWindows?.length ? { availableToolWindows } : {}),
        lineCount: 0,
        errorCount: 0,
        warningCount: 0,
        errors: [],
        warnings: [],
        lines: [],
        closedAfter: closeAfter,
        note: `No visible QTool window matched titlePattern "${opts!.titlePattern}".`,
      };
    } else {
      const all = await menus(targetPid);
      const simLogMenu = all.find(
        (m) => m.enabled && /Simulation Log|仿真日志/i.test(cleanMenuName(m.path)),
      );
      if (!simLogMenu) {
        return {
          pid: targetPid,
          source: 'status_bar_only',
          complete: sb?.messageCount === 0,
          ...(sb ? { statusBar: sb } : {}),
          ...(availableToolWindows?.length ? { availableToolWindows } : {}),
          lineCount: 0,
          errorCount: 0,
          warningCount: 0,
          errors: [],
          warnings: [],
          lines: [],
          closedAfter: closeAfter,
          note:
            sb?.messageCount === 0
              ? 'No simulation messages reported on status bar.'
              : 'Simulation Log QTool window/menu not found (run simulation first).',
        };
      }
      await desktop('menu', { pid: targetPid, command: simLogMenu.command });
      const opened = await pollState(
        async () => {
          const dlg = await inspect(targetPid, 'dialogs');
          const classic = dlg.controls.find((c) => c.enabled && c.class === '#32770');
          if (classic) return { mode: 'dialog' as const, dlgWin: classic };
          const winLog = await readSimLogWindow(targetPid, {
            openTab: false,
            titlePattern: opts?.titlePattern,
            saveImage: opts?.saveImage,
            closeAfter,
          }).catch(() => null);
          if (winLog?.found) return { mode: 'window' as const, winLog };
          return null;
        },
        (res) => Boolean(res),
        2000,
        80,
      );
      if (!opened.matched || !opened.value) {
        return {
          pid: targetPid,
          source: 'simulation_log_unavailable',
          complete: false,
          ...(sb ? { statusBar: sb } : {}),
          ...(availableToolWindows?.length ? { availableToolWindows } : {}),
          lineCount: 0,
          errorCount: 0,
          warningCount: 0,
          errors: [],
          warnings: [],
          lines: [],
          closedAfter: closeAfter,
          note: 'Simulation Log dialog/window did not open within 2000ms',
        };
      }
      if (opened.value.mode === 'dialog') {
        source = 'simulation_log_dialog';
        const dlgWin = opened.value.dlgWin;
        dialogTitle = dlgWin.name;
        const full = await inspect(targetPid);
        const insideDlg = full.controls.filter(
          (c) =>
            c.x >= dlgWin.x &&
            c.y >= dlgWin.y &&
            c.x + c.width <= dlgWin.x + dlgWin.width + 2 &&
            c.y + c.height <= dlgWin.y + dlgWin.height + 2 &&
            c.type !== 'ControlType.Button' &&
            c.type !== 'ControlType.TitleBar' &&
            c.type !== 'ControlType.MenuItem',
        );
        const rawLines = insideDlg
          .map((c) => (c.value || c.name || '').trim())
          .filter((line) => line.length > 0 && !/^(OK|Cancel|Close|Help|Clear|Save)$/i.test(line));
        uniqueLines = [...new Set(rawLines)];
        await keys('{ESC}', targetPid).catch(() => {});
      } else {
        ocr = Boolean(opened.value.winLog.ocr);
        imagePath = opened.value.winLog.path;
        if (opened.value.winLog.closedCount) closedToolWindows += opened.value.winLog.closedCount;
        source = ocr ? 'simulation_log_qtool_ocr' : 'simulation_log_window';
        dialogTitle = opened.value.winLog.title ?? 'Simulation Log';
        uniqueLines = ocr
          ? (opened.value.winLog.lines ?? []).map(normalizeProteusOcrLine).filter(Boolean)
          : (opened.value.winLog.lines ?? []);
        if (!ocr) await keys('{ESC}', targetPid).catch(() => {});
      }
    }
    const errors = uniqueLines.filter((l) => /\b(error|fatal|failed|contention)\b/i.test(l));
    const warnings = uniqueLines.filter((l) =>
      /\b(warn|warning|floating|unconnected|ignored)\b/i.test(l),
    );
    const memoryBytes = /Memory Contents/i.test(dialogTitle || opts?.titlePattern || '')
      ? parseMemoryDumpLines(uniqueLines)
      : undefined;
    return {
      pid: targetPid,
      source,
      ocr,
      complete: !ocr || uniqueLines.length > 0,
      ...(imagePath ? { path: imagePath } : {}),
      dialogTitle,
      ...(sb ? { statusBar: sb } : {}),
      ...(availableToolWindows?.length ? { availableToolWindows } : {}),
      ...(memoryBytes && Object.keys(memoryBytes).length ? { memoryBytes } : {}),
      closedAfter: closeAfter,
      closedCount: closedToolWindows,
      lineCount: uniqueLines.length,
      errorCount: errors.length,
      warningCount: warnings.length,
      errors,
      warnings,
      lines: uniqueLines.slice(0, 120),
    };
  } finally {
    if (closeAfter) {
      await closeToolWindows(
        targetPid,
        opts?.titlePattern ?? 'Simulation Log|仿真日志|VSM Simulation Log',
      )
        .then((r) => {
          closedToolWindows += r.closedCount ?? 0;
        })
        .catch(() => {});
    }
  }
}
export async function labelWires(
  snapshotId: string,
  items?: { x: number; y: number; label: string }[],
  settleMs = 50,
  series?: LabelSeriesSpec[],
) {
  const merged = [
    ...(items ?? []),
    ...(series?.length ? expandSeries(series).map(({ x, y, label }) => ({ x, y, label })) : []),
  ];
  if (!merged.length || merged.length > 30) throw new Error('Expected 1..30 wire labels');
  const s = snapshotTarget(snapshotId);
  noDialog(await inspect(s.pid, 'dialogs'));
  pipelineSelectionMode.delete(s.pid);
  const labelModeKey = getCustomKey('mode_wire_label');
  if (labelModeKey) {
    await keys(labelModeKey, s.pid);
  } else {
    await desktop('click_control', {
      pid: s.pid,
      name: 'Wire Label Mode',
      automationId: 'Item 4099',
    });
  }
  try {
    return await labelPoints(
      snapshotId,
      merged.map((it) => ({ ...it, double: false })),
      { dialogPattern: 'Wire Label|Label|标号', settleMs },
    );
  } finally {
    await keys('{ESC}', s.pid).catch(() => {});
    await restoreSelectionMode(s.pid);
  }
}

export { parseSdf, auditNetlist } from './netlist.js';
import { parseSdf, auditNetlist, exportMenu, verifyConnections } from './netlist.js';
const menuCommandCache = new Map<number, { exportNetlist?: number; ts: number }>();
export function clearMenuCommandCache(pid?: number) {
  if (pid === undefined) menuCommandCache.clear();
  else menuCommandCache.delete(pid);
}

export async function exportNetlist(pid?: number, output?: string) {
  // Export to a unique staging file so a stale existing file cannot pass validation.
  const sdfPath = path.join(ARTIFACTS, `netlist-${id()}.SDF`);
  let destination = sdfPath;
  if (output) {
    if (!path.isAbsolute(output) || path.extname(output).toLowerCase() !== '.sdf')
      throw new Error('Output must be an absolute .SDF path');
    const parent = await allowed(path.dirname(output));
    destination = path.join(parent, path.basename(output));
    try {
      destination = await allowed(destination);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
  }
  const initial = await inspect(pid, 'dialogs');
  noDialog(initial);
  pid = initial.pid;
  const openExportDialog = async () => {
    const isExportDialogOpen = (s: Inspection) =>
      s.controls.some(
        (c) =>
          c.type === 'ControlType.Window' &&
          c.enabled &&
          /netlist|网表|网络表|export|导出/i.test(c.name),
      );
    const netlistKey = getCustomKey('netlist_compiler');
    if (netlistKey) {
      await keys(netlistKey, pid!);
      const opened = await pollState(() => inspect(pid, 'dialogs'), isExportDialogOpen, 2000, 100);
      if (opened.matched) return;
    }
    const cached = menuCommandCache.get(pid!)?.exportNetlist;
    if (cached !== undefined) {
      try {
        await desktop('menu', { pid, command: cached });
        const opened = await pollState(
          () => inspect(pid, 'dialogs'),
          isExportDialogOpen,
          1500,
          100,
        );
        if (opened.matched) return;
        clearMenuCommandCache(pid);
      } catch {
        clearMenuCommandCache(pid);
      }
    }
    let selected;
    try {
      selected = exportMenu(await menus(pid));
    } catch (err) {
      // Recover only when Proteus actually switched to a non-schematic error/log tab
      const curTitle = (await inspect(pid, 'dialogs').catch(() => null))?.title ?? '';
      if (/PARTITION ANALYSER|ERROR|Simulation Log/i.test(curTitle)) {
        await ensureSelectionMode(pid!).catch(() => {});
        await keys('^w', pid!).catch(() => {});
        await delay(120);
        selected = exportMenu(await menus(pid));
      }
      if (!selected) throw err;
    }
    menuCommandCache.set(pid!, {
      ...(menuCommandCache.get(pid!) ?? {}),
      exportNetlist: selected.command,
      ts: Date.now(),
    });
    await desktop('menu', { pid, command: selected.command });
  };
  await openExportDialog();
  async function control(automationId: string, value?: string, expectedExportPath?: string) {
    // Keep the dialog check and the action in a single helper request. Never retry input.
    const r = await desktop(value === undefined ? 'invoke' : 'set_value', {
      pid,
      scope: 'export',
      dialogPattern: 'netlist|网表|网络表|export|导出|保存|save',
      expectedExportPath,
      automationId,
      class: value === undefined ? 'Button' : 'Edit',
      value,
    });
    if (value !== undefined && !r.verified) throw new Error('Export path readback failed');
  }
  for (const button of ['513', '1025', '1']) await control(button);
  await control('1148', sdfPath);
  await control('1', undefined, sdfPath);
  noDialog(await inspect(pid, 'dialogs'));
  let candidate: Buffer | undefined;
  let parsed: ReturnType<typeof parseSdf> | undefined;
  let parseError: string | undefined;
  let stableSince = 0;
  const complete = await pollState(
    async () => {
      let current: Buffer;
      try {
        current = await fs.readFile(sdfPath);
        if (!candidate?.equals(current)) {
          parsed = parseSdf(current);
          candidate = current;
          stableSince = Date.now();
        }
        parseError = undefined;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code && (e as NodeJS.ErrnoException).code !== 'ENOENT')
          throw e;
        parseError = e instanceof Error && !('code' in e) ? e.message : undefined;
        candidate = undefined;
        return undefined;
      }
      return Date.now() - stableSince >= 200 ? current : undefined;
    },
    (v) => !!v,
    8000,
    25,
  );
  const data = complete.value;
  noDialog(await inspect(pid, 'dialogs'));
  if (!data && parseError) throw new Error(`Netlist export failed to parse: ${parseError}`);
  if (!data) throw new Error('Netlist export did not produce a complete stable SDF');
  if (!parsed || !candidate?.equals(data)) throw new Error('Unverified SDF data');
  if (destination !== sdfPath) {
    try {
      await fs.copyFile(destination, destination + '.bak.' + id());
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
    await fs.copyFile(sdfPath, destination);
  }
  void pruneOldArtifacts();
  return { ...parsed, pid, sdfPath: destination, sha256: hash(data) };
}

export async function verifyExportedConnections(
  pid: number | undefined,
  expected: { pins: string[] }[],
  strictSignals = false,
) {
  const netlist = await exportNetlist(pid);
  return {
    ...verifyConnections(netlist, expected, strictSignals),
    sdfPath: netlist.sdfPath,
    sha256: netlist.sha256,
  };
}

const lastNetlistByKey = new Map<string, Netlist>();
const baselineNetlistByKey = new Map<string, Netlist>();

export async function auditCircuit(
  pid?: number,
  opts?: {
    focusRefs?: string[];
    compact?: boolean;
    verbose?: boolean;
    diffFromPrevious?: boolean;
    saveBaseline?: boolean;
    diffFromBaseline?: boolean;
    requiredNets?: { ref: string; nets: string[] }[];
    ignoreIsolated?: string[];
    verifySpec?: AuditVerifySpec;
  },
) {
  const netlist = await exportNetlist(pid);
  const resolvedPid = netlist.pid ?? pid ?? 0;
  const titleHint =
    projects.get(resolvedPid) ??
    (await inspect(resolvedPid, 'dialogs').catch(() => null))?.title ??
    '';
  const stateKey = `${resolvedPid}|${titleHint}`;
  const baselineEntry = opts?.diffFromBaseline ? baselineNetlistByKey.get(stateKey) : undefined;
  const previous = opts?.diffFromBaseline
    ? baselineEntry
    : opts?.diffFromPrevious
      ? lastNetlistByKey.get(stateKey)
      : undefined;
  const useCompact = opts?.verbose ? false : (opts?.compact ?? true);
  const auditOpts: AuditNetlistOptions = {
    focusRefs: opts?.focusRefs,
    compact: useCompact,
    previous,
    requiredNets: opts?.requiredNets,
    ignoreIsolated: opts?.ignoreIsolated,
    verifySpec: opts?.verifySpec,
  };
  const result = auditNetlist(netlist, auditOpts);
  lastNetlistByKey.set(stateKey, netlist);
  if (opts?.saveBaseline) {
    baselineNetlistByKey.set(stateKey, netlist);
  }
  return {
    ...result,
    ...(opts?.saveBaseline ? { baselineSaved: true } : {}),
    ...(opts?.diffFromBaseline && !baselineEntry ? { baselineMissing: true } : {}),
    sdfPath: netlist.sdfPath,
    sha256: netlist.sha256,
  };
}

function formatTimestamp(d = new Date()) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

export async function cloneProject(
  file: string,
  suffix = 'ai_exp',
  openAfter = false,
  destDir?: string,
  mode: 'full' | 'module' = 'full',
  openOpts: OpenProteusOptions = {},
) {
  file = await allowed(file);
  if (!/\.(pdsprj|dsn)$/i.test(file)) throw new Error('Expected .pdsprj or .dsn project file');
  const effectiveSuffix = mode === 'module' && suffix === 'ai_exp' ? 'ai_sandbox' : suffix;
  if (!/^[a-zA-Z0-9_-]{1,32}$/.test(effectiveSuffix))
    throw new Error('Invalid suffix; use 1..32 alphanumeric, underscore, or hyphen characters');
  const ext = path.extname(file);
  const base = path.basename(file, ext);
  let targetDir: string;
  if (destDir) {
    targetDir = await allowedDir(destDir);
  } else {
    const parent = path.dirname(file);
    const defaultSub = mode === 'module' ? 'ai_sandbox' : 'ai_exp';
    targetDir = /^(ai_exp|ai_sandbox|sandbox)$/i.test(path.basename(parent))
      ? parent
      : await allowedDir(path.join(parent, defaultSub));
  }
  await fs.mkdir(targetDir, { recursive: true });
  const dest = path.join(targetDir, `${base}_${effectiveSuffix}_${formatTimestamp()}${ext}`);
  await fs.copyFile(file, dest, fsConstants.COPYFILE_EXCL);
  if (!openAfter) return { source: file, clone: dest, mode };
  const opened = await openProteus(dest, openOpts);
  return { source: file, clone: dest, mode, opened };
}

export async function promoteClone(cloneFile: string, targetFile: string) {
  cloneFile = await allowed(cloneFile);
  if (!/\.(pdsprj|dsn)$/i.test(cloneFile)) throw new Error('Expected .pdsprj or .dsn clone file');
  if (!isSandboxProject(cloneFile)) {
    throw new Error(
      'Source file is not recognized as a clone/sandbox (*_ai_exp_* or *_ai_sandbox_*)',
    );
  }
  if (!path.isAbsolute(targetFile) || !/\.(pdsprj|dsn)$/i.test(targetFile))
    throw new Error('Expected absolute .pdsprj or .dsn target file');
  const targetParent = await allowedDir(path.dirname(targetFile));
  await fs.mkdir(targetParent, { recursive: true });
  let resolvedTarget = path.join(targetParent, path.basename(targetFile));
  let targetExists = false;
  try {
    const st = await fs.lstat(resolvedTarget);
    if (st.isSymbolicLink()) {
      throw new Error('Refusing to promote onto a symbolic link target');
    }
    resolvedTarget = await allowed(resolvedTarget);
    targetExists = true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
  }
  if (path.resolve(cloneFile).toLowerCase() === path.resolve(resolvedTarget).toLowerCase()) {
    throw new Error('cloneFile and targetFile must be different paths');
  }
  let backup: string | null = null;
  if (targetExists) {
    backup = `${resolvedTarget}.bak.${formatTimestamp()}.${id().slice(0, 8)}`;
    await fs.copyFile(resolvedTarget, backup);
  }
  await fs.copyFile(cloneFile, resolvedTarget);
  const [cloneBuf, targetBuf] = await Promise.all([
    fs.readFile(cloneFile),
    fs.readFile(resolvedTarget),
  ]);
  const cloneSha256 = hash(cloneBuf);
  const targetSha256 = hash(targetBuf);
  return {
    cloneFile,
    targetFile: resolvedTarget,
    backup,
    cloneSha256,
    targetSha256,
    verified: cloneSha256 === targetSha256,
  };
}

export function assertSweepAllowed(projectFile: string, allowOriginal = false) {
  if (!allowOriginal && !isSandboxProject(projectFile)) {
    throw new Error(
      'Refusing to run parameter sweep on original project; call proteus_clone_project first or pass allowOriginal: true after user confirmation',
    );
  }
}

export type SweepOptions = {
  projectFile: string;
  reference: string;
  propertyLabel: string;
  values: string[];
  settleMs?: number;
  captureMode?: 'window' | 'screen';
  pid?: number;
  allowOriginal?: boolean;
  restoreOriginal?: boolean;
};

export async function parameterSweep(opts: SweepOptions) {
  const projectFile = await allowed(opts.projectFile);
  assertSweepAllowed(projectFile, opts.allowOriginal);
  if (!opts.values.length || opts.values.length > 15)
    throw new Error('Sweep values must contain 1..15 entries (recommended <= 8)');
  const settleMs = opts.settleMs ?? 600;
  if (!Number.isInteger(settleMs) || settleMs < 100 || settleMs > 5000)
    throw new Error('settleMs must be an integer between 100 and 5000');
  const captureMode = opts.captureMode ?? 'window';
  const before = await inspect(opts.pid, 'dialogs');
  if (!(before.title ?? '').includes(path.basename(projectFile, path.extname(projectFile))))
    throw new Error('Active Proteus window does not match projectFile');
  const stopped = await simulation('stop', before.pid, false);
  const activePid = stopped.pid;

  const initialProps = await readComponentProperties(opts.reference, activePid);
  const norm = (s: string) => s.replace(/:\s*$/, '').trim().toLowerCase();
  const targetNorm = norm(opts.propertyLabel);
  let hits = initialProps.properties.filter((p) => norm(p.label) === targetNorm);
  if (!hits.length)
    hits = initialProps.properties.filter((p) => norm(p.label).includes(targetNorm));
  if (hits.length !== 1)
    throw new Error(
      `Property "${opts.propertyLabel}" matched ${hits.length} fields on ${opts.reference} (available: ${initialProps.properties.map((p) => p.label).join(', ')})`,
    );
  const matched = hits[0];
  const originalValue = matched.value;
  const resolvedLabel = matched.label;
  const steps: {
    index: number;
    value: string;
    verified: boolean;
    simState: string;
    screenshotPath: string;
    capture: string;
  }[] = [];
  let restored = false;
  try {
    for (let i = 0; i < opts.values.length; i++) {
      const value = opts.values[i];
      await setComponentProperties(opts.reference, { [resolvedLabel]: value }, activePid);
      const started = await simulation('start', activePid, false);
      await delay(settleMs);
      const shot = await screenshot(activePid, false, captureMode);
      await simulation('stop', activePid, false);
      steps.push({
        index: i,
        value,
        verified: started.verified,
        simState: started.state,
        screenshotPath: shot.path,
        capture: shot.capture,
      });
    }
  } finally {
    if (opts.restoreOriginal !== false) {
      await simulation('stop', activePid, false).catch(() => {});
      try {
        await setComponentProperties(opts.reference, { [resolvedLabel]: originalValue }, activePid);
        restored = true;
      } catch {
        restored = false;
      }
    }
  }
  const result = {
    verified:
      steps.length === opts.values.length &&
      steps.every((st) => st.verified) &&
      (opts.restoreOriginal === false || restored),
    projectFile,
    reference: opts.reference,
    propertyLabel: resolvedLabel,
    originalValue,
    restored,
    steps,
  };
  const receipt = await record('sweep', result);
  return { ...result, receipt };
}

export async function wireAndVerify(
  snapshotId: string,
  groups: Parameters<typeof expandLayout>[0],
  pairs: [string, string][],
  settleMs: number,
  preview: boolean,
) {
  const actions = validateSignalPlan(groups, pairs);
  const target = snapshotTarget(snapshotId);
  const before = await inspect(target.pid);
  noDialog(before);
  if (
    !target.title ||
    before.title !== target.title ||
    stateFromMenus(await menus(target.pid)) !== 'stopped'
  )
    throw new Error('Need the same stopped schematic as the screenshot');
  const canvases = before.controls.filter(
    (c) => c.class === 'LX_APPLN_OwnDC' && c.automationId === '5' && c.enabled && !c.offscreen,
  );
  const canvas = canvases[0];
  if (
    canvases.length !== 1 ||
    actions.some((a) => {
      if (a.kind !== 'click') return true;
      const x = a.x + target.bounds.x,
        y = a.y + target.bounds.y;
      return (
        x < canvas.x ||
        x >= canvas.x + canvas.width ||
        y < canvas.y ||
        y >= canvas.y + canvas.height
      );
    })
  )
    throw new Error('Cannot verify all wire points inside the schematic canvas');
  const note = 'Inspect before continuing. Never replay automatically.';
  let result;
  try {
    result = await batch(snapshotId, actions, settleMs, preview);
  } catch (error) {
    if (preview) throw error;
    return { verified: false, error: String(error), note };
  }
  if (preview) return result;
  if (
    result.partial ||
    result.completed !== actions.length ||
    result.screenshot?.title !== target.title
  )
    return { ...result, verified: false, note };
  try {
    const check = await verifyExportedConnections(
      target.pid,
      pairs.map((pins) => ({ pins })),
      true,
    );
    return { ...result, ...check, ...(!check.verified ? { note } : {}) };
  } catch (error) {
    return { ...result, verified: false, verificationError: String(error), note };
  }
}

export type Orientation = 'default' | 'mirror_x' | 'mirror_y' | 'rotate_cw' | 'rotate_ccw';

const ORIENTATION_CONTROLS: Record<
  Exclude<Orientation, 'default'>,
  { apply: { name: string; automationId: string }; reset: { name: string; automationId: string } }
> = {
  mirror_x: {
    apply: { name: 'X-Mirror', automationId: 'Item 278' },
    reset: { name: 'X-Mirror', automationId: 'Item 278' },
  },
  mirror_y: {
    apply: { name: 'Y-Mirror', automationId: 'Item 279' },
    reset: { name: 'Y-Mirror', automationId: 'Item 279' },
  },
  rotate_cw: {
    apply: { name: 'Rotate Clockwise', automationId: 'Item 277' },
    reset: { name: 'Rotate Anti-Clockwise', automationId: 'Item 276' },
  },
  rotate_ccw: {
    apply: { name: 'Rotate Anti-Clockwise', automationId: 'Item 276' },
    reset: { name: 'Rotate Clockwise', automationId: 'Item 277' },
  },
};

export type SetupSheetOptions = {
  pid?: number;
  preset: 'A4' | 'A3' | 'A2' | 'A1' | 'A0' | 'User';
  width?: string;
  height?: string;
  zoomFit?: boolean;
  rescanAfter?: boolean;
};

const SHEET_RADIO_IDS: Record<SetupSheetOptions['preset'], string> = {
  A4: '256',
  A3: '257',
  A2: '258',
  A1: '259',
  A0: '260',
  User: '261',
};

export async function setupSheet(opts: SetupSheetOptions) {
  if (!(opts.preset in SHEET_RADIO_IDS)) {
    throw new Error(`Invalid sheet preset "${String(opts.preset)}" (expected A4..A0 or User)`);
  }
  if (opts.preset === 'User') {
    const dimRe = /^\d+(?:\.\d+)?\s*(?:in|mm|cm|th)?$/i;
    if (!opts.width || !opts.height || !dimRe.test(opts.width) || !dimRe.test(opts.height)) {
      throw new Error('preset="User" requires valid width and height (e.g. "24in", "16in")');
    }
  }
  const initial = await inspect(opts.pid, 'dialogs');
  noDialog(initial);
  const targetPid = initial.pid;
  await proteusMenu(targetPid, 'invoke', 'Set Sheet Sizes');
  const opened = await pollState(
    () => inspect(targetPid, 'dialogs'),
    (d) => d.controls.some((c) => c.class === '#32770' && c.enabled),
    2000,
    50,
  );
  if (!opened.matched) throw new Error('Sheet Size Configuration dialog did not open');
  try {
    await desktop('click_control', {
      pid: targetPid,
      automationId: SHEET_RADIO_IDS[opts.preset],
      class: 'Button',
    });
    if (opts.preset === 'User') {
      const wRes = await desktop('set_value', {
        pid: targetPid,
        automationId: '3073',
        class: 'Edit',
        value: opts.width!,
      });
      const hRes = await desktop('set_value', {
        pid: targetPid,
        automationId: '3329',
        class: 'Edit',
        value: opts.height!,
      });
      if (!wRes.verified || !hRes.verified) {
        throw new Error(
          `Sheet size value verification failed (width=${wRes.value}, height=${hRes.value})`,
        );
      }
    }
    await desktop('invoke', { pid: targetPid, automationId: '1', name: 'OK', class: 'Button' });
    const closed = await pollState(
      () => inspect(targetPid, 'dialogs'),
      (d) => dialogsClosed(d),
      2000,
      50,
    );
    if (!closed.matched) throw new Error('Sheet Size Configuration dialog did not close after OK');
  } catch (e) {
    await keys('{ESC}', targetPid).catch(() => {});
    throw e;
  }
  if (opts.zoomFit !== false) {
    await keys(PROTEUS_KEY_MAP.zoom_fit, targetPid);
    await delay(120);
  }
  const out: any = {
    pid: targetPid,
    preset: opts.preset,
    ...(opts.preset === 'User' ? { width: opts.width, height: opts.height } : {}),
    zoomFit: opts.zoomFit !== false,
    verified: true,
  };
  if (opts.rescanAfter !== false) {
    const scan = await scanCanvas({
      pid: targetPid,
      icBoxes: true,
      pinTips: false,
      logicDots: false,
      returnImage: false,
    });
    out.snapshotId = scan.snapshotId;
    out.icBoxes = scan.icBoxes;
  }
  return out;
}

function computeBboxRoi(
  points: { x: number; y: number }[],
  bounds: Inspection['bounds'],
  pad = 24,
): { x: number; y: number; width: number; height: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const x = Math.max(0, Math.floor(minX - pad));
  const y = Math.max(0, Math.floor(minY - pad));
  const x2 = Math.min(bounds.width - 1, Math.ceil(maxX + pad));
  const y2 = Math.min(bounds.height - 1, Math.ceil(maxY + pad));
  return { x, y, width: Math.max(8, x2 - x), height: Math.max(8, y2 - y) };
}

export function normalizeDeleteItem(
  item: DeleteItem,
):
  | { kind: 'point'; x: number; y: number; method?: DeleteMethod }
  | { kind: 'box'; x: number; y: number; toX: number; toY: number; steps?: number } {
  if (item.kind === 'point') return item;
  const x = item.x ?? item.x1;
  const y = item.y ?? item.y1;
  const toX = item.toX ?? item.x2;
  const toY = item.toY ?? item.y2;
  if (x === undefined || y === undefined || toX === undefined || toY === undefined) {
    throw new Error('deleteItems box requires (x, y, toX, toY) or (x1, y1, x2, y2)');
  }
  return {
    kind: 'box',
    x,
    y,
    toX,
    toY,
    ...(item.steps !== undefined ? { steps: item.steps } : {}),
  };
}

export function assertNoPickupCollision(
  pickup: { x: number; y: number } | undefined,
  items: { x: number; y: number }[],
  minDistPx = 4,
) {
  if (!pickup) return;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (Math.hypot(pickup.x - it.x, pickup.y - it.y) <= minDistPx) {
      throw new Error(
        `pickupPoint (${pickup.x},${pickup.y}) collides with terminal item[${i}] (${it.x},${it.y}) — use an empty canvas pickupPoint or omit pickupPoint so previewClickPoint chooses a safe offset`,
      );
    }
  }
}

export type DeleteMethod = 'auto' | 'double_right_click' | 'left_delete';

export type DeleteItem =
  | { kind: 'point'; x: number; y: number; method?: DeleteMethod }
  | {
      kind: 'box';
      x?: number;
      y?: number;
      toX?: number;
      toY?: number;
      x1?: number;
      y1?: number;
      x2?: number;
      y2?: number;
      steps?: number;
    };

export async function deleteItems(
  snapshotId: string,
  items: DeleteItem[],
  opts: {
    method?: DeleteMethod;
    settleMs?: number;
    rescanAfter?: boolean;
    verify?: boolean;
    verifyPixels?: boolean;
  } = {},
) {
  if (!items.length || items.length > 40) throw new Error('Expected 1..40 delete items');
  const s = snapshotTarget(snapshotId);
  const normItems = items.map(normalizeDeleteItem);
  for (const item of normItems) {
    checkPoint(item.x, item.y, s.bounds);
    if (item.kind === 'box') checkPoint(item.toX, item.toY, s.bounds);
  }
  noDialog(await inspect(s.pid, 'dialogs'));
  await ensureSelectionMode(s.pid);
  const settleMs = opts.settleMs ?? 40;
  const defaultMethod: DeleteMethod = opts.method ?? 'auto';
  const roiPts = normItems.flatMap((it) =>
    it.kind === 'box'
      ? [
          { x: it.x, y: it.y },
          { x: it.toX, y: it.toY },
        ]
      : [{ x: it.x, y: it.y }],
  );
  const roi = opts.verifyPixels ? computeBboxRoi(roiPts, s.bounds, 20) : undefined;
  let roiToken: string | undefined;
  if (roi) {
    roiToken = (await captureRoi(s.pid, roi).catch(() => undefined))?.token;
  }
  let deleted = 0;
  let failedAt = -1;
  let failure: string | undefined;
  const runDeletePass = async () => {
    const itemGroups: BatchAction[][] = normItems.map((item) => {
      if (item.kind === 'box') {
        return [
          {
            kind: 'drag',
            x: item.x,
            y: item.y,
            toX: item.toX,
            toY: item.toY,
            button: 'left',
            steps: item.steps ?? 6,
          },
          { kind: 'key', keys: PROTEUS_KEY_MAP.delete },
        ];
      }
      const m = item.method ?? defaultMethod;
      if (m === 'left_delete') {
        return [
          { kind: 'click', x: item.x, y: item.y, button: 'left', double: false },
          { kind: 'key', keys: PROTEUS_KEY_MAP.delete },
        ];
      }
      return [{ kind: 'click', x: item.x, y: item.y, button: 'right', double: true }];
    });
    let passDeleted = 0;
    let passFailedAt = -1;
    let passFailure: string | undefined;
    let idx = 0;
    while (idx < itemGroups.length) {
      const actions: BatchAction[] = [];
      const groupSizes: number[] = [];
      while (idx < itemGroups.length && actions.length + itemGroups[idx].length <= 36) {
        actions.push(...itemGroups[idx]);
        groupSizes.push(itemGroups[idx].length);
        idx++;
      }
      const batchStartIdx = idx - groupSizes.length;
      const res = await batch(snapshotId, actions, settleMs, false, { returnImage: false });
      let rem = res.completed ?? 0;
      let doneInBatch = 0;
      for (const sz of groupSizes) {
        if (rem >= sz) {
          rem -= sz;
          doneInBatch++;
        } else {
          break;
        }
      }
      passDeleted += doneInBatch;
      if (res.partial) {
        passFailedAt = batchStartIdx + doneInBatch;
        passFailure = res.failure;
        break;
      }
    }
    await keys('{ESC}', s.pid).catch(() => {});
    return { passDeleted, passFailedAt, passFailure };
  };
  const firstPass = await runDeletePass();
  deleted = firstPass.passDeleted;
  failedAt = firstPass.passFailedAt;
  failure = firstPass.passFailure;
  let pixelVerified: boolean | undefined;
  let retried = false;
  if (roi && roiToken && failedAt === -1) {
    const d1 = await diffRoi(s.pid, roiToken, roi, true).catch(() => undefined);
    if (d1) {
      if (!d1.changed) {
        retried = true;
        await delay(80);
        await restoreSelectionMode(s.pid);
        const secondPass = await runDeletePass();
        deleted = secondPass.passDeleted;
        failedAt = secondPass.passFailedAt;
        failure = secondPass.passFailure;
        const d2 = await diffRoi(s.pid, roiToken, roi, false).catch(() => undefined);
        pixelVerified = Boolean(d2?.changed);
      } else {
        pixelVerified = true;
      }
    }
  }
  const out: any = {
    snapshotId,
    deleted,
    total: normItems.length,
    failedAt,
    ...(failure ? { failure } : {}),
    ...(pixelVerified !== undefined ? { pixelVerified, retried } : {}),
    verified: failedAt === -1 && pixelVerified !== false,
  };
  if (opts.rescanAfter && failedAt === -1) {
    const scan = await scanCanvas({
      pid: s.pid,
      icBoxes: true,
      pinTips: false,
      logicDots: false,
      returnImage: false,
    });
    out.snapshotId = scan.snapshotId;
    out.rescan = scan;
  }
  if (opts.verify && failedAt === -1) {
    out.audit = await auditCircuit(s.pid);
  }
  return out;
}

export type PlaceTerminalItem = {
  x: number;
  y: number;
  label?: string;
  labelOffsetX?: number;
  labelOffsetY?: number;
};

export type PlaceTerminalsOptions = {
  terminalType?: 'DEFAULT' | 'GROUND' | 'POWER' | 'INPUT' | 'OUTPUT' | 'BIDIR' | 'BUS';
  orientation?: Orientation;
  items?: PlaceTerminalItem[];
  series?: LabelSeriesSpec[];
  pickupPoint?: { x: number; y: number };
  gridPitchPx?: number;
  settleMs?: number;
  guardCanvasEdge?: boolean;
  rescanAfter?: boolean;
  verify?: boolean;
  verifyPixels?: boolean;
};

export function computeTerminalLabelOffset(
  orientation: Orientation,
  gridPitchPx = 12,
  terminalType: 'DEFAULT' | 'INPUT' | 'OUTPUT' | 'BIDIR' | 'POWER' | 'GROUND' | 'BUS' = 'DEFAULT',
): { dx: number; dy: number } {
  // Calibrated rim offset across zooms: 12 * 0.79 = 9.48 -> 9, 13.5 * 0.79 = 10.67 -> 11.
  // At tight 9..10 px/grid zooms, 0.72 hits circle center more reliably than 0.79.
  const ratio = terminalType === 'DEFAULT' && gridPitchPx >= 8 && gridPitchPx <= 10 ? 0.72 : 0.79;
  const dist = Math.max(4, Math.round(gridPitchPx * ratio));
  if (terminalType === 'POWER') {
    if (orientation === 'default') return { dx: 0, dy: -dist };
    if (orientation === 'mirror_y') return { dx: 0, dy: dist };
    if (orientation === 'rotate_ccw') return { dx: -dist, dy: 0 };
    if (orientation === 'rotate_cw') return { dx: dist, dy: 0 };
    return { dx: 0, dy: -dist };
  }
  if (orientation === 'mirror_x') return { dx: dist, dy: 0 };
  if (orientation === 'default') return { dx: -dist, dy: 0 };
  if (orientation === 'rotate_cw') return { dx: 0, dy: dist };
  if (orientation === 'rotate_ccw') return { dx: 0, dy: -dist };
  return { dx: -dist, dy: 0 };
}

export function previewClickPoint(
  x: number,
  y: number,
  bounds: Inspection['bounds'],
  gridPitchPx = 12,
) {
  // Use >= 24px offset (never +5px, which equals Windows SM_CXDOUBLECLK at 125% DPI
  // and causes Proteus to coalesce click #1 -> click #2 into a double-click).
  const offset = Math.max(24, Math.round(gridPitchPx * 2));
  const minX = bounds.width >= 600 ? 220 : 10;
  const maxX = bounds.width >= 600 ? bounds.width - 70 : bounds.width - 10;
  const minY = bounds.height >= 400 ? 155 : 10;
  const maxY = bounds.height >= 400 ? bounds.height - 95 : bounds.height - 10;
  const candidates = [
    { x: x + offset, y },
    { x: x - offset, y },
    { x, y: y + offset },
    { x, y: y - offset },
  ];
  for (const c of candidates) {
    if (c.x >= minX && c.x <= maxX && c.y >= minY && c.y <= maxY) return c;
  }
  return {
    x: Math.max(minX, Math.min(maxX, x + offset <= maxX ? x + offset : x - offset)),
    y: Math.max(minY, Math.min(maxY, y)),
  };
}

export async function placeTerminals(snapshotId: string, opts: PlaceTerminalsOptions) {
  const items: PlaceTerminalItem[] = [
    ...(opts.items ?? []),
    ...(opts.series?.length ? expandSeries(opts.series) : []),
  ];
  if (!items.length || items.length > 50) throw new Error('Expected 1..50 terminal items');
  const s = snapshotTarget(snapshotId);
  const terminalType = opts.terminalType ?? 'DEFAULT';
  const orientation: Orientation = opts.orientation ?? 'default';
  const guardEdge = opts.guardCanvasEdge !== false;
  const pickup = opts.pickupPoint;
  const { dx: defOffX, dy: defOffY } = computeTerminalLabelOffset(
    orientation,
    opts.gridPitchPx ?? 12,
    terminalType,
  );
  if (guardEdge) {
    if (pickup) assertSafeCanvasPoint(pickup.x, pickup.y, s.bounds);
    for (const it of items) assertSafeCanvasPoint(it.x, it.y, s.bounds);
  } else {
    if (pickup) checkPoint(pickup.x, pickup.y, s.bounds);
    for (const it of items) checkPoint(it.x, it.y, s.bounds);
  }
  assertNoPickupCollision(pickup, items);
  for (const it of items) {
    if (typeof it.label === 'string' && it.label.trim().length > 0) {
      checkPoint(
        it.x + (it.labelOffsetX ?? defOffX),
        it.y + (it.labelOffsetY ?? defOffY),
        s.bounds,
      );
    }
  }
  noDialog(await inspect(s.pid, 'dialogs'));
  const wantPixelVerify = opts.verifyPixels !== false;
  const roi = wantPixelVerify ? computeBboxRoi(items, s.bounds, 28) : undefined;
  const roiToken = roi ? (await captureRoi(s.pid, roi).catch(() => undefined))?.token : undefined;
  pipelineSelectionMode.delete(s.pid);
  const runPlacementPass = async () => {
    const modeKey = getCustomKey('mode_terminals');
    if (modeKey) {
      await keys(modeKey, s.pid);
    } else {
      await desktop('click_control', {
        pid: s.pid,
        name: 'Terminals Mode',
        automationId: 'Item 4112',
      });
    }
    await delay(180);
    await desktop('click_control', {
      pid: s.pid,
      name: terminalType,
      type: 'ControlType.ListItem',
    });
    await delay(180);
    let orientationApplied = false;
    let passPlaced = 0;
    let passFailedAt = -1;
    let passFailure: string | undefined;
    try {
      if (orientation !== 'default') {
        const oriKey = getCustomKey(orientation);
        if (oriKey) {
          await keys(oriKey, s.pid);
        } else {
          await desktop('click_control', {
            pid: s.pid,
            ...ORIENTATION_CONTROLS[orientation].apply,
          });
        }
        orientationApplied = true;
        await delay(80);
      }
      const settleMs = Math.max(80, opts.settleMs ?? 80);
      const needsMirrorFocus =
        orientationApplied &&
        (orientation === 'mirror_x' || orientation === 'mirror_y') &&
        items.length > 0;
      const chunkSize = 12;
      for (let start = 0; start < items.length; start += chunkSize) {
        const slice = items.slice(start, start + chunkSize);
        const actions: BatchAction[] = [];
        let focusPrefix = 0;
        if (needsMirrorFocus && start === 0) {
          // Clicking X-Mirror / Y-Mirror toolbar toggle steals focus from canvas;
          // consume the first focus-restore click at a point DISTINCT from `pre`
          // (>= 28px apart so Windows cannot coalesce it into a double-click)
          // so item #0 isn't shifted by 1 phase.
          const basePre =
            pickup ?? previewClickPoint(slice[0].x, slice[0].y, s.bounds, opts.gridPitchPx ?? 12);
          const fY = basePre.y >= 200 ? basePre.y - 36 : basePre.y + 36;
          const fPt = { x: basePre.x, y: fY };
          actions.push({ kind: 'click', x: fPt.x, y: fPt.y, button: 'left', double: false });
          actions.push({ kind: 'wait', ms: 180 });
          focusPrefix = 2;
        }
        for (const it of slice) {
          const pre = pickup ?? previewClickPoint(it.x, it.y, s.bounds, opts.gridPitchPx ?? 12);
          actions.push({ kind: 'click', x: pre.x, y: pre.y, button: 'left', double: false });
          actions.push({ kind: 'wait', ms: 180 });
          actions.push({ kind: 'click', x: it.x, y: it.y, button: 'left', double: false });
        }
        const res = await batch(snapshotId, actions, settleMs, false, { returnImage: false });
        const itemCompleted = Math.max(0, (res.completed ?? 0) - focusPrefix);
        passPlaced += Math.floor(itemCompleted / 3);
        if (res.partial) {
          passFailedAt = start + Math.floor(itemCompleted / 3);
          passFailure = res.failure;
          break;
        }
      }
    } finally {
      await delay(100);
      await keys('{ESC}', s.pid).catch(() => {});
      if (orientationApplied && orientation !== 'default') {
        const resetKey = getCustomKey(
          orientation === 'rotate_cw'
            ? 'rotate_ccw'
            : orientation === 'rotate_ccw'
              ? 'rotate_cw'
              : orientation,
        );
        if (resetKey) {
          await keys(resetKey, s.pid).catch(() => {});
        } else {
          await desktop('click_control', {
            pid: s.pid,
            ...ORIENTATION_CONTROLS[orientation].reset,
          }).catch(() => {});
        }
      }
      await restoreSelectionMode(s.pid);
    }
    return { passPlaced, passFailedAt, passFailure };
  };
  let placed = 0;
  let failedAt = -1;
  let failure: string | undefined;
  let pixelVerified: boolean | undefined;
  let greenDelta: number | undefined;
  let retried = false;
  const firstPass = await runPlacementPass();
  placed = firstPass.passPlaced;
  failedAt = firstPass.passFailedAt;
  failure = firstPass.passFailure;
  if (roi && roiToken && failedAt === -1) {
    const d1 = await diffRoi(s.pid, roiToken, roi, true).catch(() => undefined);
    if (d1) {
      greenDelta = d1.greenDelta;
      if (d1.greenDelta <= 0) {
        retried = true;
        await delay(180);
        const retryPass = await runPlacementPass();
        placed = retryPass.passPlaced;
        failedAt = retryPass.passFailedAt;
        failure = retryPass.passFailure;
        const d2 = await diffRoi(s.pid, roiToken, roi, false).catch(() => undefined);
        greenDelta = d2?.greenDelta ?? greenDelta;
        pixelVerified = Boolean(d2 && d2.greenDelta > 0);
      } else {
        pixelVerified = true;
      }
    }
  }
  let labeled = 0;
  let labelResults: any[] | undefined;
  if (failedAt === -1) {
    const toLabel = items
      .map((it, idx) => ({ it, idx }))
      .filter(({ it }) => typeof it.label === 'string' && it.label.trim().length > 0);
    if (toLabel.length > 0) {
      const lblRes = await labelPoints(
        snapshotId,
        toLabel.map(({ it }) => ({
          x: it.x + (it.labelOffsetX ?? defOffX),
          y: it.y + (it.labelOffsetY ?? defOffY),
          label: it.label!.trim(),
          double: true,
          clearAll: true,
        })),
        { dialogPattern: 'Terminal|Label|标号', settleMs: opts.settleMs ?? 40, clearAll: true },
      );
      await keys('{ESC}', s.pid).catch(() => {});
      labeled = lblRes.labeled ?? 0;
      labelResults = lblRes.results;
      if (lblRes.failedAt !== -1) {
        failedAt = toLabel[lblRes.failedAt]?.idx ?? lblRes.failedAt;
        failure = lblRes.results?.[lblRes.failedAt]?.error ?? 'Terminal labeling failed';
      }
      pipelineSelectionMode.delete(s.pid);
    }
  }
  const out: any = {
    snapshotId,
    terminalType,
    orientation,
    placed,
    labeled,
    total: items.length,
    failedAt,
    ...(failure ? { failure } : {}),
    ...(labelResults ? { labelResults } : {}),
    ...(pixelVerified !== undefined ? { pixelVerified, greenDelta, retried } : {}),
    verified: failedAt === -1 && pixelVerified !== false,
  };
  if (opts.rescanAfter && failedAt === -1) {
    const scan = await scanCanvas({
      pid: s.pid,
      icBoxes: true,
      pinTips: false,
      logicDots: false,
      returnImage: false,
    });
    out.snapshotId = scan.snapshotId;
    out.rescan = scan;
  }
  if (opts.verify && failedAt === -1) {
    out.audit = await auditCircuit(s.pid);
  }
  return out;
}

export async function renameTerminal(
  snapshotId: string,
  items: { x: number; y: number; label: string }[],
  opts: { settleMs?: number; verify?: boolean } = {},
) {
  if (!items.length || items.length > 30) throw new Error('Expected 1..30 terminal rename items');
  const s = snapshotTarget(snapshotId);
  for (const it of items) {
    assertSafeCanvasPoint(it.x, it.y, s.bounds);
    if (!it.label?.trim()) throw new Error('renameTerminal requires non-empty label');
  }
  noDialog(await inspect(s.pid, 'dialogs'));
  await ensureSelectionMode(s.pid);
  const res = await labelPoints(
    snapshotId,
    items.map((it) => ({
      x: it.x,
      y: it.y,
      label: it.label.trim(),
      double: true,
      clearAll: true,
    })),
    { dialogPattern: 'Terminal|Label|标号', settleMs: opts.settleMs ?? 45, clearAll: true },
  );
  await keys('{ESC}', s.pid).catch(() => {});
  const out: any = {
    snapshotId,
    renamed: res.labeled ?? 0,
    total: items.length,
    failedAt: res.failedAt,
    results: res.results,
    verified: res.failedAt === -1,
  };
  if (opts.verify && res.failedAt === -1) {
    out.audit = await auditCircuit(s.pid, { compact: true });
  }
  return out;
}

export type PlaceComponentItem = {
  x: number;
  y: number;
  toggleOffsetX?: number;
  toggleOffsetY?: number;
};

export type PlaceComponentsOptions = {
  device: string;
  autoPick?: boolean;
  orientation?: Orientation;
  items: PlaceComponentItem[];
  pickupPoint?: { x: number; y: number };
  settleMs?: number;
  guardCanvasEdge?: boolean;
  rescanAfter?: boolean;
  verify?: boolean;
};

export async function placeComponents(snapshotId: string, opts: PlaceComponentsOptions) {
  const items = opts.items;
  if (!items.length || items.length > 30) throw new Error('Expected 1..30 component items');
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,39}$/.test(opts.device)) {
    throw new Error('Invalid device name');
  }
  const s = snapshotTarget(snapshotId);
  const orientation: Orientation = opts.orientation ?? 'default';
  const guardEdge = opts.guardCanvasEdge !== false;
  const pickup = opts.pickupPoint;
  if (guardEdge) {
    if (pickup) assertSafeCanvasPoint(pickup.x, pickup.y, s.bounds);
    for (const it of items) assertSafeCanvasPoint(it.x, it.y, s.bounds);
  } else {
    if (pickup) checkPoint(pickup.x, pickup.y, s.bounds);
    for (const it of items) checkPoint(it.x, it.y, s.bounds);
  }
  const toToggle = items
    .map((it, idx) => ({ it, idx }))
    .filter(({ it }) => it.toggleOffsetX !== undefined || it.toggleOffsetY !== undefined);
  for (const { it } of toToggle) {
    checkPoint(it.x + (it.toggleOffsetX ?? 0), it.y + (it.toggleOffsetY ?? 0), s.bounds);
  }
  noDialog(await inspect(s.pid, 'dialogs'));
  pipelineSelectionMode.delete(s.pid);
  const compModeKey = getCustomKey('mode_component');
  if (compModeKey) {
    await keys(compModeKey, s.pid);
  } else {
    await desktop('click_control', {
      pid: s.pid,
      name: 'Component Mode',
      automationId: 'Item 4097',
    });
  }
  await delay(getSettleMs(100));
  let devInspect = await inspect(s.pid, 'devices');
  let devList = deviceItems(devInspect);
  const wantLower = opts.device.toLowerCase();
  const findRawDevice = (ins: Inspection) =>
    ins.controls.find(
      (c) => c.type === 'ControlType.ListItem' && c.enabled && c.name.toLowerCase() === wantLower,
    );
  let picked = false;
  if (!devList.some((d) => d.name.toLowerCase() === wantLower)) {
    const rawOffscreen = findRawDevice(devInspect);
    if (rawOffscreen?.offscreen) {
      // Scroll DEVICES list to bring offscreen item into view before clicking
      if (devList.length > 0) {
        const listPt = devList[Math.floor(devList.length / 2)];
        await desktop('click', {
          pid: s.pid,
          x: listPt.x,
          y: listPt.y,
          button: 'left',
          double: false,
        }).catch(() => {});
        await keys('{HOME}', s.pid).catch(() => {});
        await delay(getSettleMs(60));
        for (let step = 0; step < 6; step++) {
          devInspect = await inspect(s.pid, 'devices');
          devList = deviceItems(devInspect);
          if (devList.some((d) => d.name.toLowerCase() === wantLower)) break;
          await keys('{PGDN}', s.pid).catch(() => {});
          await delay(getSettleMs(70));
        }
      }
      if (!devList.some((d) => d.name.toLowerCase() === wantLower)) {
        throw new Error(
          `Device "${opts.device}" is present in DEVICES list but offscreen; scroll the list into view first`,
        );
      }
    } else if (opts.autoPick === false) {
      throw new Error(`Device "${opts.device}" is not in DEVICES list and autoPick=false`);
    } else {
      const pickRes = await pickDevices(s.pid, [opts.device]);
      if (!pickRes.verified) {
        throw new Error(
          (pickRes as any).error || `Failed to pick device "${opts.device}" in Proteus`,
        );
      }
      picked = true;
    }
  }
  await desktop('click_control', {
    pid: s.pid,
    name: opts.device,
    type: 'ControlType.ListItem',
  });
  await delay(getSettleMs(120));
  let orientationApplied = false;
  let placed = 0;
  let failedAt = -1;
  let failure: string | undefined;
  try {
    if (orientation !== 'default') {
      const oriKey = getCustomKey(orientation);
      if (oriKey) {
        await keys(oriKey, s.pid);
      } else {
        await desktop('click_control', { pid: s.pid, ...ORIENTATION_CONTROLS[orientation].apply });
      }
      orientationApplied = true;
      await delay(getSettleMs(60));
    }
    const settleMs = Math.max(80, opts.settleMs ?? 80);
    const chunkSize = 12;
    for (let start = 0; start < items.length; start += chunkSize) {
      const slice = items.slice(start, start + chunkSize);
      const actions: BatchAction[] = [];
      for (const it of slice) {
        const pre = pickup ?? previewClickPoint(it.x, it.y, s.bounds);
        actions.push({ kind: 'click', x: pre.x, y: pre.y, button: 'left', double: false });
        actions.push({ kind: 'wait', ms: 180 });
        actions.push({ kind: 'click', x: it.x, y: it.y, button: 'left', double: false });
      }
      const res = await batch(snapshotId, actions, settleMs, false, { returnImage: false });
      placed += Math.floor((res.completed ?? 0) / 3);
      if (res.partial) {
        failedAt = start + Math.floor((res.completed ?? 0) / 3);
        failure = res.failure;
        break;
      }
    }
  } finally {
    await delay(100);
    await keys('{ESC}', s.pid).catch(() => {});
    if (orientationApplied && orientation !== 'default') {
      await desktop('click_control', {
        pid: s.pid,
        ...ORIENTATION_CONTROLS[orientation].reset,
      }).catch(() => {});
    }
    await restoreSelectionMode(s.pid);
  }
  let toggled = 0;
  if (failedAt === -1 && toToggle.length > 0) {
    const toggleActions: BatchAction[] = toToggle.map(({ it }) => ({
      kind: 'click',
      x: it.x + (it.toggleOffsetX ?? 0),
      y: it.y + (it.toggleOffsetY ?? 0),
      button: 'left',
      double: false,
    }));
    const tRes = await batch(snapshotId, toggleActions, opts.settleMs ?? 50, false, {
      returnImage: false,
    });
    toggled = tRes.completed ?? 0;
    if (tRes.partial) {
      failure = tRes.failure;
      failedAt = toToggle[toggled]?.idx ?? toggled;
    }
  }
  const out: any = {
    snapshotId,
    device: opts.device,
    picked,
    orientation,
    placed,
    toggled,
    total: items.length,
    failedAt,
    ...(failure ? { failure } : {}),
    verified: failedAt === -1,
  };
  if (opts.rescanAfter && failedAt === -1) {
    const scan = await scanCanvas({
      pid: s.pid,
      icBoxes: true,
      pinTips: false,
      logicDots: false,
      returnImage: false,
    });
    out.snapshotId = scan.snapshotId;
    out.rescan = scan;
  }
  if (opts.verify && failedAt === -1) {
    out.audit = await auditCircuit(s.pid);
  }
  return out;
}

export async function placeIcBlock(
  snapshotId: string,
  opts: {
    part: string;
    x: number;
    y: number;
    orientation?: Orientation;
    pins?: Record<string, string>;
    marginGrids?: number;
    forceOverlap?: boolean;
    pickIfMissing?: boolean;
    verify?: boolean;
    settleMs?: number;
  },
) {
  const s = snapshotTarget(snapshotId);
  const pinout = getPinout(opts.part);
  if (!pinout) {
    throw new Error(
      `Unknown part "${opts.part}" in data/ic-pinouts.json. Use place_components for uncatalogued parts.`,
    );
  }
  const orientation: Orientation = opts.orientation ?? 'default';
  const beforeScan = await scanCanvas({
    pid: s.pid,
    icBoxes: true,
    pinTips: false,
    logicDots: false,
    returnImage: false,
  });
  const gridPitchPx = beforeScan.gridPitchPx ?? 12;
  const beforeBoxes: IcBox[] = beforeScan.icBoxes ?? [];
  const marginPx = Math.round((opts.marginGrids ?? 2) * gridPitchPx);
  const candidate = computeExpectedFootprint(pinout.part, opts.x, opts.y, gridPitchPx, orientation);
  const overlap = detectBoxOverlap(candidate, beforeBoxes, marginPx, {
    dx: Math.round(pinout.minPitchX * gridPitchPx),
    dy: Math.round(pinout.minPitchY * gridPitchPx),
  });
  if (overlap.overlaps && !opts.forceOverlap) {
    throw new Error(
      `Placement of ${pinout.part} at (${opts.x},${opts.y}) overlaps existing IC box(es) ${JSON.stringify(overlap.conflicts)} with margin ${marginPx}px. Suggested non-overlapping center: (${overlap.suggestedX},${overlap.suggestedY}). Pass forceOverlap=true to override.`,
    );
  }
  const placeRes = await placeComponents(beforeScan.snapshotId, {
    device: pinout.part,
    autoPick: opts.pickIfMissing !== false,
    orientation,
    items: [{ x: opts.x, y: opts.y }],
    settleMs: opts.settleMs,
    rescanAfter: false,
    verify: false,
  });
  if (!placeRes.verified) {
    return {
      snapshotId: beforeScan.snapshotId,
      part: pinout.part,
      placed: placeRes.placed,
      failure: placeRes.failure ?? 'Failed to place IC component',
      verified: false,
    };
  }
  const afterScan = await scanCanvas({
    pid: s.pid,
    icBoxes: true,
    pinTips: true,
    logicDots: false,
    returnImage: false,
  });
  const afterBoxes: IcBox[] = afterScan.icBoxes ?? [];
  const isNearExisting = (b: IcBox) =>
    beforeBoxes.some((ob) => Math.hypot(ob.centerX - b.centerX, ob.centerY - b.centerY) < 8);
  const newBoxes = afterBoxes.filter((b) => !isNearExisting(b));
  let placedBox: IcBox | undefined;
  let bestDist = Infinity;
  for (const b of newBoxes) {
    const d = Math.hypot(b.centerX - opts.x, b.centerY - opts.y);
    if (d < bestDist) {
      bestDist = d;
      placedBox = b;
    }
  }
  const curSnap = afterScan.snapshotId;
  const effectivePitch = afterScan.gridPitchPx ?? gridPitchPx;
  const maxDetectDist = Math.max(60, effectivePitch * 5);
  if (!placedBox || bestDist > maxDetectDist) {
    return {
      snapshotId: curSnap,
      part: pinout.part,
      gridPitchPx: effectivePitch,
      quirks: pinout.quirks ?? [],
      terminalsPlaced: 0,
      labeled: 0,
      placeRes: { placed: placeRes.placed, picked: placeRes.picked, failedAt: placeRes.failedAt },
      failure:
        'Newly placed IC box was not detected on canvas after placement (possible collision with existing symbol or zoom issue)',
      verified: false,
    };
  }
  let terminalsPlaced = 0;
  let labeled = 0;
  const unknownPins: string[] = [];
  const pinSources: Record<string, string> = {};
  let wiresDrawn = 0;
  if (opts.pins && Object.keys(opts.pins).length > 0 && placedBox) {
    const effPitch = afterScan.gridPitchPx ?? gridPitchPx;
    const { matched, unknownPins: unk } = matchPinsToTips(
      pinout,
      placedBox,
      Object.keys(opts.pins),
      effPitch,
      orientation,
    );
    unknownPins.push(...unk);
    const gndByOri = new Map<Orientation, PlaceTerminalItem[]>();
    const pwrByOri = new Map<Orientation, PlaceTerminalItem[]>();
    const leftDef: PlaceTerminalItem[] = [];
    const rightDef: PlaceTerminalItem[] = [];
    const topDef: PlaceTerminalItem[] = [];
    const bottomDef: PlaceTerminalItem[] = [];
    const wiresToDraw: { fromX: number; fromY: number; toX: number; toY: number }[] = [];
    const stubPx = Math.round(effPitch * 1.0);
    for (const m of matched) {
      const netVal = opts.pins[m.requestedKey]?.trim() ?? '';
      if (!netVal || netVal.toUpperCase() === 'NC') continue;
      pinSources[m.pin.name] = m.source;
      const upper = netVal.toUpperCase();
      if (upper === 'GND' || upper === 'GROUND') {
        const ori = choosePowerGroundOrientation(m.side, 'GROUND');
        const list = gndByOri.get(ori) ?? [];
        list.push({ x: m.x, y: m.y });
        gndByOri.set(ori, list);
      } else if (upper === 'VCC' || upper === 'VDD' || upper === 'VCC/VDD' || upper === 'POWER') {
        const ori = choosePowerGroundOrientation(m.side, 'POWER');
        const list = pwrByOri.get(ori) ?? [];
        list.push({ x: m.x, y: m.y });
        pwrByOri.set(ori, list);
      } else if (/^[+-]\d+(?:\.\d+)?V$/i.test(upper) || upper === 'VEE' || upper === 'VSS') {
        const ori = choosePowerGroundOrientation(m.side, 'POWER');
        const list = pwrByOri.get(ori) ?? [];
        list.push({ x: m.x, y: m.y, label: netVal });
        pwrByOri.set(ori, list);
      } else if (m.side === 'right') {
        const tx = m.x + stubPx;
        rightDef.push({ x: tx, y: m.y, label: netVal });
        if (stubPx > 0) wiresToDraw.push({ fromX: m.x, fromY: m.y, toX: tx, toY: m.y });
      } else if (m.side === 'top') {
        const ty = m.y - stubPx;
        topDef.push({ x: m.x, y: ty, label: netVal });
        if (stubPx > 0) wiresToDraw.push({ fromX: m.x, fromY: m.y, toX: m.x, toY: ty });
      } else if (m.side === 'bottom') {
        const ty = m.y + stubPx;
        bottomDef.push({ x: m.x, y: ty, label: netVal });
        if (stubPx > 0) wiresToDraw.push({ fromX: m.x, fromY: m.y, toX: m.x, toY: ty });
      } else {
        const tx = m.x - stubPx;
        leftDef.push({ x: tx, y: m.y, label: netVal });
        if (stubPx > 0) wiresToDraw.push({ fromX: m.x, fromY: m.y, toX: tx, toY: m.y });
      }
    }
    const groups: {
      type: 'GROUND' | 'POWER' | 'DEFAULT';
      orientation: Orientation;
      items: PlaceTerminalItem[];
    }[] = [
      ...[...gndByOri.entries()].map(([orientation, items]) => ({
        type: 'GROUND' as const,
        orientation,
        items,
      })),
      ...[...pwrByOri.entries()].map(([orientation, items]) => ({
        type: 'POWER' as const,
        orientation,
        items,
      })),
      { type: 'DEFAULT', orientation: 'default', items: leftDef },
      { type: 'DEFAULT', orientation: 'mirror_x', items: rightDef },
      { type: 'DEFAULT', orientation: 'rotate_ccw', items: topDef },
      { type: 'DEFAULT', orientation: 'rotate_cw', items: bottomDef },
    ];
    for (const g of groups) {
      if (!g.items.length) continue;
      const tRes = await placeTerminals(curSnap, {
        terminalType: g.type,
        orientation: g.orientation,
        items: g.items,
        gridPitchPx: effPitch,
        settleMs: opts.settleMs,
        guardCanvasEdge: true,
      });
      terminalsPlaced += tRes.placed ?? 0;
      labeled += tRes.labeled ?? 0;
      if (!tRes.verified) {
        return {
          snapshotId: curSnap,
          part: pinout.part,
          placedBox,
          quirks: pinout.quirks ?? [],
          terminalsPlaced,
          labeled,
          wiresDrawn,
          unknownPins,
          failure: tRes.failure ?? `Terminal placement failed for ${g.type}`,
          verified: false,
        };
      }
    }
    if (wiresToDraw.length > 0) {
      await ensureSelectionMode(s.pid);
      const wireActions: BatchAction[] = [];
      for (const w of wiresToDraw) {
        wireActions.push({ kind: 'click', x: w.fromX, y: w.fromY, button: 'left', double: false });
        wireActions.push({ kind: 'click', x: w.toX, y: w.toY, button: 'left', double: false });
        wireActions.push({ kind: 'escape' });
      }
      for (let i = 0; i < wireActions.length; i += 36) {
        const chunk = wireActions.slice(i, i + 36);
        const wRes = await batch(curSnap, chunk, opts.settleMs ?? 40, false, {
          returnImage: false,
        });
        wiresDrawn += Math.floor((wRes.completed ?? 0) / 3);
        if (wRes.partial) {
          return {
            snapshotId: curSnap,
            part: pinout.part,
            placedBox,
            quirks: pinout.quirks ?? [],
            terminalsPlaced,
            labeled,
            wiresDrawn,
            unknownPins,
            failure: wRes.failure ?? 'Failed wiring IC pin to DEFAULT terminal',
            verified: false,
          };
        }
      }
    }
  }
  const out: any = {
    snapshotId: curSnap,
    part: pinout.part,
    gridPitchPx: afterScan.gridPitchPx ?? gridPitchPx,
    placedBox: {
      x: placedBox.x,
      y: placedBox.y,
      width: placedBox.width,
      height: placedBox.height,
      centerX: placedBox.centerX,
      centerY: placedBox.centerY,
    },
    quirks: pinout.quirks ?? [],
    terminalsPlaced,
    labeled,
    wiresDrawn,
    ...(unknownPins.length ? { unknownPins } : {}),
    ...(Object.keys(pinSources).length ? { pinSources } : {}),
    verified: unknownPins.length === 0,
  };
  if (opts.verify) {
    out.audit = await auditCircuit(s.pid, { compact: true });
  }
  return out;
}

export type TestbenchControlEntry = {
  name: string;
  kind: 'toggle' | 'state';
  activeLow?: boolean;
  defaultState?: 0 | 1;
  x: number;
  y: number;
  probeX?: number;
  probeY?: number;
};

export type TestbenchMap = {
  version: '2.2' | '3.0';
  projectFile?: string;
  controls: Record<string, TestbenchControlEntry>;
  probes: ProbePoint[];
  buses?: Record<string, string[]>; // MSB-first ordered names
};

export type SimTestStep = {
  name: string;
  actions?: (
    | { kind: 'click'; x: number; y: number; button?: 'left' | 'right'; double?: boolean }
    | { kind: 'wait'; ms: number }
    | { kind: 'key'; key: ProteusKey }
  )[];
  set?: Record<string, 0 | 1>;
  writeBus?: Record<string, string | number>;
  pulse?: string | string[];
  pulseMs?: number;
  toggleClicks?: 1 | 2;
  waitMs?: number;
  expect?: Record<string, 0 | 1 | 'HIGH' | 'LOW' | 'HIZ'>;
  expectBus?: Record<string, string | number>;
  maxContention?: number;
};

export type SimTestOptions = {
  pid?: number;
  snapshotId?: string;
  ensureRunning?: boolean;
  stopAfter?: boolean;
  probes?: ProbePoint[];
  testbenchMapPath?: string;
  testbenchMap?: TestbenchMap;
  steps: SimTestStep[];
  compact?: boolean;
  verbose?: boolean;
};

export function compactSimTestResult(res: {
  pid: number;
  snapshotId: string;
  passed: boolean;
  totalSteps: number;
  passedSteps: number;
  failedSteps: number;
  patAutoRecovered?: boolean;
  vectorCount?: number;
  steps: any[];
}) {
  let maxYellowContention = 0;
  const compactSteps = res.steps.map((st) => {
    const y = st.yellowContention ?? 0;
    if (y > maxYellowContention) maxYellowContention = y;
    if (st.passed) {
      const compactBuses = st.buses
        ? Object.fromEntries(
            Object.entries(st.buses as Record<string, any>).map(([k, v]) => [
              k,
              typeof v === 'object' && v !== null ? v.hex : v,
            ]),
          )
        : undefined;
      return {
        name: st.name,
        passed: true,
        y,
        ...(compactBuses ? { buses: compactBuses } : {}),
      };
    }
    return st;
  });
  return {
    pid: res.pid,
    snapshotId: res.snapshotId,
    passed: res.passed,
    totalSteps: res.totalSteps,
    passedSteps: res.passedSteps,
    failedSteps: res.failedSteps,
    maxYellowContention,
    ...(res.vectorCount !== undefined ? { vectorCount: res.vectorCount } : {}),
    ...(res.patAutoRecovered ? { patAutoRecovered: true } : {}),
    steps: compactSteps,
  };
}

export function normalizeExpectedLogic(v: 0 | 1 | 'HIGH' | 'LOW' | 'HIZ'): 0 | 1 | 'HIZ' {
  if (v === 'HIGH' || v === 1) return 1;
  if (v === 'LOW' || v === 0) return 0;
  return 'HIZ';
}

function findNearestIcSuspects(points: { x: number; y: number }[], icBoxes: IcBox[]) {
  if (!points.length || !icBoxes.length) return [];
  return points.slice(0, 10).map((pt) => {
    let best: { icIndex: number; side: string; distancePx: number } | null = null;
    for (let i = 0; i < icBoxes.length; i++) {
      const b = icBoxes[i];
      const clampedX = Math.max(b.x, Math.min(b.x + b.width, pt.x));
      const clampedY = Math.max(b.y, Math.min(b.y + b.height, pt.y));
      const dist = Math.round(Math.hypot(pt.x - clampedX, pt.y - clampedY));
      let side = 'inside';
      if (pt.x < b.x) side = 'left';
      else if (pt.x > b.x + b.width) side = 'right';
      else if (pt.y < b.y) side = 'top';
      else if (pt.y > b.y + b.height) side = 'bottom';
      if (!best || dist < best.distancePx) {
        best = { icIndex: i, side, distancePx: dist };
      }
    }
    return { point: pt, nearestIc: best };
  });
}

async function resolveTestbenchMap(
  opts: Pick<SimTestOptions, 'testbenchMap' | 'testbenchMapPath'>,
): Promise<TestbenchMap | undefined> {
  if (opts.testbenchMap) return opts.testbenchMap;
  if (!opts.testbenchMapPath) return undefined;
  const safePath = await allowed(opts.testbenchMapPath);
  const raw = await fs.readFile(safePath, 'utf8');
  const parsed = JSON.parse(raw) as TestbenchMap;
  if (!parsed || typeof parsed !== 'object' || !parsed.controls || !Array.isArray(parsed.probes)) {
    throw new Error(`Invalid testbenchMap JSON at ${safePath}`);
  }
  return parsed;
}

export async function simTest(opts: SimTestOptions) {
  const tbMap = await resolveTestbenchMap(opts);
  const probes: ProbePoint[] = opts.probes?.length ? opts.probes : (tbMap?.probes ?? []);
  if (!probes.length || probes.length > 64) {
    throw new Error('Expected 1..64 probes (pass probes or a testbenchMap containing probes)');
  }
  if (!opts.steps.length || opts.steps.length > 32) throw new Error('Expected 1..32 test steps');
  let targetPid = opts.pid;
  let activeSnapshotId = opts.snapshotId;
  if (activeSnapshotId) {
    targetPid = snapshotTarget(activeSnapshotId).pid;
  }
  const status = await simulation('status', targetPid, false);
  targetPid = status.pid;
  await closeToolWindows(targetPid).catch(() => {});
  let startedByTest = false;
  let checkedPatPoison = false;
  let patAutoRecovered = false;
  if (opts.ensureRunning !== false && status.state !== 'running') {
    const started = await simulation('start', targetPid, false);
    if (!started.verified || started.state !== 'running') {
      throw new Error(
        `Failed to start simulation before sim_test (state=${started.state}, verified=${started.verified})`,
      );
    }
    startedByTest = true;
    await delay(250);
  }
  const stepResults: any[] = [];
  let currentSnapshotId: string = activeSnapshotId ?? '';
  let cachedIcBoxes: IcBox[] | undefined;
  // Pre-validate all step references against testbenchMap before starting/clicking anything
  for (const step of opts.steps) {
    if (step.set) {
      if (!tbMap) throw new Error(`Step "${step.name}" uses set without a testbenchMap`);
      for (const name of Object.keys(step.set)) {
        const ctrl = tbMap.controls[name];
        if (!ctrl) throw new Error(`Unknown control "${name}" in step "${step.name}"`);
        if (ctrl.kind === 'toggle') {
          throw new Error(`Control "${name}" is a momentary LOGICTOGGLE; use pulse instead of set`);
        }
      }
    }
    if (step.writeBus) {
      if (!tbMap?.buses)
        throw new Error(`Step "${step.name}" uses writeBus without testbenchMap.buses`);
      for (const [busName, rawVal] of Object.entries(step.writeBus)) {
        const ordered = tbMap.buses[busName];
        if (!ordered?.length) throw new Error(`Unknown bus "${busName}" in step "${step.name}"`);
        parseBusValue(rawVal, ordered.length);
        for (const name of ordered) {
          const ctrl = tbMap.controls[name];
          if (!ctrl)
            throw new Error(`Unknown control "${name}" (bus "${busName}") in step "${step.name}"`);
          if (ctrl.kind === 'toggle') {
            throw new Error(
              `Bus "${busName}" control "${name}" is a momentary LOGICTOGGLE; cannot use writeBus`,
            );
          }
        }
      }
    }
    if (step.pulse) {
      if (!tbMap) throw new Error(`Step "${step.name}" uses pulse without a testbenchMap`);
      const pulses = Array.isArray(step.pulse) ? step.pulse : [step.pulse];
      for (const pName of pulses) {
        if (!tbMap.controls[pName])
          throw new Error(`Unknown pulse control "${pName}" in step "${step.name}"`);
      }
    }
    if (step.expectBus) {
      if (!tbMap?.buses)
        throw new Error(`Step "${step.name}" uses expectBus without testbenchMap.buses`);
      for (const [busName, expRaw] of Object.entries(step.expectBus)) {
        const ordered = tbMap.buses[busName];
        if (!ordered?.length) throw new Error(`Unknown bus "${busName}" in step "${step.name}"`);
        if (!isHiZBusSpec(expRaw)) parseBusValue(expRaw, ordered.length);
      }
    }
  }
  const applyIdempotentSet = async (desired: Record<string, 0 | 1>) => {
    const names = Object.keys(desired);
    if (!names.length) return;
    if (!tbMap) throw new Error('Step uses set/writeBus without a testbenchMap');
    const checkPts: ProbePoint[] = [];
    for (const name of names) {
      const ctrl = tbMap.controls[name];
      if (!ctrl) throw new Error(`Unknown control "${name}" in testbenchMap`);
      checkPts.push({ name, x: ctrl.probeX ?? ctrl.x, y: ctrl.probeY ?? ctrl.y });
    }
    const curScan = await scanCanvas({
      pid: targetPid,
      icBoxes: false,
      pinTips: false,
      logicDots: false,
      probePoints: checkPts,
      returnImage: false,
    });
    currentSnapshotId = curScan.snapshotId;
    const clicks: BatchAction[] = [];
    for (const name of names) {
      const ctrl = tbMap.controls[name];
      const targetVal = desired[name];
      const curVal = curScan.probeValues?.[name];
      if (curVal !== 0 && curVal !== 1) {
        throw new Error(
          `Cannot read binary state for control "${name}" (got ${String(curVal)}) at (${ctrl.probeX ?? ctrl.x},${ctrl.probeY ?? ctrl.y}); refusing blind toggle`,
        );
      }
      if (curVal !== targetVal) {
        clicks.push({ kind: 'click', x: ctrl.x, y: ctrl.y, button: 'left', double: false });
      }
    }
    if (clicks.length) {
      const bRes = await batch(currentSnapshotId, clicks, 80, false, { returnImage: false });
      if (bRes.partial) {
        throw new Error(bRes.failure || 'Failed while setting idempotent controls');
      }
      if (targetPid !== undefined && patTouchedPids.has(targetPid) && !checkedPatPoison) {
        checkedPatPoison = true;
        await delay(120);
        const verifyScan = await scanCanvas({
          pid: targetPid,
          icBoxes: false,
          pinTips: false,
          logicDots: false,
          probePoints: checkPts,
          returnImage: false,
        });
        currentSnapshotId = verifyScan.snapshotId;
        let changedCount = 0;
        for (const name of names) {
          const prevVal = curScan.probeValues?.[name];
          const nextVal = verifyScan.probeValues?.[name];
          if (prevVal !== nextVal) changedCount++;
        }
        if (changedCount === 0) {
          const projPath = projects.get(targetPid);
          if (projPath && canAutoRecoverPat(projPath)) {
            const oldPid = targetPid;
            const reopened = await restartSandboxProject(projPath, oldPid, true);
            const newPid = reopened.pid;
            targetPid = newPid;
            const restarted = await simulation('start', newPid, false);
            if (!restarted.verified || restarted.state !== 'running') {
              throw new Error(
                `PAT auto-recovery reopened ${projPath} (pid=${newPid}) but failed to restart simulation`,
              );
            }
            await delay(250);
            patAutoRecovered = true;
            await applyIdempotentSet(desired);
            return;
          }
          throw new Error(
            'Proteus live LOGICSTATE clicks are unresponsive after proteus_pat_label (click-poison). Save and reopen the project with autoRecovery="no" before running sim_test.',
          );
        }
      }
    }
  };
  try {
    if (!currentSnapshotId) {
      const initScan = await scanCanvas({
        pid: targetPid,
        icBoxes: false,
        pinTips: false,
        logicDots: false,
        returnImage: false,
      });
      currentSnapshotId = initScan.snapshotId;
    }
    for (const step of opts.steps) {
      try {
        const desiredSet: Record<string, 0 | 1> = { ...(step.set ?? {}) };
        if (step.writeBus) {
          if (!tbMap?.buses) throw new Error('Step uses writeBus without testbenchMap.buses');
          for (const [busName, rawVal] of Object.entries(step.writeBus)) {
            const ordered = tbMap.buses[busName];
            if (!ordered?.length) throw new Error(`Unknown bus "${busName}" in testbenchMap.buses`);
            const bits = parseBusValue(rawVal, ordered.length);
            for (let i = 0; i < ordered.length; i++) desiredSet[ordered[i]] = bits[i];
          }
        }
        if (Object.keys(desiredSet).length) {
          await applyIdempotentSet(desiredSet);
        }
        if (step.pulse) {
          if (!tbMap) throw new Error('Step uses pulse without a testbenchMap');
          const pulses = Array.isArray(step.pulse) ? step.pulse : [step.pulse];
          const pMs = step.pulseMs ?? 120;
          for (const pName of pulses) {
            const ctrl = tbMap.controls[pName];
            if (!ctrl) throw new Error(`Unknown pulse control "${pName}" in testbenchMap`);
            if (ctrl.kind === 'toggle') {
              const clicks = step.toggleClicks ?? 2;
              for (let c = 0; c < clicks; c++) {
                const bRes = await batch(
                  currentSnapshotId,
                  [{ kind: 'click', x: ctrl.x, y: ctrl.y, button: 'left', double: false }],
                  80,
                  false,
                  { returnImage: false },
                );
                if (bRes.partial) {
                  throw new Error(bRes.failure || `Toggle pulse "${pName}" failed`);
                }
                await delay(pMs);
              }
            } else {
              const activeVal: 0 | 1 = ctrl.activeLow ? 0 : 1;
              const idleVal: 0 | 1 = ctrl.activeLow ? 1 : 0;
              await applyIdempotentSet({ [pName]: activeVal });
              await delay(pMs);
              await applyIdempotentSet({ [pName]: idleVal });
            }
          }
        }
        if (step.actions?.length) {
          const mapped: BatchAction[] = step.actions.map((a) =>
            a.kind === 'key' ? { kind: 'key', keys: PROTEUS_KEY_MAP[a.key] } : a,
          );
          const bRes = await batch(currentSnapshotId, mapped, 80, false, { returnImage: false });
          if (bRes.partial) {
            stepResults.push({
              name: step.name,
              passed: false,
              error: bRes.failure || 'Step actions partially failed',
            });
            break;
          }
        }
      } catch (stepErr) {
        stepResults.push({
          name: step.name,
          passed: false,
          error: stepErr instanceof Error ? stepErr.message : String(stepErr),
        });
        break;
      }
      const waitMs = step.waitMs ?? 150;
      if (waitMs > 0) await delay(waitMs);
      const scan = await scanCanvas({
        pid: targetPid,
        icBoxes: false,
        pinTips: false,
        logicDots: true,
        probePoints: probes,
        returnImage: false,
      });
      currentSnapshotId = scan.snapshotId;
      const yellow = scan.logicDots?.yellowContention ?? 0;
      const maxContention = step.maxContention ?? 0;
      const mismatches: any[] = [];
      if (step.expect) {
        for (const [probeName, expRaw] of Object.entries(step.expect)) {
          const expected = normalizeExpectedLogic(expRaw);
          const actual = scan.probeValues?.[probeName] ?? 'UNKNOWN';
          if (actual !== expected) {
            mismatches.push({ probe: probeName, expected, actual });
          }
        }
      }
      const busReadings: Record<string, any> = {};
      if (step.expectBus) {
        if (!tbMap?.buses) throw new Error('Step uses expectBus without testbenchMap.buses');
        const hizProbePoints: ProbePoint[] = [];
        const probeByName = new Map(probes.map((p) => [p.name, p]));
        for (const [busName, expRaw] of Object.entries(step.expectBus)) {
          if (!isHiZBusSpec(expRaw)) continue;
          const ordered = tbMap.buses[busName] ?? [];
          for (const bitName of ordered) {
            const p = probeByName.get(bitName);
            if (!p) continue;
            hizProbePoints.push({
              name: `${bitName}__DOT`,
              x: p.dotX ?? Math.max(0, p.x - 21),
              y: p.dotY ?? p.y,
            });
          }
        }
        let hizDotValues: Record<string, 'HIGH' | 'LOW' | 'HIZ' | 'CONTENTION' | 'UNKNOWN'> = {};
        if (hizProbePoints.length) {
          const dotScan = await scanCanvas({
            pid: targetPid,
            icBoxes: false,
            pinTips: false,
            logicDots: true,
            probePoints: hizProbePoints,
            returnImage: false,
          });
          currentSnapshotId = dotScan.snapshotId;
          hizDotValues = (dotScan.probeValues ?? {}) as typeof hizDotValues;
        }
        for (const [busName, expRaw] of Object.entries(step.expectBus)) {
          const ordered = tbMap.buses[busName];
          if (!ordered?.length) throw new Error(`Unknown bus "${busName}" in testbenchMap.buses`);
          if (isHiZBusSpec(expRaw)) {
            const dotMap: Record<string, 0 | 1 | 'HIZ' | 'CONTENTION' | 'UNKNOWN'> = {};
            const nonHiZ: { probe: string; actual: string }[] = [];
            for (const bitName of ordered) {
              const rawSt = hizDotValues[`${bitName}__DOT`] ?? 'UNKNOWN';
              const mapped: 0 | 1 | 'HIZ' | 'CONTENTION' | 'UNKNOWN' =
                rawSt === 'HIGH' ? 1 : rawSt === 'LOW' ? 0 : rawSt;
              dotMap[bitName] = mapped;
              if (mapped !== 'HIZ') nonHiZ.push({ probe: bitName, actual: String(rawSt) });
            }
            const actualFmt = formatBusValue(dotMap, ordered);
            busReadings[busName] = { ...actualFmt, hex: nonHiZ.length ? actualFmt.hex : 'HIZ' };
            if (nonHiZ.length) {
              mismatches.push({
                bus: busName,
                expected: 'HIZ',
                actualBin: actualFmt.bin,
                nonHiZ,
              });
            }
            continue;
          }
          const expBits = parseBusValue(expRaw, ordered.length);
          const expHex =
            '0x' +
            expBits
              .reduce<number>((acc, b) => acc * 2 + b, 0)
              .toString(16)
              .toUpperCase()
              .padStart(Math.ceil(ordered.length / 4), '0');
          const actualFmt = formatBusValue(scan.probeValues ?? {}, ordered);
          busReadings[busName] = actualFmt;
          if (!actualFmt.valid || actualFmt.hex !== expHex) {
            mismatches.push({
              bus: busName,
              expectedHex: expHex,
              expectedBin: expBits.join(''),
              actualHex: actualFmt.hex,
              actualBin: actualFmt.bin,
            });
          }
        }
      }
      let contentionSuspects: any[] | undefined;
      if (yellow > maxContention && scan.logicDots?.contentionPoints?.length) {
        if (!cachedIcBoxes) {
          const icScan = await scanCanvas({
            pid: targetPid,
            icBoxes: true,
            pinTips: false,
            logicDots: false,
            returnImage: false,
          }).catch(() => null);
          cachedIcBoxes = icScan?.icBoxes ?? [];
        }
        contentionSuspects = findNearestIcSuspects(
          scan.logicDots.contentionPoints,
          cachedIcBoxes ?? [],
        );
      }
      const passed = yellow <= maxContention && mismatches.length === 0;
      stepResults.push({
        name: step.name,
        passed,
        yellowContention: yellow,
        redHigh: scan.logicDots?.redHigh ?? 0,
        blueLow: scan.logicDots?.blueLow ?? 0,
        grayHiZ: scan.logicDots?.grayHiZ ?? 0,
        ...(yellow > 0 ? { contentionPoints: scan.logicDots?.contentionPoints ?? [] } : {}),
        ...(contentionSuspects?.length ? { contentionSuspects } : {}),
        probes: scan.probeValues ?? {},
        ...(Object.keys(busReadings).length ? { buses: busReadings } : {}),
        ...(mismatches.length ? { mismatches } : {}),
      });
    }
  } finally {
    if (opts.stopAfter && (startedByTest || status.state === 'running')) {
      await simulation('stop', targetPid, false).catch(() => {});
    }
  }
  const passedSteps = stepResults.filter((s) => s.passed).length;
  const fullResult = {
    pid: targetPid,
    snapshotId: currentSnapshotId,
    passed: passedSteps === opts.steps.length && stepResults.length === opts.steps.length,
    totalSteps: opts.steps.length,
    passedSteps,
    failedSteps: opts.steps.length - passedSteps,
    ...(patAutoRecovered ? { patAutoRecovered: true } : {}),
    steps: stepResults,
  };
  return opts.compact && !opts.verbose ? compactSimTestResult(fullResult) : fullResult;
}

export async function proteusStatus(pid?: number) {
  const windows = await listWindows();
  const sim = await simulation('status', pid, false);
  const targetPid = sim.pid;
  const sb = await statusBar(targetPid).catch(() => null);
  const scan = await scanCanvas({
    pid: targetPid,
    icBoxes: true,
    pinTips: true,
    logicDots: true,
    logicControls: false,
    returnImage: false,
    slim: true,
  });
  return {
    windows,
    pid: targetPid,
    title: scan.title,
    simState: sim.state,
    statusBar: sb,
    snapshotId: scan.snapshotId,
    bounds: scan.bounds,
    icCount: Array.isArray(scan.icBoxes) ? scan.icBoxes.length : 0,
    ...(scan.gridPitchPx !== undefined ? { gridPitchPx: scan.gridPitchPx } : {}),
    ...(scan.logicDots ? { logicDots: scan.logicDots } : {}),
  };
}

export async function proteusView(opts: {
  pid?: number;
  action: 'fit' | 'zoom_in' | 'zoom_out' | 'center_at';
  x?: number;
  y?: number;
  steps?: number;
  rescanAfter?: boolean;
  verifyFit?: boolean;
}) {
  if (!['fit', 'zoom_in', 'zoom_out', 'center_at'].includes(opts.action)) {
    throw new Error(`Invalid view action "${String(opts.action)}"`);
  }
  const initial = await inspect(opts.pid, 'dialogs');
  noDialog(initial);
  const targetPid = initial.pid;
  pipelineSelectionMode.delete(targetPid);
  let sheetBorder:
    | { left: number; right: number; top: number; bottom: number; isFit: boolean }
    | undefined;
  let fitVerified: boolean | undefined;
  let fitRetried = false;
  if (opts.action === 'fit') {
    await keys(resolveProteusKey('zoom_fit'), targetPid);
    if (opts.verifyFit !== false) {
      await delay(140);
      const cf1 = await checkFit(targetPid).catch(() => undefined);
      if (cf1) {
        sheetBorder = cf1.sheetBorder;
        if (!cf1.isFit) {
          fitRetried = true;
          try {
            // Proteus 8.17 actual menu command: View/Zoom To View Entire Sheet (331)
            await proteusMenu(targetPid, 'invoke', undefined, 331);
          } catch {
            try {
              await proteusMenu(targetPid, 'invoke', 'Zoom To View Entire Sheet');
            } catch {
              await keys('{ESC}', targetPid).catch(() => {});
              await keys(resolveProteusKey('zoom_fit'), targetPid);
            }
          }
          await delay(180);
          let cf2 = await checkFit(targetPid).catch(() => undefined);
          // Overview Box ClipCursor release fallback if still not fitted
          if (cf2 && !cf2.isFit && 100 < initial.bounds.width && 180 < initial.bounds.height) {
            await desktop('click', {
              pid: targetPid,
              x: 100,
              y: 180,
              button: 'left',
              double: false,
              expectedX: initial.bounds.x,
              expectedY: initial.bounds.y,
              expectedWidth: initial.bounds.width,
              expectedHeight: initial.bounds.height,
            }).catch(() => {});
            await keys('{ESC}', targetPid).catch(() => {});
            await proteusMenu(targetPid, 'invoke', undefined, 331).catch(() => {});
            await delay(180);
            cf2 = await checkFit(targetPid).catch(() => undefined);
          }
          if (cf2) sheetBorder = cf2.sheetBorder;
        }
        fitVerified = Boolean(sheetBorder?.isFit);
      }
    }
  } else if (opts.action === 'zoom_in' || opts.action === 'zoom_out') {
    const count = Math.max(1, Math.min(8, opts.steps ?? 1));
    const keySeq =
      opts.action === 'zoom_in' ? resolveProteusKey('zoom_in') : resolveProteusKey('zoom_out');
    for (let i = 0; i < count; i++) {
      await keys(keySeq, targetPid);
      await delay(60);
    }
  } else if (opts.action === 'center_at') {
    if (opts.x === undefined || opts.y === undefined) {
      throw new Error('center_at requires x and y');
    }
    assertSafeCanvasPoint(opts.x, opts.y, initial.bounds);
    const scanTmp = await scanCanvas({
      pid: targetPid,
      icBoxes: false,
      pinTips: false,
      logicDots: false,
      returnImage: false,
    });
    const bRes = await batch(
      scanTmp.snapshotId,
      [
        { kind: 'click', x: opts.x, y: opts.y, button: 'left', double: false },
        { kind: 'key', keys: resolveProteusKey('center_cursor') },
        { kind: 'escape' },
      ],
      60,
      false,
      { returnImage: false },
    );
    if (bRes.partial) {
      return { pid: targetPid, action: opts.action, verified: false, failure: bRes.failure };
    }
  }
  await delay(120);
  const out: any = {
    pid: targetPid,
    action: opts.action,
    verified: fitVerified !== false,
    ...(sheetBorder ? { sheetBorder, fitRetried } : {}),
  };
  if (opts.rescanAfter !== false) {
    const scan = await scanCanvas({
      pid: targetPid,
      icBoxes: true,
      pinTips: true,
      logicDots: false,
      returnImage: false,
    });
    out.snapshotId = scan.snapshotId;
    out.icBoxes = (scan.icBoxes ?? []).map(({ pins: _pins, ...rest }: IcBox) => rest);
    if (scan.gridPitchPx !== undefined) out.gridPitchPx = scan.gridPitchPx;
  }
  return out;
}

export function selectPostZoomIcBox(
  icBoxes: IcBox[] | undefined,
  bounds: { width: number; height: number },
  side: 'left' | 'right' | 'top' | 'bottom',
  expectedPinCount: number,
  preZoomAspect?: number,
): IcBox | undefined {
  if (!icBoxes?.length) return undefined;
  const cx = bounds.width / 2;
  const cy = bounds.height / 2;
  const candidates = icBoxes.filter((b) => (b.pins?.[side]?.length ?? 0) >= expectedPinCount);
  const pool = candidates.length ? candidates : icBoxes;
  return [...pool].sort((a, b) => {
    const da = Math.hypot(a.centerX - cx, a.centerY - cy);
    const db = Math.hypot(b.centerX - cx, b.centerY - cy);
    if (Math.abs(da - db) > 25) return da - db;
    if (preZoomAspect) {
      const aa = Math.abs(a.width / Math.max(1, a.height) - preZoomAspect);
      const ab = Math.abs(b.width / Math.max(1, b.height) - preZoomAspect);
      return aa - ab;
    }
    return da - db;
  })[0];
}

export async function ensurePrecisionZoom(
  pid: number,
  targetX?: number,
  targetY?: number,
  minGridPitchPx = 10,
  initialScan?: any,
) {
  let scan =
    initialScan ??
    (await scanCanvas({
      pid,
      icBoxes: true,
      pinTips: true,
      logicDots: false,
      returnImage: false,
    }));
  let pitch = scan.gridPitchPx ?? 0;
  let zoomed = false;
  if (pitch > 0 && pitch < minGridPitchPx) {
    if (targetX !== undefined && targetY !== undefined) {
      await proteusView({
        pid,
        action: 'center_at',
        x: targetX,
        y: targetY,
        rescanAfter: false,
      }).catch(() => {});
    }
    for (let step = 0; step < 3 && pitch < minGridPitchPx; step++) {
      await proteusView({ pid, action: 'zoom_in', steps: 1, rescanAfter: false });
      scan = await scanCanvas({
        pid,
        icBoxes: true,
        pinTips: true,
        logicDots: false,
        returnImage: false,
      });
      pitch = scan.gridPitchPx ?? pitch;
      zoomed = true;
    }
  }
  return { snapshotId: scan.snapshotId, gridPitchPx: pitch || 12, zoomed, scan };
}

export async function wireBusPins(
  snapshotId: string,
  opts: {
    icBoxIndex?: number;
    pins?: { x: number; y: number }[];
    side?: 'left' | 'right' | 'top' | 'bottom';
    startPin?: number;
    count?: number;
    labels: string[];
    stubGrids?: number;
    gridPitchPx?: number;
    autoZoom?: boolean;
    minGridPitchPx?: number;
    terminalType?: 'DEFAULT' | 'GROUND' | 'POWER' | 'INPUT' | 'OUTPUT' | 'BIDIR' | 'BUS';
    orientation?: Orientation;
    settleMs?: number;
    verify?: boolean;
  },
) {
  const expanded = expandLabels(opts.labels);
  if (!expanded.length || expanded.length > 50) {
    throw new Error('wireBusPins requires 1..50 expanded labels');
  }
  const s = snapshotTarget(snapshotId);
  let activeSnap = snapshotId;
  let pins: { x: number; y: number }[] = opts.pins ?? [];
  let pitch = opts.gridPitchPx;
  const side = opts.side ?? 'left';
  if (!pins.length) {
    if (opts.icBoxIndex === undefined) {
      throw new Error('Provide either pins or icBoxIndex');
    }
    let scan = await scanCanvas({
      pid: s.pid,
      icBoxes: true,
      pinTips: true,
      logicDots: false,
      returnImage: false,
    });
    activeSnap = scan.snapshotId;
    const initBox = scan.icBoxes?.[opts.icBoxIndex] as IcBox | undefined;
    if (!initBox?.pins)
      throw new Error(`IC box index ${opts.icBoxIndex} not found or has no pinTips`);
    const preZoomAspect = initBox.width / Math.max(1, initBox.height);
    const neededPins = (opts.startPin ?? 0) + (opts.count ?? expanded.length);
    let box: IcBox | undefined = initBox;
    // Auto-zoom guard: if gridPitchPx < 10px, center on IC and zoom in before wiring
    if (opts.autoZoom !== false && (scan.gridPitchPx ?? 12) < (opts.minGridPitchPx ?? 10)) {
      const z = await ensurePrecisionZoom(
        s.pid,
        initBox.centerX,
        initBox.centerY,
        opts.minGridPitchPx ?? 10,
        scan,
      );
      activeSnap = z.snapshotId;
      scan = z.scan;
      box = z.zoomed
        ? selectPostZoomIcBox(scan.icBoxes, scan.bounds, side, neededPins, preZoomAspect)
        : (scan.icBoxes?.[opts.icBoxIndex] as IcBox | undefined);
    }
    if (!box?.pins)
      throw new Error(`Target IC box not found after zoom (index=${opts.icBoxIndex})`);
    const sidePins = box.pins[side] ?? [];
    const start = opts.startPin ?? 0;
    const count = opts.count ?? expanded.length;
    pins = sidePins.slice(start, start + count);
    if (!pitch) pitch = scan.gridPitchPx ?? 12;
  }
  if (!pitch) pitch = 12;
  if (pins.length !== expanded.length) {
    throw new Error(
      `Pin count (${pins.length}) does not match expanded label count (${expanded.length})`,
    );
  }
  const stubGrids = opts.stubGrids ?? 2;
  const stubPx = Math.round(stubGrids * pitch);
  const dx = side === 'left' ? -stubPx : side === 'right' ? stubPx : 0;
  const dy = side === 'top' ? -stubPx : side === 'bottom' ? stubPx : 0;
  const tips = pins.map((p) => ({ x: p.x + dx, y: p.y + dy }));
  for (const p of pins) assertSafeCanvasPoint(p.x, p.y, s.bounds);
  for (const t of tips) assertSafeCanvasPoint(t.x, t.y, s.bounds);
  const orientation: Orientation =
    opts.orientation ??
    (side === 'right'
      ? 'mirror_x'
      : side === 'bottom'
        ? 'rotate_cw'
        : side === 'top'
          ? 'rotate_ccw'
          : 'default');
  // Golden Rule: place DEFAULT terminals FIRST so wires terminate on existing pins (no ClipCursor trap!)
  const termRes = await placeTerminals(activeSnap, {
    terminalType: opts.terminalType ?? 'DEFAULT',
    orientation,
    gridPitchPx: pitch,
    items: tips.map((t, i) => ({ x: t.x, y: t.y, label: expanded[i] })),
    settleMs: opts.settleMs ?? 35,
  });
  if (!termRes.verified) {
    return {
      snapshotId: termRes.snapshotId,
      side,
      stubGrids,
      gridPitchPx: pitch,
      wired: 0,
      placed: termRes.placed,
      labeled: termRes.labeled,
      failedAt: termRes.failedAt,
      failure: termRes.failure,
      verified: false,
    };
  }
  if (stubGrids > 0) {
    await ensureSelectionMode(s.pid);
    const chunkSize = 11; // 11 * 3 (start, end, escape) = 33 <= 40
    for (let start = 0; start < pins.length; start += chunkSize) {
      const actions: BatchAction[] = [];
      for (let i = start; i < Math.min(pins.length, start + chunkSize); i++) {
        actions.push({ kind: 'click', x: pins[i].x, y: pins[i].y, button: 'left', double: false });
        actions.push({ kind: 'click', x: tips[i].x, y: tips[i].y, button: 'left', double: false });
        actions.push({ kind: 'escape' });
      }
      const bRes = await batch(activeSnap, actions, opts.settleMs ?? 35, false, {
        returnImage: false,
      });
      if (bRes.partial) {
        return {
          snapshotId: activeSnap,
          wired: start + Math.floor((bRes.completed ?? 0) / 3),
          placed: termRes.placed,
          labeled: termRes.labeled,
          verified: false,
          failure: bRes.failure,
        };
      }
    }
  }
  return {
    snapshotId: termRes.snapshotId,
    side,
    stubGrids,
    gridPitchPx: pitch,
    wired: pins.length,
    placed: termRes.placed,
    labeled: termRes.labeled,
    failedAt: termRes.failedAt,
    verified: true,
    ...(opts.verify ? { audit: await auditCircuit(s.pid) } : {}),
  };
}

export async function connectBus(
  snapshotId: string,
  opts:
    | {
        mode: 'bus';
        from: { x: number; y: number }[];
        to: { x: number; y: number }[];
        bend?: 'horizontal' | 'vertical';
        waypoints?: { x: number; y: number }[][];
        labels?: string[];
        order?: 'as_is' | 'inside_out';
        rejectOverlap?: boolean;
        gridPitchPx?: number;
        verifyPixels?: boolean;
        settleMs?: number;
        verify?: boolean;
      }
    | {
        mode: 'rail';
        pins: { x: number; y: number }[];
        railX?: number;
        railY?: number;
        terminalType?: 'GROUND' | 'POWER' | 'DEFAULT';
        terminalAt?: { x: number; y: number };
        verifyPixels?: boolean;
        settleMs?: number;
        verify?: boolean;
      },
) {
  const s = snapshotTarget(snapshotId);
  if (opts.mode === 'bus') {
    if (
      !Array.isArray(opts.from) ||
      !Array.isArray(opts.to) ||
      !opts.from.length ||
      opts.from.length !== opts.to.length ||
      opts.from.length > 16
    ) {
      throw new Error('connectBus(bus) requires matching from/to arrays (1..16 pairs)');
    }
    const labels = opts.labels?.length ? expandLabels(opts.labels) : [];
    if (labels.length && labels.length !== opts.from.length) {
      throw new Error(
        `Label count (${labels.length}) must match wire pair count (${opts.from.length})`,
      );
    }
    const warnings: string[] = [];
    if (opts.gridPitchPx !== undefined && opts.gridPitchPx < 9 && opts.from.length >= 2) {
      warnings.push(
        `Precision Zoom Guard: gridPitchPx=${opts.gridPitchPx} < 9.0 — interior 1-grid pins can silently drop wire-starts in Proteus 8.17; zoom in (>=9 px/grid) for dense buses.`,
      );
    }
    const bend = opts.bend ?? 'horizontal';
    const baseWps = opts.waypoints;
    const plannedRoutes =
      opts.order === 'inside_out' && !baseWps?.length
        ? planInsideOutBusRoutes({
            from: opts.from,
            to: opts.to,
            pitchPx: opts.gridPitchPx ?? 12,
            order: 'auto',
          })
        : opts.from.map((a, idx) => {
            const b = opts.to[idx];
            const wps = baseWps?.[idx]?.length
              ? baseWps[idx]
              : a.x !== b.x && a.y !== b.y
                ? [bend === 'horizontal' ? { x: b.x, y: a.y } : { x: a.x, y: b.y }]
                : [];
            return { index: idx, from: a, to: b, waypoints: wps };
          });
    const polylines = plannedRoutes.map((r) => [r.from, ...r.waypoints, r.to]);
    const overlaps = detectCollinearWireOverlaps(polylines);
    if (overlaps.length > 0) {
      const msg = `Detected ${overlaps.length} collinear wire overlap(s) (e.g. wire ${overlaps[0].wireA} & ${overlaps[0].wireB} at ${overlaps[0].orientation}=${overlaps[0].coord})`;
      if (opts.rejectOverlap) throw new Error(msg);
      warnings.push(msg);
    }
    const labelPts: { x: number; y: number; label: string }[] = [];
    const wireGroups: BatchAction[][] = [];
    const allPts: { x: number; y: number }[] = [];
    for (const route of plannedRoutes) {
      const a = route.from;
      const b = route.to;
      assertSafeCanvasPoint(a.x, a.y, s.bounds);
      assertSafeCanvasPoint(b.x, b.y, s.bounds);
      allPts.push(a, b);
      const grp: BatchAction[] = [{ kind: 'click', x: a.x, y: a.y, button: 'left', double: false }];
      let segEnd = b;
      if (route.waypoints.length) {
        for (const wp of route.waypoints) {
          assertSafeCanvasPoint(wp.x, wp.y, s.bounds);
          allPts.push(wp);
          grp.push({ kind: 'click', x: wp.x, y: wp.y, button: 'left', double: false });
        }
        segEnd = route.waypoints[0];
      }
      grp.push({ kind: 'click', x: b.x, y: b.y, button: 'left', double: false });
      grp.push({ kind: 'escape' });
      wireGroups.push(grp);
      if (labels.length) {
        labelPts.push({
          x: Math.round((a.x + segEnd.x) / 2),
          y: Math.round((a.y + segEnd.y) / 2),
          label: labels[route.index],
        });
      }
    }
    // Pack whole wires into <=36-action chunks (never split a wire across batches)
    const chunks: BatchAction[][] = [];
    let curChunk: BatchAction[] = [];
    for (const grp of wireGroups) {
      if (curChunk.length + grp.length > 36) {
        chunks.push(curChunk);
        curChunk = [];
      }
      curChunk.push(...grp);
    }
    if (curChunk.length) chunks.push(curChunk);
    const wantPixelVerify = opts.verifyPixels !== false;
    const roi = wantPixelVerify ? computeBboxRoi(allPts, s.bounds, 16) : undefined;
    const roiToken = roi ? (await captureRoi(s.pid, roi).catch(() => undefined))?.token : undefined;
    await ensureSelectionMode(s.pid);
    const runBusChunks = async () => {
      let f = false;
      let errMsg: string | undefined;
      for (const chunk of chunks) {
        const bRes = await batch(snapshotId, chunk, opts.settleMs ?? 35, false, {
          returnImage: false,
        });
        if (bRes.partial) {
          f = true;
          errMsg = bRes.failure;
          break;
        }
      }
      return { f, errMsg };
    };
    let { f: failed, errMsg: failure } = await runBusChunks();
    let pixelVerified: boolean | undefined;
    let greenDelta: number | undefined;
    let retried = false;
    if (!failed && roi && roiToken) {
      const d1 = await diffRoi(s.pid, roiToken, roi, true).catch(() => undefined);
      if (d1) {
        greenDelta = d1.greenDelta;
        if (!isWirePixelVerified(d1)) {
          retried = true;
          await delay(100);
          await restoreSelectionMode(s.pid);
          const second = await runBusChunks();
          failed = second.f;
          failure = second.errMsg;
          const d2 = await diffRoi(s.pid, roiToken, roi, false).catch(() => undefined);
          greenDelta = d2?.greenDelta ?? greenDelta;
          pixelVerified = isWirePixelVerified(d2);
        } else {
          pixelVerified = true;
        }
      }
    }
    let labelRes: any;
    if (!failed && labelPts.length) {
      labelRes = await labelWires(snapshotId, labelPts, opts.settleMs ?? 40);
      if (labelRes.failedAt !== -1) {
        failed = true;
        failure = labelRes.results?.[labelRes.failedAt]?.error ?? 'Bus wire labeling failed';
      }
    }
    return {
      snapshotId,
      mode: 'bus',
      wires: opts.from.length,
      labeled: labelRes?.labeled ?? 0,
      ...(overlaps.length ? { overlaps } : {}),
      ...(warnings.length ? { warnings } : {}),
      ...(pixelVerified !== undefined ? { pixelVerified, greenDelta, retried } : {}),
      verified: !failed && pixelVerified !== false,
      ...(failure ? { failure } : {}),
      ...(opts.verify && !failed ? { audit: await auditCircuit(s.pid) } : {}),
    };
  }
  if (opts.mode !== 'rail') {
    throw new Error(
      `Invalid connectBus mode "${String((opts as any).mode)}" (expected "bus" or "rail")`,
    );
  }
  if (!Array.isArray(opts.pins) || !opts.pins.length || opts.pins.length > 24) {
    throw new Error('connectBus(rail) requires 1..24 pins');
  }
  if (opts.railX === undefined && opts.railY === undefined) {
    throw new Error('connectBus(rail) requires railX or railY');
  }
  const railGroups: BatchAction[][] = [];
  const railPts: { x: number; y: number }[] = [];
  for (const p of opts.pins) {
    const rp = opts.railX !== undefined ? { x: opts.railX, y: p.y } : { x: p.x, y: opts.railY! };
    assertSafeCanvasPoint(p.x, p.y, s.bounds);
    assertSafeCanvasPoint(rp.x, rp.y, s.bounds);
    railGroups.push([
      { kind: 'click', x: p.x, y: p.y, button: 'left', double: false },
      { kind: 'click', x: rp.x, y: rp.y, button: 'left', double: false },
      { kind: 'escape' },
    ]);
    railPts.push(rp);
  }
  if (railPts.length >= 2) {
    const sorted = [...railPts].sort((a, b) => (opts.railX !== undefined ? a.y - b.y : a.x - b.x));
    const start = sorted[0];
    const end = sorted[sorted.length - 1];
    railGroups.push([
      { kind: 'click', x: start.x, y: start.y, button: 'left', double: false },
      { kind: 'click', x: end.x, y: end.y, button: 'left', double: false },
      { kind: 'escape' },
    ]);
  }
  if (opts.terminalAt) assertSafeCanvasPoint(opts.terminalAt.x, opts.terminalAt.y, s.bounds);
  const railChunks: BatchAction[][] = [];
  let curRailChunk: BatchAction[] = [];
  for (const grp of railGroups) {
    if (curRailChunk.length + grp.length > 36) {
      railChunks.push(curRailChunk);
      curRailChunk = [];
    }
    curRailChunk.push(...grp);
  }
  if (curRailChunk.length) railChunks.push(curRailChunk);
  await ensureSelectionMode(s.pid);
  let failed = false;
  let failure: string | undefined;
  for (const chunk of railChunks) {
    const bRes = await batch(snapshotId, chunk, opts.settleMs ?? 35, false, {
      returnImage: false,
    });
    if (bRes.partial) {
      failed = true;
      failure = bRes.failure;
      break;
    }
  }
  if (!failed && opts.terminalType) {
    const termPt = opts.terminalAt ?? railPts[railPts.length - 1];
    const tRes = await placeTerminals(snapshotId, {
      terminalType: opts.terminalType,
      orientation: 'default',
      items: [{ x: termPt.x, y: termPt.y }],
      settleMs: opts.settleMs ?? 35,
    });
    if (!tRes.verified) {
      failed = true;
      failure = tRes.failure;
    }
  }
  return {
    snapshotId,
    mode: 'rail',
    pins: opts.pins.length,
    verified: !failed,
    ...(failure ? { failure } : {}),
    ...(opts.verify && !failed ? { audit: await auditCircuit(s.pid) } : {}),
  };
}

export async function blockMove(
  snapshotId: string,
  opts: {
    box: { x: number; y: number; toX: number; toY: number };
    anchorX?: number;
    anchorY?: number;
    deltaGridsX?: number;
    deltaGridsY?: number;
    deltaPxX?: number;
    deltaPxY?: number;
    spacingLabels?: string[];
    spacingMode?: LabelSpacingMode;
    currentGapGrids?: number;
    otherSideLabels?: string[];
    gridPitchPx?: number;
    steps?: number;
    rescanAfter?: boolean;
  },
) {
  const s = snapshotTarget(snapshotId);
  checkPoint(opts.box.x, opts.box.y, s.bounds);
  checkPoint(opts.box.toX, opts.box.toY, s.bounds);
  const beforeScan = await scanCanvas({
    pid: s.pid,
    icBoxes: true,
    pinTips: true,
    logicDots: false,
    returnImage: false,
  });
  const selMinX = Math.min(opts.box.x, opts.box.toX);
  const selMaxX = Math.max(opts.box.x, opts.box.toX);
  const selMinY = Math.min(opts.box.y, opts.box.toY);
  const selMaxY = Math.max(opts.box.y, opts.box.toY);
  const stationaryBoxes = ((beforeScan.icBoxes ?? []) as IcBox[]).filter(
    (b) => b.x + b.width < selMinX || b.x > selMaxX || b.y + b.height < selMinY || b.y > selMaxY,
  );
  const anchorBefore = captureCanvasAnchor(stationaryBoxes);
  const pitch = opts.gridPitchPx ?? beforeScan.gridPitchPx ?? 12;
  let dxPx = opts.deltaPxX ?? 0;
  let dyPx = opts.deltaPxY ?? 0;
  if (opts.deltaGridsX !== undefined) dxPx = Math.round(opts.deltaGridsX * pitch);
  if (opts.deltaGridsY !== undefined) dyPx = Math.round(opts.deltaGridsY * pitch);
  let computedSpacing: any;
  if (opts.spacingLabels?.length) {
    computedSpacing = computeLabelSpacingGrids(
      opts.spacingLabels,
      opts.spacingMode ?? 'wired_bus',
      { otherSideLabels: opts.otherSideLabels },
    );
    const needGrids = computedSpacing.grids - (opts.currentGapGrids ?? 0);
    if (needGrids > 0) dxPx = Math.round(needGrids * pitch);
  }
  const ax = opts.anchorX ?? Math.round((opts.box.x + opts.box.toX) / 2);
  const ay = opts.anchorY ?? Math.round((opts.box.y + opts.box.toY) / 2);
  const toX = ax + dxPx;
  const toY = ay + dyPx;
  assertSafeCanvasPoint(ax, ay, s.bounds);
  assertSafeCanvasPoint(toX, toY, s.bounds);
  await ensureSelectionMode(s.pid);
  const bRes = await batch(
    snapshotId,
    [
      {
        kind: 'drag',
        x: opts.box.x,
        y: opts.box.y,
        toX: opts.box.toX,
        toY: opts.box.toY,
        button: 'left',
        steps: opts.steps ?? 6,
      },
      { kind: 'wait', ms: 60 },
      { kind: 'drag', x: ax, y: ay, toX, toY, button: 'left', steps: opts.steps ?? 8 },
      { kind: 'escape' },
    ],
    70,
    false,
    { returnImage: false },
  );
  const out: any = {
    snapshotId,
    deltaPxX: dxPx,
    deltaPxY: dyPx,
    gridPitchPx: pitch,
    ...(computedSpacing ? { computedSpacing } : {}),
    verified: !bRes.partial,
    ...(bRes.failure ? { failure: bRes.failure } : {}),
  };
  if (opts.rescanAfter !== false && !bRes.partial) {
    const afterScan = await scanCanvas({
      pid: s.pid,
      icBoxes: true,
      pinTips: false,
      logicDots: false,
      returnImage: false,
    });
    out.snapshotId = afterScan.snapshotId;
    out.drift = checkCanvasDrift(anchorBefore, afterScan.icBoxes);
    out.icBoxes = afterScan.icBoxes;
  }
  return out;
}

export async function editPropertiesBatch(opts: {
  pid?: number;
  items: { reference: string; properties: Record<string, string> }[];
}) {
  if (!opts.items.length || opts.items.length > 20) {
    throw new Error('Expected 1..20 component property edits');
  }
  const st = await simulation('status', opts.pid, false);
  if (st.state === 'running') {
    throw new Error('Stop simulation before editPropertiesBatch');
  }
  const targetPid = st.pid;
  const results: any[] = [];
  let failedAt = -1;
  for (let i = 0; i < opts.items.length; i++) {
    const it = opts.items[i];
    try {
      const r = await setComponentProperties(it.reference, it.properties, targetPid);
      results.push({ ...r, reference: it.reference });
      if (!r.verified) {
        failedAt = i;
        break;
      }
    } catch (e) {
      results.push({ reference: it.reference, verified: false, error: String(e) });
      failedAt = i;
      break;
    }
  }
  return {
    pid: targetPid,
    total: opts.items.length,
    updated: results.filter((r) => r.verified).length,
    failedAt,
    verified: failedAt === -1,
    results,
  };
}

export async function truthTable(opts: {
  pid?: number;
  snapshotId?: string;
  testbenchMapPath?: string;
  testbenchMap?: TestbenchMap;
  probes?: ProbePoint[];
  vectors: SimTestStep[];
  ensureRunning?: boolean;
  stopAfter?: boolean;
  compact?: boolean;
  verbose?: boolean;
}) {
  if (!opts.vectors.length || opts.vectors.length > 32) {
    throw new Error('Expected 1..32 truth table vectors');
  }
  const res = await simTest({
    pid: opts.pid,
    snapshotId: opts.snapshotId,
    testbenchMapPath: opts.testbenchMapPath,
    testbenchMap: opts.testbenchMap,
    probes: opts.probes,
    steps: opts.vectors,
    ensureRunning: opts.ensureRunning,
    stopAfter: opts.stopAfter,
    compact: opts.compact,
    verbose: opts.verbose,
  });
  return {
    ...res,
    vectorCount: opts.vectors.length,
  };
}

export type GraphicsBoxSpec = {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  title?: string;
  titleX?: number;
  titleY?: number;
};

export async function drawGraphicsBox(
  snapshotId: string,
  boxes: GraphicsBoxSpec[],
  opts: {
    settleMs?: number;
    guardCanvasEdge?: boolean;
    style?: string;
    verifyPixels?: boolean;
  } = {},
) {
  if (!boxes.length || boxes.length > 12) throw new Error('Expected 1..12 graphics boxes');
  const s = snapshotTarget(snapshotId);
  const guardEdge = opts.guardCanvasEdge !== false;
  const style = opts.style === undefined ? '2D GRAPHIC' : opts.style;
  for (const b of boxes) {
    if (guardEdge) {
      assertSafeCanvasPoint(b.x1, b.y1, s.bounds);
      assertSafeCanvasPoint(b.x2, b.y2, s.bounds);
    } else {
      checkPoint(b.x1, b.y1, s.bounds);
      checkPoint(b.x2, b.y2, s.bounds);
    }
    if (b.title) {
      const tx = b.titleX ?? Math.min(b.x1, b.x2) + 8;
      const ty = b.titleY ?? Math.max(135, Math.min(b.y1, b.y2) - 10);
      checkPoint(tx, ty, s.bounds);
    }
  }
  noDialog(await inspect(s.pid, 'dialogs'));
  const settleMs = Math.max(60, opts.settleMs ?? 60);
  const wantPixelVerify = opts.verifyPixels !== false;
  pipelineSelectionMode.delete(s.pid);
  const modeBoxKey = getCustomKey('mode_box');
  if (modeBoxKey) {
    await keys(modeBoxKey, s.pid);
  } else {
    await desktop('click_control', {
      pid: s.pid,
      name: '2D Graphics Box Mode',
      automationId: 'Item 4129',
    });
  }
  await delay(150);
  let styleSelected = false;
  if (style) {
    try {
      await desktop('click_control', {
        pid: s.pid,
        name: style,
        type: 'ControlType.ListItem',
      });
      styleSelected = true;
      await delay(150);
    } catch {
      styleSelected = false;
    }
  }
  let drawn = 0;
  let titled = 0;
  let retriedBoxes = 0;
  let allPixelsOk = wantPixelVerify ? true : undefined;
  let failure: string | undefined;
  try {
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      const roi = wantPixelVerify
        ? computeBboxRoi(
            [
              { x: b.x1, y: b.y1 },
              { x: b.x2, y: b.y2 },
            ],
            s.bounds,
            12,
          )
        : undefined;
      const roiToken = roi
        ? (await captureRoi(s.pid, roi).catch(() => undefined))?.token
        : undefined;
      const drawOne = async (cornerWaitMs: number) =>
        batch(
          snapshotId,
          [
            { kind: 'click', x: b.x1, y: b.y1, button: 'left', double: false },
            { kind: 'wait', ms: cornerWaitMs },
            { kind: 'click', x: b.x2, y: b.y2, button: 'left', double: false },
            { kind: 'escape' },
          ],
          settleMs,
          false,
          { returnImage: false },
        );
      let res = await drawOne(120);
      if (res.partial) {
        failure = res.failure;
        break;
      }
      if (roi && roiToken) {
        const d1 = await diffRoi(s.pid, roiToken, roi, true).catch(() => undefined);
        if (d1 && d1.darkDelta <= 0) {
          retriedBoxes++;
          await desktop('click_control', {
            pid: s.pid,
            name: '2D Graphics Box Mode',
            automationId: 'Item 4129',
          });
          await delay(150);
          res = await drawOne(150);
          if (res.partial) {
            failure = res.failure;
            break;
          }
          const d2 = await diffRoi(s.pid, roiToken, roi, false).catch(() => undefined);
          if (!d2 || d2.darkDelta <= 0) {
            allPixelsOk = false;
            failure = `Box ${i} failed pixel verification even after retry`;
            break;
          }
        }
      }
      drawn++;
    }
    const withTitle = boxes.filter((b) => typeof b.title === 'string' && b.title.trim().length > 0);
    if (!failure && withTitle.length > 0) {
      const modeTextKey = getCustomKey('mode_text');
      if (modeTextKey) {
        await keys(modeTextKey, s.pid);
      } else {
        await desktop('click_control', {
          pid: s.pid,
          name: '2D Graphics Text Mode',
          automationId: 'Item 4133',
        });
      }
      await delay(120);
      const tRes = await labelPoints(
        snapshotId,
        withTitle.map((b) => ({
          x: b.titleX ?? Math.min(b.x1, b.x2) + 8,
          y: b.titleY ?? Math.max(135, Math.min(b.y1, b.y2) - 10),
          label: b.title!.trim(),
          double: false,
        })),
        { dialogPattern: 'Text|Graphics|String|文本', settleMs },
      );
      titled = tRes.labeled ?? 0;
      if (tRes.failedAt !== -1) {
        failure = tRes.results?.[tRes.failedAt]?.error ?? '2D Graphics text placement failed';
      }
    }
  } finally {
    await keys('{ESC}', s.pid).catch(() => {});
    await restoreSelectionMode(s.pid);
  }
  return {
    snapshotId,
    style: style || null,
    styleSelected,
    drawn,
    titled,
    total: boxes.length,
    ...(allPixelsOk !== undefined ? { pixelVerified: allPixelsOk, retriedBoxes } : {}),
    verified: !failure && drawn === boxes.length && allPixelsOk !== false,
    ...(failure ? { failure } : {}),
  };
}

export async function buildTestbench(
  snapshotId: string,
  opts: {
    originX: number;
    originY: number;
    gridPitchPx?: number;
    rowSpacingGrids?: number;
    maxInputRowsPerCol?: number;
    pulseInputs?: { name: string; activeLow?: boolean; initialState?: 'Low' | 'High' }[];
    stateInputs?: { name: string; defaultState?: 0 | 1; activeLow?: boolean }[];
    outputBuses?: { busName: string; labels: string[] }[];
    useStateForActiveLow?: boolean;
    autoWire?: boolean;
    drawFrames?: boolean;
    frameTitles?: { inputs?: string; outputs?: string };
    verify?: boolean;
    projectFile?: string;
    mapOutputPath?: string;
    settleMs?: number;
  },
) {
  const s = snapshotTarget(snapshotId);
  const pulseInputs = opts.pulseInputs ?? [];
  const stateInputs = opts.stateInputs ?? [];
  const outputBuses = opts.outputBuses ?? [];
  const useStateForActiveLow = opts.useStateForActiveLow === true;
  const toggleCount = useStateForActiveLow
    ? pulseInputs.filter((p) => !p.activeLow).length
    : pulseInputs.length;
  const stateCount =
    (useStateForActiveLow ? pulseInputs.filter((p) => p.activeLow).length : 0) + stateInputs.length;
  if (toggleCount > 30) throw new Error(`Too many LOGICTOGGLE pulse inputs (${toggleCount} > 30)`);
  if (stateCount > 30) throw new Error(`Too many LOGICSTATE inputs (${stateCount} > 30)`);
  const expandedBuses = outputBuses.map((bus) => {
    const expanded = expandLabels(bus.labels);
    if (expanded.length > 30) throw new Error(`Output bus "${bus.busName}" exceeds 30 probes`);
    return { busName: bus.busName, expanded };
  });
  const totalProbes = expandedBuses.reduce((n, b) => n + b.expanded.length, 0);
  if (totalProbes > 64) throw new Error(`Total output probes (${totalProbes}) exceeds 64 limit`);

  // Validate mapOutputPath up front (including symlink protection) before touching UI
  let mapPath: string | undefined;
  let mapDir: string | undefined;
  if (opts.mapOutputPath || opts.projectFile) {
    const rawTarget =
      opts.mapOutputPath ??
      path.join(
        path.dirname(opts.projectFile!),
        isSandboxProject(opts.projectFile!) ? '' : 'ai_exp',
        'testbench_map.json',
      );
    const absTarget = path.resolve(rawTarget);
    mapDir = await allowedDir(path.dirname(absTarget));
    const candidate = path.join(mapDir, path.basename(absTarget));
    try {
      const st = await fs.lstat(candidate);
      if (st.isSymbolicLink()) {
        throw new Error(`Refusing to write testbench map through symlink: ${candidate}`);
      }
      mapPath = await allowed(candidate);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
      mapPath = candidate;
    }
  }

  let pitch: number = opts.gridPitchPx ?? 0;
  if (!pitch) {
    const scan = await scanCanvas({
      pid: s.pid,
      icBoxes: true,
      pinTips: true,
      logicDots: false,
      returnImage: false,
    });
    pitch = scan.gridPitchPx ?? 12;
  }
  const rowGrids = opts.rowSpacingGrids ?? 3;
  const maxRowsPerCol = opts.maxInputRowsPerCol ?? 6;
  const rowY = (idx: number) => Math.round(opts.originY + idx * rowGrids * pitch);
  const controls: Record<string, TestbenchControlEntry> = {};
  const probes: ProbePoint[] = [];
  const buses: Record<string, string[]> = {};
  const notes: string[] = [];

  // Real Proteus 8.17 geometry (float pitch, rounded from origin -> zero drift):
  // LOGICSTATE/LOGICTOGGLE placed at (x,y): pin tip at +2*pitch, body center at -1.25*pitch
  // DEFAULT mirror_x terminal at x + 3*pitch -> left pin tip at x + 2*pitch (auto-wired)
  // Output DEFAULT terminal at termX -> right pin tip at termX + 1*pitch; LOGICPROBE at termX + 3*pitch -> left pin tip AT termX + 3*pitch (auto-wire 2-grid bridge).
  const termOffset = Math.round(3 * pitch);
  const inputPinOff = Math.round(2 * pitch);
  const inputBodyOff = -Math.round(1.25 * pitch);
  const probeBodyOff = Math.round(1.4 * pitch);
  const outTermPinOff = Math.round(1 * pitch);
  // Proteus 8.17 LOGICPROBE left pin tip is AT probeX (= termX + 3*pitch), NOT probeX - 1*pitch.
  const outProbePinOff = Math.round(3 * pitch);

  type PlannedToggle = {
    name: string;
    x: number;
    y: number;
    activeLow: boolean;
    initialState: 'Low' | 'High';
  };
  type PlannedState = {
    name: string;
    x: number;
    y: number;
    defaultState: 0 | 1;
    activeLow?: boolean;
  };
  const toggleItems: PlannedToggle[] = [];
  const stateItems: PlannedState[] = [];
  const allInputs: (
    | { kind: 'toggle'; p: { name: string; activeLow?: boolean; initialState?: 'Low' | 'High' } }
    | { kind: 'state'; st: { name: string; defaultState?: 0 | 1; activeLow?: boolean } }
  )[] = [];
  for (const p of pulseInputs) {
    if (p.activeLow && useStateForActiveLow) {
      notes.push(
        `"${p.name}" is active-LOW pulse -> placed as LOGICSTATE (idle=1) per useStateForActiveLow=true`,
      );
      allInputs.push({ kind: 'state', st: { name: p.name, defaultState: 1, activeLow: true } });
    } else {
      allInputs.push({ kind: 'toggle', p });
    }
  }
  for (const st of stateInputs) {
    allInputs.push({ kind: 'state', st });
  }

  let planX = opts.originX;
  let inputMinX = opts.originX;
  let inputMaxX = opts.originX;
  let inputMaxY = opts.originY;
  const numInputCols = allInputs.length ? Math.ceil(allInputs.length / maxRowsPerCol) : 0;
  for (let c = 0; c < numInputCols; c++) {
    const colSlice = allInputs.slice(c * maxRowsPerCol, (c + 1) * maxRowsPerCol);
    const colLabels = colSlice.map((it) => (it.kind === 'toggle' ? it.p.name : it.st.name));
    for (let r = 0; r < colSlice.length; r++) {
      const y = rowY(r);
      if (y > inputMaxY) inputMaxY = y;
      const entry = colSlice[r];
      if (entry.kind === 'toggle') {
        const isAL = Boolean(entry.p.activeLow || entry.p.initialState === 'High');
        const initSt: 'Low' | 'High' = entry.p.initialState ?? (isAL ? 'High' : 'Low');
        toggleItems.push({
          name: entry.p.name,
          x: planX,
          y,
          activeLow: isAL,
          initialState: initSt,
        });
      } else {
        const def: 0 | 1 = entry.st.defaultState ?? (entry.st.activeLow ? 1 : 0);
        stateItems.push({
          name: entry.st.name,
          x: planX,
          y,
          defaultState: def,
          activeLow: entry.st.activeLow,
        });
      }
    }
    const colSpace = computeLabelSpacingGrids(colLabels, 'testbench_col', { partWidthGrids: 6 });
    const colWidthPx = Math.round(colSpace.grids * pitch);
    inputMaxX = planX + colWidthPx;
    planX += colWidthPx;
  }

  // Pre-validate all planned input coordinates (including clickable body center)
  for (const p of toggleItems) {
    assertSafeCanvasPoint(p.x, p.y, s.bounds);
    assertSafeCanvasPoint(p.x + inputBodyOff, p.y, s.bounds);
    assertSafeCanvasPoint(p.x + termOffset, p.y, s.bounds);
  }
  for (const st of stateItems) {
    assertSafeCanvasPoint(st.x, st.y, s.bounds);
    assertSafeCanvasPoint(st.x + inputBodyOff, st.y, s.bounds);
    assertSafeCanvasPoint(st.x + termOffset, st.y, s.bounds);
  }

  // Reserve explicit label-aware separation between INPUTS frame and first OUTPUTS terminal labels
  let outLeftPadPx = Math.round(3.5 * pitch);
  if (expandedBuses.length > 0) {
    const firstBusSpace = computeLabelSpacingGrids(expandedBuses[0].expanded, 'wired_bus');
    outLeftPadPx = Math.max(
      outLeftPadPx,
      Math.round((firstBusSpace.maxChars * 0.85 + 2.5) * pitch),
    );
    if (numInputCols > 0) {
      planX += outLeftPadPx;
    }
  }

  const outputMinX = planX;
  let outputMaxX = planX;
  let outputMaxY = opts.originY;
  const plannedBuses: {
    busName: string;
    expanded: string[];
    rowItems: { label: string; y: number }[];
    termX: number;
    probeX: number;
  }[] = [];
  for (const b of expandedBuses) {
    const colSpace = computeLabelSpacingGrids(b.expanded, 'testbench_col', { partWidthGrids: 5 });
    const termX = planX;
    const probeX = planX + termOffset;
    const rowItems = b.expanded.map((label, idx) => ({
      label,
      y: rowY(idx),
    }));
    for (const it of rowItems) {
      assertSafeCanvasPoint(termX, it.y, s.bounds);
      assertSafeCanvasPoint(probeX, it.y, s.bounds);
      assertSafeCanvasPoint(probeX + probeBodyOff, it.y, s.bounds);
      if (it.y > outputMaxY) outputMaxY = it.y;
    }
    plannedBuses.push({ busName: b.busName, expanded: b.expanded, rowItems, termX, probeX });
    const colWidthPx = Math.round(colSpace.grids * pitch);
    outputMaxX = planX + colWidthPx;
    planX += colWidthPx;
  }

  const settleMs = opts.settleMs ?? 35;
  const autoWire = opts.autoWire !== false;
  let placedControls = 0;
  let placedProbes = 0;
  let wiredCount = 0;
  const wirePairsChunked = async (
    fromPts: { x: number; y: number }[],
    toPts: { x: number; y: number }[],
    labelCtx: string,
  ) => {
    let total = 0;
    for (let start = 0; start < fromPts.length; start += 16) {
      const fSlice = fromPts.slice(start, start + 16);
      const tSlice = toPts.slice(start, start + 16);
      const wRes = await connectBus(snapshotId, {
        mode: 'bus',
        from: fSlice,
        to: tSlice,
        settleMs,
      });
      if (!wRes.verified) throw new Error(wRes.failure || `Failed auto-wiring ${labelCtx}`);
      total += 'wires' in wRes ? wRes.wires : fSlice.length;
    }
    return total;
  };

  if (toggleItems.length) {
    const r = await placeComponents(snapshotId, {
      device: 'LOGICTOGGLE',
      items: toggleItems.map((p) => ({ x: p.x, y: p.y })),
      settleMs,
    });
    if (!r.verified) throw new Error(r.failure || 'Failed placing LOGICTOGGLE pulse inputs');
    placedControls += r.placed;
    for (const p of toggleItems) {
      const clickX = p.x + inputBodyOff;
      if (p.initialState === 'High') {
        const pr = await setComponentPropertiesAt(snapshotId, clickX, p.y, {
          'Initial State': 'High',
        });
        if (!pr.verified) {
          throw new Error(`Failed setting LOGICTOGGLE "${p.name}" Initial State=High`);
        }
        notes.push(
          `"${p.name}" configured as LOGICTOGGLE with Initial State=High (1-click active-LOW pulse)`,
        );
      }
      controls[p.name] = {
        name: p.name,
        kind: 'toggle',
        activeLow: p.activeLow,
        defaultState: p.initialState === 'High' ? 1 : 0,
        x: clickX,
        y: p.y,
        probeX: clickX,
        probeY: p.y,
      };
    }
    const t = await placeTerminals(snapshotId, {
      terminalType: 'DEFAULT',
      orientation: 'mirror_x',
      gridPitchPx: pitch,
      items: toggleItems.map((p) => ({ x: p.x + termOffset, y: p.y, label: p.name })),
      settleMs,
    });
    if (!t.verified) throw new Error(t.failure || 'Failed placing pulse input terminals');
    if (autoWire) {
      wiredCount += await wirePairsChunked(
        toggleItems.map((p) => ({ x: p.x + inputPinOff, y: p.y })),
        toggleItems.map((p) => ({ x: p.x + termOffset, y: p.y })),
        'LOGICTOGGLE inputs',
      );
    }
  }

  if (stateItems.length) {
    const r = await placeComponents(snapshotId, {
      device: 'LOGICSTATE',
      items: stateItems.map((st) => ({
        x: st.x,
        y: st.y,
        ...(st.defaultState === 1 ? { toggleOffsetX: inputBodyOff, toggleOffsetY: 0 } : {}),
      })),
      settleMs,
    });
    if (!r.verified) throw new Error(r.failure || 'Failed placing LOGICSTATE inputs');
    placedControls += r.placed;
    for (const st of stateItems) {
      const clickX = st.x + inputBodyOff;
      controls[st.name] = {
        name: st.name,
        kind: 'state',
        activeLow: st.activeLow,
        defaultState: st.defaultState,
        x: clickX,
        y: st.y,
        probeX: clickX,
        probeY: st.y,
      };
    }
    const t = await placeTerminals(snapshotId, {
      terminalType: 'DEFAULT',
      orientation: 'mirror_x',
      gridPitchPx: pitch,
      items: stateItems.map((st) => ({ x: st.x + termOffset, y: st.y, label: st.name })),
      settleMs,
    });
    if (!t.verified) throw new Error(t.failure || 'Failed placing state input terminals');
    if (autoWire) {
      wiredCount += await wirePairsChunked(
        stateItems.map((st) => ({ x: st.x + inputPinOff, y: st.y })),
        stateItems.map((st) => ({ x: st.x + termOffset, y: st.y })),
        'LOGICSTATE inputs',
      );
    }
  }

  for (const b of plannedBuses) {
    buses[b.busName] = b.expanded;
    const tRes = await placeTerminals(snapshotId, {
      terminalType: 'DEFAULT',
      orientation: 'default',
      gridPitchPx: pitch,
      items: b.rowItems.map((it) => ({ x: b.termX, y: it.y, label: it.label })),
      settleMs,
    });
    if (!tRes.verified)
      throw new Error(tRes.failure || `Failed placing output terminals for ${b.busName}`);
    const pRes = await placeComponents(snapshotId, {
      device: 'LOGICPROBE',
      items: b.rowItems.map((it) => ({ x: b.probeX, y: it.y })),
      settleMs,
    });
    if (!pRes.verified)
      throw new Error(pRes.failure || `Failed placing LOGICPROBE for ${b.busName}`);
    placedProbes += pRes.placed;
    if (autoWire) {
      // Wire 2-grid bridge between DEFAULT terminal right pin (termX + 1*pitch) and LOGICPROBE left pin (termX + 3*pitch)
      wiredCount += await wirePairsChunked(
        b.rowItems.map((it) => ({ x: b.termX + outTermPinOff, y: it.y })),
        b.rowItems.map((it) => ({ x: b.termX + outProbePinOff, y: it.y })),
        `LOGICPROBEs for ${b.busName}`,
      );
    }
    for (const it of b.rowItems) {
      probes.push({ name: it.label, x: b.probeX + probeBodyOff, y: it.y });
    }
  }

  let framesResult: any;
  if (opts.drawFrames) {
    const padX = Math.round(2.5 * pitch);
    const padY = Math.round(1.8 * pitch);
    const frameBoxes: GraphicsBoxSpec[] = [];
    let inputBoxX2 = 0;
    if (numInputCols > 0) {
      inputBoxX2 = Math.min(s.bounds.width - 50, inputMaxX - Math.round(0.8 * pitch));
      frameBoxes.push({
        x1: Math.max(185, inputMinX - padX),
        y1: Math.max(155, opts.originY - padY),
        x2: inputBoxX2,
        y2: Math.min(s.bounds.height - 80, inputMaxY + padY),
        title: opts.frameTitles?.inputs ?? 'TEST BENCH INPUTS',
      });
    }
    if (plannedBuses.length > 0) {
      const desiredOutX1 = Math.max(185, outputMinX - outLeftPadPx + Math.round(0.6 * pitch));
      const outX1 =
        numInputCols > 0
          ? Math.max(inputBoxX2 + Math.round(0.8 * pitch), desiredOutX1)
          : desiredOutX1;
      frameBoxes.push({
        x1: outX1,
        y1: Math.max(155, opts.originY - padY),
        x2: Math.min(s.bounds.width - 50, outputMaxX),
        y2: Math.min(s.bounds.height - 80, outputMaxY + padY),
        title: opts.frameTitles?.outputs ?? 'TEST BENCH OUTPUTS',
      });
    }
    if (frameBoxes.length) {
      framesResult = await drawGraphicsBox(snapshotId, frameBoxes, { settleMs });
    }
  }

  const testbenchMap: TestbenchMap = {
    version: '2.2',
    ...(opts.projectFile ? { projectFile: opts.projectFile } : {}),
    controls,
    probes,
    buses,
  };
  if (mapPath && mapDir) {
    await fs.mkdir(mapDir, { recursive: true });
    await fs.writeFile(mapPath, JSON.stringify(testbenchMap, null, 2), 'utf8');
  }
  const audit = opts.verify ? await auditCircuit(s.pid, { compact: true }) : undefined;
  const framesOk = framesResult ? Boolean(framesResult.verified) : true;
  return {
    snapshotId,
    gridPitchPx: pitch,
    placedControls,
    placedProbes,
    wiredCount,
    ...(framesResult ? { frames: framesResult } : {}),
    ...(mapPath ? { mapPath } : {}),
    ...(notes.length ? { notes } : {}),
    ...(audit ? { audit } : {}),
    testbenchMap,
    verified: framesOk,
  };
}

export async function replaceScatteredInputs(
  snapshotId: string,
  opts: {
    deletes: DeleteItem[];
    cleanupBoxes?: { x: number; y: number; toX: number; toY: number; steps?: number }[];
    deleteMethod?: DeleteMethod;
    terminals: PlaceTerminalsOptions;
    rescanAfter?: boolean;
    verify?: boolean;
  },
) {
  const s = snapshotTarget(snapshotId);
  const allDeletes: DeleteItem[] = [
    ...(opts.deletes ?? []),
    ...(opts.cleanupBoxes ?? []).map((b) => ({ kind: 'box' as const, ...b })),
  ];
  if (!allDeletes.length || allDeletes.length > 40) {
    throw new Error('Expected 1..40 total delete items (deletes + cleanupBoxes)');
  }
  for (const d of allDeletes) {
    const nd = normalizeDeleteItem(d);
    checkPoint(nd.x, nd.y, s.bounds);
    if (nd.kind === 'box') checkPoint(nd.toX, nd.toY, s.bounds);
  }
  const plannedTerms: PlaceTerminalItem[] = [
    ...(opts.terminals.items ?? []),
    ...(opts.terminals.series?.length ? expandSeries(opts.terminals.series) : []),
  ];
  if (!plannedTerms.length || plannedTerms.length > 50) {
    throw new Error('Expected 1..50 replacement terminal items');
  }
  const guardEdge = opts.terminals.guardCanvasEdge !== false;
  for (const t of plannedTerms) {
    if (guardEdge) assertSafeCanvasPoint(t.x, t.y, s.bounds);
    else checkPoint(t.x, t.y, s.bounds);
  }
  const delRes = await deleteItems(snapshotId, allDeletes, {
    method: opts.deleteMethod ?? 'auto',
    settleMs: opts.terminals.settleMs ?? 40,
  });
  if (!delRes.verified) {
    return {
      snapshotId,
      deleted: delRes.deleted,
      placed: 0,
      labeled: 0,
      verified: false,
      failure: delRes.failure,
    };
  }
  const termRes = await placeTerminals(snapshotId, {
    ...opts.terminals,
    rescanAfter: opts.rescanAfter,
    verify: opts.verify,
  });
  return {
    snapshotId: termRes.snapshotId,
    deleted: delRes.deleted,
    cleanupDeleted: opts.cleanupBoxes?.length ?? 0,
    placed: termRes.placed,
    labeled: termRes.labeled,
    verified: termRes.verified,
    ...(termRes.failure ? { failure: termRes.failure } : {}),
    ...(termRes.audit ? { audit: termRes.audit } : {}),
  };
}

export type PatAction = 'Assign' | 'Remove' | 'Rename' | 'Show' | 'Hide' | 'Resize';
export type PatApplyTo = 'On Click' | 'Local Tagged' | 'Global Tagged' | 'All Objects';

const PAT_ACTION_IDS: Record<PatAction, string> = {
  Assign: '768',
  Remove: '769',
  Rename: '770',
  Show: '771',
  Hide: '772',
  Resize: '773',
};

const PAT_APPLY_IDS: Record<PatApplyTo, string> = {
  'On Click': '1792',
  'Local Tagged': '1793',
  'Global Tagged': '1794',
  'All Objects': '1795',
};

export async function patLabel(
  snapshotId: string,
  opts: {
    propertyString: string;
    count?: number;
    increment?: number;
    action?: PatAction;
    applyTo?: PatApplyTo;
    points?: { x: number; y: number }[];
    series?: { startX: number; startY: number; dx?: number; dy?: number; count: number };
    settleMs?: number;
  },
) {
  const propStr = (opts.propertyString ?? '').trim();
  if (!propStr || propStr.length > 128) {
    throw new Error('patLabel requires propertyString (1..128 chars, e.g. "NET=BUS#")');
  }
  const action: PatAction = opts.action ?? 'Assign';
  const applyTo: PatApplyTo = opts.applyTo ?? 'On Click';
  if (!(action in PAT_ACTION_IDS)) throw new Error(`Invalid PAT action "${String(action)}"`);
  if (!(applyTo in PAT_APPLY_IDS)) throw new Error(`Invalid PAT applyTo "${String(applyTo)}"`);
  const countVal = opts.count ?? 0;
  const incVal = opts.increment ?? 1;
  if (!Number.isInteger(countVal) || !Number.isInteger(incVal)) {
    throw new Error('patLabel count and increment must be integers');
  }
  const targets: { x: number; y: number }[] = [...(opts.points ?? [])];
  if (opts.series) {
    const cnt = opts.series.count;
    if (!Number.isInteger(cnt) || cnt < 1 || cnt > 40) {
      throw new Error('patLabel series.count must be 1..40');
    }
    const dx = opts.series.dx ?? 0;
    const dy = opts.series.dy ?? 0;
    for (let i = 0; i < cnt; i++) {
      targets.push({
        x: Math.round(opts.series.startX + i * dx),
        y: Math.round(opts.series.startY + i * dy),
      });
    }
  }
  if (applyTo === 'On Click' && (!targets.length || targets.length > 40)) {
    throw new Error('patLabel with applyTo="On Click" requires 1..40 target points');
  }
  const s = snapshotTarget(snapshotId);
  for (const pt of targets) assertSafeCanvasPoint(pt.x, pt.y, s.bounds);
  noDialog(await inspect(s.pid, 'dialogs'));
  pipelineSelectionMode.delete(s.pid);
  await proteusMenu(s.pid, 'invoke', 'Property Assignment Tool');
  const opened = await pollState(
    () => inspect(s.pid, 'dialogs'),
    (d) => d.controls.some((c) => c.class === '#32770' && c.enabled),
    2000,
    40,
  );
  if (!opened.matched) throw new Error('Property Assignment Tool dialog did not open');
  let clicked = 0;
  let failure: string | undefined;
  try {
    // Select Action & Apply To first so Count/Increment edits are enabled when action === 'Assign'
    await desktop('click_control', {
      pid: s.pid,
      automationId: PAT_ACTION_IDS[action],
      class: 'Button',
    });
    await desktop('click_control', {
      pid: s.pid,
      automationId: PAT_APPLY_IDS[applyTo],
      class: 'Button',
    });
    const sRes = await desktop('set_value', {
      pid: s.pid,
      automationId: '257',
      class: 'Edit',
      value: propStr,
    });
    if (!sRes.verified) throw new Error(`PAT String readback failed: ${String(sRes.value)}`);
    if (action === 'Assign') {
      const cRes = await desktop('set_value', {
        pid: s.pid,
        automationId: '1025',
        class: 'Edit',
        value: String(countVal),
      });
      if (!cRes.verified) throw new Error(`PAT Count readback failed: ${String(cRes.value)}`);
      const iRes = await desktop('set_value', {
        pid: s.pid,
        automationId: '1281',
        class: 'Edit',
        value: String(incVal),
      });
      if (!iRes.verified) throw new Error(`PAT Increment readback failed: ${String(iRes.value)}`);
    }
    await desktop('invoke', { pid: s.pid, automationId: '1', name: 'OK', class: 'Button' });
    const closed = await pollState(
      () => inspect(s.pid, 'dialogs'),
      (d) => dialogsClosed(d),
      2000,
      40,
    );
    if (!closed.matched) throw new Error('Property Assignment Tool dialog did not close after OK');
    if (applyTo === 'On Click' && targets.length > 0) {
      const actions: BatchAction[] = targets.map((pt) => ({
        kind: 'click',
        x: pt.x,
        y: pt.y,
        button: 'left',
        double: false,
      }));
      const bRes = await batch(snapshotId, actions, opts.settleMs ?? 30, false, {
        returnImage: false,
      });
      clicked = bRes.completed ?? 0;
      if (bRes.partial) failure = bRes.failure;
    }
  } finally {
    patTouchedPids.add(s.pid);
    await keys('{ESC}', s.pid).catch(() => {});
    await delay(40);
    await keys('{ESC}', s.pid).catch(() => {});
    await restoreSelectionMode(s.pid);
  }
  return {
    snapshotId,
    propertyString: propStr,
    action,
    applyTo,
    clicked,
    total: targets.length,
    patPoisonGuardArmed: true,
    verified: !failure && (applyTo !== 'On Click' || clicked === targets.length),
    ...(failure ? { failure } : {}),
  };
}

export type ReadMeterSpec = {
  name: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
  expected?: number;
  tolerance?: number;
  unit?: string;
};

export async function readMeters(opts: {
  pid?: number;
  snapshotId?: string;
  meters: ReadMeterSpec[];
}) {
  if (!Array.isArray(opts.meters) || opts.meters.length === 0 || opts.meters.length > 32) {
    throw new Error('Expected 1..32 meters for readMeters');
  }
  const targetPid = opts.pid ?? (opts.snapshotId ? snapshotTarget(opts.snapshotId).pid : undefined);
  const rois = opts.meters.map((m) => ({
    name: m.name,
    x: Math.round(m.x),
    y: Math.round(m.y),
    width: Math.round(m.width ?? 90),
    height: Math.round(m.height ?? 32),
  }));
  const ocrRes = await ocrRois(targetPid, rois);
  let allPassed = true;
  const readings = opts.meters.map((m, idx) => {
    const raw = ocrRes.results[idx]?.text ?? '';
    const parsed = parseAnalogReading(raw);
    let pass: boolean | undefined;
    if (m.expected !== undefined) {
      const tol = m.tolerance ?? Math.max(0.05, Math.abs(m.expected) * 0.05);
      pass =
        parsed.valid && parsed.value !== undefined && Math.abs(parsed.value - m.expected) <= tol;
      if (!pass) allPassed = false;
    } else if (!parsed.valid) {
      allPassed = false;
    }
    return {
      name: m.name,
      raw,
      normalized: parsed.normalized,
      valid: parsed.valid,
      ...(parsed.value !== undefined ? { value: parsed.value } : {}),
      ...(m.unit || parsed.unit ? { unit: m.unit ?? parsed.unit } : {}),
      ...(m.expected !== undefined ? { expected: m.expected, pass } : {}),
    };
  });
  return {
    ok: allPassed,
    verified: allPassed,
    pid: ocrRes.pid,
    allPassed,
    readings,
  };
}

export type PipelineStep = {
  tool:
    | 'open_project'
    | 'status'
    | 'view'
    | 'setup_sheet'
    | 'delete_items'
    | 'place_terminals'
    | 'place_components'
    | 'place_ic_block'
    | 'rename_terminal'
    | 'label_wires'
    | 'pat_label'
    | 'wire_bus_pins'
    | 'connect_bus'
    | 'block_move'
    | 'edit_properties_batch'
    | 'set_properties_at'
    | 'draw_box'
    | 'build_testbench'
    | 'replace_scattered_inputs'
    | 'audit_circuit'
    | 'simulation'
    | 'sim_test'
    | 'truth_table'
    | 'read_logs'
    | 'read_meters'
    | 'verify_module'
    | 'expand_template'
    | 'close_tool_windows'
    | 'scan_canvas'
    | 'menu'
    | 'keys'
    | 'control'
    | 'click'
    | 'restart_project'
    | 'save_project'
    | 'export_graphics'
    | 'calibrate_tb'
    | 'wait';
  args?: Record<string, any>;
  continueOnError?: boolean;
};

export function summarizePipelineStep(toolName: string, res: any) {
  if (!res || typeof res !== 'object') return res;
  switch (toolName) {
    case 'audit_circuit':
      return {
        ok: res.ok,
        parts: res.summary?.partCount,
        nets: res.summary?.netCount,
        iso: res.summary?.isolatedPinCount,
        orphanGt: res.summary?.orphanGtNetCount,
        ...(res.verifySpecResult ? { specOk: res.verifySpecResult.ok } : {}),
      };
    case 'sim_test':
    case 'truth_table':
      return {
        passed: res.passed,
        passedSteps: res.passedSteps,
        totalSteps: res.totalSteps,
        maxY:
          res.maxYellowContention ??
          Math.max(0, ...(res.steps ?? []).map((st: any) => st.yellowContention ?? st.y ?? 0)),
      };
    case 'place_terminals':
      return { placed: res.placed, labeled: res.labeled, total: res.total };
    case 'place_components':
      return { placed: res.placed, toggled: res.toggled, total: res.total };
    case 'place_ic_block':
      return { part: res.part, placed: res.terminalsPlaced, labeled: res.labeled };
    case 'rename_terminal':
      return { renamed: res.renamed, total: res.total };
    case 'scan_canvas':
      return {
        snapshotId: res.snapshotId,
        icBoxes: res.icBoxes?.length ?? 0,
        gridPitchPx: res.gridPitchPx,
        yellow: res.logicDots?.yellowContention ?? 0,
      };
    case 'read_logs':
      return {
        source: res.source,
        lines: res.lineCount,
        errors: res.errorCount,
        warnings: res.warningCount,
        closedCount: res.closedCount,
      };
    case 'read_meters':
      return {
        ok: res.ok,
        allPassed: res.allPassed,
        count: res.readings?.length ?? 0,
      };
    case 'verify_module':
      return {
        ok: res.ok,
        auditOk: res.audit?.ok,
        ...(res.sim ? { simPassed: res.sim.passed } : {}),
        ...(res.meters ? { metersPassed: res.meters.allPassed } : {}),
      };
    case 'expand_template':
      return {
        template: res.template,
        completed: res.completed,
        total: res.total,
        ok: res.ok,
      };
    case 'draw_box':
      return {
        drawn: res.drawn,
        titled: res.titled,
        style: res.style,
        styleSelected: res.styleSelected,
      };
    case 'simulation':
      return { action: res.action, state: res.state, verified: res.verified };
    case 'close_tool_windows':
      return { closedCount: res.closedCount, remaining: res.remainingVisible?.length ?? 0 };
    case 'wait':
      return { waitedMs: res.waitedMs };
    default:
      return {
        ...(res.verified !== undefined ? { verified: res.verified } : {}),
        ...(res.snapshotId ? { snapshotId: res.snapshotId } : {}),
        ...(res.pid ? { pid: res.pid } : {}),
      };
  }
}

async function runPipelineSteps(
  opts: {
    pid?: number;
    snapshotId?: string;
    steps: PipelineStep[];
    compact?: boolean;
    verbose?: boolean;
  },
  maxSteps: number,
) {
  if (!opts.steps.length || opts.steps.length > maxSteps) {
    throw new Error(`Expected 1..${maxSteps} pipeline steps`);
  }
  let curPid = opts.pid;
  let curSnapshotId = opts.snapshotId;
  const fullResults: any[] = [];
  const compactResults: any[] = [];
  const useCompact = Boolean(opts.compact && !opts.verbose);
  const prevTracking = pipelineModeTracking;
  pipelineModeTracking = true;
  try {
    for (let i = 0; i < opts.steps.length; i++) {
      const step = opts.steps[i];
      const a: any = { ...(step.args ?? {}) };
      if (curPid && !a.pid) a.pid = curPid;
      let res: any;
      const needSnap = async (): Promise<string> => {
        if (a.snapshotId && isSnapshotValid(a.snapshotId)) return a.snapshotId as string;
        if (curSnapshotId && isSnapshotValid(curSnapshotId)) return curSnapshotId;
        if (curPid) {
          const fresh = await scanCanvas({
            pid: curPid,
            icBoxes: false,
            pinTips: false,
            logicDots: false,
            returnImage: false,
          });
          curSnapshotId = fresh.snapshotId;
          return fresh.snapshotId;
        }
        throw new Error(`Pipeline step ${i} (${step.tool}) requires a snapshotId`);
      };
      try {
        switch (step.tool) {
          case 'open_project':
            if (typeof a.file !== 'string' || !a.file.trim()) {
              throw new Error('pipeline open_project requires a string file path');
            }
            if (a.closeExisting !== undefined && typeof a.closeExisting !== 'boolean') {
              throw new Error('pipeline open_project closeExisting must be a boolean');
            }
            if (
              a.autoRecovery !== undefined &&
              !['yes', 'no', 'prompt'].includes(String(a.autoRecovery))
            ) {
              throw new Error(
                'pipeline open_project autoRecovery must be "yes", "no", or "prompt"',
              );
            }
            res = await openProteus(a.file, {
              autoRecovery: a.autoRecovery,
              closeExisting: a.closeExisting === true,
            });
            pipelineSelectionMode.clear();
            break;
          case 'restart_project': {
            const targetFile =
              typeof a.file === 'string' && a.file.trim()
                ? a.file
                : curPid
                  ? projects.get(curPid)
                  : undefined;
            if (!targetFile) {
              throw new Error(
                'pipeline restart_project requires a file path (or known open sandbox project)',
              );
            }
            res = await restartSandboxProject(targetFile, curPid, a.saveBefore !== false);
            break;
          }
          case 'status':
            res = await proteusStatus(a.pid);
            break;
          case 'view':
            res = await proteusView(a);
            break;
          case 'setup_sheet':
            res = await setupSheet(a);
            break;
          case 'delete_items':
            res = await deleteItems(await needSnap(), a.items, a);
            break;
          case 'place_terminals':
            res = await placeTerminals(await needSnap(), a);
            break;
          case 'place_components':
            res = await placeComponents(await needSnap(), a);
            break;
          case 'place_ic_block':
            res = await placeIcBlock(await needSnap(), a);
            break;
          case 'rename_terminal':
            res = await renameTerminal(await needSnap(), a.items, a);
            break;
          case 'label_wires':
            res = await labelWires(await needSnap(), a.items, a.settleMs, a.series);
            break;
          case 'pat_label':
            res = await patLabel(await needSnap(), a);
            break;
          case 'wire_bus_pins':
            res = await wireBusPins(await needSnap(), a);
            break;
          case 'connect_bus':
            res = await connectBus(await needSnap(), a);
            break;
          case 'block_move':
            res = await blockMove(await needSnap(), a);
            break;
          case 'edit_properties_batch':
            res = await editPropertiesBatch(a);
            break;
          case 'set_properties_at':
            res = await setComponentPropertiesAt(await needSnap(), a.x, a.y, a.properties);
            break;
          case 'draw_box':
            res = await drawGraphicsBox(await needSnap(), a.boxes, a);
            break;
          case 'build_testbench':
            res = await buildTestbench(await needSnap(), a);
            break;
          case 'replace_scattered_inputs':
            res = await replaceScatteredInputs(await needSnap(), a);
            break;
          case 'audit_circuit':
            res = await auditCircuit(a.pid, { compact: true, ...a });
            break;
          case 'simulation': {
            const simAction = a.action ?? 'status';
            if (!['start', 'pause', 'stop', 'status'].includes(String(simAction))) {
              throw new Error(
                `pipeline simulation action must be start|pause|stop|status (got "${String(simAction)}")`,
              );
            }
            res = await simulation(simAction, a.pid, false);
            break;
          }
          case 'sim_test':
            res = await simTest({
              compact: true,
              ...a,
              snapshotId: a.snapshotId ?? curSnapshotId,
            });
            break;
          case 'truth_table':
            res = await truthTable({
              compact: true,
              ...a,
              snapshotId: a.snapshotId ?? curSnapshotId,
            });
            break;
          case 'read_logs':
            res = await logs(a.pid, a.openSimLog !== false, {
              titlePattern: a.titlePattern,
              saveImage: a.saveImage,
              closeAfter: a.closeAfter,
            });
            break;
          case 'close_tool_windows':
            res = await closeToolWindows(a.pid, a.titlePattern, a.hideFallback);
            break;
          case 'scan_canvas':
            res = await scanCanvas({ returnImage: false, ...a });
            break;
          case 'menu':
            if (curPid) pipelineSelectionMode.delete(curPid);
            if (a.pid) pipelineSelectionMode.delete(a.pid);
            res = await proteusMenu(a.pid, a.action ?? 'invoke', a.query, a.command);
            break;
          case 'keys': {
            if (typeof a.key !== 'string' || !Object.hasOwn(PROTEUS_KEY_MAP, a.key)) {
              throw new Error(
                `pipeline keys requires a valid named key from PROTEUS_KEY_MAP (got "${String(a.key)}")`,
              );
            }
            if (curPid) pipelineSelectionMode.delete(curPid);
            if (a.pid) pipelineSelectionMode.delete(a.pid);
            res = await keys(resolveProteusKey(a.key as ProteusKey), a.pid);
            break;
          }
          case 'control': {
            const ctrlAction = a.action ?? 'click_control';
            if (!['invoke', 'set_value', 'click_control'].includes(String(ctrlAction))) {
              throw new Error(
                `pipeline control action must be invoke|set_value|click_control (got "${String(ctrlAction)}")`,
              );
            }
            if (!a.name && !a.automationId)
              throw new Error('pipeline control requires name or automationId');
            if (curPid) pipelineSelectionMode.delete(curPid);
            if (a.pid) pipelineSelectionMode.delete(a.pid);
            res = await desktop(ctrlAction, a);
            break;
          }
          case 'click': {
            const snap = await needSnap();
            const b = await batch(
              snap,
              [
                {
                  kind: 'click',
                  x: a.x,
                  y: a.y,
                  button: a.button ?? 'left',
                  double: Boolean(a.double),
                },
              ],
              a.settleMs ?? 40,
              false,
              { returnImage: false },
            );
            res = { ...b, verified: !b.partial };
            break;
          }
          case 'save_project':
            if (typeof a.file !== 'string' || !a.file.trim()) {
              throw new Error('pipeline save_project requires a string file path');
            }
            if (a.allowOriginal !== undefined && typeof a.allowOriginal !== 'boolean') {
              throw new Error('pipeline save_project allowOriginal must be a boolean');
            }
            res = await saveProject(a.file, a.pid, a.allowOriginal === true);
            break;
          case 'export_graphics':
            res = await exportGraphics(a);
            break;
          case 'calibrate_tb':
            res = await calibrateTestbench(a);
            break;
          case 'read_meters':
            res = await readMeters({
              pid: a.pid ?? curPid,
              snapshotId: a.snapshotId ?? curSnapshotId,
              meters: a.meters,
            });
            break;
          case 'verify_module': {
            const audit = await auditCircuit(a.pid ?? curPid, {
              focusRefs: a.focusRefs,
              compact: true,
              requiredNets: a.requiredNets,
              ignoreIsolated: a.ignoreIsolated,
              verifySpec: a.verifySpec,
            });
            let ok = Boolean(audit.ok);
            let sim: any;
            let metersRes: any;
            const targetPid = a.pid ?? curPid;
            if (ok && a.testbenchMapPath && Array.isArray(a.vectors) && a.vectors.length > 0) {
              await calibrateTestbench({
                pid: targetPid,
                testbenchMapPath: a.testbenchMapPath,
                save: false,
                compact: true,
              });
              sim = await truthTable({
                pid: targetPid,
                testbenchMapPath: a.testbenchMapPath,
                vectors: a.vectors,
                ensureRunning: true,
                stopAfter: a.stopAfter === true,
                compact: true,
              });
              if (!sim.passed) ok = false;
            }
            if (ok && Array.isArray(a.meters) && a.meters.length > 0) {
              metersRes = await readMeters({
                pid: targetPid,
                meters: a.meters,
              });
              if (!metersRes.allPassed) ok = false;
            }
            res = {
              ok,
              verified: ok,
              pid: targetPid,
              audit,
              ...(sim ? { sim } : {}),
              ...(metersRes ? { meters: metersRes } : {}),
            };
            break;
          }
          case 'expand_template': {
            if (typeof a.template !== 'string' || !a.template.trim()) {
              throw new Error('pipeline expand_template requires a template name');
            }
            const expanded = expandTemplate(a.template, a.params ?? {});
            if (expanded.some((st) => st.tool === 'expand_template')) {
              throw new Error('Nested expand_template calls are not allowed');
            }
            const sub = await runPipelineSteps(
              {
                pid: a.pid ?? curPid,
                snapshotId: a.snapshotId ?? curSnapshotId,
                steps: expanded,
                compact: useCompact,
                verbose: opts.verbose,
              },
              Math.max(maxSteps, expanded.length),
            );
            res = {
              ...sub,
              template: a.template,
              verified: sub.ok,
            };
            break;
          }
          case 'wait': {
            const rawMs = a.ms === undefined ? 100 : Number(a.ms);
            if (!Number.isFinite(rawMs)) {
              throw new Error('pipeline wait ms must be a finite number');
            }
            const ms = Math.max(10, Math.min(5000, Math.round(rawMs)));
            await delay(ms);
            res = { waitedMs: ms, verified: true };
            break;
          }
          default:
            throw new Error(`Unknown pipeline tool "${(step as any).tool}"`);
        }
      } catch (e) {
        if (curPid) pipelineSelectionMode.delete(curPid);
        const failEntry = {
          step: i,
          tool: step.tool,
          ok: false,
          error: e instanceof Error ? e.message : String(e),
        };
        fullResults.push(failEntry);
        compactResults.push(failEntry);
        if (step.continueOnError) continue;
        return {
          ok: false,
          completed: i,
          total: opts.steps.length,
          failedAt: i,
          pid: curPid,
          snapshotId: curSnapshotId,
          results: useCompact ? compactResults : fullResults,
          fullResults,
        };
      }
      if (res?.pid) {
        if (curPid && res.pid !== curPid && !res?.snapshotId) {
          curSnapshotId = undefined;
        }
        curPid = res.pid;
      }
      if (res?.snapshotId) curSnapshotId = res.snapshotId;
      const isInputOnlyStep =
        step.tool === 'keys' ||
        (step.tool === 'control' && (a.action ?? 'click_control') !== 'set_value');
      const stepOk =
        (isInputOnlyStep ? res?.inputSent === true : res?.verified !== false) &&
        res?.passed !== false &&
        (step.tool !== 'audit_circuit' || a.failOnAuditError === false || res?.ok !== false) &&
        (res?.failedAt === undefined || res?.failedAt === -1);
      fullResults.push({ step: i, tool: step.tool, ok: stepOk, result: res });
      compactResults.push(
        stepOk
          ? { step: i, tool: step.tool, ok: true, summary: summarizePipelineStep(step.tool, res) }
          : { step: i, tool: step.tool, ok: false, result: res },
      );
      if (!stepOk && !step.continueOnError) {
        return {
          ok: false,
          completed: i,
          total: opts.steps.length,
          failedAt: i,
          pid: curPid,
          snapshotId: curSnapshotId,
          results: useCompact ? compactResults : fullResults,
          fullResults,
        };
      }
    }
    return {
      ok: true,
      completed: opts.steps.length,
      total: opts.steps.length,
      failedAt: -1,
      pid: curPid,
      snapshotId: curSnapshotId,
      results: useCompact ? compactResults : fullResults,
      fullResults,
    };
  } finally {
    pipelineModeTracking = prevTracking;
    if (!prevTracking) pipelineSelectionMode.clear();
  }
}

export async function pipeline(opts: {
  pid?: number;
  snapshotId?: string;
  steps: PipelineStep[];
  compact?: boolean;
  verbose?: boolean;
}) {
  const { fullResults, ...out } = await runPipelineSteps(opts, 60);
  return out;
}

export async function runPlan(opts: {
  planPath: string;
  pid?: number;
  snapshotId?: string;
  compact?: boolean;
  verbose?: boolean;
  maxSteps?: number;
}) {
  const safePlanPath = await allowed(opts.planPath);
  const raw = await fs.readFile(safePlanPath, 'utf8');
  const parsed = JSON.parse(raw) as {
    pid?: number;
    snapshotId?: string;
    steps: PipelineStep[];
  };
  if (!parsed || !Array.isArray(parsed.steps)) {
    throw new Error('Plan JSON must contain a "steps" array');
  }
  const maxSteps = Math.min(120, Math.max(1, opts.maxSteps ?? 120));
  const useCompact = opts.verbose ? false : (opts.compact ?? true);
  const { fullResults, ...out } = await runPipelineSteps(
    {
      pid: opts.pid ?? parsed.pid,
      snapshotId: opts.snapshotId ?? parsed.snapshotId,
      steps: parsed.steps,
      compact: useCompact,
      verbose: opts.verbose,
    },
    maxSteps,
  );
  await fs.mkdir(ARTIFACTS, { recursive: true });
  const reportPath = path.join(
    ARTIFACTS,
    `plan-report-${formatTimestamp()}-${id().slice(0, 8)}.json`,
  );
  await fs.writeFile(
    reportPath,
    JSON.stringify(
      {
        planPath: opts.planPath,
        ok: out.ok,
        completed: out.completed,
        total: out.total,
        failedAt: out.failedAt,
        pid: out.pid,
        snapshotId: out.snapshotId,
        results: fullResults,
      },
      null,
      2,
    ),
    'utf8',
  );
  return {
    ...out,
    reportPath,
  };
}

// ============================================================
// v2.7 New Tools: exportGraphics (300-DPI) & calibrateTestbench
// ============================================================

export type ExportGraphicsOptions = {
  pid?: number;
  outputPath: string;
  format?: 'bitmap' | 'svg' | 'pdf';
  dpi?: 100 | 200 | 300 | 400 | 600;
  colours?: 'mono' | '16' | '256' | 'display';
  scope?: 'current_sheet' | 'marked_area' | 'all_sheets';
};

const DPI_AUTOMATION_IDS: Record<number, string> = {
  100: '1024',
  200: '1025',
  300: '1026',
  400: '1027',
  600: '1028',
};
const COLOUR_AUTOMATION_IDS: Record<string, string> = {
  mono: '1536',
  '16': '1537',
  '256': '1538',
  display: '1539',
};
const SCOPE_AUTOMATION_IDS: Record<string, string> = {
  marked_area: '512',
  current_sheet: '514',
  all_sheets: '515',
};

async function waitForStableFile(filePath: string, timeoutMs = 20000): Promise<Buffer> {
  const deadline = Date.now() + timeoutMs;
  let prevLen = -1;
  let stableSince = 0;
  while (Date.now() < deadline) {
    try {
      const buf = await fs.readFile(filePath);
      if (buf.length > 0 && buf.length === prevLen) {
        if (!stableSince) stableSince = Date.now();
        if (Date.now() - stableSince >= 250) return buf;
      } else {
        prevLen = buf.length;
        stableSince = 0;
      }
    } catch {
      prevLen = -1;
      stableSince = 0;
    }
    await delay(150);
  }
  throw new Error(`Timed out waiting for exported graphics file: ${filePath}`);
}

/**
 * Hardened output-file path validator: requires absolute non-traversal path inside allowedRoots,
 * rejects symlinks (existing or dangling), verifies existing targets via allowed(), and optionally
 * blocks overwriting protected Proteus project/backup files (.pdsprj, .dsn, .bak.*).
 */
export async function resolveSafeOutputFile(
  rawPath: string,
  opts?: { blockProtected?: boolean },
): Promise<string> {
  if (typeof rawPath !== 'string' || !rawPath.trim()) {
    throw new Error('Output path must be a non-empty string');
  }
  if (!path.isAbsolute(rawPath)) {
    throw new Error(`Output path must be absolute: ${rawPath}`);
  }
  const trimmed = rawPath.trim();
  const rawBase = path.basename(trimmed);
  if (
    !rawBase ||
    rawBase === '.' ||
    rawBase === '..' ||
    trimmed.endsWith(path.sep) ||
    trimmed.endsWith('/')
  ) {
    throw new Error(`Invalid output file basename: ${rawPath}`);
  }
  const abs = path.resolve(trimmed);
  const base = path.basename(abs);
  if (!base || base === '.' || base === '..') {
    throw new Error(`Invalid resolved output file path: ${rawPath}`);
  }
  if (opts?.blockProtected && (/\.(pdsprj|dsn)$/i.test(base) || /\.bak\./i.test(base))) {
    throw new Error(`Refusing to overwrite protected project/backup file: ${base}`);
  }
  const safeDir = await allowedDir(path.dirname(abs));
  const candidate = path.join(safeDir, base);
  try {
    const st = await fs.lstat(candidate);
    if (st.isSymbolicLink()) {
      throw new Error(`Refusing to write through symbolic link: ${candidate}`);
    }
    return await allowed(candidate);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    return candidate;
  }
}

async function convertBmpToPng(bmpPath: string, pngPath: string): Promise<void> {
  // Pass paths via Base64-encoded UTF-8 JSON to prevent PowerShell string/smart-quote injection.
  const payload = Buffer.from(JSON.stringify({ bmpPath, pngPath }), 'utf8').toString('base64');
  const ps = [
    'Add-Type -AssemblyName System.Drawing',
    `$p = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${payload}')) | ConvertFrom-Json`,
    '$img = [System.Drawing.Image]::FromFile($p.bmpPath)',
    'try {',
    '  $img.Save($p.pngPath, [System.Drawing.Imaging.ImageFormat]::Png)',
    '} finally { $img.Dispose() }',
  ].join('; ');
  const res = await run('powershell.exe', ['-NoProfile', '-Command', ps], 25000);
  if (res.code !== 0 || res.timedOut) {
    throw new Error(`BMP->PNG conversion failed: ${res.stderr || res.stdout}`);
  }
}

export async function exportGraphics(opts: ExportGraphicsOptions) {
  const format = opts.format ?? 'bitmap';
  if (format !== 'bitmap' && format !== 'svg' && format !== 'pdf') {
    throw new Error(`Invalid export format "${String(format)}" (expected bitmap|svg|pdf)`);
  }
  const dpi = opts.dpi ?? 300;
  const colours = opts.colours ?? 'display';
  const scope = opts.scope ?? 'current_sheet';
  const safeOut = await resolveSafeOutputFile(opts.outputPath, { blockProtected: true });
  const safeDir = path.dirname(safeOut);
  await fs.mkdir(safeDir, { recursive: true });

  const initial = await inspect(opts.pid, 'dialogs');
  noDialog(initial);
  const targetPid = initial.pid;
  const ext = path.extname(safeOut).toLowerCase();
  const isBmpToPng = format === 'bitmap' && ext === '.png';
  const stagePath =
    format === 'bitmap'
      ? path.join(ARTIFACTS, `export-${id()}.BMP`)
      : path.join(ARTIFACTS, `export-${id()}.${format === 'svg' ? 'SVG' : 'PDF'}`);
  const menuCmd = format === 'bitmap' ? 22 : format === 'svg' ? 28 : 26;
  const dlgPat =
    'Export Bitmap|Export SVG|Export Adobe PDF|Export|Save As|Confirm Save As|保存|export';

  const dlgCtrl = async (
    automationId: string,
    cls: string,
    value?: string,
    expectedExportPath?: string,
  ) => {
    const r = await desktop(value === undefined ? 'invoke' : 'set_value', {
      pid: targetPid,
      scope: 'export',
      dialogPattern: dlgPat,
      expectedExportPath,
      automationId,
      class: cls,
      value,
    });
    if (value !== undefined && !r.verified) {
      throw new Error(`Export dialog readback failed for aid=${automationId}`);
    }
    return r;
  };

  try {
    const exportKeyName =
      format === 'bitmap' ? 'export_bitmap' : format === 'svg' ? 'export_svg' : 'export_pdf';
    const exportKey = getCustomKey(exportKeyName);
    let openedViaKey = false;
    if (exportKey) {
      await keys(exportKey, targetPid);
      const keyDlg = await pollState(
        () => inspect(targetPid, 'dialogs'),
        (s) =>
          s.controls.some(
            (c) => c.type === 'ControlType.Window' && c.enabled && /Export/i.test(c.name),
          ),
        2000,
        100,
      );
      openedViaKey = keyDlg.matched;
    }
    if (!openedViaKey) {
      await desktop('menu', { pid: targetPid, command: menuCmd });
    }
    const dlgOpen = await pollState(
      () => inspect(targetPid, 'dialogs'),
      (s) =>
        s.controls.some(
          (c) => c.type === 'ControlType.Window' && c.enabled && /Export/i.test(c.name),
        ),
      8000,
      120,
    );
    if (!dlgOpen.matched) throw new Error('Export dialog did not open');
    if (format === 'bitmap') {
      await dlgCtrl(SCOPE_AUTOMATION_IDS[scope] ?? '514', 'Button');
      await dlgCtrl(DPI_AUTOMATION_IDS[dpi] ?? '1026', 'Button');
      await dlgCtrl(COLOUR_AUTOMATION_IDS[colours] ?? '1539', 'Button');
      await dlgCtrl('157', 'Button');
      const saveOpen = await pollState(
        () => inspect(targetPid, 'dialogs'),
        (s) =>
          s.controls.some(
            (c) =>
              c.type === 'ControlType.Window' &&
              c.enabled &&
              !/^Export Bitmap$/i.test(c.name) &&
              /Save|Bitmap|Export/i.test(c.name),
          ),
        6000,
        120,
      );
      if (!saveOpen.matched) throw new Error('Save-As bitmap dialog did not open');
      await dlgCtrl('1148', 'Edit', stagePath);
      await dlgCtrl('1', 'Button', undefined, stagePath);
      await delay(200);
      await dlgCtrl('1', 'Button');
    } else {
      await dlgCtrl('157', 'Button').catch(() => {});
      await delay(150);
      await dlgCtrl('1148', 'Edit', stagePath);
      await dlgCtrl('1', 'Button', undefined, stagePath);
      await delay(200);
      await dlgCtrl('1', 'Button').catch(() => {});
    }

    const rawBuf = await waitForStableFile(stagePath, 25000);
    if (isBmpToPng && rawBuf.slice(0, 2).toString('ascii') === 'BM') {
      await convertBmpToPng(stagePath, safeOut);
      await fs.unlink(stagePath).catch(() => {});
    } else {
      await fs.writeFile(safeOut, rawBuf);
      await fs.unlink(stagePath).catch(() => {});
    }
    const finalBuf = await fs.readFile(safeOut);
    return {
      pid: targetPid,
      path: safeOut,
      format,
      dpi: format === 'bitmap' ? dpi : undefined,
      bytes: finalBuf.length,
      sha256: hash(finalBuf),
      convertedFromBmp: isBmpToPng && rawBuf.slice(0, 2).toString('ascii') === 'BM',
      verified: finalBuf.length > 0,
    };
  } catch (e) {
    await keys('{ESC}', targetPid).catch(() => {});
    await delay(100);
    await keys('{ESC}', targetPid).catch(() => {});
    await fs.unlink(stagePath).catch(() => {});
    throw e;
  }
}

export type CalibrateTestbenchOptions = {
  pid?: number;
  testbenchMapPath: string;
  outputPath?: string;
  save?: boolean;
  maxShiftPx?: number;
  tolerancePx?: number;
  compact?: boolean;
};

export async function calibrateTestbench(opts: CalibrateTestbenchOptions) {
  const safeMapPath = await allowed(opts.testbenchMapPath);
  const raw = JSON.parse(await fs.readFile(safeMapPath, 'utf8')) as TestbenchMap;
  if (!raw || !raw.controls || !Array.isArray(raw.probes)) {
    throw new Error(`Invalid testbenchMap JSON at ${safeMapPath}`);
  }
  const scan = await scanCanvas({
    pid: opts.pid,
    icBoxes: false,
    pinTips: false,
    logicDots: false,
    logicControls: true,
    returnImage: false,
  });
  const cal = computeCalibrationOffset(raw.controls, scan.logicControls ?? [], {
    maxShiftPx: opts.maxShiftPx,
    tolerancePx: opts.tolerancePx,
  });
  const shifted: TestbenchMap = JSON.parse(JSON.stringify(raw));
  const clamp = (v: number) => Math.max(0, Math.round(v));
  for (const c of Object.values(shifted.controls)) {
    c.x = clamp(c.x + cal.dx);
    c.y = clamp(c.y + cal.dy);
    if (c.probeX !== undefined) c.probeX = clamp(c.probeX + cal.dx);
    if (c.probeY !== undefined) c.probeY = clamp(c.probeY + cal.dy);
  }
  for (const p of shifted.probes) {
    p.x = clamp(p.x + cal.dx);
    p.y = clamp(p.y + cal.dy);
    if (p.dotX !== undefined) p.dotX = clamp(p.dotX + cal.dx);
    if (p.dotY !== undefined) p.dotY = clamp(p.dotY + cal.dy);
  }
  let savedPath: string | undefined;
  if (opts.outputPath || opts.save) {
    const dest = opts.outputPath ?? safeMapPath;
    savedPath = await resolveSafeOutputFile(dest, { blockProtected: true });
    await fs.mkdir(path.dirname(savedPath), { recursive: true });
    await fs.writeFile(savedPath, JSON.stringify(shifted, null, 2), 'utf8');
  }
  const compact = opts.compact !== false;
  return {
    pid: scan.pid,
    dx: cal.dx,
    dy: cal.dy,
    matchedControls: cal.matched,
    totalControls: cal.total,
    confidence: cal.confidence,
    maxResidualPx: cal.maxResidualPx,
    ...(savedPath ? { savedPath } : {}),
    ...(compact ? {} : { calibratedMap: shifted }),
    verified: true,
  };
}
