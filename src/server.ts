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
const server = new McpServer({ name: `${app}-mcp`, version: '1.0.0' });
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
    'Open an existing Proteus project and verify its title.',
    { file },
    (a) => proteus.openProteus(a.file),
    true,
  );
  tool(
    'proteus_inspect',
    'Read application controls including native edit values and owned dialogs.',
    {
      pid,
      scope: z
        .enum(['dialogs', 'export', 'devices'])
        .optional()
        .describe(
          'Fast subset: windows/dialogs, export dialog controls, or list items. Omit for full control tree.',
        ),
    },
    (a) => ui.inspect(a.pid, a.scope),
    true,
  );
  tool(
    'proteus_audit_circuit',
    'Export fresh netlist and run circuit health audit: BOM grouped by type/value, isolated pins, unconnected parts, power nets, suspected power shorts, and E12/E24 standard-value hints.',
    { pid },
    (a) => proteus.auditCircuit(a.pid),
    true,
  );
  const cropRect = z.object({
    x: z.number().int().nonnegative(),
    y: z.number().int().nonnegative(),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
  });
  const keyEnum = z.enum(
    Object.keys(ui.PROTEUS_KEY_MAP) as [ui.ProteusKey, ...ui.ProteusKey[]],
  );
  tool(
    'proteus_clone_project',
    'Safely copy a .pdsprj/.dsn project to <name>_<suffix>_<timestamp><ext> without overwriting or deleting the source. Supports optional destDir (inside allowedRoots) and mode="full" (full-project clone, *_ai_exp_*) or mode="module" (isolated sub-module sandbox, *_ai_sandbox_*).',
    {
      file,
      suffix: z
        .string()
        .regex(/^[a-zA-Z0-9_-]{1,32}$/)
        .default('ai_exp'),
      openAfter: z.boolean().default(false),
      destDir: file.optional().describe('Optional destination directory inside allowedRoots'),
      mode: z.enum(['full', 'module']).default('full'),
    },
    (a) => proteus.cloneProject(a.file, a.suffix, a.openAfter, a.destDir, a.mode),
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
    'Fast in-memory Live Observer (~50ms, zero PNG bloat by default): captures PrintWindow in RAM, detects Proteus dark-green wires along scanX/scanY lines, IC bounding boxes, live simulation logic pin dots (Red=HIGH, Blue=LOW, Gray=Hi-Z, Yellow=BUS CONTENTION), and ClipCursor state. Also returns a reusable 5-minute snapshotId for immediate clicks/batches. Set returnImage=true only if you want a cropped PNG image returned.',
    {
      pid,
      region: cropRect.optional(),
      scanX: z.array(z.number().int().nonnegative()).max(20).optional(),
      scanY: z.array(z.number().int().nonnegative()).max(20).optional(),
      icBoxes: z.boolean().default(true),
      logicDots: z.boolean().default(true),
      captureMode: z.enum(['screen', 'window']).default('window'),
      returnImage: z.boolean().default(false),
    },
    (a) => ui.scanCanvas(a),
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
  tool(
    'proteus_label_wires',
    'Batch-assign wire/net labels cleanly in one call: switches to Wire Label Mode via UIA, clicks each (x, y) wire, types the label into Edit Wire Label, presses Enter, and returns to Selection Mode. Zero screenshots required.',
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
      settleMs: z.number().int().min(0).max(500).default(80),
    },
    (a) => proteus.labelWires(a.snapshotId, a.items, a.settleMs),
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
        { returnImage: a.returnImage, allowDialog: a.allowDialog },
      ),
    true,
  );
  tool(
    'proteus_keys',
    'Send any supported Proteus 8 shortcut to focused Proteus (including delete, undo, redo, copy, paste, zoom_in/out/fit, center_cursor, pat, rotate/mirror, run/pause/stop sim, arrows).',
    {
      pid,
      key: keyEnum,
    },
    (a) => ui.keys(ui.PROTEUS_KEY_MAP[a.key as ui.ProteusKey], a.pid),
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
    'Read Proteus window text or (with openSimLog=true) open and extract real Simulation Log error/warning messages cleanly via WM_COMMAND.',
    { pid, openSimLog: z.boolean().default(false) },
    (a) => proteus.logs(a.pid, a.openSimLog),
    true,
  );
  tool(
    'proteus_save_project',
    'Back up and save a clone/sandbox project freely (*_ai_exp_* or *_ai_sandbox_*). Refuses to overwrite original projects unless allowOriginal=true after explicit user confirmation.',
    { pid, file, allowOriginal: z.boolean().default(false) },
    (a) => proteus.saveProject(a.file, a.pid, a.allowOriginal),
    true,
  );
}
await server.connect(new StdioServerTransport());
