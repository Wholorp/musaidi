import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createBot } from '../src/bot.js';
import { NO_REPLY } from '../src/claude.js';
import { hourIn } from '../src/policy.js';
import { createStore } from '../src/store.js';
import { createFeatures } from '../src/features.js';
import { TOOLS as TOOL_FLAGS } from '../src/tools.js';

const OWNER = '966500000000';
const OWNER_ID = `${OWNER}@c.us`;
const OWNER_LID = '111@lid';
const PERSON = '966511111111';
const PERSON_ID = `${PERSON}@c.us`;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const SETTLE_MS = 60;

let nextId = 0;

function harness(overrides = {}) {
  const config = {
    ownerNumber: OWNER,
    ownerName: 'خالد',
    timeZone: 'Asia/Riyadh',
    quietStartHour: 0,
    quietEndHour: 0,
    batchWindowMs: 15,
    maxBatchWaitMs: 1000,
    minDelayMs: 1,
    maxDelayMs: 2,
    typingCharsPerSecond: 1000,
    maxTypingMs: 5,
    maxPerHour: 12,
    maxPerDay: 60,
    maxPerNumberPerDay: 8,
    groupBatchMs: 10,
    maxGroupPerHour: 30,
    conversationMs: 1000,
    attachmentTtlMs: 1000,
    taskBatchMs: 10,
    reminderStartHour: 8,
    reminderEndHour: 22,
    takeoverMs: 1000,
    historyLimit: 20,
    claudeHistoryLimit: 100,
    maxNotes: 3,
    retryDelaysMs: [5, 5],
    resumeWindowMs: 1000,
    workGroups: [GROUP],
    ...overrides.config,
  };
  const h = {
    sent: [],
    typed: [],
    calls: [],
    turns: [],
    logs: [],
    system: [],
    files: [],
    analyses: [],
    createdTasks: [],
    quoted: [],
    finds: [],
    recent: [],
    persona: { text: 'persona', isEmpty: false, neutralReplies: ['أرجع لك قريب'], ...overrides.persona },
    failSends: 0,
  };
  const dir = overrides.dir ?? mkdtempSync(join(tmpdir(), 'bot-'));
  h.dir = dir;
  h.store = createStore(dir, config);
  h.generate = overrides.generate ?? (async () => ({ reply: 'أهلاً', needsOwner: false }));

  const wa = {
    isConnected: () => true,
    isOwnId: (id) => id === OWNER_ID || id === OWNER_LID,
    resolve: async (id) => ({ number: id === '222@lid' ? PERSON : id.split('@')[0], name: 'سالم' }),
    showTyping: async (chatId) => h.typed.push({ chatId, atSend: h.sent.length }),
    sendQuoted: async (chatId, text, quotedId) => {
      h.quoted.push({ chatId, text, quotedId });
      await h.bot.onMessage(own(chatId, text));
    },
    recentMessages: async () => h.recent,
    chatIdForNumber: async (number) => (number === '966599000000' ? null : `${number}@c.us`),
    quotesClaude: async (message) => Boolean(message.quotesClaude),
    downloadMedia: async (message) => message.media,
    groups: async () => overrides.groups ?? [],
    sendFile: async (chatId, data, filename, caption, mimetype) => {
      h.files.push({ chatId, data, filename, caption, ...(mimetype && { mimetype }) });
      // A media echo carries the caption as its body, and arrives for private chats too.
      await h.bot.onMessage(own(chatId, caption));
    },
    sendText: async (chatId, text) => {
      if (h.failSends > 0) {
        h.failSends -= 1;
        throw new Error('send failed');
      }
      h.sent.push({ chatId, text });
      // WhatsApp echoes every outgoing message before sendMessage resolves.
      await h.bot.onMessage(own(chatId, text));
    },
  };
  h.bot = createBot({
    config,
    features: overrides.features,
    store: h.store,
    wa,
    generate: (args) => {
      h.calls.push(args);
      return h.generate(args);
    },
    converse: async (args) => {
      h.turns.push(args);
      const reply = await (overrides.converse ?? (async () => 'رد كلود'))(args);
      return reply ?? '';
    },
    listTasks: overrides.listTasks ?? null,
    notes: overrides.notes ?? null,
    finance: overrides.finance ?? null,
    control: overrides.control ?? null,
    transcribe: overrides.transcribe ?? null,
    loadPersona: () => h.persona,
    analyzeTask: overrides.analyzeTask
      ? async (args) => {
          h.analyses.push(args);
          return overrides.analyzeTask(args);
        }
      : null,
    createTask: overrides.createTask
      ? async (task, requester) => {
          h.createdTasks.push({ task, requester });
          return overrides.createTask(task, requester);
        }
      : null,
    findMessage: async (args) => {
      h.finds.push(args);
      return (overrides.findMessage ?? (async () => ({ number: 1, note: 'هذي كلامك عن العقد' })))(args);
    },
    log: {
      message: (entry) => h.logs.push(entry),
      system: (event, detail) => h.system.push({ event, detail }),
    },
  });
  h.reasons = () => h.logs.map((entry) => entry.reason);
  return h;
}

function own(to, body) {
  nextId += 1;
  return { id: { _serialized: `o${nextId}` }, fromMe: true, from: OWNER_ID, to, body, type: 'chat', timestamp: now() };
}

function incoming(body, extra = {}) {
  nextId += 1;
  return { id: { _serialized: `i${nextId}` }, fromMe: false, from: PERSON_ID, to: OWNER_ID, body, type: 'chat', timestamp: now(), ...extra };
}

const now = () => Math.floor(Date.now() / 1000) + 1;

test('consecutive messages get a single reply, typed first, with memory', async () => {
  const h = harness();
  await h.bot.onMessage(incoming('السلام عليكم'));
  await sleep(5);
  await h.bot.onMessage(incoming('كيف حالك'));
  await sleep(SETTLE_MS);

  assert.deepEqual(h.sent, [{ chatId: PERSON_ID, text: 'أهلاً' }]);
  assert.equal(h.calls.length, 1);
  assert.deepEqual(h.typed, [{ chatId: PERSON_ID, atSend: 0 }]);
  assert.deepEqual(h.calls[0].history.map((m) => m.content), ['السلام عليكم', 'كيف حالك']);
  assert.deepEqual(h.store.history(PERSON).map((m) => m.role), ['user', 'user', 'assistant']);
  assert.deepEqual(h.reasons(), ['replied']);
});

test('groups, status, broadcast, old and own messages get no reply', async () => {
  const h = harness();
  await h.bot.onMessage(incoming('مرحبا', { from: '123@g.us' }));
  await h.bot.onMessage(incoming('مرحبا', { from: 'status@broadcast', isStatus: true }));
  await h.bot.onMessage(incoming('مرحبا', { from: '123@broadcast', broadcast: true }));
  await h.bot.onMessage(incoming('مرحبا', { from: '123@newsletter' }));
  await h.bot.onMessage(incoming('مرحبا', { timestamp: now() - 60 }));
  await h.bot.onMessage(incoming('مرحبا', { from: OWNER_ID }));
  await sleep(SETTLE_MS);
  assert.equal(h.sent.length, 0);
  assert.equal(h.calls.length, 0);
});

test('duplicate events for one message are handled once', async () => {
  const h = harness();
  const msg = incoming('مرحبا');
  await h.bot.onMessage(msg);
  await h.bot.onMessage(msg);
  await sleep(SETTLE_MS);
  assert.equal(h.sent.length, 1);
  assert.equal(h.store.history(PERSON).length, 2);
});

test('a message from a @lid chat resolves to the phone number', async () => {
  const h = harness();
  await h.bot.onMessage(incoming('مرحبا', { from: '222@lid' }));
  await sleep(SETTLE_MS);
  assert.deepEqual(h.sent, [{ chatId: '222@lid', text: 'أهلاً' }]);
  assert.equal(h.store.history(PERSON).length, 2);
});

test('the bot own reply does not count as an owner takeover', async () => {
  const h = harness();
  await h.bot.onMessage(incoming('مرحبا'));
  await sleep(SETTLE_MS);
  assert.equal(h.store.isTakenOver(PERSON), false);
  await h.bot.onMessage(incoming('وينك'));
  await sleep(SETTLE_MS);
  assert.equal(h.sent.length, 2);
});

test('an owner message cancels the pending reply and silences that chat only', async () => {
  const h = harness();
  await h.bot.onMessage(incoming('مرحبا'));
  await h.bot.onMessage(own(PERSON_ID, 'هلا والله'));
  await sleep(SETTLE_MS);
  assert.equal(h.sent.length, 0);
  assert.equal(h.store.isTakenOver(PERSON), true);
  assert.equal(h.store.history(PERSON).at(-1).content, 'هلا والله');

  await h.bot.onMessage(incoming('متى نتكلم يعني'));
  await h.bot.onMessage(incoming('مرحبا', { from: '966522222222@c.us' }));
  await sleep(SETTLE_MS);
  assert.deepEqual(h.sent.map((m) => m.chatId), ['966522222222@c.us']);
  assert.ok(h.reasons().includes('owner_takeover'));
});

test('takeover expires after the configured time', async () => {
  const h = harness({ config: { takeoverMs: 20 } });
  await h.bot.onMessage(own(PERSON_ID, 'هلا'));
  await sleep(30);
  await h.bot.onMessage(incoming('مرحبا'));
  await sleep(SETTLE_MS);
  assert.equal(h.sent.length, 1);
});

