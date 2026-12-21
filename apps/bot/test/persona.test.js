import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { ROOT } from '../src/config.js';
import { readPersona } from '../src/persona.js';

test('a missing persona reads as empty instead of throwing', () => {
  const persona = readPersona(join(mkdtempSync(join(tmpdir(), 'persona-')), 'persona.md'));
  assert.deepEqual(persona, { text: '', isEmpty: true, neutralReplies: [] });
});

test('the example persona is complete enough to run with', () => {
  const persona = readPersona(join(ROOT, 'persona.example.md'));
  assert.equal(persona.isEmpty, false);
  assert.ok(persona.neutralReplies.length >= 1);
});
