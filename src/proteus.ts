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
  keys,
  Control,
  Inspection,
  batch,
  snapshotTarget,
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
  return { ...result, receipt: await record('simulation', result) };
}
const projects = new Map<number, string>();
export async function openProteus(file: string) {
  file = await allowed(file);
  if (!/\.(pdsprj|dsn)$/i.test(file)) throw new Error('Expected Proteus project');
  const pid = await launch(config.proteusExe, [file], path.dirname(file));
  const opened = await pollState(
    async () => {
      try {
        try {
          return await inspect(pid);
        } catch (e) {
          if (!/Expected one visible .*found 0/.test(String(e))) throw e;
          return await inspect();
        }
      } catch (e) {
        if (/Expected one visible .*found 0/.test(String(e))) return null;
        throw e;
      }
    },
    (s) => !!s && (s.title ?? '').includes(path.basename(file, path.extname(file))),
    // Cold starts can spend more than eight seconds loading Proteus before the title appears.
    30000,
    100,
  );
  if (opened.matched && opened.value) {
    projects.set(opened.value.pid, file);
    return {
      file,
      pid: opened.value.pid,
      verified: true,
      title: opened.value.title,
      verification: 'window_title_after_launch',
    };
  }
  return { file, pid, verified: false, note: 'Project launch requested; inspect UI for dialogs.' };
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
  const backup = file + '.bak.' + id();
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
  settleMs = 80,
) {
  if (!items.length || items.length > 30) throw new Error('Expected 1..30 wire labels');
  const s = snapshotTarget(snapshotId);
  noDialog(await inspect(s.pid, 'dialogs'));
  await desktop('click_control', {
    pid: s.pid,
    name: 'Wire Label Mode',
    automationId: 'Item 4099',
  });
  const results: { x: number; y: number; label: string; applied: boolean; error?: string }[] = [];
  for (const item of items) {
    try {
      const clickRes = await desktop('click', {
        pid: s.pid,
        x: item.x,
        y: item.y,
        button: 'left',
        double: false,
        expectedX: s.bounds.x,
        expectedY: s.bounds.y,
        expectedWidth: s.bounds.width,
        expectedHeight: s.bounds.height,
      });
      if (!clickRes?.inputSent || clickRes?.partial || clickRes?.failure) {
        results.push({
          ...item,
          applied: false,
          error: clickRes?.failure || 'Click input failed',
        });
        break;
      }
      const opened = await pollState(
        () => inspect(s.pid, 'dialogs'),
        (d) => d.controls.some((c) => c.class === '#32770' && c.enabled),
        1200,
        40,
      );
      const labelDlg = opened.value.controls.find((c) => c.class === '#32770' && c.enabled);
      if (!opened.matched || !labelDlg) {
        results.push({
          ...item,
          applied: false,
          error: 'Edit Wire Label dialog did not open (missed wire?)',
        });
        continue;
      }
      if (!/Wire Label|Label|标号/i.test(labelDlg.name || '')) {
        results.push({
          ...item,
          applied: false,
          error: `Unexpected dialog "${labelDlg.name}" instead of Edit Wire Label`,
        });
        await keys('{ESC}', s.pid).catch(() => {});
        break;
      }
      await desktop('text', { pid: s.pid, text: item.label });
      await keys('{ENTER}', s.pid);
      const closed = await pollState(
        () => inspect(s.pid, 'dialogs'),
        (d) => dialogsClosed(d),
        1000,
        40,
      );
      if (!closed.matched) {
        await keys('{ESC}', s.pid).catch(() => {});
        results.push({
          ...item,
          applied: false,
          error: 'Edit Wire Label dialog did not close after Enter',
        });
        break;
      }
      if (settleMs > 0) await delay(settleMs);
      results.push({ ...item, applied: true });
    } catch (e) {
      results.push({
        ...item,
        applied: false,
        error: e instanceof Error ? e.message : String(e),
      });
      await keys('{ESC}', s.pid).catch(() => {});
      break;
    }
  }
  await desktop('click_control', {
    pid: s.pid,
    name: 'Selection Mode',
    automationId: 'Item 4096',
  }).catch(() => {});
  return {
    snapshotId,
    labeled: results.filter((r) => r.applied).length,
    total: items.length,
    results,
  };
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
) {
  file = await allowed(file);
  if (!/\.(pdsprj|dsn)$/i.test(file)) throw new Error('Expected .pdsprj or .dsn project file');
  const effectiveSuffix = mode === 'module' && suffix === 'ai_exp' ? 'ai_sandbox' : suffix;
  if (!/^[a-zA-Z0-9_-]{1,32}$/.test(effectiveSuffix))
    throw new Error('Invalid suffix; use 1..32 alphanumeric, underscore, or hyphen characters');
  const ext = path.extname(file);
  const base = path.basename(file, ext);
  let targetDir = path.dirname(file);
  if (destDir) {
    targetDir = await allowedDir(destDir);
    await fs.mkdir(targetDir, { recursive: true });
  }
  const dest = path.join(targetDir, `${base}_${effectiveSuffix}_${formatTimestamp()}${ext}`);
  await fs.copyFile(file, dest, fsConstants.COPYFILE_EXCL);
  if (!openAfter) return { source: file, clone: dest, mode };
  const opened = await openProteus(dest);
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
