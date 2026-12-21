import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { FEATURE_DEFAULTS, cleanFeatures, createFeatures } from '../src/features.js';

const tempFile = () => join(mkdtempSync(join(tmpdir(), 'features-')), 'features.json');

test('without a file, quiet hours and the per-person limit come from .env', () => {
  const features = createFeatures(tempFile(), { quietStartHour: 0, quietEndHour: 8, maxPerNumberPerDay: 5 });
  assert.deepEqual(features.get().quiet, { on: true, start: 0, end: 8 });
  assert.equal(features.get().perPersonDaily, 5);
  assert.equal(createFeatures(tempFile(), { quietStartHour: 0, quietEndHour: 0 }).get().quiet.on, false);
});

test('unknown keys and bad values are dropped, good ones kept', () => {
  const clean = cleanFeatures({ strangers: 'no', groups: false, speed: 'turbo', perPersonDaily: 99, quiet: { on: true, start: 25, end: 7 }, extra: 1 });
  assert.equal(clean.strangers, true);
  assert.equal(clean.groups, false);
  assert.equal(clean.speed, FEATURE_DEFAULTS.speed);
  assert.equal(clean.perPersonDaily, FEATURE_DEFAULTS.perPersonDaily);
  assert.deepEqual(clean.quiet, { on: true, start: 0, end: 7 });
  assert.equal('extra' in clean, false);
});

test('set saves to the file, and a broken file keeps the last good switches', () => {
  const path = tempFile();
  const features = createFeatures(path);
  assert.equal(features.set({ speed: 'fast', groups: false }).speed, 'fast');
  assert.equal(createFeatures(path).get().groups, false);
  assert.ok(features.speedFactor() < 1);
  writeFileSync(path, '{ broken');
  assert.equal(features.get().speed, 'fast');
});
