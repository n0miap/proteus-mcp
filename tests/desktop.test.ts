import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { desktop, closeDesktopHelper } from '../src/desktop.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import { ROOT, run } from '../src/common.js';
after(closeDesktopHelper);
test('persistent JSON preserves empty and one-element arrays', async () => {
  assert.deepEqual(await desktop('array_probe', { empty: true }), []);
  assert.deepEqual(await desktop('array_probe'), [{ name: '中文' }]);
  assert.deepEqual(await desktop('array_probe', { text: '中文 路径' }), [{ name: '中文 路径' }]);
});
test('native mutex is released between requests and oneshot can coexist with idle persistent helper', async () => {
  const r = await desktop('mutex_probe');
  assert.equal(r.acquired, true);
  process.env.EDA_MCP_HELPER = 'oneshot';
  try {
    assert.equal((await desktop('mutex_probe')).acquired, true);
  } finally {
    delete process.env.EDA_MCP_HELPER;
  }
  assert.equal((await desktop('mutex_probe')).acquired, true);
});
test('PowerShell single click and single-element batch remain arrays without GUI input', async () => {
  for (const mode of ['persistent', 'oneshot']) {
    process.env.EDA_MCP_HELPER = mode;
    try {
      const single = await desktop('click', { dryRun: true, x: 1, y: 2 });
      assert.equal(single.count, 1);
      assert.equal(single.helperMode, mode);
      const batch = await desktop('batch', {
        dryRun: true,
        actions: [{ kind: 'click', x: 1, y: 2 }],
      });
      assert.equal(batch.count, 1);
      assert.equal(single.inputSent, false);
      assert.equal(batch.inputSent, false);
      await assert.rejects(
        desktop('batch', { dryRun: true, actions: [] }),
        /Expected 1..40 actions/,
      );
    } finally {
      delete process.env.EDA_MCP_HELPER;
    }
  }
});
test('double-click guard applies only to nearby same-button clicks within time window', async () => {
  const base = {
    x: 100,
    y: 100,
    button: 'left',
    previousX: 100,
    previousY: 100,
    previousButton: 'left',
    elapsed: 100,
    width: 4,
    height: 4,
    doubleTime: 500,
  };
  assert.equal((await desktop('guard_probe', base)).waitMs, 401);
  for (const change of [{ x: 103 }, { y: 103 }, { button: 'right' }, { elapsed: 501 }])
    assert.equal((await desktop('guard_probe', { ...base, ...change })).waitMs, 0);
  assert.ok((await desktop('guard_probe', { ...base, x: 102 })).waitMs > 0);
});
test('native bitmap check detects fully black and even one non-black pixel', async () => {
  const r = await desktop('black_probe');
  assert.equal(r.black, true);
  assert.equal(r.nonBlack, false);
});
test('desktop script parses and inspect uses cached fields and a generic list', async () => {
  const script = await fs.readFile(path.join(ROOT, 'scripts/desktop.ps1'), 'utf8');
  assert.match(script, /\$c=\$el\.Cached/);
  assert.match(script, /\$items = \[Collections.Generic.List\[object\]\]/);
  for (const field of [
    'Name',
    'AutomationId',
    'ControlType',
    'ClassName',
    'IsEnabled',
    'IsOffscreen',
    'BoundingRectangle',
    'NativeWindowHandle',
  ])
    assert.ok(script.includes("'" + field + "'"));
  const command =
    "$t=$null;$e=$null;[void][System.Management.Automation.Language.Parser]::ParseFile('scripts/desktop.ps1',[ref]$t,[ref]$e);if($e.Count){$e|Out-String|Write-Error;exit 1}";
  const r = await run('powershell.exe', ['-NoProfile', '-Command', command]);
  assert.equal(r.code, 0, r.stderr);
});
test('native DPI initialization runs before coordinate queries', async () => {
  const r = await desktop('dpi_probe');
  assert.equal(r.dpiAware, true);
  assert.ok(r.width > 0 && r.height > 0);
});
test('ScanCanvas detects deduplicated IC box, pin tips, bubble pins, logicControls, gridPitchPx, blue/red/yellow dots, probes and ignores >200px gray block', async () => {
  const r = await desktop('scan_probe');
  assert.equal(r.icBoxes.length, 1);
  assert.equal(r.icBoxes[0].x, 24);
  assert.equal(r.icBoxes[0].y, 11);
  assert.equal(r.icBoxes[0].pins.left.length, 3);
  assert.equal(r.icBoxes[0].pins.left[0].x, 12);
  assert.equal(r.icBoxes[0].pins.left[2].y, 42);
  assert.equal(r.icBoxes[0].pins.left[2].inverted, true);
  assert.equal(r.icBoxes[0].pins.right.length, 2);
  assert.equal(r.icBoxes[0].pins.right[0].x, 66);
  assert.equal(r.icBoxes[0].pins.right[1].x, 59);
  assert.equal(r.icBoxes[0].pins.right[1].y, 32);
  assert.ok(Array.isArray(r.logicControls) && r.logicControls.length >= 2);
  const lowCtrl = r.logicControls.find((c: any) => c.state === 'LOW');
  const highCtrl = r.logicControls.find((c: any) => c.state === 'HIGH');
  assert.ok(lowCtrl, 'Expected dark-blue LOGICSTATE=0 with gray digit and dark-blue border');
  assert.equal(lowCtrl.value, 0);
  assert.equal(lowCtrl.kind, 'state_or_toggle');
  assert.ok(highCtrl, 'Expected red LOGICPROBE/LOGICSTATE=1');
  assert.equal(highCtrl.value, 1);
  // Normal pins sit at y=20 and y=32 (pitch=12); bubble pin at y=42 (delta=10) must NOT poison gridPitchPx!
  assert.equal(r.gridPitchPx, 12);
  assert.deepEqual(r.wires.verticalScans['88'], [25]);
  assert.equal(r.logicDots.yellowContention, 1);
  assert.equal(r.logicDots.blueLow, 1);
  assert.equal(r.logicDots.redHigh, 1);
  assert.equal(r.logicDots.grayHiZ, 0);
  assert.equal(r.probes.length, 3);
  assert.equal(r.probes[0].state, 'CONTENTION');
  assert.equal(r.probes[1].state, 'LOW');
  assert.equal(r.probes[1].value, 0);
  assert.equal(r.probes[2].state, 'HIGH');
  assert.equal(r.probes[2].value, 1);
});
test('desktop.ps1 uses SendUnicodeText (KEYEVENTF_UNICODE) for text/type/label_points and exposes v2.2 actions', async () => {
  const script = await fs.readFile(path.join(ROOT, 'scripts/desktop.ps1'), 'utf8');
  assert.match(script, /public static void SendUnicodeText/);
  assert.match(script, /'label_points'/);
  assert.match(script, /'list_windows'/);
  assert.match(script, /'close_window'/);
  assert.match(script, /'status_bar'/);
  assert.match(script, /'read_sim_log'/);
  assert.match(script, /ToolbarCache/);
  assert.match(script, /ComboBox/);
  assert.match(script, /FindToolWindows/);
  assert.match(script, /Ocr-BitmapRows/);
  assert.doesNotMatch(script, /\$escaped=\(\[string\]\$r\.text/);
  assert.doesNotMatch(script, /\$escaped=\(\[string\]\$step\.text/);
});
test('offline Windows OCR probe extracts text lines from rendered bitmap without clipboard', async () => {
  const r = await desktop('ocr_probe');
  assert.ok(Array.isArray(r.lines) && r.lines.length >= 1, 'Expected at least 1 OCR line');
  const joined = r.lines.join(' ');
  assert.match(joined, /Logic/i);
  assert.match(joined, /BUS[0O]/i);
});
