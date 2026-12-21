/* global window -- code passed to pupPage.evaluate runs in the browser */
import { chmodSync, readlinkSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { hostname } from 'node:os';
import { join } from 'node:path';
import readline from 'node:readline';
import qrcode from 'qrcode-terminal';
import pkg from 'whatsapp-web.js';
import { createBot } from './bot.js';
import { createGenerator } from './claude.js';
import { HOME, loadConfig } from './config.js';
import { createLogger } from './logger.js';
import { createPanel } from './panel.js';
import { createFeatures } from './features.js';
import { readPersona } from './persona.js';
import { withoutDevice } from './policy.js';
import { createStore } from './store.js';
import { createControlClient, createFinanceClient, createNoteClient, createNoteReader, createTaskClient, createTaskReader } from './tasks.js';
import { createTranscriber } from './voice.js';

const { Client, LocalAuth, MessageMedia } = pkg;

const MIME_TYPES = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  pdf: 'application/pdf',
};

const RECONNECT_ATTEMPTS = 5;
const RECONNECT_BASE_MS = 30 * 1000;
const READY_TIMEOUT_MS = 3 * 60 * 1000;
const SOCKET_PATH = join(HOME, 'data', 'bot.sock');
const AUTH_PATH = join(HOME, '.wwebjs_auth');
const SESSION_PATH = join(AUTH_PATH, 'session');
const CHROME_LOCKS = ['SingletonLock', 'SingletonSocket', 'SingletonCookie'];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let config;
try {
  config = loadConfig();
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

const log = createLogger(join(HOME, 'logs'), config.timeZone);
const store = createStore(join(HOME, 'data'), config);
const personaPath = join(HOME, 'persona.md');

const client = new Client({
  authStrategy: new LocalAuth({ dataPath: AUTH_PATH }),
  puppeteer: {
    headless: true,
    executablePath: config.chromePath,
    args: process.platform === 'linux' ? ['--no-sandbox', '--disable-setuid-sandbox'] : [],
    // Shutdown goes through client.destroy() so the session is flushed to disk.
    handleSIGINT: false,
    handleSIGTERM: false,
    handleSIGHUP: false,
  },
  // PAIR_PHONE: ربط برقم الجوال بدل QR. واتساب يعطي رمز 8 خانات يدخله صاحب الجوال من جواله نفسه،
  // فما يحتاج شاشة ثانية يمسح منها.
  ...(process.env.PAIR_PHONE && { pairWithPhoneNumber: { phoneNumber: process.env.PAIR_PHONE.replace(/\D/g, ''), showNotification: true } }),
});

let connected = false;
let groupCache = null;
const GROUP_CACHE_MS = 5 * 60 * 1000;
const ownIds = new Set();
const contacts = new Map();

const digits = (id) => id.split('@')[0].split(':')[0].replace(/\D/g, '');

const wa = {
  isConnected: () => connected,
  isOwnId: (id) => ownIds.has(withoutDevice(id)),

  // Numbers can arrive as @lid ids, so the phone number is looked up rather than parsed.
  async resolve(id) {
    if (contacts.has(id)) return contacts.get(id);
    try {
      const [ids] = await client.getContactLidAndPhone(id);
      const contact = await client.getContactById(id);
      const resolved = {
        number: digits(ids?.pn ?? id),
        name: contact.name || contact.pushname || null,
      };
      contacts.set(id, resolved);
      return resolved;
    } catch (err) {
      log.system('resolve_error', `${id}: ${err.message}`);
      return { number: digits(id), name: null };
    }
  },

  // WhatsApp accepts chat state on only one of a contact's two ids, so try both.
  async showTyping(chatId) {
    const [ids] = chatId.endsWith('@g.us') ? [] : await client.getContactLidAndPhone(chatId);
    const candidates = [...new Set([chatId, ids?.lid, ids?.pn].filter(Boolean))];
    const failures = [];
    for (const id of candidates) {
      try {
        await client.pupPage.evaluate((target) => window.WWebJS.sendChatstate('typing', target), id);
        return;
      } catch (err) {
        failures.push(`${id}: ${err.message}`);
      }
    }
    throw new Error(failures.join(' | '));
  },

  async sendText(chatId, text) {
    if (!connected) throw new Error('واتساب غير متصل');
    await client.sendMessage(chatId, text, { linkPreview: false });
  },

  // whatsapp-web.js 1.34.7 leaves out the mimetype, and current WhatsApp Web then refuses to
  // decrypt voice notes ("Unexpected mimetype application/octet-stream for media type ptt").
  // This is the library's own download with that one field added.
  async downloadMedia(message) {
    if (!message.hasMedia) return null;
    const result = await client.pupPage.evaluate(async (msgId) => {
      const { Msg } = window.require('WAWebCollections');
      const msg = Msg.get(msgId) || (await Msg.getMessagesById([msgId]))?.messages?.[0];
      if (!msg?.mediaData || msg.mediaData.mediaStage === 'REUPLOADING') return null;
      if (msg.mediaData.mediaStage !== 'RESOLVED') await msg.downloadMedia({ downloadEvenIfExpensive: true, rmrReason: 1 });
      if (msg.mediaData.mediaStage.includes('ERROR') || msg.mediaData.mediaStage === 'FETCHING') return null;
      const downloadQpl = { addAnnotations() { return this; }, addPoint() { return this; } };
      const decrypted = await window.require('WAWebDownloadManager').downloadManager.downloadAndMaybeDecrypt({
        directPath: msg.directPath,
        encFilehash: msg.encFilehash,
        filehash: msg.filehash,
        mediaKey: msg.mediaKey,
        mediaKeyTimestamp: msg.mediaKeyTimestamp,
        type: msg.type,
        mimetype: msg.mimetype,
        signal: new AbortController().signal,
        downloadQpl,
      });
      return { data: await window.WWebJS.arrayBufferToBase64Async(decrypted), mimetype: msg.mimetype, filename: msg.filename };
    }, message.id._serialized);
    return result;
  },

  // True when the message replies to something the bot said as Claude.
  async quotesClaude(message) {
    if (!message.hasQuotedMsg) return false;
    const quoted = await message.getQuotedMessage();
    return Boolean(quoted?.fromMe && quoted.body?.startsWith('كلود:'));
  },

  // Null when the number has no WhatsApp account.
  async chatIdForNumber(number) {
    const id = await client.getNumberId(number);
    return id?._serialized ?? null;
  },

  async sendQuoted(chatId, text, quotedMessageId) {
    if (!connected) throw new Error('واتساب غير متصل');
    await client.sendMessage(chatId, text, { linkPreview: false, quotedMessageId });
  },

  async recentMessages(chatId, limit) {
    const chat = await client.getChatById(chatId);
    const messages = await chat.fetchMessages({ limit });
    const result = [];
    for (const message of messages) {
      const text = message.body?.trim();
      if (message.type !== 'chat' || !text) continue;
      const senderId = message.fromMe ? message.from : (message.author ?? message.from);
      const { number, name } = await wa.resolve(senderId);
      result.push({
        id: message.id._serialized ?? message.id.$1,
        text,
        senderId,
        number,
        sender: name || number,
      });
    }
    return result;
  },

  // Images go as photos, everything else as a document with its own name.
  async sendFile(chatId, base64, filename, caption, mimetype) {
    if (!connected) throw new Error('واتساب غير متصل');
    const extension = filename.split('.').at(-1).toLowerCase();
    const type = mimetype || MIME_TYPES[extension] || 'application/octet-stream';
    const media = new MessageMedia(type, base64, filename);
    await client.sendMessage(chatId, media, { caption, sendMediaAsDocument: !type.startsWith('image/') });
  },

  // Every group this number is in, cached for a few minutes. Read straight from WhatsApp Web's chat
  // collection, because whatsapp-web.js 1.34.7's getChats throws on current WhatsApp Web.
  async groups() {
    if (groupCache && Date.now() - groupCache.at < GROUP_CACHE_MS) return groupCache.list;
    const list = await client.pupPage.evaluate(() => {
      const { Chat } = window.require('WAWebCollections');
      const title = (chat) => {
        for (const read of [() => chat.formattedTitle, () => chat.name, () => chat.groupMetadata?.subject]) {
          try {
            const value = read();
            if (typeof value === 'string' && value.trim()) return value.trim();
          } catch {}
        }
        return '';
      };
      return Chat.getModelsArray()
        .filter((chat) => chat.id?.server === 'g.us')
        .map((chat) => ({ id: chat.id._serialized, name: title(chat) }));
    });
    groupCache = { at: Date.now(), list };
    return list;
  },
};

const generate = createGenerator(config);

const tasksSite = Boolean(config.tasksWebhookToken && config.tasksSite);
const site = { url: config.tasksApiUrl, token: config.tasksWebhookToken };
// The database readers exist only when both TASKS_DB_PATH and TASKS_USER_ID are set.
const tasksDb = config.tasksDbPath && config.tasksUserId !== null ? { path: config.tasksDbPath, userId: config.tasksUserId } : null;

const features = createFeatures(join(HOME, 'data', 'features.json'), config);
const bot = createBot({
  features,
  config,
  store,
  wa,
  generate,
  converse: generate.chat,
  findMessage: generate.find,
  analyzeTask: generate.task,
  createTask: tasksSite ? createTaskClient(site) : null,
  listTasks: tasksDb ? createTaskReader(tasksDb) : null,
  notes: tasksSite ? { ...createNoteClient(site), ...(tasksDb && { list: createNoteReader(tasksDb) }) } : null,
  finance: tasksSite ? createFinanceClient(site) : null,
  control: tasksSite ? createControlClient(site) : null,
  transcribe: config.voiceModel === 'off'
    ? null
    : createTranscriber({ model: config.voiceModel, cacheDir: join(HOME, 'data', 'voice-models'), timeoutMs: config.voiceTimeoutMs }),
  loadPersona: () => readPersona(personaPath),
  log,
});

// Closes the browser so no orphaned Chrome keeps holding the session folder. destroy() skips a
// browser that lost its connection, so that one is asked to quit directly.
async function closeBrowser() {
  await Promise.race([client.destroy().catch(() => {}), sleep(10 * 1000)]);
  const chrome = client.pupBrowser?.process?.();
  if (chrome && chrome.exitCode === null && chrome.signalCode === null) chrome.kill('SIGTERM');
}

async function exitCleanly(code) {
  await closeBrowser();
  process.exit(code);
}

// Chrome refuses a profile whose SingletonLock points at a live process ("The browser is already
// running"). After a crash the lock outlives its process, so it is removed when that process is gone.
// Only the lock links go; the session itself is never touched.
function clearStaleChromeLock() {
  let target;
  try {
    target = readlinkSync(join(SESSION_PATH, 'SingletonLock'));
  } catch {
    return; // no lock
  }
  const match = target.match(/^(.*)-(\d+)$/);
  // The pid can belong to this very process after a container restart, which is no Chrome.
  if (match && match[1] === hostname() && Number(match[2]) !== process.pid) {
    try {
      process.kill(Number(match[2]), 0);
      return; // still running
    } catch (err) {
      if (err.code === 'EPERM') return; // running as another user
    }
  }
  for (const name of CHROME_LOCKS) rmSync(join(SESSION_PATH, name), { force: true });
  log.system('chrome_lock_cleared', target);
}

// WhatsApp Web can hang while loading with no event at all, which pm2 still reports
// as online. Exit instead so pm2 restarts the process. Waiting on a QR scan is exempt.
let readyWatchdog = null;

function armReadyWatchdog() {
  clearTimeout(readyWatchdog);
  readyWatchdog = setTimeout(() => {
    log.system('ready_timeout', 'واتساب لم يكتمل تحميله، إعادة تشغيل');
    exitCleanly(1);
  }, READY_TIMEOUT_MS);
}

async function startClient() {
  for (let attempt = 1; attempt <= RECONNECT_ATTEMPTS; attempt += 1) {
    armReadyWatchdog();
    try {
      clearStaleChromeLock();
      // Chrome restores tabs from this folder, and WhatsApp Web hangs when open in
      // several tabs. Login data lives elsewhere in the profile and is not touched.
      rmSync(join(SESSION_PATH, 'Default', 'Sessions'), { recursive: true, force: true });
      await client.initialize();
      return;
    } catch (err) {
      log.system('initialize_error', `محاولة ${attempt}: ${err.message}`);
      // A failed start can leave its browser running, and the next try would find the profile locked.
      await closeBrowser();
      await sleep(RECONNECT_BASE_MS * attempt);
    }
  }
  // Leave the restart to pm2 once in-process attempts are exhausted.
  await exitCleanly(1);
}

client.on('qr', (qr) => {
  clearTimeout(readyWatchdog);
  log.system('qr', 'امسح الرمز من واتساب: الأجهزة المرتبطة > ربط جهاز');
  qrcode.generate(qr, { small: true });
});

// The latest pairing code, for the website's setup page. Cleared once WhatsApp is linked.
let pairing = { code: null, at: null };

client.on('code', (code) => {
  clearTimeout(readyWatchdog);
  pairing = { code, at: new Date().toISOString() };
  // ينحفظ في ملف عشان يقرأه سكربت الربط، ويتجدد كل 3 دقايق لين يدخله صاحب الجوال
  writeFileSync(join(HOME, 'data', 'pairing-code.txt'), `${code}\n`);
  log.system('pairing_code', `رمز الربط: ${code} (واتساب > الأجهزة المرتبطة > ربط جهاز > الربط برقم الهاتف)`);
});

client.on('loading_screen', (percent, message) => log.system('loading', `${percent}% ${message}`));

client.on('authenticated', () => {
  armReadyWatchdog();
  log.system('authenticated', 'تم تسجيل الدخول');
});
client.on('auth_failure', (message) => log.system('auth_failure', message));

// whatsapp-web.js 1.34.7 spreads the media model into the new message, and its private
// __x_id wipes the message id on current WhatsApp Web, so every media send throws.
// Upstream fix: wwebjs/whatsapp-web.js#201923. Remove this once a release includes it.
function patchMediaSending() {
  return client.pupPage.evaluate(() => {
    const original = window.WWebJS.processMediaData;
    window.WWebJS.processMediaData = async (...args) => {
      const data = await original(...args);
      delete data.__x_id;
      return data;
    };
  });
}

client.on('ready', async () => {
  clearTimeout(readyWatchdog);
  rmSync(join(HOME, 'data', 'pairing-code.txt'), { force: true });
  pairing = { code: null, at: null };
  await patchMediaSending();
  connected = true;
  const wid = client.info.wid;
  ownIds.clear();
  ownIds.add(withoutDevice(wid._serialized));
  if (wid.user !== config.ownerNumber) {
    log.system('owner_mismatch', `OWNER_NUMBER=${config.ownerNumber} والرقم المتصل ${wid.user}`);
  }
  try {
    const [ids] = await client.getContactLidAndPhone(wid._serialized);
    if (ids?.lid) ownIds.add(withoutDevice(ids.lid));
  } catch (err) {
    log.system('resolve_error', err.message);
  }

  log.system('ready', `متصل. السكرتير ${config.model} وكلود ${config.brainModel}`);
  bot.resumePending().catch((err) => log.system('resume_error', err.message));
  const persona = readPersona(personaPath);
  if (persona.isEmpty) log.system('persona_empty', 'persona.md فارغ أو غير موجود: البوت لن يرد حتى تعبّيه (انسخ persona.example.md)');
  else if (persona.neutralReplies.length === 0) log.system('neutral_reply_missing', 'أضف سطر "الرد المحايد:" في persona.md');
});

client.on('change_state', (state) => log.system('state', state));

client.on('disconnected', async (reason) => {
  connected = false;
  log.system('disconnected', reason);
  // The library destroys its browser right after emitting this event.
  await sleep(RECONNECT_BASE_MS);
  await startClient();
});

client.on('message_create', (msg) => {
  // The library reads id._serialized, which current WhatsApp Web keeps in id.$1.
  msg.id._serialized ??= msg.id.$1;
  bot.onMessage(msg).catch((err) => log.system('message_error', err.stack ?? err));
});

setInterval(() => {
  bot.tickReminders().catch((err) => log.system('reminder_error', err.message));
}, config.reminderCheckMs);

// Local control channel for `npm run ctl`, usable while running under pm2.
rmSync(SOCKET_PATH, { force: true });
// A line of JSON is a request from the bot page on the tasks site; anything else is a typed command.
const panel = createPanel({ config, features, store, isConnected: wa.isConnected, command: bot.command, logDir: join(HOME, 'logs'), personaPath, pairing: () => pairing });
const controlServer = net.createServer((socket) => {
  socket.setEncoding('utf8');
  let buffer = '';
  socket.on('data', async (chunk) => {
    buffer += chunk;
    if (!buffer.startsWith('{')) {
      const text = buffer;
      buffer = '';
      const reply = await bot.command(text).catch((err) => err.message);
      return socket.end(reply ?? 'أمر غير معروف');
    }
    if (!buffer.includes('\n')) return;
    let reply;
    try {
      reply = await panel.handle(JSON.parse(buffer));
    } catch (err) {
      reply = { ok: false, error: err.message };
    }
    socket.end(`${JSON.stringify(reply)}\n`);
  });
});
controlServer.listen(SOCKET_PATH, () => chmodSync(SOCKET_PATH, 0o600));

if (process.stdin.isTTY) {
  readline.createInterface({ input: process.stdin }).on('line', async (line) => {
    const reply = await bot.command(line).catch((err) => err.message);
    console.log(reply ?? 'أمر غير معروف');
  });
}

let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  log.system('shutdown', 'إيقاف');
  controlServer.close();
  await exitCleanly(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('unhandledRejection', (err) => log.system('unhandled_rejection', err?.stack ?? err));
process.on('uncaughtException', (err) => {
  log.system('uncaught_exception', err.stack ?? err);
  if (shuttingDown) return;
  shuttingDown = true;
  exitCleanly(1);
});

log.system('start', 'بدء التشغيل');
await startClient();