test('self-chat commands work through own id, own lid and the terminal path', async () => {
  const h = harness();
  await h.bot.onMessage(own(OWNER_ID, 'ايقاف'));
  assert.equal(h.store.isPaused(), true);
  assert.equal(h.sent.at(-1).text, 'تم الإيقاف');

  await h.bot.onMessage(incoming('مرحبا'));
  await sleep(SETTLE_MS);
  assert.equal(h.calls.length, 0);
  assert.ok(h.reasons().includes('bot_paused'));

  await h.bot.onMessage(own(OWNER_LID, 'تشغيل'));
  assert.equal(h.store.isPaused(), false);

  await h.bot.onMessage(own(OWNER_ID, 'تجاهل +٩٦٦٥٢٢٢٢٢٢٢٢'));
  assert.equal(h.store.isIgnored('966522222222'), true);

  const status = await h.bot.command('حالة');
  assert.match(status, /البوت: يعمل/);
  assert.match(status, /قائمة التجاهل: 1/);
  assert.equal(await h.bot.command('ملاحظة عادية'), null);
  assert.equal(h.store.isTakenOver(OWNER), false);
});

test('ايقاف cancels replies already waiting', async () => {
  const h = harness();
  await h.bot.onMessage(incoming('مرحبا'));
  await h.bot.command('إيقاف');
  await sleep(SETTLE_MS);
  assert.equal(h.sent.length, 0);
  assert.equal(h.calls.length, 0);
});

test('ignored numbers get nothing and leave no memory', async () => {
  const h = harness();
  await h.bot.command(`تجاهل ${PERSON}`);
  await h.bot.onMessage(incoming('مرحبا'));
  await sleep(SETTLE_MS);
  assert.equal(h.sent.length, 0);
  assert.equal(h.store.history(PERSON).length, 0);
  assert.deepEqual(h.reasons(), ['ignored']);
});

test('per-person limit silences the bot', async () => {
  const h = harness({ config: { maxPerNumberPerDay: 2 } });
  for (let i = 0; i < 3; i += 1) {
    await h.bot.onMessage(incoming(`رسالة ${i}`));
    await sleep(SETTLE_MS);
  }
  assert.equal(h.sent.length, 2);
  assert.equal(h.reasons().at(-1), 'limit_number');
});

test('hourly and daily limits apply across people', async () => {
  for (const [config, reason] of [[{ maxPerHour: 2 }, 'limit_hour'], [{ maxPerDay: 2 }, 'limit_day']]) {
    const h = harness({ config });
    for (const n of ['966530000001', '966530000002', '966530000003']) {
      await h.bot.onMessage(incoming('مرحبا', { from: `${n}@c.us` }));
      await sleep(SETTLE_MS);
    }
    assert.equal(h.sent.length, 2);
    assert.equal(h.reasons().at(-1), reason);
  }
});

test('limits survive a restart', async () => {
  const first = harness({ config: { maxPerDay: 1 } });
  await first.bot.onMessage(incoming('مرحبا'));
  await sleep(SETTLE_MS);
  const second = harness({ config: { maxPerDay: 1 }, dir: first.dir });
  await second.bot.onMessage(incoming('مرحبا مرة ثانية'));
  await sleep(SETTLE_MS);
  assert.equal(second.sent.length, 0);
  assert.deepEqual(second.reasons(), ['limit_day']);
  assert.equal(second.store.history(PERSON).at(0).content, 'مرحبا');
});

test('quiet hours block replies', async () => {
  const hour = hourIn('Asia/Riyadh');
  const h = harness({ config: { quietStartHour: hour, quietEndHour: (hour + 1) % 24 } });
  await h.bot.onMessage(incoming('مرحبا'));
  await sleep(SETTLE_MS);
  assert.equal(h.sent.length, 0);
  assert.deepEqual(h.reasons(), ['quiet_hours']);
});

test('a price question skips Claude, sends the neutral reply and notifies the owner', async () => {
  const h = harness();
  await h.bot.onMessage(incoming('كم سعر التصميم؟'));
  await sleep(SETTLE_MS);
  assert.equal(h.calls.length, 0);
  assert.equal(h.sent[0].chatId, PERSON_ID);
  assert.equal(h.sent[0].text, 'أرجع لك قريب');
  assert.equal(h.sent[1].chatId, OWNER_ID);
  assert.match(h.sent[1].text, /سالم/);
  assert.match(h.sent[1].text, /966511111111/);
  assert.match(h.sent[1].text, /كم سعر التصميم/);
  assert.equal(h.store.isTakenOver(OWNER), false);
  assert.deepEqual(h.reasons(), ['handoff']);
});

test('a bot on its own number sends handoffs to the personal number, into Claude memory', async () => {
  const ADMIN = '966533333333';
  const h = harness({ config: { adminNumber: ADMIN, handoffToAdmin: true } });
  await h.bot.onMessage(incoming('كم سعر التصميم؟'));
  await sleep(SETTLE_MS);
  assert.deepEqual(h.sent.map((m) => m.chatId), [PERSON_ID, `${ADMIN}@c.us`]);
  assert.match(h.sent[1].text, /تحويل للمالك[\s\S]*كم سعر التصميم/);
  assert.match(h.store.rawHistory(`claude:${ADMIN}`).at(-1).content, /تحويل للمالك/);
});

test('messages left waiting by a restart are answered, old ones are not', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bot-'));
  const first = harness({ dir, config: { batchWindowMs: 10_000 } });
  await first.bot.onMessage(incoming('السلام عليكم ابغا شعار'));
  await first.bot.onMessage(incoming('؟'));
  assert.equal(first.sent.length, 0);

  const second = harness({ dir });
  second.store.addMessage('966577777777', 'user', 'رسالة قديمة');
  second.store.lastIncomingAt = (number) => (number === '966577777777' ? Date.now() - 5000 : Date.now());
  await second.bot.resumePending();
  await sleep(SETTLE_MS);
  assert.deepEqual(second.sent, [{ chatId: PERSON_ID, text: 'أهلاً' }]);
  assert.deepEqual(second.calls[0].history.map((m) => m.content), ['السلام عليكم ابغا شعار', '؟']);
  assert.deepEqual(second.reasons(), ['resumed_after_restart', 'replied']);
});

test('Claude can request a hand-off', async () => {
  const h = harness({ generate: async () => ({ reply: '', needsOwner: true }) });
  await h.bot.onMessage(incoming('تقدر تجي بكرة؟'));
  await sleep(SETTLE_MS);
  assert.equal(h.sent[0].text, 'أرجع لك قريب');
  assert.equal(h.sent[1].chatId, OWNER_ID);
});

test('a reply carrying a link or an amount never reaches the person', async () => {
  for (const reply of ['الباقة 500 ريال', 'شوف example.com']) {
    const h = harness({ generate: async () => ({ reply, needsOwner: false }) });
    await h.bot.onMessage(incoming('وش عندكم؟'));
    await sleep(SETTLE_MS);
    assert.equal(h.sent[0].text, 'أرجع لك قريب');
    assert.equal(h.sent[1].chatId, OWNER_ID);
  }
});

test('without a neutral reply the person gets nothing but the owner is told', async () => {
  const h = harness({ persona: { neutralReplies: [] } });
  await h.bot.onMessage(incoming('كم السعر'));
  await sleep(SETTLE_MS);
  assert.deepEqual(h.sent.map((m) => m.chatId), [OWNER_ID]);
});

test('an empty persona keeps the bot silent toward people', async () => {
  const h = harness({ persona: { isEmpty: true } });
  await h.bot.onMessage(incoming('مرحبا'));
  await sleep(SETTLE_MS);
  assert.equal(h.calls.length, 0);
  assert.equal(h.sent.length, 0);
  assert.deepEqual(h.reasons(), ['persona_empty']);
});

test('an empty model reply stays silent', async () => {
  const h = harness({ generate: async () => ({ reply: '', needsOwner: false }) });
  await h.bot.onMessage(incoming('مرحبا'));
  await sleep(SETTLE_MS);
  assert.equal(h.sent.length, 0);
  assert.deepEqual(h.reasons(), ['no_reply_needed']);
});

test('emoji are removed unless the person used them', async () => {
  const generate = async () => ({ reply: 'هلا 😀', needsOwner: false });
  const plain = harness({ generate });
  await plain.bot.onMessage(incoming('هلا'));
  await sleep(SETTLE_MS);
  assert.equal(plain.sent[0].text, 'هلا');

  const friendly = harness({ generate });
  await friendly.bot.onMessage(incoming('هلا 👋'));
  await sleep(SETTLE_MS);
  assert.equal(friendly.sent[0].text, 'هلا 😀');
});

test('a message arriving during generation replaces the draft', async () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let call = 0;
  const h = harness({
    generate: async () => {
      call += 1;
      if (call === 1) await gate;
      return { reply: `رد ${call}`, needsOwner: false };
    },
  });
  await h.bot.onMessage(incoming('أولى'));
  await sleep(40);
  assert.equal(h.calls.length, 1);
  await h.bot.onMessage(incoming('ثانية'));
  release();
  await sleep(SETTLE_MS);
  assert.deepEqual(h.sent.map((m) => m.text), ['رد 2']);
  assert.equal(h.calls[1].history.length, 2);
});

test('retryable Claude failures stay silent and retry', async () => {
  let call = 0;
  const h = harness({
    generate: async () => {
      call += 1;
      if (call === 1) throw Object.assign(new Error('overloaded'), { retryable: true });
      return { reply: 'تمام', needsOwner: false };
    },
  });
  await h.bot.onMessage(incoming('مرحبا'));
  await sleep(SETTLE_MS);
  assert.deepEqual(h.sent.map((m) => m.text), ['تمام']);
  assert.deepEqual(h.reasons(), ['claude_failed_retry_1', 'replied']);
});

