import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { ROOT, allowedDir } from '../src/common.js';
import {
  stateFromMenus,
  listComponentProperties,
  cloneProject,
  promoteClone,
  isSandboxProject,
  validateFirmwareFile,
  assertSweepAllowed,
  normalizeExpectedLogic,
  titleMatchesProject,
  pipeline,
  computeTerminalLabelOffset,
  selectPostZoomIcBox,
  normalizeProteusOcrLine,
  parseMemoryDumpLines,
  patLabel,
} from '../src/proteus.js';
import {
  assertSafeCanvasPoint,
  captureCanvasAnchor,
  checkCanvasDrift,
  type Inspection,
} from '../src/desktop.js';

const testRoot = process.env.EDA_MCP_TEST_ROOT || path.join(ROOT, 'examples');

test('stateFromMenus accurately reads Proteus 8.17 English menu states', () => {
  const mk = (runEnabled: boolean, pauseEnabled: boolean, stopEnabled: boolean) => [
    {
      name: 'Start VSM Debugging\tCtrl+F12',
      enabled: true,
      command: 579,
      path: '',
      checked: false,
    },
    {
      name: 'Pause VSM Debugging\tPause',
      enabled: pauseEnabled,
      command: 581,
      path: '',
      checked: false,
    },
    {
      name: 'Stop VSM Debugging\tShift+Pause',
      enabled: stopEnabled,
      command: 582,
      path: '',
      checked: false,
    },
    { name: 'Run Simulation\tF12', enabled: runEnabled, command: 576, path: '', checked: false },
  ];
  assert.equal(stateFromMenus(mk(true, false, false)), 'stopped');
  assert.equal(stateFromMenus(mk(false, true, true)), 'running');
  assert.equal(stateFromMenus(mk(true, false, true)), 'paused');
});

test('listComponentProperties handles 125% DPI slight Y offset and ignores separators', () => {
  const s: Inspection = {
    pid: 1,
    title: 'Edit Component',
    bounds: { x: 0, y: 0, width: 1920, height: 1080 },
    controls: [
      {
        name: 'Part Reference:',
        automationId: '256',
        type: 'ControlType.Text',
        class: 'Static',
        value: null,
        enabled: true,
        offscreen: false,
        x: 643,
        y: 322,
        width: 150,
        height: 24,
      },
      {
        name: 'Component Value:',
        automationId: '512',
        type: 'ControlType.Text',
        class: 'Static',
        value: null,
        enabled: true,
        offscreen: false,
        x: 643,
        y: 350,
        width: 150,
        height: 24,
      },
      {
        name: 'Internal Resistance:',
        automationId: '3328',
        type: 'ControlType.Text',
        class: 'Static',
        value: null,
        enabled: true,
        offscreen: false,
        x: 643,
        y: 418,
        width: 150,
        height: 23,
      },
      {
        name: 'Other Properties:',
        automationId: '1024',
        type: 'ControlType.Text',
        class: 'Static',
        value: null,
        enabled: true,
        offscreen: false,
        x: 643,
        y: 456,
        width: 512,
        height: 16,
      },
      {
        name: '?=VDIVIDER,,B,0,L,-',
        automationId: '2048',
        type: 'ControlType.Text',
        class: 'Static',
        value: null,
        enabled: true,
        offscreen: false,
        x: 1147,
        y: 322,
        width: 2,
        height: 394,
      },
      {
        name: '',
        automationId: '257',
        type: 'ControlType.Edit',
        class: 'Edit',
        value: 'B1',
        enabled: true,
        offscreen: false,
        x: 801,
        y: 322,
        width: 232,
        height: 24,
      },
      {
        name: '',
        automationId: '513',
        type: 'ControlType.Edit',
        class: 'Edit',
        value: '12V',
        enabled: true,
        offscreen: false,
        x: 801,
        y: 350,
        width: 232,
        height: 24,
      },
      {
        name: '',
        automationId: '3329',
        type: 'ControlType.Edit',
        class: 'Edit',
        value: '0.001',
        enabled: true,
        offscreen: false,
        x: 801,
        y: 415,
        width: 232,
        height: 24,
      },
      {
        name: '',
        automationId: '1025',
        type: 'ControlType.Edit',
        class: 'Edit',
        value: 'RINT=1',
        enabled: true,
        offscreen: false,
        x: 643,
        y: 476,
        width: 491,
        height: 172,
      },
    ],
  };
  assert.deepEqual(listComponentProperties(s), [
    { label: 'Part Reference', value: 'B1', automationId: '257', class: 'Edit' },
    { label: 'Component Value', value: '12V', automationId: '513', class: 'Edit' },
    { label: 'Internal Resistance', value: '0.001', automationId: '3329', class: 'Edit' },
    { label: 'Other Properties', value: 'RINT=1', automationId: '1025', class: 'Edit' },
  ]);
});

