import path from 'node:path';
import { runPlan } from '../dist/src/proteus.js';
import { closeDesktopHelper } from '../dist/src/desktop.js';

const args = process.argv.slice(2);
const verbose = args.includes('--verbose');
const planArg = args.find((a) => !a.startsWith('--'));
if (!planArg) {
  console.error('Usage: node scripts/run-plan.mjs <plan.json> [--verbose]');
  process.exit(1);
}
const planPath = path.resolve(planArg);
try {
  const result = await runPlan({ planPath, compact: !verbose, verbose });
  console.log(JSON.stringify(result));
  if (!result.ok) process.exitCode = 1;
} catch (err) {
  console.error(
    JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }),
  );
  process.exitCode = 1;
} finally {
  closeDesktopHelper();
}