test('Claude failures never send anything to the person', async () => {
  const retryable = harness({
    generate: async () => { throw Object.assign(new Error('down'), { retryable: true }); },
  });
  await retryable.bot.onMessage(incoming('مرحبا'));
  await sleep(SETTLE_MS + 20);
  assert.equal(retryable.sent.length, 0);
  assert.equal(retryable.reasons().at(-1), 'claude_failed_gave_up');

  const fatal = harness({ generate: async () => { throw new Error('bad request'); } });
  await fatal.bot.onMessage(incoming('مرحبا'));
  await sleep(SETTLE_MS);
  assert.equal(fatal.sent.length, 0);
  assert.deepEqual(fatal.reasons(), ['claude_failed']);
});

test('a failed send leaves no trace in memory or counters, then retries', async () => {
  const h = harness();
  h.failSends = 1;
  await h.bot.onMessage(incoming('مرحبا'));
  await sleep(SETTLE_MS);
  assert.equal(h.sent.length, 1);
  assert.equal(h.store.stats().today, 1);
  assert.deepEqual(h.store.history(PERSON).map((m) => m.role), ['user', 'assistant']);
  assert.deepEqual(h.reasons(), ['send_failed_retry_1', 'replied']);
});

const GROUP = '120363000000000000@g.us';
const groupMsg = (body, extra = {}) => incoming(body, { from: GROUP, author: PERSON_ID, ...extra });

test('groups stay ignored until the owner activates them', async () => {
  const h = harness();
  await h.bot.onMessage(groupMsg('مرحبا'));
  await h.bot.onMessage(own(GROUP, 'سؤال'));
  await sleep(SETTLE_MS);
  assert.equal(h.sent.length, 0);
  assert.equal(h.calls.length, 0);
});

test('only the owner can activate a group', async () => {
  const h = harness();
  await h.bot.onMessage(groupMsg('تفعيل كلود'));
  await sleep(SETTLE_MS);
  assert.equal(h.store.isGroupActive(GROUP), false);
  assert.equal(h.sent.length, 0);
});

test('an activated group talks to Claude with both speakers named', async () => {
  const h = harness();
  await h.bot.onMessage(own(GROUP, 'تفعيل كلود'));
  assert.deepEqual(h.sent, [{ chatId: GROUP, text: 'كلود: جاهز' }]);

  await h.bot.onMessage(groupMsg('كلود ما عاصمة فرنسا؟'));
  await h.bot.onMessage(own(GROUP, 'كلود واليابان؟'));
  await sleep(SETTLE_MS);

  assert.equal(h.turns.length, 1);
  assert.equal(h.calls.length, 0);
  assert.deepEqual(h.turns[0].history.map((m) => m.content), ['سالم: كلود ما عاصمة فرنسا؟', 'سالم: كلود واليابان؟']);
  assert.equal(h.sent.at(-1).text, 'كلود: رد كلود');
  assert.equal(h.sent.length, 2);
  assert.equal(h.store.history(GROUP).at(-1).role, 'assistant');
});

test('group replies do not touch the private limits or trigger a takeover', async () => {
  const h = harness();
  await h.bot.onMessage(own(GROUP, 'تفعيل كلود'));
  await h.bot.onMessage(own(GROUP, 'كلود سؤال'));
  await sleep(SETTLE_MS);
  assert.equal(h.sent.length, 2);
  assert.equal(h.store.stats().today, 0);
  assert.equal(h.store.takeoverCount(), 0);
});

test('messages without the name stay normal but remain as context', async () => {
  const h = harness();
  await h.bot.onMessage(own(GROUP, 'تفعيل كلود'));
  await h.bot.onMessage(groupMsg('تعال بكرة'));
  await sleep(SETTLE_MS);
  assert.equal(h.turns.length, 0);
  assert.equal(h.sent.length, 1);

  await h.bot.onMessage(groupMsg('كلود لخص الكلام'));
  await sleep(SETTLE_MS);
  assert.deepEqual(h.turns[0].history.map((m) => m.content), ['سالم: تعال بكرة', 'سالم: كلود لخص الكلام']);
});

test('a plain message does not cancel a reply already on its way', async () => {
  const h = harness();
  await h.bot.onMessage(own(GROUP, 'تفعيل كلود'));
  await h.bot.onMessage(groupMsg('كلود سؤال'));
  await h.bot.onMessage(groupMsg('كلام عادي'));
  await sleep(SETTLE_MS);
  assert.equal(h.turns.length, 1);
  assert.equal(h.sent.at(-1).text, 'كلود: رد كلود');
});

test('an ignored member is dropped in a group by number or by lid', async () => {
  const h = harness();
  await h.bot.onMessage(own(GROUP, 'تفعيل كلود'));
  await h.bot.command('تجاهل 215000000000001');
  await h.bot.command(`تجاهل ${PERSON}`);

  await h.bot.onMessage(groupMsg('كلود رد علي', { author: '215000000000001:4@lid' }));
  await h.bot.onMessage(groupMsg('كلود رد علي'));
  await sleep(SETTLE_MS);
  assert.equal(h.turns.length, 0);
  assert.equal(h.sent.length, 1);
  assert.equal(h.store.history(GROUP).length, 0);
  assert.deepEqual(h.reasons(), ['ignored', 'ignored']);
});

test('the group hourly limit silences Claude', async () => {
  const h = harness({ config: { maxGroupPerHour: 1 } });
  await h.bot.onMessage(own(GROUP, 'تفعيل كلود'));
  await h.bot.onMessage(groupMsg('كلود أولى'));
  await sleep(SETTLE_MS);
  await h.bot.onMessage(groupMsg('كلود ثانية'));
  await sleep(SETTLE_MS);
  assert.equal(h.sent.length, 2);
  assert.equal(h.reasons().at(-1), 'limit_group');
});

test('تعطيل كلود and ايقاف both stop a group', async () => {
  const h = harness();
  await h.bot.onMessage(own(GROUP, 'تفعيل كلود'));
  await h.bot.onMessage(own(GROUP, 'تعطيل كلود'));
  await h.bot.onMessage(groupMsg('كلود مرحبا'));
  await sleep(SETTLE_MS);
  assert.equal(h.turns.length, 0);

  await h.bot.onMessage(own(GROUP, 'تفعيل كلود'));
  await h.bot.command('ايقاف');
  await h.bot.onMessage(groupMsg('كلود مرحبا'));
  await sleep(SETTLE_MS);
  assert.equal(h.turns.length, 0);
});

test('a Claude failure in a group is said once, without details', async () => {
  const h = harness({ converse: async () => { throw new Error('down'); } });
  await h.bot.onMessage(own(GROUP, 'تفعيل كلود'));
  await h.bot.onMessage(groupMsg('كلود مرحبا'));
  await sleep(SETTLE_MS);
  assert.equal(h.sent.at(-1).text, 'كلود: تعذر الرد الآن، جرب بعد شوي.');
  assert.deepEqual(h.reasons(), ['claude_failed']);
});

const use = (args, name, input = {}) => args.tools.find((tool) => tool.name === name).run(input);
const lastText = (args) => args.history.at(-1).content.replace(/^[^:]*:\s*/, '');
const asks = (text, ...words) => words.some((word) => text.includes(word));

const adminHarness = (extra = {}, converse = async () => 'جواب') => harness({ config: { adminNumber: PERSON, ...extra }, converse });

const recentItem = (id, text, number = '966530000001') => ({ id, text, number, senderId: `${number}@c.us`, sender: 'سالم' });
const findBrain = async (args) => use(args, 'find_message', { question: 'كلامي عن العقد' });

test('a find quotes the matching message, without the old Claude messages or the request', async () => {
  const h = harness({ converse: findBrain });
  h.recent = [recentItem('m1', 'نوقع العقد يوم الأحد'), recentItem('m2', 'كلود: رد قديم'), recentItem('m3', 'كلود وين كلامي عن العقد')];
  await h.bot.onMessage(own(GROUP, 'تفعيل كلود'));
  await h.bot.onMessage(groupMsg('كلود وين كلامي عن العقد'));
  await sleep(SETTLE_MS);
  assert.deepEqual(h.quoted, [{ chatId: GROUP, text: 'كلود: هذي كلامك عن العقد', quotedId: 'm1' }]);
  assert.deepEqual(h.finds[0].messages.map((m) => m.id), ['m1']);
  assert.equal(h.finds[0].question, 'كلامي عن العقد');
});

test('ignored members never reach a find search', async () => {
  const h = harness({ converse: findBrain });
  h.recent = [recentItem('m1', 'سر', '215000000000001'), recentItem('m2', 'عادي')];
  await h.bot.onMessage(own(GROUP, 'تفعيل كلود'));
  await h.bot.command('تجاهل 215000000000001');
  await h.bot.onMessage(groupMsg('كلود دور الرساله'));
  await sleep(SETTLE_MS);
  assert.deepEqual(h.finds[0].messages.map((m) => m.id), ['m2']);
});

test('a find with no match quotes nothing and tells Claude', async () => {
  let result;
  const h = harness({
    converse: async (args) => { result = await findBrain(args); return 'ما لقيتها'; },
    findMessage: async () => ({ number: -1, note: '' }),
  });
  await h.bot.onMessage(own(GROUP, 'تفعيل كلود'));
  await h.bot.onMessage(groupMsg('كلود وين كلامي عن السفر'));
  await sleep(SETTLE_MS);
  assert.equal(h.quoted.length, 0);
  assert.match(result, /لا توجد رسالة مطابقة/);
});

test('duplicate events are also caught through the $1 id form', async () => {
  const h = harness();
  const msg = incoming('مرحبا', { id: { $1: 'false_123@c.us_ABC' } });
  await h.bot.onMessage(msg);
  await h.bot.onMessage({ ...msg });
  await sleep(SETTLE_MS);
  assert.equal(h.sent.length, 1);
});

