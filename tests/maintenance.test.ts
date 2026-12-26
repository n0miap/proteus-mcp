import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, ARTIFACTS, id } from '../src/common.js';
test('cleanup defaults to listing, excludes locks and recent/foreign files, deletion is explicit', async () => {
  const { cleanArtifacts, cleanupCandidate } = await import(
    pathToFileURL(path.join(ROOT, 'scripts/clean-artifacts.mjs')).href
  );
  const dir = path.join(ARTIFACTS, 'cleanup-test-' + id());
  await fs.mkdir(dir);
  try {
    const now = Date.now(),
      old = new Date(now - 15 * 86400000);
    for (const name of ['screen-abc.png', 'build-abc.json', 'other.png', 'screen-def.png']) {
      await fs.writeFile(path.join(dir, name), 'test');
      if (name !== 'screen-def.png') await fs.utimes(path.join(dir, name), old, old);
    }
    assert.equal(cleanupCandidate('keil-build.lock', 0, now), false);
    const listed = await cleanArtifacts(dir, { now });
    assert.equal(listed.files.length, 2);
    assert.equal((await fs.readdir(dir)).length, 4);
    await fs.writeFile(path.join(dir, 'keil-build.lock'), 'active');
    assert.equal((await cleanArtifacts(dir, { remove: true, now })).files.length, 0);
    assert.equal(await fs.readFile(path.join(dir, 'keil-build.lock'), 'utf8'), 'active');
    await fs.unlink(path.join(dir, 'keil-build.lock'));
    const deleted = await cleanArtifacts(dir, { remove: true, now });
    assert.equal(deleted.files.length, 2);
    assert.deepEqual((await fs.readdir(dir)).sort(), ['other.png', 'screen-def.png']);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
