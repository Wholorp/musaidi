import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createNoteReader, createTaskClient, createTaskReader } from '../src/tasks.js';

function stubFetch(responses) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    const [status, json] = responses.shift();
    return { ok: status < 400, status, json: async () => json };
  };
  return { calls, restore: () => { globalThis.fetch = original; } };
}

test('the new site gets the task ready-made, with its due date', async () => {
  const stub = stubFetch([[201, { taskId: 7 }]]);
  try {
    const id = await createTaskClient({ url: 'http://site', token: 't' })({ title: 'اتصل بالمورد', dueDate: '2026-11-12T16:00'}, '966500000001');
    assert.equal(id, 7);
    assert.equal(stub.calls.length, 1);
    assert.equal(stub.calls[0].url, 'http://site/api/tasks/webhook');
    assert.equal(stub.calls[0].body.due_date, '2026-11-12T16:00');
  } finally { stub.restore(); }
});

test('an older site without the direct webhook falls back to the email webhook', async () => {
  const stub = stubFetch([[404, {}], [200, { taskId: 9 }]]);
  try {
    const id = await createTaskClient({ url: 'http://site', token: 't' })({ title: 'مهمة' }, '966500000001');
    assert.equal(id, 9);
    assert.equal(stub.calls[1].url, 'http://site/api/gmail/webhook');
  } finally { stub.restore(); }
});

test('the database readers open the file read-only and return only this user\'s open items', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const path = join(mkdtempSync(join(tmpdir(), 'tasks-db-')), 'database.sqlite');
  const db = new DatabaseSync(path);
  db.exec(`CREATE TABLE tasks (id INTEGER, user_id INTEGER, title TEXT, description TEXT, type TEXT, due_date TEXT, priority TEXT, status TEXT, archived INTEGER);
    INSERT INTO tasks VALUES (1, 7, 'مفتوحة', '', 'project', '2026-11-02', 'high', 'pending', 0),
      (2, 7, 'خلصت', '', 'project', NULL, 'low', 'completed', 0),
      (3, 8, 'لغيري', '', 'project', NULL, 'low', 'pending', 0);`);
  db.close();

  const tasks = await createTaskReader({ path, userId: 7 })();
  assert.deepEqual(tasks.map((t) => t.title), ['مفتوحة']);
  // A site without a notes table yet reads as no notes.
  assert.deepEqual(await createNoteReader({ path, userId: 7 })(), []);
});