test('after calling Claude, follow-ups need no name, until the window ends', async () => {
  const h = harness({ config: { conversationMs: 80 } });
  await h.bot.onMessage(own(GROUP, 'تفعيل كلود'));
  await h.bot.onMessage(groupMsg('كلاود ما عاصمة اليابان؟'));
  await sleep(SETTLE_MS);
  await h.bot.onMessage(groupMsg('وكم عدد سكانها؟'));
  await sleep(SETTLE_MS);
  assert.equal(h.turns.length, 2);

  await sleep(100);
  await h.bot.onMessage(groupMsg('تعال بكرة'));
  await sleep(SETTLE_MS);
  assert.equal(h.turns.length, 2);
});

test('the conversation window belongs to the person who started it', async () => {
  const h = harness();
  await h.bot.onMessage(own(GROUP, 'تفعيل كلود'));
  await h.bot.onMessage(groupMsg('كلود سؤال'));
  await sleep(SETTLE_MS);
  await h.bot.onMessage(groupMsg('كلام جانبي', { author: '966530000001@c.us' }));
  await sleep(SETTLE_MS);
  assert.equal(h.turns.length, 1);
});

test('replying to a Claude message counts as talking to it', async () => {
  const h = harness();
  await h.bot.onMessage(own(GROUP, 'تفعيل كلود'));
  await h.bot.onMessage(groupMsg('وضح أكثر', { hasQuotedMsg: true, quotesClaude: true }));
  await sleep(SETTLE_MS);
  assert.equal(h.turns.length, 1);
});

test('Claude can stay silent on group chatter inside its window', async () => {
  const h = harness({ converse: async () => NO_REPLY });
  await h.bot.onMessage(own(GROUP, 'تفعيل كلود'));
  await h.bot.onMessage(groupMsg('كلود'));
  await sleep(SETTLE_MS);
  assert.equal(h.sent.length, 1);
  assert.deepEqual(h.reasons(), ['no_reply_needed']);
  assert.equal(h.store.history(GROUP).at(-1).role, 'user');
});

const photo = { mimetype: 'image/png', data: 'PNGDATA', filename: 'photo.png' };

test('an image sent before a call to Claude reaches the model with it', async () => {
  const h = adminHarness();
  await h.bot.onMessage(own(GROUP, 'تفعيل كلود'));
  await h.bot.onMessage(groupMsg('', { type: 'image', hasMedia: true, media: photo }));
  await h.bot.onMessage(groupMsg('كلود وش رايك بالتصميم'));
  await sleep(SETTLE_MS);
  assert.equal(h.turns.length, 1);
  assert.equal(h.turns[0].image.data, 'PNGDATA');
  assert.deepEqual(h.turns[0].history.map((m) => m.content), ['سالم: [أرسل صورة]', 'سالم: كلود وش رايك بالتصميم']);
});

test('an unsupported or failed download never reaches Claude', async () => {
  const h = harness();
  await h.bot.onMessage(own(GROUP, 'تفعيل كلود'));
  await h.bot.onMessage(groupMsg('', { type: 'document', hasMedia: true, media: { mimetype: 'application/zip', data: 'x' } }));
  await h.bot.onMessage(groupMsg('كلود شف الملف'));
  await sleep(SETTLE_MS);
  assert.equal(h.turns[0].image, null);
});

const note = { mimetype: 'audio/ogg; codecs=opus', data: 'OGGDATA' };
const voiceMsg = (extra = {}) => ({ body: '', type: 'ptt', hasMedia: true, media: note, duration: '12', ...extra });

test('a voice note from the admin reaches Claude as text', async () => {
  const heard = [];
  const h = harness({ config: { adminNumber: PERSON, maxVoiceSeconds: 300 }, transcribe: async (data) => { heard.push(data); return 'ذكرني بكرة أدفع القسط'; } });
  await h.bot.onMessage(incoming('', voiceMsg()));
  await sleep(SETTLE_MS);
  assert.deepEqual(heard, ['OGGDATA']);
  assert.equal(lastText(h.turns[0]), '[فويس] ذكرني بكرة أدفع القسط');
  assert.deepEqual(h.sent, [{ chatId: PERSON_ID, text: 'رد كلود' }]);
});

test('a voice note that cannot be heard asks the admin to write instead', async () => {
  const h = harness({ config: { adminNumber: PERSON, maxVoiceSeconds: 300 }, transcribe: async () => { throw new Error('voice worker failed: timed out'); } });
  await h.bot.onMessage(incoming('', voiceMsg()));
  await h.bot.onMessage(incoming('', voiceMsg({ duration: '900' })));
  await sleep(SETTLE_MS);
  assert.equal(h.turns.length, 0);
  assert.deepEqual(h.sent.map((m) => m.text), ['ما قدرت أسمع الفويس، اكتبها لي كتابة.', 'ما قدرت أسمع الفويس، اكتبها لي كتابة.']);
  assert.deepEqual(h.system.map((s) => s.event), ['voice_error', 'voice_too_long']);
});

test('a spoken "كلود" in a group calls Claude, and other voice notes stay as context', async () => {
  const said = ['هلا شباب', 'كلود وش رايك'];
  const h = harness({ config: { maxVoiceSeconds: 300 }, transcribe: async () => said.shift() });
  await h.bot.onMessage(own(GROUP, 'تفعيل كلود'));
  await h.bot.onMessage(groupMsg('', voiceMsg()));
  await sleep(SETTLE_MS);
  assert.equal(h.turns.length, 0);
  await h.bot.onMessage(groupMsg('', voiceMsg()));
  await sleep(SETTLE_MS);
  assert.equal(h.turns.length, 1);
  assert.deepEqual(h.turns[0].history.slice(-2).map((m) => m.content), ['سالم: [فويس] هلا شباب', 'سالم: [فويس] كلود وش رايك']);
});

test('without a transcriber a voice note stays unsupported', async () => {
  const h = harness();
  await h.bot.onMessage(incoming('', voiceMsg()));
  await sleep(SETTLE_MS);
  assert.equal(h.sent.length, 0);
  assert.deepEqual(h.reasons(), ['unsupported_type']);
});

test('the admin talks to Claude in private with or without the name, never the secretary', async () => {
  const h = adminHarness({}, async () => 'من كلود');
  await h.bot.onMessage(incoming('كلود سؤال'));
  await sleep(SETTLE_MS);
  await h.bot.onMessage(incoming('حط لي في المهام اجتماع وكم السعر؟'));
  await sleep(SETTLE_MS);
  assert.deepEqual(h.sent.map((m) => m.text), ['من كلود', 'من كلود']);
  assert.equal(h.calls.length, 0);
  assert.equal(h.store.history(`claude:${PERSON}`).length, 4);
  assert.equal(h.store.history(PERSON).length, 0);
});

test('an empty notification from the admin wakes nobody', async () => {
  const h = adminHarness();
  await h.bot.onMessage(incoming('', { type: 'e2e_notification' }));
  await sleep(SETTLE_MS);
  assert.equal(h.turns.length, 0);
  assert.equal(h.store.history(`claude:${PERSON}`).length, 0);
});

test('other people still get the secretary', async () => {
  const h = adminHarness({ adminNumber: '966599999999' });
  await h.bot.onMessage(incoming('كلود عدّل'));
  await sleep(SETTLE_MS);
  assert.equal(h.turns.length, 0);
  assert.equal(h.calls.length, 1);
});

test('messages during a turn wait for the next one, and the running turn is kept', async () => {
  let release;
  const h = harness({
    config: { adminNumber: PERSON },
    converse: async (args) => {
      if (h.turns.length === 1) await new Promise((resolve) => { release = resolve; });
      return `رد ${h.turns.length}`;
    },
  });
  await h.bot.onMessage(incoming('أولى'));
  await sleep(SETTLE_MS);
  await h.bot.onMessage(incoming('ثانية'));
  await sleep(SETTLE_MS);
  assert.equal(h.turns.length, 1);
  release();
  await sleep(SETTLE_MS);
  assert.equal(h.turns.length, 2);
  assert.equal(h.sent.length, 2);
  assert.equal(h.turns[1].history.at(-2).role, 'assistant');
  assert.equal(h.turns[1].history.at(-1).content, 'ثانية');
});

test('what Claude says before a tool goes out and stays in memory', async () => {
  const h = harness({
    config: { adminNumber: PERSON },
    converse: async ({ onText }) => { await onText('أبدأ الآن'); return 'خلصت'; },
  });
  await h.bot.onMessage(incoming('سو شي'));
  await sleep(SETTLE_MS);
  assert.deepEqual(h.sent.map((m) => m.text), ['أبدأ الآن', 'خلصت']);
  assert.deepEqual(h.store.history(`claude:${PERSON}`).map((m) => m.role), ['user', 'assistant', 'assistant']);
});

test('a failed turn tells the person and hides the details', async () => {
  const h = harness({ config: { adminNumber: PERSON }, converse: async () => { throw new Error('secret 500'); } });
  await h.bot.onMessage(incoming('سؤال'));
  await sleep(SETTLE_MS);
  assert.equal(h.sent.at(-1).text, 'تعذر الرد الآن، جرب بعد شوي.');
  assert.deepEqual(h.reasons(), ['claude_failed']);
});

test('notes are kept per chat and capped', async () => {
  const h = harness({
    config: { adminNumber: PERSON },
    converse: async (args) => {
      for (const fact of ['أ', 'ب', 'ج', 'د']) await use(args, 'remember', { fact });
      await use(args, 'forget', { number: 1 });
      return 'تم';
    },
  });
  await h.bot.onMessage(incoming('احفظ'));
  await sleep(SETTLE_MS);
  assert.deepEqual(h.store.notes(`claude:${PERSON}`), ['ج', 'د']);
  await h.bot.onMessage(incoming('كمل'));
  await sleep(SETTLE_MS);
  assert.match(h.turns.at(-1).state, /معلومات محفوظة/);
});

const toolNames = (turn) => turn.tools.map((tool) => tool.name);

