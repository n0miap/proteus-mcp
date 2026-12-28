import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  openProteus,
  pickDevices,
  placeComponents,
  exportNetlist,
  isSandboxProject,
} from '../dist/src/proteus.js';
import { scanCanvas, closeDesktopHelper } from '../dist/src/desktop.js';
import { ARTIFACTS } from '../dist/src/common.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);

function usage() {
  console.log(`Usage: node scripts/probe-catalog.mjs --parts <CSV> --sandbox <file.pdsprj> [--merge] [--help]

Automates live Proteus 8.17 sandbox probing for new catalog entries:
  1. Opens a sandbox .pdsprj (never touches originals).
  2. Picks requested parts, places them in an airy grid, scans IC boxes, and exports SDF.
  3. Writes artifacts/probe-report-<ts>.json (and optionally merges SDF-verified stubs with --merge).`);
}

function getFlag(name) {
  const idx = args.indexOf(name);
  return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : undefined;
}

if (args.includes('--help') || args.includes('-h') || !args.length) {
  usage();
  process.exit(0);
}

const partsCsv = getFlag('--parts');
const sandboxFile = getFlag('--sandbox');
const merge = args.includes('--merge');

if (!partsCsv || !sandboxFile) {
  console.error('Error: --parts and --sandbox are required. Run with --help for usage.');
  process.exit(1);
}

const requested = [
  ...new Set(
    partsCsv
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  ),
];
const absSandbox = path.resolve(sandboxFile);
if (!isSandboxProject(absSandbox)) {
  console.error(
    `Error: Refusing to probe non-sandbox project "${absSandbox}". Use a clone under ai_exp/ or ai_sandbox/ (*_ai_exp_* / *_ai_sandbox_*).`,
  );
  process.exit(1);
}

async function main() {
  const opened = await openProteus(absSandbox, { autoRecovery: 'yes' });
  const pid = opened.pid;
  const skipped = [];
  const probed = [];
  let scan = await scanCanvas({
    pid,
    icBoxes: true,
    pinTips: true,
    logicDots: false,
    returnImage: false,
  });
  const pitch = scan.gridPitchPx ?? 12;

  const picked = [];
  for (const part of requested) {
    try {
      const r = await pickDevices(pid, [part]);
      if (r.verified) picked.push(part);
      else skipped.push({ part, reason: r.error ?? 'pick failed' });
    } catch (e) {
      skipped.push({ part, reason: e instanceof Error ? e.message : String(e) });
    }
  }

  let col = 0;
  let row = 0;
  for (const part of picked) {
    const x = Math.round(420 + col * Math.max(220, pitch * 20));
    const y = Math.round(280 + row * Math.max(200, pitch * 18));
    try {
      await placeComponents(scan.snapshotId, { device: part, items: [{ x, y }], autoPick: false });
      probed.push({ part, x, y });
    } catch (e) {
      skipped.push({ part, reason: e instanceof Error ? e.message : String(e) });
    }
    col++;
    if (col >= 4) {
      col = 0;
      row++;
    }
  }

  scan = await scanCanvas({
    pid,
    icBoxes: true,
    pinTips: true,
    logicDots: false,
    returnImage: false,
  });
  const netlist = await exportNetlist(pid);
  const sdfPinsByType = new Map();
  const typeByRef = {};
  for (const [ref, p] of Object.entries(netlist.parts)) {
    typeByRef[ref] = p.type.toUpperCase();
    if (!sdfPinsByType.has(p.type.toUpperCase()))
      sdfPinsByType.set(p.type.toUpperCase(), new Set());
  }
  for (const pins of Object.values(netlist.nets)) {
    for (const [ref, pin] of pins) {
      const t = typeByRef[ref];
      if (t && sdfPinsByType.has(t)) sdfPinsByType.get(t).add(pin);
    }
  }

  const report = {
    timestamp: new Date().toISOString(),
    sandbox: absSandbox,
    gridPitchPx: scan.gridPitchPx,
    requested,
    probed: probed.map((p) => ({
      ...p,
      sdfPins: [...(sdfPinsByType.get(p.part.toUpperCase()) ?? [])].sort(),
    })),
    skipped,
    sdfPath: netlist.sdfPath,
  };

  const outPath = path.join(ARTIFACTS, `probe-report-${Date.now()}.json`);
  await fs.writeFile(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
  console.log(`Saved probe report: ${outPath}`);
  console.log(`Probed: ${report.probed.length} | Skipped: ${report.skipped.length}`);

  if (merge && report.probed.length > 0) {
    const catPath = path.join(ROOT, 'data', 'ic-pinouts.json');
    const cat = JSON.parse(await fs.readFile(catPath, 'utf8'));
    const existing = new Set(cat.parts.map((p) => p.part.toUpperCase()));
    let added = 0;
    for (const item of report.probed) {
      if (existing.has(item.part.toUpperCase()) || !item.sdfPins.length) continue;
      cat.parts.push({
        part: item.part.toUpperCase(),
        domain: 'digital',
        category: 'probed',
        package: 'AUTO',
        verified: false,
        powerPins: 'hidden',
        simModel: false,
        boxW: 6,
        boxH: Math.max(4, item.sdfPins.length),
        pinLeadGrids: 2,
        minPitchX: 24,
        minPitchY: 16,
        sdfPins: item.sdfPins,
        pins: [],
        quirks: ['Auto-probed stub; measure exact side/offset before place_ic_block.'],
      });
      existing.add(item.part.toUpperCase());
      added++;
    }
    if (added > 0) {
      await fs.writeFile(catPath, JSON.stringify(cat, null, 2) + '\n', 'utf8');
      console.log(`Merged ${added} new entries into data/ic-pinouts.json`);
    }
  }
}

try {
  await main();
} finally {
  await closeDesktopHelper().catch(() => {});
}