test('cloneProject defaults to ai_exp subfolder without touching source or double-nesting', async () => {
  await fs.mkdir(testRoot, { recursive: true });
  const src = path.join(testRoot, 'clone_src.pdsprj');
  await fs.writeFile(src, 'proteus-dummy');
  let cloned = '';
  let nested = '';
  try {
    const res = await cloneProject(src, 'ai_exp', false);
    cloned = res.clone;
    assert.equal(path.basename(path.dirname(cloned)), 'ai_exp');
    assert.match(path.basename(cloned), /^clone_src_ai_exp_\d{8}-\d{6}\.pdsprj$/);
    assert.equal(await fs.readFile(cloned, 'utf8'), 'proteus-dummy');
    assert.equal(await fs.readFile(src, 'utf8'), 'proteus-dummy');
    // Cloning a file already inside ai_exp/ must NOT create ai_exp/ai_exp/
    const res2 = await cloneProject(cloned, 'ai_exp2', false);
    nested = res2.clone;
    assert.equal(path.dirname(nested), path.dirname(cloned));
    await assert.rejects(cloneProject(src, '../bad', false), /Invalid suffix/);
    await assert.rejects(cloneProject(path.join(ROOT, 'package.json'), 'ai_exp', false), /outside/);
  } finally {
    await fs.unlink(src).catch(() => {});
    if (cloned) await fs.unlink(cloned).catch(() => {});
    if (nested) await fs.unlink(nested).catch(() => {});
    await fs.rm(path.join(testRoot, 'ai_exp'), { recursive: true, force: true }).catch(() => {});
  }
});

test('assertSafeCanvasPoint guards against auto-pan edges and normalizeExpectedLogic maps values', () => {
  const bounds = { x: -9, y: -9, width: 1938, height: 1038 };
  assert.doesNotThrow(() => assertSafeCanvasPoint(500, 400, bounds));
  assert.throws(() => assertSafeCanvasPoint(170, 400, bounds), /auto-pan/);
  assert.throws(() => assertSafeCanvasPoint(1905, 400, bounds), /auto-pan/);
  assert.throws(() => assertSafeCanvasPoint(500, 140, bounds), /auto-pan/);
  assert.throws(() => assertSafeCanvasPoint(500, 975, bounds), /auto-pan/);
  assert.equal(normalizeExpectedLogic(1), 1);
  assert.equal(normalizeExpectedLogic('HIGH'), 1);
  assert.equal(normalizeExpectedLogic(0), 0);
  assert.equal(normalizeExpectedLogic('LOW'), 0);
  assert.equal(normalizeExpectedLogic('HIZ'), 'HIZ');
  assert.equal(
    titleMatchesProject('ram - Proteus 8 Professional - Schematic Capture', 'ram'),
    true,
  );
  assert.equal(
    titleMatchesProject(
      'ram_ai_exp_20261226-160000 - Proteus 8 Professional - Schematic Capture',
      'ram',
    ),
    false,
  );
  assert.equal(
    titleMatchesProject('8bit computer - Proteus 8 Professional - Schematic Capture', 'pro'),
    false,
  );
  assert.equal(
    titleMatchesProject('8bit computer.pdsprj - Proteus 8 Professional', '8bit computer'),
    true,
  );
});

test('validateFirmwareFile accepts valid HEX/ELF and rejects bad content or paths', async () => {
  await fs.mkdir(testRoot, { recursive: true });
  const goodHex = path.join(testRoot, 'good.hex');
  const badHex = path.join(testRoot, 'bad.hex');
  const goodElf = path.join(testRoot, 'good.elf');
  await fs.writeFile(goodHex, ':00000001FF\n');
  await fs.writeFile(badHex, 'not-intel-hex');
  await fs.writeFile(goodElf, Buffer.from([0x7f, 0x45, 0x4c, 0x46]));
  try {
    const r = await validateFirmwareFile(goodHex);
    assert.equal(r.source, 'direct_file');
    assert.equal(r.sha256.length, 64);
    assert.equal((await validateFirmwareFile(goodElf)).size, 4);
    await assert.rejects(validateFirmwareFile(badHex), /Intel HEX/);
    await assert.rejects(validateFirmwareFile(path.join(ROOT, 'package.json')), /outside/);
  } finally {
    for (const f of [goodHex, badHex, goodElf]) await fs.unlink(f).catch(() => {});
  }
});

