import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createPanel } from '../src/panel.js';
import { createStore } from '../src/store.js';
import { createFeatures } from '../src/features.js';

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'panel-'));
  const config = { timeZone: 'Asia/Riyadh', maxPerDay: 60, maxPerHour: 12, historyLimit: 20, claudeHistoryLimit: 100, maxNotes: 3 };
  const store = createStore(join(dir, 'data'), config);
  const logDir = join(dir, 'logs');
  mkdirSync(logDir);
  const personaPath = join(dir, 'persona.md');
  writeFileSync(personaPath, '# من أنا\nسكرتير خالد\n# متى أحوّل للمالك\nالرد المحايد: أرجع لك\n');
  const commands = [];
  const command = async (text) => {
    commands.push(text);
    if (text.startsWith('تجاهل ')) store.ignore(text.split(' ')[1]);
    if (text === 'ايقاف') store.setPaused(true);
    return 'تم';
  };
  const features = createFeatures(join(dir, 'features.json'));
  const panel = createPanel({ config, features, store, isConnected: () => true, command, logDir, personaPath });
  return { panel, store, logDir, personaPath, commands };
}

test('status reports limits, lists and the persona', async () => {
  const { panel, store } = setup();
  store.addTaskPerson('966500000001');
  const { status } = await panel.handle({ op: 'status' });
  assert.equal(status.paused, false);
  assert.equal(status.connected, true);
  assert.equal(status.today.maxPerDay, 60);
  assert.deepEqual(status.watched, ['966500000001']);
  assert.deepEqual(status.persona, { empty: false, neutralReplies: 1 });
});

test('pause goes through the bot command, and the ignore list can be edited both ways', async () => {
  const { panel, store, commands } = setup();
  await panel.handle({ op: 'pause' });
  assert.ok(store.isPaused());
  let r = await panel.handle({ op: 'ignore', number: '0551234567' });
  assert.deepEqual(r.ignored, ['966551234567']);
  r = await panel.handle({ op: 'unignore', number: '966551234567' });
  assert.deepEqual(r.ignored, []);
  assert.equal((await panel.handle({ op: 'ignore', number: 'abc' })).ok, false);
  assert.deepEqual(commands, ['ايقاف', 'تجاهل 966551234567']);
});

test('activity is newest first, without connection noise', async () => {
  const { panel, logDir } = setup();
  writeFileSync(join(logDir, '2026-11-02.log'), '2026-11-02 10:00:00\t966511111111\tمرحبا\tأهلاً\treplied\n');
  writeFileSync(join(logDir, '2026-11-03.log'), [
    '2026-11-03 09:00:00\tsystem\tloading\t99%',
    '2026-11-03 09:00:01\tsystem\tready\tمتصل',
    '2026-11-03 09:05:00\t966522222222\tكم السعر\t-\thandoff',
  ].join('\n') + '\n');
  const { activity } = await panel.handle({ op: 'activity' });
  assert.deepEqual(activity.map((e) => e.event ?? e.reason), ['handoff', 'ready', 'replied']);
  assert.equal(activity[0].reply, '');
});

test('the persona can be read and replaced whole', async () => {
  const { panel, personaPath } = setup();
  assert.match((await panel.handle({ op: 'persona_get' })).text, /الرد المحايد/);
  const r = await panel.handle({ op: 'persona_set', text: '# من أنا\nجديد' });
  assert.deepEqual([r.ok, r.empty, r.neutralReplies], [true, false, 0]);
  assert.equal(readFileSync(personaPath, 'utf8'), '# من أنا\nجديد\n');
  assert.equal((await panel.handle({ op: 'persona_set', text: 'x'.repeat(20_001) })).ok, false);
  assert.equal((await panel.handle({ op: 'nope' })).ok, false);
});

test('features can be read and changed from the app', async () => {
  const { panel } = setup();
  assert.equal((await panel.handle({ op: 'features_get' })).features.strangers, true);
  const { features } = await panel.handle({ op: 'features_set', features: { strangers: false, speed: 'slow' } });
  assert.equal(features.strangers, false);
  assert.equal(features.speed, 'slow');
  assert.equal((await panel.handle({ op: 'features_get' })).features.speed, 'slow');
});

test('pairing tells the website whether WhatsApp is linked and the current code', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'panel-pair-'));
  const store = createStore(join(dir, 'data'), { timeZone: 'Asia/Riyadh', maxPerDay: 60, maxPerHour: 12, historyLimit: 20, claudeHistoryLimit: 100, maxNotes: 3 });
  let linked = false;
  const panel = createPanel({
    config: { timeZone: 'Asia/Riyadh' }, store, isConnected: () => linked, command: async () => '',
    logDir: dir, personaPath: join(dir, 'persona.md'),
    pairing: () => (linked ? { code: null, at: null } : { code: 'AB12CD34', at: '2026-12-21T10:00:00.000Z' }),
  });
  assert.deepEqual(await panel.handle({ op: 'pairing' }), { ok: true, connected: false, code: 'AB12CD34', at: '2026-12-21T10:00:00.000Z' });
  linked = true;
  assert.deepEqual(await panel.handle({ op: 'pairing' }), { ok: true, connected: true, code: null, at: null });
});
