// A fresh clone has no data/ folder: opening the database must create it, not crash.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('the database folder is created on first run', () => {
  const root = mkdtempSync(join(tmpdir(), 'musaidi-first-run-'));
  const file = join(root, 'missing', 'deeper', 'app.sqlite');
  try {
    const out = execFileSync(process.execPath, ['-e', "import('./src/models/db.js').then((m) => console.log(m.default.pragma('user_version', { simple: true })))"], {
      cwd: new URL('..', import.meta.url).pathname,
      env: { ...process.env, DATABASE_PATH: file },
      encoding: 'utf8',
    });
    assert.equal(out.trim(), '1');
    assert.ok(existsSync(file));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
