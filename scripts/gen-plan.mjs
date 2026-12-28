import fs from 'node:fs/promises';
import path from 'node:path';
import { listTemplates, expandTemplate } from '../dist/src/templates.js';

const args = process.argv.slice(2);

function usage() {
  console.log(`Usage:
  node scripts/gen-plan.mjs --list
  node scripts/gen-plan.mjs --template <name> --args '<json>' [--out <plan.json>]`);
}

function getFlag(name) {
  const idx = args.indexOf(name);
  return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : undefined;
}

if (args.includes('--help') || args.includes('-h') || !args.length) {
  usage();
  process.exit(0);
}

if (args.includes('--list')) {
  const list = listTemplates();
  console.log(`Available templates (${list.length}):`);
  for (const t of list) {
    console.log(`  [${t.domain}] ${t.name} — ${t.description}`);
    if (t.requiredParams.length) console.log(`    required: ${t.requiredParams.join(', ')}`);
    if (t.optionalParams.length) console.log(`    optional: ${t.optionalParams.join(', ')}`);
  }
  process.exit(0);
}

const tplName = getFlag('--template');
if (!tplName) {
  console.error('Error: --template or --list is required. Run with --help.');
  process.exit(1);
}
const rawArgs = getFlag('--args') ?? '{}';
const params = JSON.parse(rawArgs);
const steps = expandTemplate(tplName, params);
const payload = JSON.stringify({ template: tplName, params, steps }, null, 2) + '\n';
const outFile = getFlag('--out');
if (outFile) {
  const absOut = path.resolve(outFile);
  await fs.mkdir(path.dirname(absOut), { recursive: true });
  await fs.writeFile(absOut, payload, 'utf8');
  console.log(`Wrote ${steps.length} steps to ${absOut}`);
} else {
  process.stdout.write(payload);
}
