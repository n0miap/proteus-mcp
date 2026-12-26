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
  ARTIFACTS,
} from './common.js';
import {
  desktop,
  inspect,
  screenshot,
  scanCanvas,
  keys,
  Control,
  Inspection,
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
import { expandLayout, validateSignalPlan } from './layout.js';
import { pollState } from './poll.js';
import { checkArtifact } from './keil.js';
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
        c.class === 'Edit' &&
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
const SANDBOX_TITLE_RE = /_ai_(exp|sandbox)_|_ram_opt_|_sandbox_/i;
const RECOVERY_DIALOG_RE = /recover|auto[- ]?save|backup|restore|crash|unsaved/i;

export function titleMatchesProject(title: string | undefined, baseName: string): boolean {
  if (!title || !baseName) return false;
  const trimmed = title.trim();
  const ideIdx = trimmed.search(/\s+-\s+Proteus\b/i);
  const projectPart = (ideIdx >= 0 ? trimmed.slice(0, ideIdx) : trimmed).trim();
  if (!projectPart) return false;
  const stem = path.basename(projectPart).replace(/\.(pdsprj|dsn)$/i, '').trim();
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
      let res = await closeWindow(w.pid, false).catch(() => ({ closed: false, pid: w.pid, method: 'wm_close' }));
      if (!res.closed && isSandboxWin) {
        res = await closeWindow(w.pid, true).catch(() => ({ closed: false, pid: w.pid, method: 'force' }));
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
        const textBlob = insideModal
          .map((c) => `${c.name || ''} ${c.value || ''}`)
          .join(' ');
        if (RECOVERY_DIALOG_RE.test(modalDlg.name || '') || RECOVERY_DIALOG_RE.test(textBlob)) {
          if (autoRecovery === 'prompt') {
            recoveryDialogPrompt = modalDlg.name || 'Auto-Recovery';
            return cur;
          }
          const btnPattern =
            autoRecovery === 'no' ? /^(&?No|否|Cancel)$/i : /^(&?Yes|&?OK|是)$/i;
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
export async function saveProject(file: string, pid?: number, allowOriginal = false) {
  file = await allowed(file);
  if (!isSandboxProject(file) && !allowOriginal) {
    throw new Error(
      'Refusing to overwrite original project directly; work on a clone/sandbox (*_ai_exp_* or *_ai_sandbox_*) and use proteus_promote_clone, or pass allowOriginal: true after explicit user confirmation',
    );
  }
  const s = await inspect(pid);
  noDialog(s);
  if (projects.get(s.pid) !== file)
    throw new Error(
      'Open this exact project or verify its firmware through this MCP session before saving',
    );
  if (!(s.title ?? '').includes(path.basename(file, path.extname(file))))
    throw new Error('Active project title changed');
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
      (m) =>
        m.enabled &&
        (m.path.toLowerCase() === q || m.name.toLowerCase() === q),
    );
    if (!matches.length) {
      matches = normalized.filter(
        (m) =>
          m.enabled &&
          (m.path.toLowerCase().includes(q) || m.name.toLowerCase().includes(q)),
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
export async function logs(pid?: number, openSimLog = false) {
  if (!openSimLog) {
    const s = await inspect(pid);
    return {
      pid: s.pid,
      source: 'accessible_window_text',
      complete: false,
      lines: s.controls.map((c) => c.value || c.name).filter(Boolean),
      note: 'Pass openSimLog: true to open and read the Proteus Simulation Log dialog directly.',
    };
  }
  const initial = await inspect(pid, 'dialogs');
  noDialog(initial);
  const targetPid = initial.pid;
  const all = await menus(targetPid);
  const simLogMenu = all.find(
    (m) => m.enabled && /Simulation Log|仿真日志/i.test(cleanMenuName(m.path)),
  );
  if (!simLogMenu) {
    throw new Error('Simulation Log menu item not found or disabled (run simulation first)');
  }
  await desktop('menu', { pid: targetPid, command: simLogMenu.command });
  const opened = await pollState(
    () => inspect(targetPid, 'dialogs'),
    (s) => s.controls.some((c) => c.enabled && c.class === '#32770'),
    1500,
    60,
  );
  if (!opened.matched) {
    return {
      pid: targetPid,
      source: 'simulation_log_dialog',
      complete: false,
      lineCount: 0,
      errorCount: 0,
      warningCount: 0,
      errors: [],
      warnings: [],
      lines: [],
      note: 'Simulation Log dialog did not open within 1500ms',
    };
  }
  const dlgWin = opened.value.controls.find((c) => c.enabled && c.class === '#32770')!;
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
  const uniqueLines = [...new Set(rawLines)];
  await keys('{ESC}', targetPid).catch(() => {});
  const errors = uniqueLines.filter((l) => /\b(error|fatal|failed|contention)\b/i.test(l));
  const warnings = uniqueLines.filter((l) => /\b(warn|warning|floating|unconnected)\b/i.test(l));
  return {
    pid: targetPid,
    source: 'simulation_log_dialog',
    complete: true,
    dialogTitle: dlgWin.name,
    lineCount: uniqueLines.length,
    errorCount: errors.length,
    warningCount: warnings.length,
    errors,
    warnings,
    lines: uniqueLines.slice(0, 120),
  };
}
export async function labelWires(
  snapshotId: string,
  items: { x: number; y: number; label: string }[],
  settleMs = 50,
) {
  if (!items.length || items.length > 30) throw new Error('Expected 1..30 wire labels');
  const s = snapshotTarget(snapshotId);
  noDialog(await inspect(s.pid, 'dialogs'));
  await desktop('click_control', {
    pid: s.pid,
    name: 'Wire Label Mode',
    automationId: 'Item 4099',
  });
  try {
    return await labelPoints(
      snapshotId,
      items.map((it) => ({ ...it, double: false })),
      { dialogPattern: 'Wire Label|Label|标号', settleMs },
    );
  } finally {
    await desktop('click_control', {
      pid: s.pid,
      name: 'Selection Mode',
      automationId: 'Item 4096',
    }).catch(() => {});
  }
}

export { parseSdf, auditNetlist } from './netlist.js';
import { parseSdf, auditNetlist, exportMenu, verifyConnections } from './netlist.js';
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
  const selected = exportMenu(await menus(pid));
  await desktop('menu', { pid, command: selected.command });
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
  return { ...parsed, sdfPath: destination, sha256: hash(data) };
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

export async function auditCircuit(pid?: number) {
  const netlist = await exportNetlist(pid);
  return {
    ...auditNetlist(netlist),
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
        throw new Error(`Sheet size value verification failed (width=${wRes.value}, height=${hRes.value})`);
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

export type DeleteItem =
  | { kind: 'point'; x: number; y: number }
  | { kind: 'box'; x: number; y: number; toX: number; toY: number; steps?: number };

export async function deleteItems(
  snapshotId: string,
  items: DeleteItem[],
  opts: { settleMs?: number; rescanAfter?: boolean; verify?: boolean } = {},
) {
  if (!items.length || items.length > 40) throw new Error('Expected 1..40 delete items');
  const s = snapshotTarget(snapshotId);
  for (const item of items) {
    checkPoint(item.x, item.y, s.bounds);
    if (item.kind === 'box') checkPoint(item.toX, item.toY, s.bounds);
  }
  noDialog(await inspect(s.pid, 'dialogs'));
  await desktop('click_control', {
    pid: s.pid,
    name: 'Selection Mode',
    automationId: 'Item 4096',
  });
  const settleMs = opts.settleMs ?? 55;
  let deleted = 0;
  let failedAt = -1;
  let failure: string | undefined;
  const chunkSize = 18; // 18 * 2 = 36 actions <= 40
  for (let start = 0; start < items.length; start += chunkSize) {
    const slice = items.slice(start, start + chunkSize);
    const actions: BatchAction[] = [];
    for (const item of slice) {
      if (item.kind === 'point') {
        actions.push({ kind: 'click', x: item.x, y: item.y, button: 'left', double: false });
      } else {
        actions.push({
          kind: 'drag',
          x: item.x,
          y: item.y,
          toX: item.toX,
          toY: item.toY,
          button: 'left',
          steps: item.steps ?? 6,
        });
      }
      actions.push({ kind: 'key', keys: PROTEUS_KEY_MAP.delete });
    }
    const res = await batch(snapshotId, actions, settleMs, false, { returnImage: false });
    deleted += Math.floor((res.completed ?? 0) / 2);
    if (res.partial) {
      failedAt = start + Math.floor((res.completed ?? 0) / 2);
      failure = res.failure;
      break;
    }
  }
  await keys('{ESC}', s.pid).catch(() => {});
  const out: any = {
    snapshotId,
    deleted,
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
  items: PlaceTerminalItem[];
  pickupPoint?: { x: number; y: number };
  settleMs?: number;
  guardCanvasEdge?: boolean;
  rescanAfter?: boolean;
  verify?: boolean;
};

function defaultPickupPoint(bounds: Inspection['bounds']) {
  return {
    x: Math.max(220, Math.min(bounds.width - 80, Math.round(bounds.width * 0.52))),
    y: Math.max(180, Math.min(bounds.height - 120, Math.round(bounds.height * 0.28))),
  };
}

export async function placeTerminals(snapshotId: string, opts: PlaceTerminalsOptions) {
  const items = opts.items;
  if (!items.length || items.length > 50) throw new Error('Expected 1..50 terminal items');
  const s = snapshotTarget(snapshotId);
  const terminalType = opts.terminalType ?? 'DEFAULT';
  const orientation: Orientation = opts.orientation ?? 'default';
  const guardEdge = opts.guardCanvasEdge !== false;
  const pickup = opts.pickupPoint ?? defaultPickupPoint(s.bounds);
  const defOffX = orientation === 'mirror_x' ? 6 : orientation === 'default' ? -6 : 0;
  const defOffY = orientation === 'rotate_cw' ? 6 : orientation === 'rotate_ccw' ? -6 : 0;
  if (guardEdge) {
    assertSafeCanvasPoint(pickup.x, pickup.y, s.bounds);
    for (const it of items) assertSafeCanvasPoint(it.x, it.y, s.bounds);
  } else {
    checkPoint(pickup.x, pickup.y, s.bounds);
    for (const it of items) checkPoint(it.x, it.y, s.bounds);
  }
  for (const it of items) {
    if (typeof it.label === 'string' && it.label.trim().length > 0) {
      checkPoint(it.x + (it.labelOffsetX ?? defOffX), it.y + (it.labelOffsetY ?? defOffY), s.bounds);
    }
  }
  noDialog(await inspect(s.pid, 'dialogs'));
  await desktop('click_control', {
    pid: s.pid,
    name: 'Terminals Mode',
    automationId: 'Item 4112',
  });
  await desktop('click_control', {
    pid: s.pid,
    name: terminalType,
    type: 'ControlType.ListItem',
  });
  let orientationApplied = false;
  let placed = 0;
  let failedAt = -1;
  let failure: string | undefined;
  try {
    if (orientation !== 'default') {
      await desktop('click_control', { pid: s.pid, ...ORIENTATION_CONTROLS[orientation].apply });
      orientationApplied = true;
    }
    const settleMs = opts.settleMs ?? 55;
    const chunkSize = 18;
    for (let start = 0; start < items.length; start += chunkSize) {
      const slice = items.slice(start, start + chunkSize);
      const actions: BatchAction[] = [];
      for (const it of slice) {
        actions.push({ kind: 'click', x: pickup.x, y: pickup.y, button: 'left', double: false });
        actions.push({ kind: 'click', x: it.x, y: it.y, button: 'left', double: false });
      }
      const res = await batch(snapshotId, actions, settleMs, false, { returnImage: false });
      placed += Math.floor((res.completed ?? 0) / 2);
      if (res.partial) {
        failedAt = start + Math.floor((res.completed ?? 0) / 2);
        failure = res.failure;
        break;
      }
    }
  } finally {
    await keys('{ESC}', s.pid).catch(() => {});
    if (orientationApplied && orientation !== 'default') {
      await desktop('click_control', {
        pid: s.pid,
        ...ORIENTATION_CONTROLS[orientation].reset,
      }).catch(() => {});
    }
    await desktop('click_control', {
      pid: s.pid,
      name: 'Selection Mode',
      automationId: 'Item 4096',
    }).catch(() => {});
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
        })),
        { dialogPattern: 'Terminal|Label|标号', settleMs: opts.settleMs ?? 50 },
      );
      labeled = lblRes.labeled ?? 0;
      labelResults = lblRes.results;
      if (lblRes.failedAt !== -1) {
        failedAt = toLabel[lblRes.failedAt]?.idx ?? lblRes.failedAt;
        failure = lblRes.results?.[lblRes.failedAt]?.error ?? 'Terminal labeling failed';
      }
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
  const pickup = opts.pickupPoint ?? defaultPickupPoint(s.bounds);
  if (guardEdge) {
    assertSafeCanvasPoint(pickup.x, pickup.y, s.bounds);
    for (const it of items) assertSafeCanvasPoint(it.x, it.y, s.bounds);
  } else {
    checkPoint(pickup.x, pickup.y, s.bounds);
    for (const it of items) checkPoint(it.x, it.y, s.bounds);
  }
  const toToggle = items
    .map((it, idx) => ({ it, idx }))
    .filter(({ it }) => it.toggleOffsetX !== undefined || it.toggleOffsetY !== undefined);
  for (const { it } of toToggle) {
    checkPoint(it.x + (it.toggleOffsetX ?? 0), it.y + (it.toggleOffsetY ?? 0), s.bounds);
  }
  noDialog(await inspect(s.pid, 'dialogs'));
  await desktop('click_control', {
    pid: s.pid,
    name: 'Component Mode',
    automationId: 'Item 4097',
  });
  const devList = deviceItems(await inspect(s.pid, 'devices'));
  let picked = false;
  if (!devList.some((d) => d.name.toLowerCase() === opts.device.toLowerCase())) {
    if (opts.autoPick === false) {
      throw new Error(`Device "${opts.device}" is not in DEVICES list and autoPick=false`);
    }
    const pickRes = await pickDevices(s.pid, [opts.device]);
    if (!pickRes.verified) {
      throw new Error(
        (pickRes as any).error || `Failed to pick device "${opts.device}" in Proteus`,
      );
    }
    picked = true;
  }
  await desktop('click_control', {
    pid: s.pid,
    name: opts.device,
    type: 'ControlType.ListItem',
  });
  let orientationApplied = false;
  let placed = 0;
  let failedAt = -1;
  let failure: string | undefined;
  try {
    if (orientation !== 'default') {
      await desktop('click_control', { pid: s.pid, ...ORIENTATION_CONTROLS[orientation].apply });
      orientationApplied = true;
    }
    const settleMs = opts.settleMs ?? 55;
    const chunkSize = 18;
    for (let start = 0; start < items.length; start += chunkSize) {
      const slice = items.slice(start, start + chunkSize);
      const actions: BatchAction[] = [];
      for (const it of slice) {
        actions.push({ kind: 'click', x: pickup.x, y: pickup.y, button: 'left', double: false });
        actions.push({ kind: 'click', x: it.x, y: it.y, button: 'left', double: false });
      }
      const res = await batch(snapshotId, actions, settleMs, false, { returnImage: false });
      placed += Math.floor((res.completed ?? 0) / 2);
      if (res.partial) {
        failedAt = start + Math.floor((res.completed ?? 0) / 2);
        failure = res.failure;
        break;
      }
    }
  } finally {
    await keys('{ESC}', s.pid).catch(() => {});
    if (orientationApplied && orientation !== 'default') {
      await desktop('click_control', {
        pid: s.pid,
        ...ORIENTATION_CONTROLS[orientation].reset,
      }).catch(() => {});
    }
    await desktop('click_control', {
      pid: s.pid,
      name: 'Selection Mode',
      automationId: 'Item 4096',
    }).catch(() => {});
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
    const tRes = await batch(snapshotId, toggleActions, opts.settleMs ?? 80, false, {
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

export type SimTestStep = {
  name: string;
  actions?: (
    | { kind: 'click'; x: number; y: number; button?: 'left' | 'right'; double?: boolean }
    | { kind: 'wait'; ms: number }
    | { kind: 'key'; key: ProteusKey }
  )[];
  waitMs?: number;
  expect?: Record<string, 0 | 1 | 'HIGH' | 'LOW' | 'HIZ'>;
  maxContention?: number;
};

export type SimTestOptions = {
  pid?: number;
  snapshotId?: string;
  ensureRunning?: boolean;
  stopAfter?: boolean;
  probes: ProbePoint[];
  steps: SimTestStep[];
};

export function normalizeExpectedLogic(v: 0 | 1 | 'HIGH' | 'LOW' | 'HIZ'): 0 | 1 | 'HIZ' {
  if (v === 'HIGH' || v === 1) return 1;
  if (v === 'LOW' || v === 0) return 0;
  return 'HIZ';
}

export async function simTest(opts: SimTestOptions) {
  if (!opts.probes.length || opts.probes.length > 32) throw new Error('Expected 1..32 probes');
  if (!opts.steps.length || opts.steps.length > 20) throw new Error('Expected 1..20 test steps');
  let targetPid = opts.pid;
  let activeSnapshotId = opts.snapshotId;
  if (activeSnapshotId) {
    targetPid = snapshotTarget(activeSnapshotId).pid;
  }
  const status = await simulation('status', targetPid, false);
  targetPid = status.pid;
  let startedByTest = false;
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
      const waitMs = step.waitMs ?? 150;
      if (waitMs > 0) await delay(waitMs);
      const scan = await scanCanvas({
        pid: targetPid,
        icBoxes: false,
        pinTips: false,
        logicDots: true,
        probePoints: opts.probes,
        returnImage: false,
      });
      currentSnapshotId = scan.snapshotId;
      const yellow = scan.logicDots?.yellowContention ?? 0;
      const maxContention = step.maxContention ?? 0;
      const mismatches: { probe: string; expected: 0 | 1 | 'HIZ'; actual: any }[] = [];
      if (step.expect) {
        for (const [probeName, expRaw] of Object.entries(step.expect)) {
          const expected = normalizeExpectedLogic(expRaw);
          const actual = scan.probeValues?.[probeName] ?? 'UNKNOWN';
          if (actual !== expected) {
            mismatches.push({ probe: probeName, expected, actual });
          }
        }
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
        probes: scan.probeValues ?? {},
        ...(mismatches.length ? { mismatches } : {}),
      });
    }
  } finally {
    if (opts.stopAfter && (startedByTest || status.state === 'running')) {
      await simulation('stop', targetPid, false).catch(() => {});
    }
  }
  const passedSteps = stepResults.filter((s) => s.passed).length;
  return {
    pid: targetPid,
    snapshotId: currentSnapshotId,
    passed: passedSteps === opts.steps.length && stepResults.length === opts.steps.length,
    totalSteps: opts.steps.length,
    passedSteps,
    failedSteps: opts.steps.length - passedSteps,
    steps: stepResults,
  };
}