test('tools follow the person and the chat', async () => {
  const everything = {
    createTask: async () => 1,
    listTasks: () => [],
    notes: { add: async () => 1, remove: async () => ({}), list: () => [] },
    finance: {},
  };
  const h = harness({ config: { adminNumber: PERSON }, ...everything });
  await h.bot.onMessage(own(GROUP, 'تفعيل كلود'));
  await h.bot.onMessage(incoming('مرحبا'));
  await h.bot.onMessage(groupMsg('كلود مرحبا', { author: '966530000001@c.us' }));
  await sleep(SETTLE_MS);
  const [privateTools, memberTools] = h.turns.map(toolNames);
  for (const name of ['read_conversations', 'send_whatsapp', 'proposal_action', 'task_list', 'note_add', 'note_list', 'note_delete', 'finance_status', 'finance_record', 'plan_done', 'debt_add', 'debt_payment']) {
    assert.ok(privateTools.includes(name), name);
    assert.ok(!memberTools.includes(name), name);
  }
  for (const name of ['task_create', 'send_copyable']) assert.ok(memberTools.includes(name), name);

  // In a group that is not a work group, members only chat, while the owner keeps their tools.
  const FAMILY = '120363999999999999@g.us';
  const family = harness({ config: { adminNumber: PERSON }, ...everything });
  await family.bot.onMessage(own(FAMILY, 'تفعيل كلود'));
  await family.bot.onMessage(groupMsg('كلود سجل لي مهمة', { from: FAMILY, author: '966530000001@c.us' }));
  await sleep(SETTLE_MS);
  await family.bot.onMessage(groupMsg('كلود سجل مهمة', { from: FAMILY }));
  await sleep(SETTLE_MS);
  const [familyMember, familyOwner] = family.turns.map(toolNames);
  assert.deepEqual(familyMember.sort(), ['find_message', 'forget', 'remember']);
  for (const name of ['task_create', 'task_list', 'note_add', 'send_copyable']) assert.ok(familyOwner.includes(name), name);

  const none = harness({ config: { adminNumber: PERSON } });
  await none.bot.onMessage(incoming('مرحبا'));
  await sleep(SETTLE_MS);
  assert.deepEqual(toolNames(none.turns[0]).sort(), ['find_message', 'forget', 'proposal_action', 'read_conversations', 'remember', 'send_copyable', 'send_file', 'send_whatsapp'].sort());
});

test('money goes to the named account, balances and transfers go through, and the forecast is read', async () => {
  const calls = [];
  const finance = {
    record: async (t) => { calls.push(['record', t]); return { id: 1, account: t.account ? 'بطاقة الأهلي' : null }; },
    setBalance: async (account, balance) => { calls.push(['balance', account, balance]); return { name: 'الراجحي', balance }; },
    transfer: async (t) => { calls.push(['transfer', t]); return { from: 'الراجحي', to: 'ادخار', amount: t.amount }; },
    forecast: async (months) => ({ months: [{ month: '2026-12', end_balance: 2000 }], asked: months }),
  };
  let results;
  const h = harness({
    config: { adminNumber: PERSON },
    finance,
    converse: async (args) => {
      results = [
        await use(args, 'finance_record', { kind: 'expense', amount: 42.5, title: 'ستاربكس', account: '9876' }),
        await use(args, 'account_balance', { account: 'الراجحي', balance: 4300 }),
        await use(args, 'account_transfer', { from: 'الراجحي', to: 'ادخار', amount: 1000 }),
        await use(args, 'finance_forecast', {}),
      ];
      return 'تم';
    },
  });
  await h.bot.onMessage(incoming('شراء من ستاربكس 42.50 بطاقة 9876'));
  await sleep(SETTLE_MS);
  assert.equal(results[0], 'سجلت مصروف 42.5 ريال (ستاربكس) على بطاقة الأهلي.');
  assert.equal(results[1], 'رصيد الراجحي صار 4,300 ريال.');
  assert.equal(results[2], 'حولت 1,000 ريال من الراجحي إلى ادخار.');
  assert.deepEqual(JSON.parse(results[3]), { months: [{ month: '2026-12', end_balance: 2000 }], asked: 6 });
  assert.equal(calls[0][1].account, '9876');
  assert.equal(calls[2][1].date.length, 10);
});

test('copy-ready text goes out alone, marked by a line before it in a work group, and only for trusted people', async () => {
  const OTHER = '120363999999999999@g.us';
  const h = harness({
    config: { adminNumber: PERSON },
    converse: async (args) => {
      if (!args.tools.some((tool) => tool.name === 'send_copyable')) return 'بدون أداة';
      await use(args, 'send_copyable', { text: '**الموضوع:** موعد الاجتماع\nالسلام عليكم' });
      return NO_REPLY;
    },
  });
  await h.bot.onMessage(own(GROUP, 'تفعيل كلود'));
  await h.bot.onMessage(groupMsg('كلود هات الإيميل لحاله', { author: '966530000001@c.us' }));
  await sleep(SETTLE_MS);
  const sent = h.sent.filter((m) => m.chatId === GROUP).map((m) => m.text);
  assert.deepEqual(sent.slice(-2), ['كلود: للنسخ 👇', '*الموضوع:* موعد الاجتماع\nالسلام عليكم']);
  assert.equal(h.store.history(GROUP).at(-1).content, '*الموضوع:* موعد الاجتماع\nالسلام عليكم');

  await h.bot.onMessage(own(OTHER, 'تفعيل كلود'));
  await h.bot.onMessage(groupMsg('كلود اكتب رسالة لحالها', { from: OTHER, author: '966530000001@c.us' }));
  await sleep(SETTLE_MS);
  assert.equal(h.sent.filter((m) => m.chatId === OTHER).at(-1).text, 'كلود: بدون أداة');
});

test('control tools change tasks and money from the admin chat only', async () => {
  const calls = [];
  const control = async (action, body) => {
    calls.push({ action, body });
    if (action === 'transaction_delete') { const err = new Error('control api 409'); err.userMessage = 'لقيت أكثر من عملية'; throw err; }
    return { title: 'واجب الإحصاء', amount: 40, saved: 1500, category: 'مطاعم' };
  };
  let results;
  const h = harness({
    config: { adminNumber: PERSON },
    control,
    converse: async (args) => {
      if (!args.tools.some((tool) => tool.name === 'task_update')) return 'بدون أدوات';
      results = [
        await use(args, 'task_update', { title: 'الإحصاء', changes: { status: 'completed' } }),
        await use(args, 'task_remove', { title: 'الإحصاء', mode: 'archive' }),
        await use(args, 'transaction_fix', { latest: true, changes: { amount: 40 } }),
        await use(args, 'transaction_delete', { title: 'بنزين' }),
        await use(args, 'goal_move', { title: 'سيارة', amount: 500 }),
        await use(args, 'budget_set', { category: 'مطاعم', amount: 800 }),
      ];
      return 'تم';
    },
  });
  await h.bot.onMessage(incoming('خلصت واجب الإحصاء'));
  await h.bot.onMessage(own(GROUP, 'تفعيل كلود'));
  await h.bot.onMessage(groupMsg('كلود خلصت', { author: '966530000001@c.us' }));
  await sleep(SETTLE_MS);
  assert.deepEqual(results, [
    'واجب الإحصاء: خلصت.',
    'أرشفت مهمة واجب الإحصاء.',
    'صححت واجب الإحصاء إلى 40 ريال.',
    'رفض الموقع: لقيت أكثر من عملية',
    'أضفت 500 ريال لـواجب الإحصاء، الرصيد 1,500 ريال.',
    'ميزانية مطاعم: 40 ريال بالشهر.',
  ]);
  assert.deepEqual(calls.map((c) => c.action), ['task_update', 'task_archive', 'transaction_update', 'transaction_delete', 'goal_move', 'budget_set']);
  assert.equal(calls[4].body.date.length, 10);
  assert.ok(!toolNames(h.turns.at(-1)).includes('task_update'));
  for (const name of ['task_remove', 'transaction_delete', 'plan_stop', 'plan_delete']) assert.ok(TOOL_FLAGS[name].guarded, name);
  assert.ok(!TOOL_FLAGS.plan_update.guarded);
});

test('the admin can read other conversations and send a message on command', async () => {
  let listing;
  let thread;
  const OUTSIDE = '966577777777';
  const h = harness({
    config: { adminNumber: PERSON },
    converse: async (args) => {
      listing = await use(args, 'read_conversations');
      thread = await use(args, 'read_conversations', { number: '0577777777' });
      return use(args, 'send_whatsapp', { to: '0577777777', message: 'تمام نشوفك' });
    },
  });
  h.store.addMessage(OUTSIDE, 'user', 'نبغا موعد');
  await h.bot.onMessage(incoming('رد على الرجال'));
  await sleep(SETTLE_MS);
  assert.match(listing, /966577777777: نبغا موعد/);
  assert.doesNotMatch(listing, /claude:/);
  assert.match(thread, /هو: نبغا موعد/);
  assert.deepEqual(h.sent[0], { chatId: `${OUTSIDE}@c.us`, text: 'تمام نشوفك' });
  assert.equal(h.store.history(OUTSIDE).at(-1).content, 'تمام نشوفك');
  assert.equal(h.store.isTakenOver(OUTSIDE), false);
});

