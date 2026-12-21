// Tasks REST basics, notes REST, and the public ICS calendar feed.
import test, { describe, before } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { db, loadApp, newUser, bearer } from './helpers.js';

const app = await loadApp();
const u = newUser('tasks');
let auth;
const api = (method, path) => request(app)[method](path).set('Authorization', auth);
const points = () => db.prepare('SELECT points FROM users WHERE id = ?').get(u.id).points;

before(async () => { auth = await bearer(u); });

describe('tasks REST', () => {
  test('create with defaults; title required', async () => {
    assert.equal((await api('post', '/api/tasks').send({})).status, 400);
    const res = await api('post', '/api/tasks').send({ title: 'مذاكرة', checklist: [{ text: 'فصل 1', done: false }], labels: ['اختبار'] });
    assert.equal(res.status, 201);
    const t = res.body;
    assert.deepEqual([t.title, t.type, t.priority, t.status, t.archived, t.source, t.user_id], ['مذاكرة', 'academic', 'medium', 'pending', 0, 'manual', u.id]);
    assert.deepEqual(JSON.parse(t.checklist), [{ text: 'فصل 1', done: false }]);
    assert.deepEqual(JSON.parse(t.labels), ['اختبار']);
  });

  test('completing gives 10 points once, un-completing takes them back; created-completed also gives points', async () => {
    const before = points();
    const { body: t } = await api('post', '/api/tasks').send({ title: 'نقاط' });
    const done = await api('put', `/api/tasks/${t.id}`).send({ status: 'completed' });
    assert.equal(done.body.status, 'completed');
    assert.ok(done.body.completed_at);
    assert.equal(points(), before + 10);
    await api('put', `/api/tasks/${t.id}`).send({ status: 'completed' });
    assert.equal(points(), before + 10, 'no double points');
    const undone = await api('put', `/api/tasks/${t.id}`).send({ status: 'pending' });
    assert.equal(undone.body.completed_at, null);
    assert.equal(points(), before);
    await api('post', '/api/tasks').send({ title: 'مكتملة', status: 'completed' });
    assert.equal(points(), before + 10);
  });

  test('update with no known fields returns the task unchanged; missing id is 404', async () => {
    const { body: t } = await api('post', '/api/tasks').send({ title: 'ثابتة' });
    const res = await api('put', `/api/tasks/${t.id}`).send({ nonsense: 1 });
    assert.deepEqual([res.status, res.body.title], [200, 'ثابتة']);
    assert.equal((await api('put', '/api/tasks/999999').send({ title: 'x' })).status, 404);
    assert.equal((await api('delete', '/api/tasks/999999')).status, 404);
  });

  test('archive hides from the default list; ?archived=true lists only archived; unarchive brings it back', async () => {
    const { body: t } = await api('post', '/api/tasks').send({ title: 'للأرشيف' });
    const arch = await api('patch', `/api/tasks/${t.id}/archive`);
    assert.equal(arch.body.archived, 1);
    assert.ok(arch.body.archived_at);
    assert.ok(!(await api('get', '/api/tasks')).body.some((x) => x.id === t.id));
    assert.deepEqual((await api('get', '/api/tasks?archived=true')).body.map((x) => x.id), [t.id]);
    await api('patch', `/api/tasks/${t.id}/unarchive`);
    assert.ok((await api('get', '/api/tasks')).body.some((x) => x.id === t.id));
  });

  test('delete', async () => {
    const { body: t } = await api('post', '/api/tasks').send({ title: 'للحذف' });
    assert.deepEqual((await api('delete', `/api/tasks/${t.id}`)).body, { ok: true });
    assert.equal(db.prepare('SELECT 1 FROM tasks WHERE id = ?').get(t.id), undefined);
  });

});

describe('notes REST', () => {
  test('create, pin, list pinned first, edit, empty content rejected, delete', async () => {
    const a = (await api('post', '/api/notes').send({ content: 'أولى' })).body;
    const b = (await api('post', '/api/notes').send({ content: 'ثانية' })).body;
    assert.equal((await api('post', '/api/notes').send({ content: '   ' })).status, 400);
    await api('put', `/api/notes/${a.id}`).send({ pinned: true });
    const list = (await api('get', '/api/notes')).body;
    assert.deepEqual(list.slice(0, 2).map((n) => n.id), [a.id, b.id]);
    assert.equal((await api('put', `/api/notes/${b.id}`).send({ content: '' })).status, 400);
    const edited = await api('put', `/api/notes/${b.id}`).send({ content: 'معدلة' });
    assert.deepEqual([edited.body.content, edited.body.pinned], ['معدلة', 0]);
    assert.deepEqual((await api('delete', `/api/notes/${b.id}`)).body, { ok: true });
  });
});

