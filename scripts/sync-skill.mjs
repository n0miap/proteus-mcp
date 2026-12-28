import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'skill');
const DST =
  process.env.PROTEUS_SKILL_DIR ||
  path.join(os.homedir(), '.gemini', 'config', 'skills', 'proteus-automation');
const checkOnly = process.argv.includes('--check');

async function walk(dir, base = dir) {
  const out = [];
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(full, base)));
    else if (e.isFile()) out.push(path.relative(base, full).replace(/\\/g, '/'));
  }
  return out.sort();
}

const files = await walk(SRC);
const drifted = [];
const synced = [];

for (const rel of files) {
  const sPath = path.join(SRC, rel);
  const dPath = path.join(DST, rel);
  const sBuf = await fs.readFile(sPath);
  let dBuf = null;
  try {
    dBuf = await fs.readFile(dPath);
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  if (!dBuf || !sBuf.equals(dBuf)) {
    if (checkOnly) {
      drifted.push(dBuf ? `DRIFT ${rel}` : `MISSING ${rel}`);
    } else {
      await fs.mkdir(path.dirname(dPath), { recursive: true });
      await fs.writeFile(dPath, sBuf);
      synced.push(rel);
    }
  }
}

if (checkOnly) {
  if (drifted.length) {
    console.error(`Skill sync drift detected (${drifted.length}):\n  ${drifted.join('\n  ')}`);
    process.exit(1);
  }
  console.log(`Skill sync OK (${files.length} files identical between skill/ and ${DST})`);
} else {
  console.log(`Synced ${synced.length}/${files.length} skill file(s) -> ${DST}`);
}
