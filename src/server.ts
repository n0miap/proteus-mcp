import fs from 'node:fs/promises';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { config, exclusive } from './common.js';
import * as keil from './keil.js';
import * as ui from './desktop.js';
import * as proteus from './proteus.js';
import { expandLayout, layout, signalPairs } from './layout.js';
const app = process.argv[2];
if (app !== 'keil' && app !== 'proteus') throw new Error('Usage: server.js keil|proteus');
const server = new McpServer({ name: `${app}-mcp`, version: '2.8.0' });
const file = z.string().describe('Absolute file path inside configured allowedRoots');
const pid = z.number().int().positive().optional();
function tool(
  name: string,
  description: string,
  schema: Record<string, z.ZodTypeAny>,
  fn: (a: any) => Promise<any>,
  desktop = false,
) {
  server.registerTool(name, { description, inputSchema: schema }, async (a: any) => {
    try {
      const value = desktop ? await exclusive('desktop-workflow', () => fn(a)) : await fn(a);
      const content: any[] = [{ type: 'text', text: JSON.stringify(value) }];
      const shot = value?.snapshotId && value?.path ? value : value?.screenshot;
      if (value?.returnImage !== false && shot?.path)
        content.push({
          type: 'image',
          mimeType: 'image/png',
          data: (await fs.readFile(shot.path)).toString('base64'),
        });
      return { content };
    } catch (e) {
      return {
        isError: true,
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify({
              error: e instanceof Error ? e.message : String(e),
              verified: false,
            }),
          },
        ],
      };
    }
  });
}
tool(
  `${app}_installation_check`,
  'Check configured executable exists; does not assert license or desktop availability.',
  {},
  async () => {
    const exe = app === 'keil' ? config.keilExe : config.proteusExe;
    await fs.access(exe);
    return { exe, exists: true, allowedRoots: config.allowedRoots };
  },
);
if (app === 'keil') {
  tool('keil_read_project', 'Read project and list available build targets.', { file }, (a) =>
    keil.projectRead(a.file),
  );
  tool(
    'keil_open_project',
    'Open an existing Keil project in the interactive IDE.',
    { file },
    (a) => keil.openKeil(a.file),
    true,
  );
  tool(
    'keil_read_source',
    'Read source text, detected encoding and SHA256. Specify encoding for non-UTF source.',
    { file, encoding: z.string().optional() },
    (a) => keil.sourceRead(a.file, a.encoding),
  );
  tool(
    'keil_replace_source',
    'Replace exactly one source text match, guarded by previous SHA256; back up and preserve encoding.',
    {
      file,
      oldText: z.string().min(1),
      newText: z.string(),
      expectedSha256: z.string().regex(/^[a-f0-9]{64}$/),
      encoding: z.string().optional(),
    },
    (a) => keil.sourceReplace(a.file, a.oldText, a.newText, a.expectedSha256, a.encoding),
  );
  tool(
    'keil_build',
    'Build or rebuild a named target. Only a fresh verified HEX may be loaded by Proteus. Use rebuild=true for handoff.',
    { file, target: z.string(), rebuild: z.boolean().default(false) },
    (a) => keil.build(a.file, a.target, a.rebuild),
  );
  tool('keil_build_result', 'Read a saved build receipt.', { buildId: z.string().uuid() }, (a) =>
    keil.buildResult(a.buildId),
  );
} else {
  tool(
    'proteus_verify_connections',
    'Export current netlist and verify expected pin groups share nets. strictSignals requires complete independent signal groups without extra component pins or power terminals. Omit for intentionally shared nets.',
    {
      pid,
      expected: z.array(z.object({ pins: z.array(z.string().min(3)).min(2) })).min(1),
      strictSignals: z.boolean().default(false),
    },
    (a) => proteus.verifyExportedConnections(a.pid, a.expected, a.strictSignals),
    true,
  );
  tool(
    'proteus_export_netlist',
    'Export a fresh SDF (UTF-8/GBK) via the Proteus UI and parse parts/nets. Optional output must be within allowedRoots; existing output is backed up.',
    { pid, output: file.optional() },
    (a) => proteus.exportNetlist(a.pid, a.output),
    true,
  );
  tool(
    'proteus_open_project',
    'Open an existing Proteus project and verify its title. Smart multi-instance reuse: focuses existing window if already open, auto-closes stale AI clone/sandbox windows (never closes user originals unless closeExisting=true), and automatically handles Auto-Recovery dialogs (default autoRecovery="yes").',
    {
      file,
      autoRecovery: z.enum(['yes', 'no', 'prompt']).default('yes'),
      closeExisting: z.boolean().default(false),
    },
    (a) =>
      proteus.openProteus(a.file, {
        autoRecovery: a.autoRecovery,
        closeExisting: a.closeExisting,
      }),
    true,
  );
  tool(
    'proteus_inspect',
    'Read application controls including native edit values and owned dialogs. Supports filter (regex) and maxItems (default 60 unless verbose=true).',
    {
      pid,
      scope: z
        .enum(['dialogs', 'export', 'devices'])
        .optional()
        .describe(
          'Fast subset: windows/dialogs, export dialog controls, or list items. Omit for full control tree.',
        ),
      filter: z.string().max(128).optional(),
      maxItems: z.number().int().min(1).max(500).optional(),
      verbose: z.boolean().default(false),
    },
    async (a) =>
      ui.filterInspection(await ui.inspect(a.pid, a.scope), {
        filter: a.filter,
        maxItems: a.maxItems,
        verbose: a.verbose,
        scope: a.scope,
      }),
    true,
  );
  tool(
    'proteus_audit_circuit',
    'Export fresh netlist and run circuit health audit (v2.5): separates GT (DEFAULT) from real powerNets, flags orphanGtNets, supports verifySpec (icPins with VCC/VCC/VDD alias, gates, requiredProbes, requiredControls), isolatedByRef, ignoreIsolated, requiredNets, baseline diff, and defaults to compact=true (<=1.5KB).',
    {
      pid,
      focusRefs: z.array(z.string().min(1).max(32)).max(40).optional(),
      compact: z.boolean().default(true),
      verbose: z.boolean().default(false),
      diffFromPrevious: z.boolean().default(false),
      saveBaseline: z.boolean().default(false),
      diffFromBaseline: z.boolean().default(false),
      requiredNets: z
        .array(
          z.object({
            ref: z.string().min(1).max(32),
            nets: z.array(z.string().min(1).max(64)).min(1).max(32),
          }),
        )
        .max(20)
        .optional(),
      ignoreIsolated: z.array(z.string().min(1).max(64)).max(64).optional(),
      verifySpec: z
        .object({
          icPins: z
            .record(z.string(), z.record(z.string(), z.union([z.string(), z.array(z.string())])))
            .optional(),
          gates: z
            .array(
              z.object({
                type: z.string().min(1).max(32),
                minCount: z.number().int().nonnegative().optional(),
                exactCount: z.number().int().nonnegative().optional(),
              }),
            )
            .max(30)
            .optional(),
          requiredProbes: z.array(z.string().min(1).max(64)).max(64).optional(),
          requiredControls: z.array(z.string().min(1).max(64)).max(64).optional(),
        })
        .optional(),
    },
    (a) =>
      proteus.auditCircuit(a.pid, {
        focusRefs: a.focusRefs,
        compact: a.verbose ? false : a.compact,
        verbose: a.verbose,
        diffFromPrevious: a.diffFromPrevious,
        saveBaseline: a.saveBaseline,
        diffFromBaseline: a.diffFromBaseline,
        requiredNets: a.requiredNets,
        ignoreIsolated: a.ignoreIsolated,
        verifySpec: a.verifySpec,
      }),
    true,
  );
  const cropRect = z.object({
    x: z.number().int().nonnegative(),
    y: z.number().int().nonnegative(),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
  });
  const keyEnum = z.enum(Object.keys(ui.PROTEUS_KEY_MAP) as [ui.ProteusKey, ...ui.ProteusKey[]]);
  const orientationEnum = z.enum(['default', 'mirror_x', 'mirror_y', 'rotate_cw', 'rotate_ccw']);
  const probePointSchema = z.object({
    name: z.string().min(1).max(48),
    x: z.number().int().nonnegative(),
    y: z.number().int().nonnegative(),
    dotX: z.number().int().nonnegative().optional(),
    dotY: z.number().int().nonnegative().optional(),
  });
  tool(
    'proteus_clone_project',
    'Safely copy a .pdsprj/.dsn project without overwriting the source. By default writes into <projectDir>/ai_exp/ (or ai_sandbox/ for mode="module") so the project root stays clean; pass destDir to override. Supports autoRecovery and closeExisting when openAfter=true.',
    {
      file,
      suffix: z
        .string()
        .regex(/^[a-zA-Z0-9_-]{1,32}$/)
        .default('ai_exp'),
      openAfter: z.boolean().default(false),
      destDir: file.optional().describe('Optional destination directory inside allowedRoots'),
      mode: z.enum(['full', 'module']).default('full'),
      autoRecovery: z.enum(['yes', 'no', 'prompt']).default('yes'),
      closeExisting: z.boolean().default(false),
    },
    (a) =>
      proteus.cloneProject(a.file, a.suffix, a.openAfter, a.destDir, a.mode, {
        autoRecovery: a.autoRecovery,
        closeExisting: a.closeExisting,
      }),
    true,
  );
  tool(
    'proteus_promote_clone',
    'Promote a verified AI clone/sandbox (*_ai_exp_* or *_ai_sandbox_*) back onto a target/original project path. Automatically creates a timestamped .bak backup before overwriting targetFile. Only call after explicit user confirmation.',
    {
      cloneFile: file,
      targetFile: file,
    },
    (a) => proteus.promoteClone(a.cloneFile, a.targetFile),
    true,
  );
  tool(
    'proteus_scan_canvas',
    'Fast in-memory Live Observer (~50ms, zero PNG bloat): captures PrintWindow in RAM, detects dark-green wires along scanX/scanY, deduplicated IC bounding boxes + exact red pin tips (including active-LOW bubble pins with inverted:true) + gridPitchPx, live simulation logic dots, optional logicControls (LOGICSTATE/LOGICTOGGLE/LOGICPROBE), and named probePoints. Slim output by default.',
    {
      pid,
      region: cropRect.optional(),
      scanX: z.array(z.number().int().nonnegative()).max(20).optional(),
      scanY: z.array(z.number().int().nonnegative()).max(20).optional(),
      icBoxes: z.boolean().default(true),
      pinTips: z.boolean().optional(),
      logicDots: z.boolean().default(true),
      logicControls: z.boolean().default(false),
      slim: z.boolean().default(true),
      compact: z.boolean().default(true),
      verbose: z.boolean().default(false),
      probePoints: z.array(probePointSchema).max(64).optional(),
      captureMode: z.enum(['screen', 'window']).default('window'),
      returnImage: z.boolean().default(false),
    },
    async (a) => {
      const scan = await ui.scanCanvas(a);
      return a.compact && !a.verbose ? ui.compactScanResult(scan, a.pinTips === true) : scan;
    },
    true,
  );
  tool(
    'proteus_menu',
    'List or directly invoke any enabled Proteus Win32 menu item via WM_COMMAND (~50ms, zero mouse clicks, zero screenshots). Example queries: "Set Sheet Sizes", "Property Assignment", "Simulation Log", "Undo", "Zoom In".',
    {
      pid,
      action: z.enum(['list', 'invoke']),
      query: z.string().optional(),
      command: z.number().int().positive().optional(),
    },
    (a) => proteus.proteusMenu(a.pid, a.action, a.query, a.command),
    true,
  );
  const seriesItemSchema = z.object({
    startX: z.number().finite(),
    startY: z.number().finite(),
    dx: z.number().finite().default(0),
    dy: z.number().finite().default(0),
    labels: z.array(z.string().min(1).max(64)).min(1).max(32),
    labelOffsetX: z.number().int().min(-60).max(60).optional(),
    labelOffsetY: z.number().int().min(-60).max(60).optional(),
  });
  tool(
    'proteus_label_wires',
    'Batch-assign wire/net labels cleanly in one call (supports explicit items or compact series with range expansion like "BUS0..BUS7"). Switches to Wire Label Mode, types Unicode labels, and returns to Selection Mode.',
    {
      snapshotId: z.string().uuid(),
      items: z
        .array(
          z.object({
            x: z.number().int().nonnegative(),
            y: z.number().int().nonnegative(),
            label: z.string().min(1).max(64),
          }),
        )
        .min(1)
        .max(30)
        .optional(),
      series: z.array(seriesItemSchema).min(1).max(10).optional(),
      settleMs: z.number().int().min(0).max(500).default(80),
    },
    (a) => proteus.labelWires(a.snapshotId, a.items, a.settleMs, a.series),
    true,
  );
  tool(
    'proteus_read_component',
    'Open a component property dialog (simulation must be stopped), read all editable label/value pairs, and close cleanly via Cancel.',
    { pid, reference: z.string() },
    (a) => proteus.readComponentProperties(a.reference, a.pid),
    true,
  );
  tool(
    'proteus_set_component_properties',
    'Update one or more editable properties on a component (R/C/L, voltage, frequency, etc.), click OK, reopen to verify readback, and save a receipt. Simulation must be stopped.',
    {
      pid,
      reference: z.string(),
      properties: z.record(z.string(), z.string()),
    },
    (a) => proteus.setComponentProperties(a.reference, a.properties, a.pid),
    true,
  );
  tool(
    'proteus_parameter_sweep',
    'Controlled parameter sweep (default <=8 steps, hard cap 15). Refuses original projects unless cloned (*_ai_exp_*) or allowOriginal=true. Cycles stop -> set -> start -> settle -> screenshot -> stop and restores original value by default. Returns screenshot file paths without embedding base64 images.',
    {
      pid,
      projectFile: file,
      reference: z.string(),
      propertyLabel: z.string(),
      values: z.array(z.string()).min(1).max(15),
      settleMs: z.number().int().min(100).max(5000).default(600),
      captureMode: z.enum(['window', 'screen']).default('window'),
      allowOriginal: z.boolean().default(false),
      restoreOriginal: z.boolean().default(true),
    },
    (a) => proteus.parameterSweep(a),
    true,
  );
  tool(
    'proteus_screenshot',
    'Focus Proteus and capture window (or optional cropped ROI). Defaults to captureMode=window. Returns reusable 5-minute snapshotId (valid until window moves/resizes). Prefer proteus_scan_canvas for wire/logic-dot inspection without PNG bloat.',
    {
      pid,
      maximize: z.boolean().default(false),
      captureMode: z.enum(['screen', 'window']).default('window'),
      crop: cropRect.optional(),
      returnImage: z.boolean().default(true),
    },
    (a) => ui.screenshot(a.pid, a.maximize, a.captureMode, a.crop, a.returnImage),
    true,
  );
  tool(
    'proteus_click',
    'Click within a fresh screenshot; fails if window moved. inspectAfter defaults to false; pass true to return controls. Input sent does not verify circuit correctness.',
    {
      snapshotId: z.string().uuid(),
      x: z.number().int().nonnegative(),
      y: z.number().int().nonnegative(),
      button: z.enum(['left', 'right']).default('left'),
      double: z.boolean().default(false),
      inspectAfter: z.boolean().default(false),
    },
    (a) => ui.click(a.snapshotId, a.x, a.y, a.button, a.double, a.inspectAfter),
    true,
  );
  tool(
    'proteus_pick_devices',
    'Add exact models to the visible DEVICES list of a stopped schematic (Pick Devices). Uses Unicode input without clipboard access. Stops on unexpected dialog or missing model. Returns visible list positions, not circuit verification. Capture a fresh screenshot before placement.',
    {
      pid: z.number().int().positive(),
      devices: z
        .array(
          z
            .string()
            .max(40)
            .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/),
        )
        .min(1)
        .max(8),
    },
    (a) => proteus.pickDevices(a.pid, a.devices),
    true,
  );
  tool(
    'proteus_wire_verified',
    'Wire independent signal pairs in one fixed stopped schematic and verify all requested final nets using one fresh export. Wire groups only, one pair per wire, no shared pins, power or extra loads. Checks final connectivity, not creation history. Preview first. Never retry after partial input or failed verification.',
    {
      snapshotId: z.string().uuid(),
      groups: layout,
      pairs: signalPairs,
      settleMs: z.number().int().min(60).max(1000).default(60),
      preview: z.boolean().default(false),
    },
    (a) => proteus.wireAndVerify(a.snapshotId, a.groups, a.pairs, a.settleMs, a.preview),
    true,
  );
  tool(
    'proteus_layout_rows',
    'Fast placement or wiring on a fixed stopped schematic. Window pixels: start + i*step, target end + i*endStep. For placement select a visible device list entry and optionally set pickup to a confirmed blank canvas point away from all wires and parts for faster placement. Wire bend sets the first segment direction. Max 40 actions including bends. No pan, zoom or dialogs. Preview if unsure. Never replay partial input. Verify with netlist.',
    {
      snapshotId: z.string().uuid(),
      groups: layout,
      preview: z.boolean().default(false),
      settleMs: z.number().int().min(20).max(1000).default(60),
    },
    (a) => ui.batch(a.snapshotId, expandLayout(a.groups), a.settleMs, a.preview),
    true,
  );
  tool(
    'proteus_batch_actions',
    'Execute 1..40 planned actions (click, drag, key, type, wait, escape) from a reusable snapshotId. Defaults to returnImage=false (no screenshot spam); pass returnImage=true only when visual verification is needed. Set allowDialog=true when actions intentionally open/interact with inline dialogs like Edit Wire Label or PAT.',
    {
      snapshotId: z.string().uuid(),
      actions: z
        .array(
          z.discriminatedUnion('kind', [
            z.object({
              kind: z.literal('click'),
              x: z.number().int().nonnegative(),
              y: z.number().int().nonnegative(),
              button: z.enum(['left', 'right']).default('left'),
              double: z.boolean().default(false),
            }),
            z.object({
              kind: z.literal('drag'),
              x: z.number().int().nonnegative(),
              y: z.number().int().nonnegative(),
              toX: z.number().int().nonnegative(),
              toY: z.number().int().nonnegative(),
              button: z.enum(['left', 'right']).default('left'),
              steps: z.number().int().min(2).max(25).default(8),
            }),
            z.object({ kind: z.literal('key'), key: keyEnum }),
            z.object({ kind: z.literal('type'), text: z.string().max(512) }),
            z.object({ kind: z.literal('wait'), ms: z.number().int().min(10).max(3000) }),
            z.object({ kind: z.literal('escape') }),
          ]),
        )
        .min(1)
        .max(40),
      settleMs: z
        .number()
        .int()
        .min(20)
        .max(1000)
        .default(60)
        .describe(
          'Minimum settle time; nearby same-button clicks also respect double-click timing',
        ),
      returnImage: z.boolean().default(false),
      allowDialog: z.boolean().default(false),
      rescanAfter: z.boolean().default(false),
    },
    (a) =>
      ui.batch(
        a.snapshotId,
        a.actions.map((step: any) =>
          step.kind === 'key'
            ? { kind: 'key', keys: ui.PROTEUS_KEY_MAP[step.key as ui.ProteusKey] }
            : step,
        ),
        a.settleMs,
        false,
        {
          returnImage: a.returnImage,
          allowDialog: a.allowDialog,
          rescanAfter: a.rescanAfter,
        },
      ),
    true,
  );
  tool(
    'proteus_setup_sheet',
    'One-call sheet resize macro: invokes System/Set Sheet Sizes, picks preset (A4..A0 or User with width/height e.g. "24in"/"16in"), clicks OK, zooms to fit, and returns a fresh snapshotId.',
    {
      pid,
      preset: z.enum(['A4', 'A3', 'A2', 'A1', 'A0', 'User']),
      width: z.string().max(16).optional(),
      height: z.string().max(16).optional(),
      zoomFit: z.boolean().default(true),
      rescanAfter: z.boolean().default(true),
    },
    (a) => proteus.setupSheet(a),
    true,
  );
  tool(
    'proteus_delete_items',
    'One-call batch deletion macro (v2.3): switches to Selection Mode, deletes 1..40 wires/components by double-right-click (safe for Active Components without toggling 0<->1) or drag-box + Delete key (cleanly deletes cluster of part+wire+terminal+label), clears selection, and optionally rescans/audits netlist.',
    {
      snapshotId: z.string().uuid(),
      method: z.enum(['auto', 'double_right_click', 'left_delete']).default('auto'),
      items: z
        .array(
          z.discriminatedUnion('kind', [
            z.object({
              kind: z.literal('point'),
              x: z.number().int().nonnegative(),
              y: z.number().int().nonnegative(),
              method: z.enum(['auto', 'double_right_click', 'left_delete']).optional(),
            }),
            z.object({
              kind: z.literal('box'),
              x: z.number().int().nonnegative().optional(),
              y: z.number().int().nonnegative().optional(),
              toX: z.number().int().nonnegative().optional(),
              toY: z.number().int().nonnegative().optional(),
              x1: z.number().int().nonnegative().optional(),
              y1: z.number().int().nonnegative().optional(),
              x2: z.number().int().nonnegative().optional(),
              y2: z.number().int().nonnegative().optional(),
              steps: z.number().int().min(2).max(25).default(6),
            }),
          ]),
        )
        .min(1)
        .max(40),
      settleMs: z.number().int().min(15).max(500).default(40),
      rescanAfter: z.boolean().default(false),
      verify: z.boolean().default(false),
      verifyPixels: z.boolean().default(false),
    },
    (a) =>
      proteus.deleteItems(a.snapshotId, a.items, {
        method: a.method,
        settleMs: a.settleMs,
        rescanAfter: a.rescanAfter,
        verify: a.verify,
        verifyPixels: a.verifyPixels,
      }),
    true,
  );
  tool(
    'proteus_place_terminals',
    'High-speed macro: switches to Terminals Mode, selects terminalType, applies orientation (auto-resets in finally), places 1..50 terminals (explicit items or compact series like "RAM_D0..RAM_D7"), and Unicode-labels all named terminals in one in-PS pass.',
    {
      snapshotId: z.string().uuid(),
      terminalType: z
        .enum(['DEFAULT', 'GROUND', 'POWER', 'INPUT', 'OUTPUT', 'BIDIR', 'BUS'])
        .default('DEFAULT'),
      orientation: orientationEnum.default('default'),
      items: z
        .array(
          z.object({
            x: z.number().int().nonnegative(),
            y: z.number().int().nonnegative(),
            label: z.string().min(1).max(64).optional(),
            labelOffsetX: z.number().int().min(-60).max(60).optional(),
            labelOffsetY: z.number().int().min(-60).max(60).optional(),
          }),
        )
        .min(1)
        .max(50)
        .optional(),
      series: z.array(seriesItemSchema).min(1).max(10).optional(),
      pickupPoint: z
        .object({ x: z.number().int().nonnegative(), y: z.number().int().nonnegative() })
        .optional(),
      gridPitchPx: z.number().positive().max(60).optional(),
      settleMs: z.number().int().min(15).max(500).default(35),
      guardCanvasEdge: z.boolean().default(true),
      rescanAfter: z.boolean().default(false),
      verify: z.boolean().default(false),
      verifyPixels: z.boolean().default(true),
    },
    (a) => proteus.placeTerminals(a.snapshotId, a),
    true,
  );
  tool(
    'proteus_place_components',
    'High-speed macro: switches to Component Mode, auto-picks device if missing from DEVICES, applies orientation (auto-resets in finally), places 1..30 instances with canvas-edge auto-pan guard, optionally clicks toggle offsets (e.g. setting LOGICSTATE=1), and returns to Selection Mode. Optional rescanAfter & verify.',
    {
      snapshotId: z.string().uuid(),
      device: z
        .string()
        .max(40)
        .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/),
      autoPick: z.boolean().default(true),
      orientation: orientationEnum.default('default'),
      items: z
        .array(
          z.object({
            x: z.number().int().nonnegative(),
            y: z.number().int().nonnegative(),
            toggleOffsetX: z.number().int().min(-80).max(80).optional(),
            toggleOffsetY: z.number().int().min(-80).max(80).optional(),
          }),
        )
        .min(1)
        .max(30),
      pickupPoint: z
        .object({ x: z.number().int().nonnegative(), y: z.number().int().nonnegative() })
        .optional(),
      settleMs: z.number().int().min(15).max(500).default(35),
      guardCanvasEdge: z.boolean().default(true),
      rescanAfter: z.boolean().default(false),
      verify: z.boolean().default(false),
    },
    (a) => proteus.placeComponents(a.snapshotId, a),
    true,
  );
  tool(
    'proteus_rename_terminal',
    'Reliably rename 1..30 already-labeled DEFAULT terminals via Selection Mode double-click + Ctrl+A + Backspace + Unicode text + Enter (bypasses PAT no-op and UIA ComboBox set_value bugs).',
    {
      snapshotId: z.string().uuid(),
      items: z
        .array(
          z.object({
            x: z.number().int().nonnegative(),
            y: z.number().int().nonnegative(),
            label: z.string().min(1).max(64),
          }),
        )
        .min(1)
        .max(30),
      settleMs: z.number().int().min(15).max(500).default(45),
      verify: z.boolean().default(false),
    },
    (a) => proteus.renameTerminal(a.snapshotId, a.items, a),
    true,
  );
  tool(
    'proteus_place_ic_block',
    'Catalog-backed IC block macro (v2.5): looks up 24 verified parts in data/ic-pinouts.json, enforces anti-overlap guard, places the IC, scans live pinTips, places/labels DEFAULT/GROUND/POWER terminals, reports model quirks (e.g. 74LS195 K), and optionally runs compact SDF audit.',
    {
      snapshotId: z.string().uuid(),
      part: z.string().min(1).max(40),
      x: z.number().int().nonnegative(),
      y: z.number().int().nonnegative(),
      orientation: orientationEnum.default('default'),
      pins: z.record(z.string(), z.string()).optional(),
      marginGrids: z.number().min(0).max(20).default(2),
      forceOverlap: z.boolean().default(false),
      pickIfMissing: z.boolean().default(true),
      verify: z.boolean().default(false),
      settleMs: z.number().int().min(15).max(500).default(35),
    },
    (a) => proteus.placeIcBlock(a.snapshotId, a),
    true,
  );
  const simStepSchema = z.object({
    name: z.string().min(1).max(80),
    actions: z
      .array(
        z.discriminatedUnion('kind', [
          z.object({
            kind: z.literal('click'),
            x: z.number().int().nonnegative(),
            y: z.number().int().nonnegative(),
            button: z.enum(['left', 'right']).default('left'),
            double: z.boolean().default(false),
          }),
          z.object({ kind: z.literal('wait'), ms: z.number().int().min(10).max(3000) }),
          z.object({ kind: z.literal('key'), key: keyEnum }),
        ]),
      )
      .max(30)
      .optional(),
    set: z.record(z.string(), z.union([z.literal(0), z.literal(1)])).optional(),
    writeBus: z
      .record(z.string(), z.union([z.string(), z.number().int().nonnegative()]))
      .optional(),
    pulse: z.union([z.string().min(1), z.array(z.string().min(1)).min(1).max(16)]).optional(),
    pulseMs: z.number().int().min(20).max(3000).optional(),
    toggleClicks: z.union([z.literal(1), z.literal(2)]).optional(),
    waitMs: z.number().int().min(0).max(5000).default(150),
    expect: z
      .record(z.string(), z.union([z.literal(0), z.literal(1), z.enum(['HIGH', 'LOW', 'HIZ'])]))
      .optional(),
    expectBus: z
      .record(z.string(), z.union([z.string(), z.number().int().nonnegative()]))
      .optional(),
    maxContention: z.number().int().min(0).max(50).default(0),
  });
  const testbenchMapSchema = z.object({
    version: z.enum(['2.2', '3.0']).default('2.2'),
    projectFile: z.string().optional(),
    controls: z.record(
      z.string(),
      z.object({
        name: z.string(),
        kind: z.enum(['toggle', 'state']),
        activeLow: z.boolean().optional(),
        defaultState: z.union([z.literal(0), z.literal(1)]).optional(),
        x: z.number().int().nonnegative(),
        y: z.number().int().nonnegative(),
        probeX: z.number().int().nonnegative().optional(),
        probeY: z.number().int().nonnegative().optional(),
      }),
    ),
    probes: z.array(probePointSchema).max(64),
    buses: z.record(z.string(), z.array(z.string())).optional(),
  });
  tool(
    'proteus_sim_test',
    'Zero-screenshot automated live simulation test runner (v2.7): supports up to 64 probes, expectBus "HIZ" wire-dot sampling, 2-click LOGICTOGGLE full pulse default, auto-closes QTool click-eaters, enforces PAT click-poison guard, and defaults to compact=true.',
    {
      pid,
      snapshotId: z.string().uuid().optional(),
      ensureRunning: z.boolean().default(true),
      stopAfter: z.boolean().default(false),
      compact: z.boolean().default(true),
      verbose: z.boolean().default(false),
      probes: z.array(probePointSchema).min(1).max(64).optional(),
      testbenchMapPath: file.optional(),
      testbenchMap: testbenchMapSchema.optional(),
      steps: z.array(simStepSchema).min(1).max(32),
    },
    (a) => proteus.simTest(a),
    true,
  );
  tool(
    'proteus_status',
    'One-shot session orientation (~100ms, zero PNG): running Proteus windows, active pid/title, simState, bottom status bar message count, snapshotId, icCount, gridPitchPx, and logicDots summary.',
    { pid },
    (a) => proteus.proteusStatus(a.pid),
    true,
  );
  tool(
    'proteus_view',
    'Clean sheet navigation macro (fit, zoom_in, zoom_out, center_at) with optional rescanAfter. Never touches the Overview Window.',
    {
      pid,
      action: z.enum(['fit', 'zoom_in', 'zoom_out', 'center_at']),
      x: z.number().int().nonnegative().optional(),
      y: z.number().int().nonnegative().optional(),
      steps: z.number().int().min(1).max(8).optional(),
      rescanAfter: z.boolean().default(true),
      verifyFit: z.boolean().default(true),
    },
    (a) => proteus.proteusView(a),
    true,
  );
  tool(
    'proteus_wire_bus_pins',
    'Wire bus pins directly from ScanCanvas pinTips (or explicit pins): auto-zooms if gridPitchPx < 10px, places/labels DEFAULT terminals FIRST (zero ClipCursor trap), then wires pins to terminals with per-wire Escape.',
    {
      snapshotId: z.string().uuid(),
      icBoxIndex: z.number().int().nonnegative().optional(),
      pins: z
        .array(z.object({ x: z.number().int().nonnegative(), y: z.number().int().nonnegative() }))
        .min(1)
        .max(32)
        .optional(),
      side: z.enum(['left', 'right', 'top', 'bottom']).default('left'),
      startPin: z.number().int().nonnegative().optional(),
      count: z.number().int().positive().max(32).optional(),
      labels: z.array(z.string().min(1).max(64)).min(1).max(32),
      stubGrids: z.number().int().min(0).max(12).default(2),
      gridPitchPx: z.number().positive().max(60).optional(),
      autoZoom: z.boolean().default(true),
      minGridPitchPx: z.number().positive().max(30).default(10),
      terminalType: z
        .enum(['DEFAULT', 'GROUND', 'POWER', 'INPUT', 'OUTPUT', 'BIDIR', 'BUS'])
        .default('DEFAULT'),
      orientation: orientationEnum.optional(),
      settleMs: z.number().int().min(15).max(500).default(35),
      verify: z.boolean().default(false),
    },
    (a) => proteus.wireBusPins(a.snapshotId, a),
    true,
  );
  tool(
    'proteus_connect_bus',
    'Parallel IC-to-IC orthogonal bus wiring with optional custom bend-point waypoints & mid-wire labels ("BUS0..BUS7"), or common rail tie (GROUND/POWER). Sends Escape after every wire to prevent rubber-band/ClipCursor lock.',
    {
      snapshotId: z.string().uuid(),
      mode: z.enum(['bus', 'rail']),
      from: z
        .array(z.object({ x: z.number().int().nonnegative(), y: z.number().int().nonnegative() }))
        .max(16)
        .optional(),
      to: z
        .array(z.object({ x: z.number().int().nonnegative(), y: z.number().int().nonnegative() }))
        .max(16)
        .optional(),
      bend: z.enum(['horizontal', 'vertical']).default('horizontal'),
      waypoints: z
        .array(
          z
            .array(
              z.object({ x: z.number().int().nonnegative(), y: z.number().int().nonnegative() }),
            )
            .max(6),
        )
        .max(16)
        .optional(),
      labels: z.array(z.string().min(1).max(64)).max(16).optional(),
      order: z.enum(['as_is', 'inside_out']).default('as_is'),
      rejectOverlap: z.boolean().default(false),
      gridPitchPx: z.number().positive().max(60).optional(),
      verifyPixels: z.boolean().default(true),
      pins: z
        .array(z.object({ x: z.number().int().nonnegative(), y: z.number().int().nonnegative() }))
        .max(24)
        .optional(),
      railX: z.number().int().nonnegative().optional(),
      railY: z.number().int().nonnegative().optional(),
      terminalType: z.enum(['GROUND', 'POWER', 'DEFAULT']).optional(),
      terminalAt: z
        .object({ x: z.number().int().nonnegative(), y: z.number().int().nonnegative() })
        .optional(),
      settleMs: z.number().int().min(15).max(500).default(35),
      verify: z.boolean().default(false),
    },
    (a) => proteus.connectBus(a.snapshotId, a as any),
    true,
  );
  tool(
    'proteus_draw_box',
    'Draw 1..12 labeled 2D Graphics Boxes on the schematic (for grouping Test Bench panels, RAM/ALU/Control modules) using 2D Graphics Box Mode + 2D Graphics Text Mode, then return to Selection Mode.',
    {
      snapshotId: z.string().uuid(),
      boxes: z
        .array(
          z.object({
            x1: z.number().int().nonnegative(),
            y1: z.number().int().nonnegative(),
            x2: z.number().int().nonnegative(),
            y2: z.number().int().nonnegative(),
            title: z.string().min(1).max(64).optional(),
            titleX: z.number().int().nonnegative().optional(),
            titleY: z.number().int().nonnegative().optional(),
          }),
        )
        .min(1)
        .max(12),
      settleMs: z.number().int().min(15).max(500).default(35),
      guardCanvasEdge: z.boolean().default(true),
      style: z.string().max(40).default('2D GRAPHIC'),
      verifyPixels: z.boolean().default(true),
    },
    (a) => proteus.drawGraphicsBox(a.snapshotId, a.boxes, a),
    true,
  );
  tool(
    'proteus_set_properties_at',
    'Double-click a component on canvas (works even for unnamed LOGICTOGGLE/LOGICSTATE parts) to set Edit/ComboBox properties such as Initial State="High", click OK, and verify.',
    {
      snapshotId: z.string().uuid(),
      x: z.number().int().nonnegative(),
      y: z.number().int().nonnegative(),
      properties: z.record(z.string(), z.string()),
    },
    (a) => proteus.setComponentPropertiesAt(a.snapshotId, a.x, a.y, a.properties),
    true,
  );
  tool(
    'proteus_block_move',
    'Box-select a schematic block and drag by deltaGrids/deltaPx or auto-computed label-aware spacing (computeLabelSpacingGrids). Includes Canvas Drift Guard.',
    {
      snapshotId: z.string().uuid(),
      box: z.object({
        x: z.number().int().nonnegative(),
        y: z.number().int().nonnegative(),
        toX: z.number().int().nonnegative(),
        toY: z.number().int().nonnegative(),
      }),
      anchorX: z.number().int().nonnegative().optional(),
      anchorY: z.number().int().nonnegative().optional(),
      deltaGridsX: z.number().finite().optional(),
      deltaGridsY: z.number().finite().optional(),
      deltaPxX: z.number().int().optional(),
      deltaPxY: z.number().int().optional(),
      spacingLabels: z.array(z.string().min(1).max(64)).max(16).optional(),
      spacingMode: z.enum(['wired_bus', 'facing_terminals', 'testbench_col']).optional(),
      currentGapGrids: z.number().finite().optional(),
      otherSideLabels: z.array(z.string().min(1).max(64)).max(16).optional(),
      gridPitchPx: z.number().positive().max(60).optional(),
      steps: z.number().int().min(2).max(25).optional(),
      rescanAfter: z.boolean().default(true),
    },
    (a) => proteus.blockMove(a.snapshotId, a),
    true,
  );
  tool(
    'proteus_edit_properties_batch',
    'Bulk edit properties across 1..20 components sequentially (simulation must be stopped).',
    {
      pid,
      items: z
        .array(
          z.object({
            reference: z.string().min(1),
            properties: z.record(z.string(), z.string()),
          }),
        )
        .min(1)
        .max(20),
    },
    (a) => proteus.editPropertiesBatch(a),
    true,
  );
  tool(
    'proteus_truth_table',
    'Run 1..32 named truth-table vectors against a testbenchMap (supports set, writeBus, pulse, expect, expectBus). Defaults to compact=true (full details on FAIL).',
    {
      pid,
      snapshotId: z.string().uuid().optional(),
      testbenchMapPath: file.optional(),
      testbenchMap: testbenchMapSchema.optional(),
      probes: z.array(probePointSchema).min(1).max(64).optional(),
      vectors: z.array(simStepSchema).min(1).max(32),
      ensureRunning: z.boolean().default(true),
      stopAfter: z.boolean().default(false),
      compact: z.boolean().default(true),
      verbose: z.boolean().default(false),
    },
    (a) => proteus.truthTable(a),
    true,
  );
  tool(
    'proteus_build_testbench',
    'Build a Centralized Test Bench Panel (v2.3): places LOGICTOGGLE pulses (active-LOW sets Initial State=High natively!), LOGICSTATE controls, LOGICPROBE output buses with float-pitch zero-drift spacing, auto-wires all pins to DEFAULT terminals, draws optional 2D Graphics Box frames + titles, calibrates exact body/probe coordinates into testbench_map.json, and optionally verifies netlist.',
    {
      snapshotId: z.string().uuid(),
      originX: z.number().int().nonnegative(),
      originY: z.number().int().nonnegative(),
      gridPitchPx: z.number().positive().max(60).optional(),
      rowSpacingGrids: z.number().min(2).max(8).default(3),
      maxInputRowsPerCol: z.number().int().min(2).max(16).default(6),
      pulseInputs: z
        .array(
          z.object({
            name: z.string().min(1).max(48),
            activeLow: z.boolean().optional(),
            initialState: z.enum(['Low', 'High']).optional(),
          }),
        )
        .max(16)
        .optional(),
      stateInputs: z
        .array(
          z.object({
            name: z.string().min(1).max(48),
            defaultState: z.union([z.literal(0), z.literal(1)]).optional(),
            activeLow: z.boolean().optional(),
          }),
        )
        .max(24)
        .optional(),
      outputBuses: z
        .array(
          z.object({
            busName: z.string().min(1).max(32),
            labels: z.array(z.string().min(1).max(64)).min(1).max(32),
          }),
        )
        .max(8)
        .optional(),
      useStateForActiveLow: z.boolean().default(false),
      autoWire: z.boolean().default(true),
      drawFrames: z.boolean().default(true),
      frameTitles: z
        .object({
          inputs: z.string().min(1).max(64).optional(),
          outputs: z.string().min(1).max(64).optional(),
        })
        .optional(),
      verify: z.boolean().default(false),
      projectFile: file.optional(),
      mapOutputPath: file.optional(),
      settleMs: z.number().int().min(15).max(500).default(35),
    },
    (a) => proteus.buildTestbench(a.snapshotId, a),
    true,
  );
  tool(
    'proteus_replace_scattered_inputs',
    'Delete scattered LOGICSTATE/LOGICTOGGLE inputs (supports drag-box cluster deletion or double-right-click) and replace their wire endpoints with clean labeled DEFAULT terminals in one macro call.',
    {
      snapshotId: z.string().uuid(),
      deleteMethod: z.enum(['auto', 'double_right_click', 'left_delete']).default('auto'),
      deletes: z
        .array(
          z.discriminatedUnion('kind', [
            z.object({
              kind: z.literal('point'),
              x: z.number().int().nonnegative(),
              y: z.number().int().nonnegative(),
              method: z.enum(['auto', 'double_right_click', 'left_delete']).optional(),
            }),
            z.object({
              kind: z.literal('box'),
              x: z.number().int().nonnegative(),
              y: z.number().int().nonnegative(),
              toX: z.number().int().nonnegative(),
              toY: z.number().int().nonnegative(),
              steps: z.number().int().min(2).max(25).default(6),
            }),
          ]),
        )
        .min(1)
        .max(40),
      cleanupBoxes: z
        .array(
          z.object({
            x: z.number().int().nonnegative(),
            y: z.number().int().nonnegative(),
            toX: z.number().int().nonnegative(),
            toY: z.number().int().nonnegative(),
            steps: z.number().int().min(2).max(25).default(6),
          }),
        )
        .max(20)
        .optional(),
      terminals: z.object({
        terminalType: z
          .enum(['DEFAULT', 'GROUND', 'POWER', 'INPUT', 'OUTPUT', 'BIDIR', 'BUS'])
          .default('DEFAULT'),
        orientation: orientationEnum.default('default'),
        gridPitchPx: z.number().positive().max(60).optional(),
        items: z
          .array(
            z.object({
              x: z.number().int().nonnegative(),
              y: z.number().int().nonnegative(),
              label: z.string().min(1).max(64).optional(),
              labelOffsetX: z.number().int().min(-60).max(60).optional(),
              labelOffsetY: z.number().int().min(-60).max(60).optional(),
            }),
          )
          .min(1)
          .max(50)
          .optional(),
        series: z.array(seriesItemSchema).min(1).max(10).optional(),
        settleMs: z.number().int().min(15).max(500).default(35),
      }),
      rescanAfter: z.boolean().default(false),
      verify: z.boolean().default(false),
    },
    (a) => proteus.replaceScatteredInputs(a.snapshotId, a),
    true,
  );
  tool(
    'proteus_pat_label',
    'High-speed Property Assignment Tool (hotkey A) macro: sets String (e.g. "NET=BUS#"), Count, Increment, Action (Assign/Remove/Rename/Show/Hide/Resize), Apply To (On Click/Local Tagged/Global Tagged/All Objects), clicks OK, and clicks 1..40 points/series in one batch (~9x faster than per-terminal dialogs).',
    {
      snapshotId: z.string().uuid(),
      propertyString: z.string().min(1).max(128),
      count: z.number().int().default(0),
      increment: z.number().int().default(1),
      action: z.enum(['Assign', 'Remove', 'Rename', 'Show', 'Hide', 'Resize']).default('Assign'),
      applyTo: z
        .enum(['On Click', 'Local Tagged', 'Global Tagged', 'All Objects'])
        .default('On Click'),
      points: z
        .array(z.object({ x: z.number().int().nonnegative(), y: z.number().int().nonnegative() }))
        .min(1)
        .max(40)
        .optional(),
      series: z
        .object({
          startX: z.number().finite(),
          startY: z.number().finite(),
          dx: z.number().finite().default(0),
          dy: z.number().finite().default(0),
          count: z.number().int().min(1).max(40),
        })
        .optional(),
      settleMs: z.number().int().min(15).max(500).default(30),
    },
    (a) => proteus.patLabel(a.snapshotId, a),
    true,
  );
  tool(
    'proteus_pipeline',
    'Zero-stutter continuous macro runner (v2.5): execute 1..60 sequential steps (including menu, keys, control, click, place_ic_block, rename_terminal, truth_table, close_tool_windows, scan_canvas, restart_project) in ONE round-trip. Defaults to compact=true.',
    {
      pid,
      snapshotId: z.string().uuid().optional(),
      compact: z.boolean().default(true),
      verbose: z.boolean().default(false),
      steps: z
        .array(
          z.object({
            tool: z.enum([
              'open_project',
              'status',
              'view',
              'setup_sheet',
              'delete_items',
              'place_terminals',
              'place_components',
              'place_ic_block',
              'rename_terminal',
              'label_wires',
              'pat_label',
              'wire_bus_pins',
              'connect_bus',
              'block_move',
              'edit_properties_batch',
              'set_properties_at',
              'draw_box',
              'build_testbench',
              'replace_scattered_inputs',
              'audit_circuit',
              'simulation',
              'sim_test',
              'truth_table',
              'read_logs',
              'read_meters',
              'verify_module',
              'expand_template',
              'close_tool_windows',
              'scan_canvas',
              'menu',
              'keys',
              'control',
              'click',
              'restart_project',
              'save_project',
              'export_graphics',
              'calibrate_tb',
              'wait',
            ]),
            args: z.record(z.string(), z.any()).optional(),
          }),
        )
        .min(1)
        .max(60),
    },
    (a) => proteus.pipeline(a),
    true,
  );
  tool(
    'proteus_run_plan',
    'Execute up to 120 sequential steps from a local JSON plan file on one persistent helper session. Saves full JSON report under artifacts/ and returns a compact <=1.5KB summary by default.',
    {
      planPath: file,
      pid,
      snapshotId: z.string().uuid().optional(),
      compact: z.boolean().default(true),
      verbose: z.boolean().default(false),
      maxSteps: z.number().int().min(1).max(120).optional(),
    },
    (a) => proteus.runPlan(a),
    true,
  );
  tool(
    'proteus_keys',
    'Send any supported Proteus 8 shortcut to focused Proteus (including delete, undo, redo, copy, paste, zoom_in/out/fit, center_cursor, pat, rotate/mirror, run/pause/stop sim, arrows).',
    {
      pid,
      key: keyEnum,
    },
    (a) => ui.keys(ui.resolveProteusKey(a.key as ui.ProteusKey), a.pid),
    true,
  );
  tool(
    'proteus_type',
    'Type literal text into currently focused Proteus control; inspect afterwards.',
    { pid, text: z.string().max(4096) },
    (a) => ui.desktop('text', { pid: a.pid, text: a.text }),
    true,
  );
  tool(
    'proteus_control',
    'Invoke, set value, or click (via UIA BoundingRectangle center) a uniquely identified control — works on all Proteus toolbar buttons (Selection Mode, Wire Label Mode, Terminals Mode, Undo Changes, X-Mirror, etc.) with zero screenshots.',
    {
      pid,
      action: z.enum(['invoke', 'set_value', 'click_control']),
      name: z.string().optional(),
      automationId: z.string().optional(),
      class: z.string().optional(),
      value: z.string().optional(),
    },
    async (a) => {
      if (!a.name && !a.automationId) throw new Error('A selector is required');
      return ui.desktop(a.action, a);
    },
    true,
  );
  tool(
    'proteus_open_component',
    'Find MCU/component by reference and verify property dialog identity; stop simulation first.',
    { pid, reference: z.string() },
    (a) => proteus.componentOpen(a.reference, a.pid),
    true,
  );
  tool(
    'proteus_set_firmware',
    'Load verified firmware into MCU, optionally set clock, reopen properties and verify. Supply exactly one of buildId (Keil receipt) or firmwareFile (direct .hex/.elf/.cof/.bin/.omf inside allowedRoots). Simulation must be stopped; no dialogs open.',
    {
      pid,
      projectFile: file,
      reference: z.string(),
      buildId: z.string().uuid().optional(),
      firmwareFile: file.optional(),
      clockHz: z.number().int().positive().optional(),
    },
    (a) => {
      if (a.buildId && a.firmwareFile)
        throw new Error('Provide exactly one of buildId or firmwareFile, not both');
      return a.buildId
        ? exclusive(
            'keil-build',
            () => proteus.setFirmware(a.reference, a.buildId, a.clockHz, a.pid, a.projectFile),
            { waitMs: 130000 },
          )
        : proteus.setFirmware(
            a.reference,
            undefined,
            a.clockHz,
            a.pid,
            a.projectFile,
            a.firmwareFile,
          );
    },
    true,
  );
  tool(
    'proteus_simulation',
    'Start, pause, stop or inspect simulation. Returns native menu state evidence (and optional screenshot; set returnImage=false to skip PNG capture and pair with proteus_scan_canvas).',
    {
      pid,
      action: z.enum(['start', 'pause', 'stop', 'status']),
      returnImage: z.boolean().default(true),
    },
    (a) => proteus.simulation(a.action, a.pid, a.returnImage),
    true,
  );
  tool(
    'proteus_read_logs',
    'Read Proteus Simulation Log or any floating Qt QTool window via EnumWindows + PrintWindow + built-in offline Windows OCR (~130ms). Auto-closes floating QTool windows by default (closeAfter=true) so they cannot eat canvas clicks.',
    {
      pid,
      openSimLog: z.boolean().default(false),
      titlePattern: z.string().max(128).optional(),
      saveImage: z.boolean().default(false),
      closeAfter: z.boolean().default(true),
    },
    (a) =>
      proteus.logs(a.pid, a.openSimLog, {
        titlePattern: a.titlePattern,
        saveImage: a.saveImage,
        closeAfter: a.closeAfter,
      }),
    true,
  );
  tool(
    'proteus_save_project',
    'Back up and save a clone/sandbox project freely (*_ai_exp_* or *_ai_sandbox_*). Refuses to overwrite original projects unless allowOriginal=true after explicit user confirmation.',
    { pid, file, allowOriginal: z.boolean().default(false) },
    (a) => proteus.saveProject(a.file, a.pid, a.allowOriginal),
    true,
  );
  tool(
    'proteus_export_graphics',
    'Export the current schematic sheet via Proteus native Export Graphics (300-DPI bitmap default, auto BMP->PNG conversion when outputPath ends with .png; also supports svg/pdf).',
    {
      pid,
      outputPath: file,
      format: z.enum(['bitmap', 'svg', 'pdf']).default('bitmap'),
      dpi: z
        .union([z.literal(100), z.literal(200), z.literal(300), z.literal(400), z.literal(600)])
        .default(300),
      colours: z.enum(['mono', '16', '256', 'display']).default('display'),
      scope: z.enum(['current_sheet', 'marked_area', 'all_sheets']).default('current_sheet'),
    },
    (a) => proteus.exportGraphics(a),
    true,
  );
  tool(
    'proteus_calibrate_tb',
    'Auto-calibrate a testbench_map.json against live detected LOGICSTATE/LOGICTOGGLE boxes on the active sheet using consensus (dx, dy) matching. Optionally writes the shifted map JSON.',
    {
      pid,
      testbenchMapPath: file,
      outputPath: file.optional(),
      save: z.boolean().default(false),
      maxShiftPx: z.number().int().min(10).max(1500).default(600),
      tolerancePx: z.number().int().min(2).max(40).default(10),
      compact: z.boolean().default(true),
    },
    (a) => proteus.calibrateTestbench(a),
    true,
  );
}
await server.connect(new StdioServerTransport());