test('assertSweepAllowed protects original projects unless explicitly overridden', () => {
  assert.throws(() => assertSweepAllowed('C:/Projects/lab1.pdsprj', false), /Refusing/);
  assert.doesNotThrow(() =>
    assertSweepAllowed('C:/Projects/lab1_ai_exp_20261226-200000.pdsprj', false),
  );
  assert.doesNotThrow(() =>
    assertSweepAllowed('C:/Projects/lab1_ai_sandbox_20261226-200000.pdsprj', false),
  );
  assert.doesNotThrow(() => assertSweepAllowed('C:/Projects/lab1.pdsprj', true));
});

test('two-tier sandbox: cloneProject destDir/module mode, isSandboxProject, and promoteClone with backup', async () => {
  await fs.mkdir(testRoot, { recursive: true });
  const src = path.join(testRoot, 'main_cpu.pdsprj');
  const subDir = path.join(testRoot, 'nested_sandbox');
  await fs.writeFile(src, 'original-v1');
  let modClone = '';
  let backupPath = '';
  try {
    assert.equal(isSandboxProject(src), false);
    const resolvedSub = await allowedDir(subDir);
    assert.ok(resolvedSub.endsWith('nested_sandbox'));
    await assert.rejects(allowedDir(path.join(ROOT, 'new_outside_dir')), /outside/);

    const res = await cloneProject(src, 'ai_exp', false, subDir, 'module');
    modClone = res.clone;
    assert.equal(res.mode, 'module');
    assert.match(path.basename(modClone), /^main_cpu_ai_sandbox_\d{8}-\d{6}\.pdsprj$/);
    assert.equal(isSandboxProject(modClone), true);

    await fs.writeFile(modClone, 'upgraded-v2');
    await assert.rejects(promoteClone(src, modClone), /not recognized as a clone/);
    const promoted = await promoteClone(modClone, src);
    backupPath = promoted.backup ?? '';
    assert.equal(promoted.verified, true);
    assert.ok(backupPath.includes('.bak.'));
    assert.equal(await fs.readFile(backupPath, 'utf8'), 'original-v1');
    assert.equal(await fs.readFile(src, 'utf8'), 'upgraded-v2');
  } finally {
    await fs.unlink(src).catch(() => {});
    if (modClone) await fs.unlink(modClone).catch(() => {});
    if (backupPath) await fs.unlink(backupPath).catch(() => {});
    await fs.rm(subDir, { recursive: true, force: true }).catch(() => {});
  }
});

test('captureCanvasAnchor and checkCanvasDrift detect uniform canvas shift', () => {
  const before = [
    { x: 200, y: 300, width: 80, height: 120, centerX: 240, centerY: 360 },
    { x: 400, y: 300, width: 60, height: 90, centerX: 430, centerY: 345 },
  ];
  const anchor = captureCanvasAnchor(before);
  assert.equal(anchor.length, 2);
  const stable = checkCanvasDrift(anchor, before);
  assert.equal(stable.drifted, false);
  assert.equal(stable.matchedCount, 2);
  const shifted = before.map((b) => ({ ...b, x: b.x + 18, y: b.y - 6 }));
  const drift = checkCanvasDrift(anchor, shifted, 3);
  assert.equal(drift.drifted, true);
  assert.equal(drift.dx, 18);
  assert.equal(drift.dy, -6);
});

test('pipeline rejects empty or oversized step arrays and supports wait step', async () => {
  await assert.rejects(pipeline({ steps: [] }), /1\.\.60/);
  await assert.rejects(
    pipeline({ steps: Array.from({ length: 61 }, () => ({ tool: 'status' as const })) }),
    /1\.\.60/,
  );
  const waitRes = await pipeline({ steps: [{ tool: 'wait', args: { ms: 15 } }] });
  assert.equal(waitRes.ok, true);
  assert.equal(waitRes.completed, 1);
  const badView = await pipeline({ steps: [{ tool: 'view', args: { action: 'invalid' } }] });
  assert.equal(badView.ok, false);
  assert.equal(badView.failedAt, 0);
  const badSheet = await pipeline({
    steps: [{ tool: 'setup_sheet', args: { preset: 'A5' } }],
  });
  assert.equal(badSheet.ok, false);
  assert.equal(badSheet.failedAt, 0);
  const badSave = await pipeline({
    steps: [
      {
        tool: 'save_project',
        args: { file: path.join(testRoot, 'orig.pdsprj'), allowOriginal: 'false' },
      },
    ],
  });
  assert.equal(badSave.ok, false);
  assert.match(badSave.results[0].error, /boolean/);
  const badOpen = await pipeline({
    steps: [
      {
        tool: 'open_project',
        args: { file: path.join(testRoot, 'a.pdsprj'), closeExisting: 'false' },
      },
    ],
  });
  assert.equal(badOpen.ok, false);
  assert.match(badOpen.results[0].error, /boolean/);
  const badSim = await pipeline({
    steps: [{ tool: 'simulation', args: { action: 'run' } }],
  });
  assert.equal(badSim.ok, false);
  assert.match(badSim.results[0].error, /start\|pause\|stop\|status/);
  const badWait = await pipeline({
    steps: [{ tool: 'wait', args: { ms: 'abc' } }],
  });
  assert.equal(badWait.ok, false);
  assert.match(badWait.results[0].error, /finite/);
});