describe('ICS calendar feed', () => {
  test('GET /api/calendar/ics/:token.ics lists dated, non-archived tasks only', async () => {
    const owner = newUser('cal');
    const ins = db.prepare('INSERT INTO tasks (user_id, title, due_date, priority, status, archived) VALUES (?, ?, ?, ?, ?, ?)');
    const allDay = ins.run(owner.id, 'تسليم, التقرير', '2025-03-10', 'medium', 'pending', 0).lastInsertRowid;
    const timed = ins.run(owner.id, 'اختبار', '2025-03-11T09:00', 'urgent', 'pending', 0).lastInsertRowid;
    const doneTask = ins.run(owner.id, 'منتهية', '2025-03-12', 'low', 'completed', 0).lastInsertRowid;
    const archived = ins.run(owner.id, 'مؤرشفة', '2025-03-13', 'low', 'pending', 1).lastInsertRowid;
    const undated = ins.run(owner.id, 'بدون موعد', null, 'low', 'pending', 0).lastInsertRowid;

    const res = await request(app).get(`/api/calendar/ics/${owner.calendarToken}.ics`).set('Host', 'tasks.example.test');
    assert.equal(res.status, 200);
    assert.match(res.headers['content-type'], /^text\/calendar; charset=utf-8/);
    assert.match(res.headers['cache-control'], /no-store/);
    assert.match(res.headers['content-disposition'], /filename="tasks.ics"/);
    const ics = res.text;
    assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
    assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
    assert.match(ics, /X-WR-TIMEZONE:Asia\/Riyadh/);
    assert.equal(ics.match(/BEGIN:VEVENT/g).length, 3);
    assert.ok(ics.includes(`UID:task-${allDay}@tasks.example.test`));
    assert.ok(ics.includes(`UID:task-${timed}@tasks.example.test`));
    assert.ok(ics.includes(`UID:task-${doneTask}@tasks.example.test`));
    assert.ok(!ics.includes(`UID:task-${archived}@`));
    assert.ok(!ics.includes(`UID:task-${undated}@`));
    assert.ok(ics.includes('SUMMARY:تسليم\\, التقرير'), 'commas are escaped');
    assert.ok(ics.includes('DTSTART;VALUE=DATE:20250310\r\nDTEND;VALUE=DATE:20250311'));
    assert.ok(ics.includes('DTSTART:20250311T060000Z\r\nDTEND:20250311T070000Z'), '09:00 Riyadh is 06:00 UTC, 1 hour by default');
    assert.equal(ics.match(/BEGIN:VALARM/g).length, 2, 'two alarms for the urgent task only');
    assert.ok(ics.includes('STATUS:CANCELLED'), 'completed tasks are exported as cancelled');
  });

  test('unknown token is 404; token management via REST', async () => {
    assert.equal((await request(app).get('/api/calendar/ics/nope.ics')).status, 404);
    const info0 = await api('get', '/api/calendar/info');
    assert.equal(info0.body.token, u.calendarToken);
    const regen = await api('post', '/api/calendar/regenerate');
    assert.match(regen.body.token, /^[0-9a-f]{48}$/);
    assert.equal((await request(app).get(`/api/calendar/ics/${u.calendarToken}.ics`)).status, 404, 'the old token stops working');
    assert.equal((await request(app).get(`/api/calendar/ics/${regen.body.token}.ics`)).status, 200);
    assert.equal((await request(app).get(`/api/calendar/ics/${regen.body.token}`)).status, 200, 'the .ics suffix is optional');
    const info = await api('get', '/api/calendar/info').set('Host', 'h.test');
    assert.equal(info.body.httpsUrl, `http://h.test/api/calendar/ics/${regen.body.token}.ics`);
    assert.equal(info.body.webcalUrl, `webcal://h.test/api/calendar/ics/${regen.body.token}.ics`);
    await api('post', '/api/calendar/revoke');
    assert.deepEqual((await api('get', '/api/calendar/info')).body, { token: null, httpsUrl: null, webcalUrl: null });
  });
});