test('a PDF from the admin reaches Claude once, and can be forwarded to a group by its name', async () => {
  const WORK = '120363000000000001@g.us';
  const pdf = { mimetype: 'application/pdf', data: 'PDFDATA', filename: 'دراسة الجدوى.pdf' };
  let listing;
  let sent;
  let message;
  const h = harness({
    config: { adminNumber: PERSON },
    groups: [{ id: WORK, name: 'فريق العمل' }, { id: GROUP, name: 'العائلة' }],
    converse: async (args) => {
      if (h.turns.length === 1) return 'وصلني الملف';
      listing = await use(args, 'read_conversations');
      sent = await use(args, 'send_file', { to: 'فريق العمل', caption: 'سويت دراسة الجدوى' });
      message = await use(args, 'send_whatsapp', { to: WORK.split('@')[0], message: 'شوفوها' });
      return 'تم';
    },
  });
  await h.bot.onMessage(incoming('شف الدراسة', { type: 'document', hasMedia: true, media: pdf }));
  await sleep(SETTLE_MS);
  assert.equal(h.turns[0].file.mimetype, 'application/pdf');
  assert.equal(h.turns[0].file.untrusted, false);
  assert.match(h.turns[0].history.at(-1).content, /شف الدراسة\n\[أرسل ملف: دراسة الجدوى\.pdf\]/);

  await h.bot.onMessage(incoming('ارسلها في قروب فريق العمل'));
  await sleep(SETTLE_MS);
  assert.equal(h.turns[1].file, null);
  assert.match(listing, /- فريق العمل \(120363000000000001@g\.us\)/);
  assert.equal(sent, 'وصل الملف دراسة الجدوى.pdf إلى قروب فريق العمل.');
  assert.deepEqual(h.files[0], { chatId: WORK, data: 'PDFDATA', filename: 'دراسة الجدوى.pdf', caption: 'سويت دراسة الجدوى', mimetype: 'application/pdf' });
  assert.equal(message, 'وصلت الرسالة إلى قروب فريق العمل.');
  assert.deepEqual(h.sent.at(-2), { chatId: WORK, text: 'شوفوها' });
});

test('send_file asks for the file when none came, and an unknown group is reported', async () => {
  const results = [];
  const h = harness({
    config: { adminNumber: PERSON },
    groups: [{ id: GROUP, name: 'فريق المبيعات' }, { id: '120363111111111111@g.us', name: 'فريق الدعم' }],
    converse: async (args) => {
      results.push(await use(args, 'send_file', { to: 'فريق' }));
      results.push(await use(args, 'send_whatsapp', { to: 'فريق', message: 'هلا' }));
      results.push(await use(args, 'send_whatsapp', { to: 'قروب ما موجود', message: 'هلا' }));
      return 'تم';
    },
  });
  await h.bot.onMessage(incoming('ارسل الملف'));
  await sleep(SETTLE_MS);
  assert.match(results[0], /ما فيه ملف/);
  assert.match(results[1], /أكثر من قروب/);
  assert.match(results[2], /ما لقيت قروب/);
  assert.equal(h.files.length, 0);
  assert.equal(h.sent.filter((m) => m.text === 'هلا').length, 0);
});

test('a group id is used as is when the group list is empty', async () => {
  let result;
  const h = harness({
    config: { adminNumber: PERSON },
    converse: async (args) => {
      result = await use(args, 'send_whatsapp', { to: '120363000000000001', message: 'هلا القروب' });
      return 'تم';
    },
  });
  await h.bot.onMessage(incoming('ارسل للقروب'));
  await sleep(SETTLE_MS);
  assert.equal(result, 'وصلت الرسالة إلى قروب 120363000000000001.');
  assert.deepEqual(h.sent.find((m) => m.text === 'هلا القروب'), { chatId: '120363000000000001@g.us', text: 'هلا القروب' });
});

const ADMIN = '966588888888';
const ADMIN_ID = `${ADMIN}@c.us`;
const fromAdmin = (body) => incoming(body, { from: ADMIN_ID });
const plainTask = { title: 'إصلاح الفاتورة', description: 'تعديل فاتورة الشركة', dueDate: '2026-11-03', action: null };
const messageTask = {
  title: 'إبلاغ الشركة بوصول العامل',
  description: 'العامل يوصل بعد يومين',
  dueDate: '',
  action: { kind: 'whatsapp', to: '966577777777', message: 'العامل يصل بعد يومين' },
};
const taskHarness = (task, extra = {}) => {
  const h = harness({
    config: { adminNumber: ADMIN },
    analyzeTask: async () => task,
    createTask: async () => 41,
    ...extra,
  });
  return h;
};
const proposalTo = (h) => h.sent.find((m) => m.chatId === ADMIN_ID && /مهمة مقترحة/.test(m.text));

test('a watched person sends a request and the admin gets a numbered proposal', async () => {
  const h = taskHarness(plainTask);
  await h.bot.command(`تابع ${PERSON}`);
  await h.bot.onMessage(incoming('زبط الفاتورة'));
  await h.bot.onMessage(incoming('قبل الثلاثاء'));
  await sleep(SETTLE_MS);
  assert.equal(h.analyses.length, 1);
  assert.deepEqual(h.analyses[0].messages, ['زبط الفاتورة', 'قبل الثلاثاء']);
  assert.match(proposalTo(h).text, /مهمة مقترحة رقم 1/);
  assert.match(proposalTo(h).text, /سجل 1/);
  assert.equal(h.createdTasks.length, 0);
});

test('nothing is analyzed for people who are not watched', async () => {
  const h = taskHarness(plainTask);
  await h.bot.onMessage(incoming('زبط الفاتورة'));
  await sleep(SETTLE_MS);
  assert.equal(h.analyses.length, 0);
});

test('a message that is not a request creates no proposal', async () => {
  const h = taskHarness(null);
  await h.bot.command(`تابع ${PERSON}`);
  await h.bot.onMessage(incoming('كيف الحال'));
  await sleep(SETTLE_MS);
  assert.equal(proposalTo(h), undefined);
  assert.ok(h.reasons().includes('task_not_a_request'));
});

test('a watched member of an active group is picked up by lid', async () => {
  const h = taskHarness(plainTask);
  await h.bot.onMessage(own(GROUP, 'تفعيل كلود'));
  await h.bot.command('تابع 123456789');
  await h.bot.onMessage(groupMsg('زبط الفاتورة', { author: '123456789:4@lid' }));
  await sleep(SETTLE_MS);
  assert.equal(h.analyses.length, 1);
});

test('سجل from the admin creates the task once', async () => {
  const h = taskHarness(plainTask);
  await h.bot.command(`تابع ${PERSON}`);
  await h.bot.onMessage(incoming('زبط الفاتورة'));
  await sleep(SETTLE_MS);
  await h.bot.onMessage(fromAdmin('سجل 1'));
  await sleep(SETTLE_MS);
  assert.equal(h.createdTasks.length, 1);
  assert.equal(h.createdTasks[0].task.title, 'إصلاح الفاتورة');
  assert.match(h.sent.at(-1).text, /سجلت المهمة/);

  await h.bot.onMessage(fromAdmin('سجل 1'));
  await sleep(SETTLE_MS);
  assert.equal(h.createdTasks.length, 1);
  assert.match(h.sent.at(-1).text, /لا توجد مهمة/);
});

test('the watched person cannot approve their own proposal', async () => {
  const h = taskHarness(messageTask);
  await h.bot.command(`تابع ${PERSON}`);
  await h.bot.onMessage(incoming('بلغ الشركة'));
  await sleep(SETTLE_MS);
  await h.bot.onMessage(incoming('سجل 1'));
  await h.bot.onMessage(incoming('ارسل 1'));
  await sleep(SETTLE_MS);
  assert.equal(h.createdTasks.length, 0);
  assert.equal(h.sent.some((m) => m.chatId === '966577777777@c.us'), false);
});

test('group members cannot approve a proposal, not even the admin in the group', async () => {
  const h = taskHarness(messageTask);
  await h.bot.command(`تابع ${PERSON}`);
  await h.bot.onMessage(own(GROUP, 'تفعيل كلود'));
  await h.bot.onMessage(incoming('بلغ الشركة'));
  await sleep(SETTLE_MS);
  await h.bot.onMessage(groupMsg('ارسل 1', { author: ADMIN_ID }));
  await sleep(SETTLE_MS);
  assert.equal(h.sent.some((m) => m.chatId === '966577777777@c.us'), false);
});

test('ارسل sends the exact drafted message only after the admin approves', async () => {
  const h = taskHarness(messageTask);
  await h.bot.command(`تابع ${PERSON}`);
  await h.bot.onMessage(incoming('بلغ الشركة ان العامل بعد يومين'));
  await sleep(SETTLE_MS);
  assert.equal(h.sent.some((m) => m.chatId === '966577777777@c.us'), false);
  assert.match(proposalTo(h).text, /966577777777/);
  assert.match(proposalTo(h).text, /العامل يصل بعد يومين/);

  await h.bot.onMessage(fromAdmin('ارسل 1'));
  await sleep(SETTLE_MS);
  assert.deepEqual(h.sent.filter((m) => m.chatId === '966577777777@c.us'), [{ chatId: '966577777777@c.us', text: 'العامل يصل بعد يومين' }]);
  assert.equal(h.store.isTakenOver('966577777777'), false);
});

test('سجل keeps a message proposal open so it can still be sent', async () => {
  const h = taskHarness(messageTask);
  await h.bot.command(`تابع ${PERSON}`);
  await h.bot.onMessage(incoming('بلغ الشركة'));
  await sleep(SETTLE_MS);
  await h.bot.onMessage(fromAdmin('سجل 1'));
  await h.bot.onMessage(fromAdmin('ارسل 1'));
  await sleep(SETTLE_MS);
  assert.equal(h.createdTasks.length, 1);
  assert.equal(h.sent.some((m) => m.chatId === '966577777777@c.us'), true);
});