test('selectPostZoomIcBox picks centered IC with matching pins after zoom instead of stale index', () => {
  const boxes = [
    {
      x: 200,
      y: 200,
      width: 100,
      height: 160,
      centerX: 250,
      centerY: 280,
      pins: { left: [{ x: 188, y: 220 }], right: [], top: [], bottom: [] },
    },
    {
      x: 910,
      y: 440,
      width: 100,
      height: 160,
      centerX: 960,
      centerY: 520,
      pins: {
        left: [
          { x: 898, y: 460 },
          { x: 898, y: 472 },
          { x: 898, y: 484 },
          { x: 898, y: 496 },
        ],
        right: [],
        top: [],
        bottom: [],
      },
    },
  ];
  const picked = selectPostZoomIcBox(boxes, { width: 1920, height: 1080 }, 'left', 4, 100 / 160);
  assert.equal(picked?.centerX, 960);
});

test('v2.4 normalizeProteusOcrLine, parseMemoryDumpLines, and patLabel input validation', async () => {
  assert.equal(
    normalizeProteusOcrLine('Logi c contention(s) detected on net RAM 02 .'),
    'Logic contention(s) detected on net RAM_D2.',
  );
  assert.equal(
    normalizeProteusOcrLine('LO ic contention(s) detected on net BUSO.'),
    'Logic contention(s) detected on net BUS0.',
  );
  const mem = parseMemoryDumpLines([
    'Memory Contents - U7',
    '0000: A5 00 1F FF',
    '0010: 42',
    '0020: 00 01 02 03 04 05 06 07 08 09 0A 0B 0C 0D 0E 0F AA',
  ]);
  assert.deepEqual(mem['0x0000'], '0xA5');
  assert.deepEqual(mem['0x0010'], '0x42');
  assert.deepEqual(mem['0x002F'], '0x0F');
  assert.equal(mem['0x0030'], undefined);
  await assert.rejects(
    patLabel('00000000-0000-4000-8000-000000000000', { propertyString: '' }),
    /propertyString/,
  );
  await assert.rejects(
    patLabel('00000000-0000-4000-8000-000000000000', {
      propertyString: 'NET=BUS#',
      applyTo: 'On Click',
    }),
    /1\.\.40 target points/,
  );
});

test('v2.3 computeTerminalLabelOffset scales proportionally with gridPitchPx and listComponentProperties reads ComboBox Initial State', () => {
  assert.deepEqual(computeTerminalLabelOffset('default', 5), { dx: -4, dy: 0 });
  assert.deepEqual(computeTerminalLabelOffset('mirror_x', 12), { dx: 9, dy: 0 });
  assert.deepEqual(computeTerminalLabelOffset('rotate_cw', 11.7), { dx: 0, dy: 9 });
  assert.deepEqual(computeTerminalLabelOffset('rotate_ccw', 11.7), { dx: 0, dy: -9 });
  const comboDialog: Inspection = {
    pid: 1,
    title: 'Edit Component',
    bounds: { x: 0, y: 0, width: 1920, height: 1080 },
    controls: [
      {
        name: 'Initial State:',
        automationId: '3000',
        type: 'ControlType.Text',
        class: 'Static',
        value: null,
        enabled: true,
        offscreen: false,
        x: 640,
        y: 410,
        width: 120,
        height: 22,
      },
      {
        name: '',
        automationId: '3001',
        type: 'ControlType.ComboBox',
        class: 'ComboBox',
        value: 'High',
        enabled: true,
        offscreen: false,
        x: 780,
        y: 408,
        width: 180,
        height: 24,
      },
    ],
  };
  assert.deepEqual(listComponentProperties(comboDialog), [
    { label: 'Initial State', value: 'High', automationId: '3001', class: 'ComboBox' },
  ]);
});