test('a number with no WhatsApp or no recipient is reported, and email stays a draft', async () => {
  const noAccount = taskHarness({ ...messageTask, action: { ...messageTask.action, to: '966599000000' } });
  await noAccount.bot.command(`تابع ${PERSON}`);
  await noAccount.bot.onMessage(incoming('بلغ'));
  await sleep(SETTLE_MS);
  await noAccount.bot.onMessage(fromAdmin('ارسل 1'));
  await sleep(SETTLE_MS);
  assert.match(noAccount.sent.at(-1).text, /ليس عليه واتساب/);

  const noRecipient = taskHarness({ ...messageTask, action: { ...messageTask.action, to: '' } });
  await noRecipient.bot.command(`تابع ${PERSON}`);
  await noRecipient.bot.onMessage(incoming('بلغ'));
  await sleep(SETTLE_MS);
  await noRecipient.bot.onMessage(fromAdmin('ارسل 1'));
  await sleep(SETTLE_MS);
  assert.match(noRecipient.sent.at(-1).text, /لا يوجد رقم مستلم/);

  const email = taskHarness({ ...messageTask, action: { kind: 'email', to: 'a@b.co', message: 'مرحبا' } });
  await email.bot.command(`تابع ${PERSON}`);
  await email.bot.onMessage(incoming('بلغ'));
  await sleep(SETTLE_MS);
  await email.bot.onMessage(fromAdmin('ارسل 1'));
  await sleep(SETTLE_MS);
  assert.match(email.sent.at(-1).text, /الإيميل غير مفعل/);
});

test('الغي drops a proposal, and it survives a restart until then', async () => {
  const first = taskHarness(plainTask);
  await first.bot.command(`تابع ${PERSON}`);
  await first.bot.onMessage(incoming('زبط الفاتورة'));
  await sleep(SETTLE_MS);

  const second = taskHarness(plainTask, { dir: first.dir });
  assert.equal(await second.bot.command('الغي 1'), 'ألغيت المقترح 1.');
  await second.bot.onMessage(fromAdmin('سجل 1'));
  await sleep(SETTLE_MS);
  assert.equal(second.createdTasks.length, 0);
});

test('a failed task save keeps the proposal for another try', async () => {
  let attempts = 0;
  const h = taskHarness(plainTask, { createTask: async () => { attempts += 1; if (attempts === 1) throw new Error('down'); return 7; } });
  await h.bot.command(`تابع ${PERSON}`);
  await h.bot.onMessage(incoming('زبط'));
  await sleep(SETTLE_MS);
  await h.bot.onMessage(fromAdmin('سجل 1'));
  await sleep(SETTLE_MS);
  assert.match(h.sent.at(-1).text, /تعذر تسجيل/);
  await h.bot.onMessage(fromAdmin('سجل 1'));
  await sleep(SETTLE_MS);
  assert.match(h.sent.at(-1).text, /سجلت المهمة/);
});

test('تابع and الغي متابعة manage the list', async () => {
  const h = taskHarness(plainTask);
  assert.equal(await h.bot.command(`تابع +${PERSON}`), `أتابع طلبات ${PERSON}`);
  assert.equal(h.store.isTaskPerson(PERSON), true);
  assert.equal(await h.bot.command(`ألغي متابعة ${PERSON}`), `أوقفت متابعة ${PERSON}`);
  assert.equal(h.store.isTaskPerson(PERSON), false);
});

const chatTask = { title: 'مراجعة العقد', description: 'قبل الاجتماع', dueDate: '' };
const taskBrain = async (args) => use(args, 'task_create', chatTask);

test('the admin asking Claude saves a task straight away', async () => {
  const h = harness({ config: { adminNumber: ADMIN }, converse: taskBrain, createTask: async () => 5 });
  await h.bot.onMessage(fromAdmin('حط لي في المهام مراجعة العقد'));
  await sleep(SETTLE_MS);
  assert.equal(h.createdTasks.length, 1);
  assert.match(h.sent.at(-1).text, /سجلت المهمة في الموقع: مراجعة العقد/);
  await h.bot.onMessage(fromAdmin('سجلتها؟'));
  await sleep(SETTLE_MS);
  assert.match(h.turns.at(-1).state, /سجلت مهمة في الموقع: مراجعة العقد/);
  assert.match(h.turns.at(-1).state, /المتحدث في آخر رسالة: خالد/);
});

test('a group member asking Claude only creates a proposal for the admin', async () => {
  const h = harness({ config: { adminNumber: ADMIN }, converse: taskBrain, createTask: async () => 5 });
  await h.bot.onMessage(own(GROUP, 'تفعيل كلود'));
  await h.bot.onMessage(groupMsg('كلود سجل مهمة'));
  await sleep(SETTLE_MS);
  assert.equal(h.createdTasks.length, 0);
  assert.match(proposalTo(h).text, /مراجعة العقد/);
  assert.match(h.sent.at(-1).text, /ينتظر موافقته/);
});

test('a failed direct save says so instead of claiming success', async () => {
  const h = harness({ config: { adminNumber: ADMIN }, converse: taskBrain, createTask: async () => { throw new Error('down'); } });
  await h.bot.onMessage(fromAdmin('سجل مهمة'));
  await sleep(SETTLE_MS);
  assert.match(h.sent.at(-1).text, /تعذر تسجيل/);
});

test('Claude acts on a proposal for the admin, and sees it in the state', async () => {
  const h = taskHarness(plainTask, { converse: async (args) => use(args, 'proposal_action', { id: 1, action: 'save' }) });
  await h.bot.command(`تابع ${PERSON}`);
  await h.bot.onMessage(incoming('زبط الفاتورة'));
  await sleep(SETTLE_MS);
  await h.bot.onMessage(fromAdmin('تمام سجلها'));
  await sleep(SETTLE_MS);
  assert.match(h.turns[0].state, /مهمة مقترحة 1 من سالم: إصلاح الفاتورة/);
  assert.equal(h.createdTasks.length, 1);
});

test('the owner can list open tasks through Claude', async () => {
  let result;
  const h = harness({
    config: { adminNumber: ADMIN },
    listTasks: async () => [{ id: 7, title: 'اجتماع الفريق' }],
    converse: async (args) => { result = await use(args, 'task_list'); return 'عندك مهمة'; },
  });
  await h.bot.onMessage(fromAdmin('وش مهامي؟'));
  await sleep(SETTLE_MS);
  assert.match(result, /اجتماع الفريق/);
});

test('the owner can save, list and delete notes through Claude', async () => {
  const saved = [];
  const removed = [];
  const results = [];
  const notes = {
    add: async (content) => { saved.push(content); return 12; },
    remove: async (id) => { removed.push(id); return {}; },
    list: () => [{ id: 12, content: 'رقم المورد 0550000000' }],
  };
  const steps = [
    ['note_add', { content: '  رقم المورد 0550000000 ' }],
    ['note_list', {}],
    ['note_delete', { id: 12 }],
  ];
  const h = harness({
    config: { adminNumber: ADMIN },
    notes,
    converse: async (args) => { const [name, input] = steps.shift(); results.push(await use(args, name, input)); return 'تم'; },
  });
  for (const text of ['سجل ملاحظة', 'وش ملاحظاتي؟', 'احذفها']) {
    await h.bot.onMessage(fromAdmin(text));
    await sleep(SETTLE_MS);
  }
  assert.deepEqual(saved, ['رقم المورد 0550000000']);
  assert.match(results[0], /رقم 12/);
  assert.match(results[1], /رقم المورد/);
  assert.deepEqual(removed, [12]);
  assert.match(h.turns.at(-1).state, /سجلت ملاحظة في الموقع/);
});

test('the owner records money and debts through Claude, dated today in Riyadh', async () => {
  const calls = [];
  const results = [];
  const finance = {
    status: async (month) => { calls.push(['status', month]); return { month, debts: [] }; },
    record: async (t) => { calls.push(['record', t]); return { id: 1 }; },
    addDebt: async (d) => { calls.push(['debt', d]); return { id: 4 }; },
    payDebt: async (p) => { calls.push(['pay', p]); return { ok: true, remaining: 300 }; },
    completePlan: async (p) => { calls.push(['plan', p]); return { ok: true }; },
  };
  const steps = [
    ['finance_status', {}],
    ['finance_record', { kind: 'expense', amount: 40, title: 'بنزين', category: 'مواصلات' }],
    ['debt_add', { person: 'محمد', direction: 'lent', amount: 500, dueDate: '2026-11-30' }],
    ['debt_payment', { id: 4, amount: 200 }],
    ['plan_done', { id: 2 }],
  ];
  const h = harness({
    config: { adminNumber: ADMIN },
    finance,
    converse: async (args) => {
      const [name, input] = steps.shift();
      results.push(await use(args, name, input));
      return 'تم';
    },
  });
  for (let i = 0; i < 5; i += 1) {
    await h.bot.onMessage(fromAdmin(`رسالة ${i}`));
    await sleep(SETTLE_MS);
  }
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: h.config?.timeZone ?? 'Asia/Riyadh' }).format(new Date());
  assert.deepEqual(calls[0], ['status', today.slice(0, 7)]);
  assert.deepEqual(calls[1], ['record', { kind: 'expense', amount: 40, title: 'بنزين', category: 'مواصلات', date: today }]);
  assert.equal(calls[2][1].due_date, '2026-11-30');
  assert.equal(calls[2][1].date, today);
  assert.deepEqual(calls[4][1], { id: 2, amount: undefined, month: today.slice(0, 7), date: today });
  assert.match(results[2], /محمد عليه لك 500 ريال، موعدها 2026-11-30/);
  assert.match(results[3], /والباقي 300 ريال/);
  assert.match(h.turns.at(-1).state, /سجلت مصروف 40 ريال \(بنزين\)/);
});

test('a debt with installments is sent with its monthly amount and day', async () => {
  let sent;
  let result;
  const h = harness({
    config: { adminNumber: ADMIN },
    finance: { addDebt: async (d) => { sent = d; return { id: 1 }; } },
    converse: async (args) => {
      result = await use(args, 'debt_add', { person: 'الوالد', direction: 'borrowed', amount: 1500, installmentAmount: 500, installmentDay: 25 });
      return 'تم';
    },
  });
  await h.bot.onMessage(fromAdmin('علي للوالد 1500 أقسطها 500 كل شهر يوم 25'));
  await sleep(SETTLE_MS);
  assert.equal(sent.installment_amount, 500);
  assert.equal(sent.installment_day, 25);
  assert.match(sent.installment_start, /^\d{4}-\d{2}$/);
  assert.match(result, /عليك لـالوالد 1,500 ريال، بقسط 500 ريال شهرياً يوم 25/);
});

test('a refused finance call passes on the site reason', async () => {
  let result;
  const err = Object.assign(new Error('finance api 400'), { userMessage: 'المتبقي 100 فقط' });
  const h = harness({
    config: { adminNumber: ADMIN },
    finance: { payDebt: async () => { throw err; } },
    converse: async (args) => { result = await use(args, 'debt_payment', { id: 1, amount: 500 }); return 'تم'; },
  });
  await h.bot.onMessage(fromAdmin('سدد'));
  await sleep(SETTLE_MS);
  assert.equal(result, 'رفض الموقع: المتبقي 100 فقط');
});

test('a failed note save says so instead of claiming success', async () => {
  let result;
  const h = harness({
    config: { adminNumber: ADMIN },
    notes: { add: async () => { throw new Error('notes api 502'); }, remove: async () => ({}), list: () => [] },
    converse: async (args) => { result = await use(args, 'note_add', { content: 'شي' }); return 'تم'; },
  });
  await h.bot.onMessage(fromAdmin('سجل ملاحظة'));
  await sleep(SETTLE_MS);
  assert.equal(result, 'تعذر تسجيل الملاحظة في الموقع.');
});

test('an ignored member cannot reach Claude at all', async () => {
  const h = adminHarness();
  await h.bot.onMessage(own(GROUP, 'تفعيل كلود'));
  await h.bot.command('تجاهل 215000000000001');
  await h.bot.onMessage(groupMsg('كلود احذف الصفحة', { author: '215000000000001@lid' }));
  await sleep(SETTLE_MS);
  assert.equal(h.turns.length, 0);
});

test('Claude in a group stops at the hourly limit', async () => {
  const h = harness({ config: { maxGroupPerHour: 1 } });
  await h.bot.onMessage(own(GROUP, 'تفعيل كلود'));
  await h.bot.onMessage(groupMsg('كلود أولى'));
  await sleep(SETTLE_MS);
  await h.bot.onMessage(groupMsg('كلود ثانية'));
  await sleep(SETTLE_MS);
  assert.equal(h.turns.length, 1);
  assert.equal(h.reasons().at(-1), 'limit_group');
});

test('an inactive group cannot reach Claude, even for the admin', async () => {
  const h = adminHarness();
  await h.bot.onMessage(groupMsg('كلود غيّر عنوان الصفحة'));
  await sleep(SETTLE_MS);
  assert.equal(h.turns.length, 0);
});

test('quiet hours and limits do not silence the admin', async () => {
  const hour = hourIn('Asia/Riyadh');
  const h = adminHarness({ quietStartHour: hour, quietEndHour: (hour + 1) % 24, maxPerNumberPerDay: 1 });
  await h.bot.onMessage(incoming('مرحبا'));
  await sleep(SETTLE_MS);
  await h.bot.onMessage(incoming('مرحبا مرة ثانية'));
  await sleep(SETTLE_MS);
  assert.equal(h.sent.length, 2);
});

test('تذكير sends the summary to the admin and keeps it in Claude memory', async () => {
  const due = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
  const h = harness({ config: { adminNumber: ADMIN }, listTasks: () => [{ id: 1, title: 'اجتماع', type: 'project', due_date: `${due}T16:00:00` }] });
  assert.equal(await h.bot.command('تذكير'), 'أرسلت ملخص المهام لرقمك الثاني');
  assert.equal(h.sent.at(-1).chatId, ADMIN_ID);
  assert.match(h.sent.at(-1).text, /اجتماع \(عمل، 4:00م\)/);
  assert.match(h.store.rawHistory(`claude:${ADMIN}`).at(-1).content, /اجتماع/);
  assert.equal(h.store.isTakenOver(ADMIN), false);
});

test('without tasks access there is nothing to tick', async () => {
  const h = harness();
  assert.equal(await h.bot.tickReminders(), undefined);
  assert.equal(await h.bot.command('تذكير'), null);
});

test('history keeps the last 20 messages and starts with a user turn', async () => {
  const h = harness();
  for (let i = 0; i < 12; i += 1) {
    h.store.addMessage(PERSON, 'user', `q${i}`);
    h.store.addMessage(PERSON, 'assistant', `a${i}`);
  }
  h.store.addMessage(PERSON, 'assistant', 'extra');
  const history = h.store.history(PERSON);
  assert.ok(history.length <= 20);
  assert.equal(history[0].role, 'user');
  assert.equal(history.at(-1).content, 'extra');
});

// Switches from the app's secretary settings, saved in a features.json the bot re-reads.
function switches(patch) {
  const features = createFeatures(join(mkdtempSync(join(tmpdir(), 'features-')), 'features.json'));
  features.set(patch);
  return features;
}

test('with the secretary switched off, strangers get no reply', async () => {
  const h = harness({ features: switches({ strangers: false }) });
  await h.bot.onMessage(incoming('مرحبا'));
  await sleep(SETTLE_MS);
  assert.equal(h.sent.length, 0);
  assert.deepEqual(h.reasons(), ['secretary_off']);
});

test('with price handoff off, a price question goes to Claude like any other', async () => {
  const h = harness({ features: switches({ priceHandoff: false }) });
  await h.bot.onMessage(incoming('كم سعر التصميم؟'));
  await sleep(SETTLE_MS);
  assert.equal(h.calls.length, 1);
  assert.equal(h.sent.at(-1).text, 'أهلاً');
});

test('the per-person daily limit comes from the switches', async () => {
  const h = harness({ features: switches({ perPersonDaily: 1 }) });
  await h.bot.onMessage(incoming('مرحبا'));
  await sleep(SETTLE_MS);
  await h.bot.onMessage(incoming('مرحبا مرة ثانية'));
  await sleep(SETTLE_MS);
  assert.equal(h.sent.length, 1);
  assert.deepEqual(h.reasons().at(-1), 'limit_number');
});

test('on a single number, the owner talks to Claude in their own chat, and commands still work', async () => {
  const h = harness({ config: { adminNumber: OWNER } });
  await h.bot.onMessage(own(OWNER_ID, 'ذكرني بكرة الساعة 4 أتصل بالمورد'));
  await sleep(SETTLE_MS);
  assert.equal(h.turns.length, 1);
  assert.equal(h.sent.at(-1).chatId, OWNER_ID);
  assert.equal(h.sent.at(-1).text, 'رد كلود');
  // The reply's own echo must not start another turn.
  await sleep(SETTLE_MS);
  assert.equal(h.turns.length, 1);

  await h.bot.onMessage(own(OWNER_ID, 'ايقاف'));
  await sleep(SETTLE_MS);
  assert.equal(h.store.isPaused(), true);
  assert.equal(h.turns.length, 1);
});

test('with a separate admin number, the owner writing to themself does not reach Claude', async () => {
  const h = harness({ config: { adminNumber: PERSON } });
  await h.bot.onMessage(own(OWNER_ID, 'ذكرني بكرة'));
  await sleep(SETTLE_MS);
  assert.equal(h.turns.length, 0);
});

test('real-estate tools appear only where the site has the section, and only for the admin', async () => {
  const off = harness({ config: { adminNumber: ADMIN }, finance: {} });
  await off.bot.onMessage(fromAdmin('عقاراتي'));
  await sleep(SETTLE_MS);
  assert.ok(!toolNames(off.turns[0]).includes('realestate_status'));

  const on = harness({ config: { adminNumber: ADMIN, realEstate: true }, finance: {} });
  await on.bot.onMessage(fromAdmin('عقاراتي'));
  await sleep(SETTLE_MS);
  for (const name of ['realestate_status', 'property_save', 'unit_save', 'rent_paid', 'realestate_delete']) {
    assert.ok(toolNames(on.turns[0]).includes(name), name);
  }
});

test('a new unit is sent with its property name and the reply names the tenant and rent', async () => {
  let sent;
  let result;
  const h = harness({
    config: { adminNumber: ADMIN, realEstate: true },
    finance: { saveUnit: async (u) => { sent = u; return { id: 7, property: 'عمارة النخيل' }; } },
    converse: async (args) => {
      result = await use(args, 'unit_save', { property: 'النخيل', label: 'شقة 1', rent: 20000, period_months: 6, contract_start: '2026-06-01', tenant_name: 'سالم' });
      return 'تم';
    },
  });
  await h.bot.onMessage(fromAdmin('ضيف شقة 1 في النخيل'));
  await sleep(SETTLE_MS);
  assert.equal(sent.property, 'النخيل');
  assert.equal(sent.period_months, 6);
  assert.equal(result, 'أضفت شقة 1 في عمارة النخيل للمستأجر سالم بإيجار 20,000 ريال.');
});

test('rent received defaults to today and reports which due date it covered', async () => {
  let sent;
  let result;
  const h = harness({
    config: { adminNumber: ADMIN, realEstate: true },
    finance: { payRent: async (p) => { sent = p; return { ok: true, due_date: '2026-11-01' }; } },
    converse: async (args) => { result = await use(args, 'rent_paid', { unit_id: 3 }); return 'تم'; },
  });
  await h.bot.onMessage(fromAdmin('استلمت إيجار شقة 3'));
  await sleep(SETTLE_MS);
  assert.match(sent.date, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(result, /الوحدة رقم 3 عن دفعة 2026-11-01/);
});
