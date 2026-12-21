import { NO_REPLY } from './claude.js';
import { defaultFeatures } from './features.js';
import { createReminders } from './reminders.js';
import { formatTaskProposal } from './tasks.js';
import { TOOLS } from './tools.js';
import {
  addressesClaude,
  cleanReply,
  dayKey,
  hasEmoji,
  hourIn,
  isQuietHour,
  isUnsafeReply,
  needsHandoff,
  normalizeNumber,
  normalizeText,
  replyDelayMs,
  toInternationalNumber,
  toLatinDigits,
  toWhatsApp,
  typingMs,
  withoutDevice,
} from './policy.js';

const INDIVIDUAL_CHAT = /@(?:c\.us|lid)$/;
const GROUP_CHAT = /@g\.us$/;
const GROUP_PREFIX = 'كلود: ';
const MAX_GROUP_REPLY = 6000;
const IMAGE_LABEL = '[أرسل صورة]';
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
// Base64 lengths: a file Claude reads (about 15 MB) and a file the bot can forward (about 45 MB).
const MAX_READ_FILE = 20_000_000;
const MAX_SEND_FILE = 60_000_000;
const fileLabel = (file) => `[أرسل ملف: ${file.filename}]`;
const VOICE_LABEL = '[فويس]';
const VOICE_TYPES = ['ptt', 'audio'];
const VOICE_FAILED = 'ما قدرت أسمع الفويس، اكتبها لي كتابة.';
const FIND_MESSAGE_LIMIT = 300;
const ECHO_TTL_MS = 5 * 60 * 1000;
const SEEN_LIMIT = 2000;
const PROPOSAL_VERBS = { save: 'سجل', send: 'ارسل', discard: 'الغي' };

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function createBot({ config, store, wa, generate, converse, findMessage, analyzeTask, createTask, listTasks = null, notes = null, finance = null, control = null, transcribe = null, loadPersona, log, features = defaultFeatures(config) }) {
  const startedAt = Math.floor(Date.now() / 1000);
  const actionTime = new Intl.DateTimeFormat('en-GB', { timeZone: config.timeZone, dateStyle: 'short', timeStyle: 'short' });
  const chats = new Map();
  const claudeChats = new Map();
  const taskWatch = new Map();
  const seen = new Set();
  // Bodies the bot is about to send. message_create can fire before sendMessage
  // resolves, so entries go in before the send, keyed by text alone because the
  // echo may address the chat by @lid rather than the @c.us id it was sent to.
  const pendingEchoes = new Map();

  function expectEcho(body) {
    pendingEchoes.set(body, (pendingEchoes.get(body) ?? 0) + 1);
    setTimeout(() => dropEcho(body), ECHO_TTL_MS).unref?.();
  }

  function dropEcho(body) {
    const count = pendingEchoes.get(body) ?? 0;
    if (count <= 1) pendingEchoes.delete(body);
    else pendingEchoes.set(body, count - 1);
    return count > 0;
  }

  async function sendTracked(chatId, text) {
    expectEcho(text);
    try {
      await wa.sendText(chatId, text);
    } catch (err) {
      dropEcho(text);
      throw err;
    }
  }

  const sendToOwner = (text) => sendTracked(`${config.ownerNumber}@c.us`, text);
  // When the bot runs on its own number, its owner reads handoffs on the personal number instead.
  const notifyHandoff = (text) => (config.handoffToAdmin && config.adminNumber ? remind(text) : sendToOwner(text));

  function blockReason(number) {
    if (store.isPaused()) return 'bot_paused';
    if (store.isIgnored(number)) return 'ignored';
    if (store.isTakenOver(number)) return 'owner_takeover';
    if (number === config.adminNumber) return null;
    const switches = features.get();
    if (!switches.strangers) return 'secretary_off';
    if (switches.quiet.on && isQuietHour(hourIn(config.timeZone), switches.quiet.start, switches.quiet.end)) return 'quiet_hours';
    return store.limitReached(number, switches.perPersonDaily);
  }

  function dropPending(chat, count = chat.pending.length) {
    chat.pending.splice(0, count);
    chat.attempts = 0;
    if (chat.pending.length === 0) chat.firstAt = null;
  }

  function cancel(number) {
    const chat = chats.get(number);
    if (!chat) return;
    clearTimeout(chat.timer);
    chat.generation += 1;
    dropPending(chat);
  }

  function schedule(number, chat) {
    clearTimeout(chat.timer);
    chat.generation += 1;
    const generation = chat.generation;
    const pendingLength = chat.pending.join('\n').length;
    const wait = (config.batchWindowMs + replyDelayMs(pendingLength, config)) * features.speedFactor();
    const deadline = chat.firstAt + config.maxBatchWaitMs;
    const delay = Math.max(0, Math.min(Date.now() + wait, deadline) - Date.now());
    chat.timer = setTimeout(() => {
      respond(number, chat, generation).catch((err) => log.system('respond_error', err.stack ?? err));
    }, delay);
  }

  function retryLater(number, chat, incoming, reason) {
    const delay = config.retryDelaysMs[chat.attempts];
    if (delay === undefined) {
      log.message({ number, incoming, reason: `${reason}_gave_up` });
      dropPending(chat);
      return;
    }
    chat.attempts += 1;
    log.message({ number, incoming, reason: `${reason}_retry_${chat.attempts}` });
    const generation = chat.generation;
    chat.timer = setTimeout(() => {
      respond(number, chat, generation).catch((err) => log.system('respond_error', err.stack ?? err));
    }, delay);
  }

  async function draftReply(number, personaData) {
    const history = store.history(number);
    const { reply, needsOwner } = await generate({ personaText: personaData.text, history });
    if (needsOwner) return { handoff: true };

    const allowEmoji = history.some((item) => item.role === 'user' && hasEmoji(item.content));
    const cleaned = cleanReply(reply, { allowEmoji });
    if (isUnsafeReply(cleaned)) return { handoff: true };
    return { reply: cleaned };
  }

  async function respond(number, chat, generation) {
    const isStale = () => chat.generation !== generation;
    if (isStale() || chat.pending.length === 0) return;

    const covered = chat.pending.length;
    const incoming = chat.pending.join('\n');
    const skip = (reason) => {
      log.message({ number, incoming, reason });
      dropPending(chat, covered);
    };

    const blocked = blockReason(number);
    if (blocked) return skip(blocked);

    const personaData = loadPersona();
    let handoff = features.get().priceHandoff && needsHandoff(incoming);
    let reply = null;

    if (!handoff) {
      if (personaData.isEmpty) return skip('persona_empty');
      let draft;
      try {
        draft = await draftReply(number, personaData);
      } catch (err) {
        log.system('claude_error', err.message);
        if (isStale()) return;
        if (err.retryable) return retryLater(number, chat, incoming, 'claude_failed');
        return skip('claude_failed');
      }
      if (isStale()) return;
      handoff = Boolean(draft.handoff);
      reply = draft.reply ?? null;
    }

    if (handoff) {
      const options = personaData.neutralReplies;
      reply = options.length ? options[Math.floor(Math.random() * options.length)] : null;
      if (!reply) log.system('neutral_reply_missing', 'أضف سطر "الرد المحايد:" في persona.md');
    } else if (!reply) {
      return skip('no_reply_needed');
    }

    if (reply) {
      await wa.showTyping(chat.chatId).catch((err) => log.system('typing_error', err.message));
      await sleep(typingMs(reply.length, config));
      if (isStale()) return;

      const blockedNow = blockReason(number);
      if (blockedNow) return skip(blockedNow);

      const sentAt = store.recordSend(number);
      const entry = store.addMessage(number, 'assistant', reply);
      try {
        await sendTracked(chat.chatId, reply);
      } catch (err) {
        store.removeMessage(number, entry);
        store.releaseSend(number, sentAt);
        log.system('send_error', err.message);
        return retryLater(number, chat, incoming, 'send_failed');
      }
      log.message({ number, incoming, reply, reason: handoff ? 'handoff' : 'replied' });
    } else {
      log.message({ number, incoming, reason: 'handoff_no_neutral_reply' });
    }

    dropPending(chat, covered);

    if (handoff) {
      store.recordHandoff();
      const lastMessage = incoming.split('\n').at(-1);
      await notifyHandoff(`تحويل للمالك\nالاسم: ${chat.name || 'غير معروف'}\nالرقم: +${number}\nآخر رسالة: ${lastMessage}`).catch(
        (err) => log.system('notify_error', err.message),
      );
    }
  }

  // In a group every message comes from the owner's account, so the name marks who speaks.
  const sendClaudeText = (chatId, text) => sendTracked(chatId, GROUP_CHAT.test(chatId) ? `${GROUP_PREFIX}${text}` : text);

  // Replies quoting the matching message, so tapping the quote jumps back to it.
  async function answerFindRequest(chatId, question, request, historyKey) {
    const recent = await wa.recentMessages(chatId, FIND_MESSAGE_LIMIT);
    const messages = recent.filter(
      (item) =>
        item.text !== request.trim() &&
        !item.text.startsWith(GROUP_PREFIX) &&
        !store.isIgnored(item.number) &&
        !store.isIgnored(normalizeNumber(withoutDevice(item.senderId))),
    );
    const { number, note } = await findMessage({ question, messages });
    const target = messages[number - 1];
    if (!target) return `لا توجد رسالة مطابقة في آخر ${FIND_MESSAGE_LIMIT} رسالة.`;

    const reply = GROUP_CHAT.test(chatId) ? `${GROUP_PREFIX}${note || 'هذي الرسالة'}` : note || 'هذي الرسالة';
    expectEcho(reply);
    await wa.sendQuoted(chatId, reply, target.id).catch((err) => {
      dropEcho(reply);
      throw err;
    });
    store.recordAction(historyKey, `اقتبست رسالة سابقة: ${note}`);
    return 'وصل الاقتباس للشخص، فلا تكرر ما فيه.';
  }

  // A message for Claude from the admin: their second number, or their own "message yourself" chat
  // when the bot runs on their only number (ADMIN_NUMBER=self).
  async function adminMessage(msg, chatId, number) {
    const text = msg.body?.trim();
    const claude = claudeChat(chatId);
    const taskReply = text ? await taskCommand(text) : null;
    if (taskReply) return sendTracked(chatId, taskReply);
    const attached = await captureAttachment(msg, claude, number);
    let voice = null;
    if (!text && isVoice(msg)) {
      wa.showTyping(chatId).catch(() => {});
      voice = await hear(msg);
      if (!voice) return sendTracked(chatId, VOICE_FAILED);
    }
    if (!text && !attached && !voice) return;
    const label = messageLabel(text, voice, attached);
    rememberForClaude(`claude:${number}`, claude, label);
    return queueClaude(chatId, `claude:${number}`, claude, number, label);
  }

  async function onIncoming(msg) {
    const text = msg.body?.trim();
    const { number, name } = await wa.resolve(msg.from);
    if (number === config.ownerNumber) return;

    const watched = text ? watchedKey(number, msg.from) : null;
    if (watched && !store.isIgnored(number)) watchForTask(watched, name, text);

    // The owner's second number talks to Claude itself, never to the secretary.
    if (config.adminNumber && number === config.adminNumber && !store.isPaused()) return adminMessage(msg, msg.from, number);

    if (!text) return log.message({ number, incoming: `[${msg.type}]`, reason: 'unsupported_type' });
    if (store.isIgnored(number)) return log.message({ number, incoming: text, reason: 'ignored' });

    store.addMessage(number, 'user', text);

    const blocked = blockReason(number);
    if (blocked) return log.message({ number, incoming: text, reason: blocked });

    const chat = chats.get(number) ?? { pending: [], attempts: 0, firstAt: null, generation: 0, timer: null };
    chats.set(number, chat);
    chat.chatId = msg.from;
    chat.name = name;
    chat.firstAt ??= Date.now();
    chat.pending.push(text);
    schedule(number, chat);
  }

  async function command(raw) {
    const text = normalizeText(raw);
    if (text === 'ايقاف') {
      store.setPaused(true);
      for (const number of chats.keys()) cancel(number);
      return 'تم الإيقاف';
    }
    if (text === 'تشغيل') {
      store.setPaused(false);
      return 'تم التشغيل';
    }
    if (text === 'حاله') {
      const stats = store.stats();
      return [
        `البوت: ${store.isPaused() ? 'موقوف' : 'يعمل'}`,
        `واتساب: ${wa.isConnected() ? 'متصل' : 'غير متصل'}`,
        `ردود اليوم: ${stats.today} من ${config.maxPerDay}`,
        `آخر ساعة: ${stats.lastHour} من ${config.maxPerHour}`,
        `أشخاص اليوم: ${stats.people}`,
        `تحويلات اليوم: ${stats.handoffs}`,
        `محادثات مستلمة: ${store.takeoverCount()}`,
        `قائمة التجاهل: ${store.ignoredCount()}`,
        `مجموعات كلود: ${store.groupCount()}`,
        `متابعة المهام: ${store.taskPeopleCount()}`,
      ].join('\n');
    }
    if (text === 'تذكير' && reminders) {
      const { sent } = await reminders.sendSummary(new Date());
      return sent ? 'أرسلت ملخص المهام لرقمك الثاني' : 'لا توجد مهام هذا الأسبوع';
    }
    const taskReply = await taskCommand(raw);
    if (taskReply) return taskReply;
    const watchMatch = text.match(/^(تابع|الغي متابعه)\s+(.+)$/);
    if (watchMatch) {
      const number = normalizeNumber(watchMatch[2]);
      if (!number) return 'رقم غير صالح';
      if (watchMatch[1] === 'تابع') store.addTaskPerson(number);
      else store.removeTaskPerson(number);
      return watchMatch[1] === 'تابع' ? `أتابع طلبات ${number}` : `أوقفت متابعة ${number}`;
    }
    const ignoreMatch = text.match(/^تجاهل\s+(.+)$/);
    if (ignoreMatch) {
      const number = normalizeNumber(ignoreMatch[1]);
      if (!number) return 'رقم غير صالح';
      store.ignore(number);
      cancel(number);
      return `تم تجاهل ${number}`;
    }
    return null;
  }

  const watchedKey = (number, senderId) => {
    const lid = normalizeNumber(withoutDevice(senderId));
    return [number, lid].find((key) => store.isTaskPerson(key)) ?? null;
  };

  // Collects a watched person's messages briefly, so one request is one proposal.
  function watchForTask(key, name, text) {
    if (!analyzeTask || !config.adminNumber) return;
    const entry = taskWatch.get(key) ?? { messages: [], timer: null };
    taskWatch.set(key, entry);
    entry.messages.push(text);
    clearTimeout(entry.timer);
    entry.timer = setTimeout(() => {
      const messages = entry.messages.splice(0);
      proposeTask(key, name, messages).catch((err) => log.system('task_error', err.stack ?? err));
    }, config.taskBatchMs);
  }

  async function proposeTask(key, name, messages) {
    if (store.isPaused()) return;
    const requester = name || key;
    const task = await analyzeTask({ requester, messages });
    if (!task) return log.message({ number: key, incoming: messages.join('\n'), reason: 'task_not_a_request' });

    const id = store.addProposal({ task, requester });
    await sendTracked(`${config.adminNumber}@c.us`, formatTaskProposal(id, task, requester));
    log.message({ number: key, incoming: messages.join('\n'), reply: `مقترح ${id}: ${task.title}`, reason: 'task_proposed' });
  }

  // The owner's own numbers save directly. Anyone else needs approval, as with watched people.
  async function saveChatTask(task, actor, historyKey) {
    if (actor !== config.adminNumber && actor !== config.ownerNumber) {
      const id = store.addProposal({ task, requester: actor });
      await sendTracked(`${config.adminNumber}@c.us`, formatTaskProposal(id, task, actor));
      return `لم تُسجل بعد: وصلت لـ${config.ownerName} كمقترح ينتظر موافقته.`;
    }
    try {
      await createTask(task, actor);
      store.recordAction(historyKey, `سجلت مهمة في الموقع: ${task.title}`);
      log.message({ number: actor, incoming: task.title, reason: 'task_created' });
      return `سجلت المهمة في الموقع: ${task.title}`;
    } catch (err) {
      log.system('task_error', err.message);
      return 'تعذر تسجيل المهمة في الموقع.';
    }
  }

  // سجل / ارسل / الغي <n>. Reaches only the owner's own chat or the admin's private chat.
  async function taskCommand(raw) {
    const match = normalizeText(raw).match(/^(سجل|ارسل|الغي)\s+(\d+)$/);
    if (!match) return null;
    const [, verb, id] = match;
    const proposal = store.proposal(id);
    if (!proposal) return `لا توجد مهمة مقترحة برقم ${id}.`;
    const { task, requester } = proposal;

    const adminChat = `claude:${config.adminNumber}`;
    if (verb === 'الغي') {
      store.removeProposal(id);
      store.recordAction(adminChat, `ألغيت المقترح ${id}: ${task.title}`);
      return `ألغيت المقترح ${id}.`;
    }
    if (verb === 'سجل') {
      if (!createTask) return 'تسجيل المهام غير مفعل.';
      try {
        const taskId = await createTask(task, requester);
        // A proposal with a message to send stays open for ارسل.
        if (task.action?.kind !== 'whatsapp') store.removeProposal(id);
        store.recordAction(adminChat, `سجلت مهمة في الموقع: ${task.title}`);
        log.message({ number: requester, incoming: task.title, reply: taskId, reason: 'task_created' });
        return `سجلت المهمة في الموقع: ${task.title}`;
      } catch (err) {
        log.system('task_error', err.message);
        return 'تعذر تسجيل المهمة في الموقع.';
      }
    }

    if (task.action?.kind === 'email') return 'إرسال الإيميل غير مفعل بعد. نص الرسالة موجود في المقترح.';
    if (task.action?.kind !== 'whatsapp') return 'لا توجد رسالة لإرسالها في هذا المقترح.';
    const number = toInternationalNumber(task.action.to);
    if (!number) return 'لا يوجد رقم مستلم في هذا المقترح.';
    try {
      const chatId = await wa.chatIdForNumber(number);
      if (!chatId) return `الرقم ${number} ليس عليه واتساب.`;
      await sendTracked(chatId, task.action.message);
      store.removeProposal(id);
      store.recordAction(adminChat, `أرسلت إلى ${number}: ${task.action.message.slice(0, 100)}`);
      log.message({ number, incoming: task.title, reply: task.action.message, reason: 'task_message_sent' });
      return `أرسلت الرسالة إلى ${number}.`;
    } catch (err) {
      log.system('task_error', err.message);
      return 'تعذر إرسال الرسالة.';
    }
  }

  function claudeChat(chatId) {
    const chat = claudeChats.get(chatId) ?? { timer: null, busy: false, rerun: false, held: [], lastText: '', actor: null, image: null, talkers: new Map() };
    claudeChats.set(chatId, chat);
    return chat;
  }

  // After someone speaks with Claude, their next messages continue that conversation.
  const isTalking = (chat, actor) => Date.now() - (chat.talkers.get(actor) ?? 0) < config.conversationMs;

  // Keeps an image or document from the message on the chat. Returns 'image', the document, or null.
  // The latest one also stays as chat.media, the file send_file forwards.
  async function captureAttachment(msg, chat, actor) {
    if (!msg.hasMedia || !['image', 'document'].includes(msg.type)) return null;
    try {
      const media = await wa.downloadMedia(msg);
      if (!media?.data || !media.mimetype) return null;
      const at = Date.now();
      if (IMAGE_TYPES.includes(media.mimetype)) {
        chat.image = { mimetype: media.mimetype, data: media.data, at };
        chat.media = { ...chat.image, filename: media.filename || `image.${media.mimetype.split('/')[1]}` };
        return 'image';
      }
      if (msg.type !== 'document' || media.data.length > MAX_SEND_FILE) return null;
      const extension = media.mimetype === 'application/pdf' ? 'pdf' : 'bin';
      const file = { mimetype: media.mimetype, data: media.data, filename: media.filename || `file.${extension}`, at };
      const owner = actor === config.adminNumber || actor === config.ownerNumber;
      chat.file = media.data.length <= MAX_READ_FILE ? { ...file, untrusted: !owner } : null;
      chat.media = file;
      return file;
    } catch (err) {
      log.system('media_error', err.message);
      return null;
    }
  }

  // How a message reads in Claude's history. A document's name always shows, caption or not.
  function messageLabel(text, voice, attached) {
    const file = attached && attached !== 'image' ? fileLabel(attached) : '';
    if (text) return file ? `${text}\n${file}` : text;
    if (voice) return `${VOICE_LABEL} ${voice}`;
    return file || IMAGE_LABEL;
  }

  const isVoice = (msg) => Boolean(transcribe) && msg.hasMedia && VOICE_TYPES.includes(msg.type);

  // The words of a voice note, or null when it is too long or could not be heard.
  async function hear(msg) {
    if (Number(msg.duration) > config.maxVoiceSeconds) {
      log.system('voice_too_long', `${msg.duration}s`);
      return null;
    }
    try {
      const media = await wa.downloadMedia(msg);
      if (!media?.mimetype?.startsWith('audio/ogg')) return null;
      return (await transcribe(media.data)) || null;
    } catch (err) {
      log.system('voice_error', err.message);
      return null;
    }
  }

  function scheduleClaude(chatId, historyKey, chat) {
    clearTimeout(chat.timer);
    chat.timer = setTimeout(() => {
      respondAsClaude(chatId, historyKey, chat).catch((err) => log.system('respond_error', err.stack ?? err));
    }, config.groupBatchMs);
  }

  // During a turn new messages wait outside memory, so its reply stays in front of them.
  function rememberForClaude(historyKey, chat, content) {
    if (chat.busy) chat.held.push(content);
    else store.addMessage(historyKey, 'user', content);
  }

  function queueClaude(chatId, historyKey, chat, actor, text) {
    chat.lastText = text;
    chat.actor = actor;
    chat.talkers.set(actor, Date.now());
    scheduleClaude(chatId, historyKey, chat);
  }

  // Written by the system on every turn, so Claude works from facts and not from old messages.
  function liveState(chatId, historyKey, actor) {
    const lines = [`المتحدث في آخر رسالة: ${actor === config.adminNumber || actor === config.ownerNumber ? config.ownerName : actor}`];
    if (actor === config.adminNumber && !GROUP_CHAT.test(chatId)) {
      for (const { id, task, requester } of store.proposals()) lines.push(`مهمة مقترحة ${id} من ${requester}: ${task.title}`);
    }
    const actions = store.actions(historyKey);
    if (actions.length) lines.push('آخر ما تم فعلاً:', ...actions.map(({ at, text }) => `- ${actionTime.format(at)} ${text}`));
    const notes = store.notes(historyKey);
    if (notes.length) lines.push('معلومات محفوظة:', ...notes.map((fact, index) => `${index + 1}. ${fact}`));
    return lines.join('\n');
  }

  const groupList = async () => (wa.groups ? await wa.groups().catch((err) => { log.system('groups_error', err.message); return []; }) : []);

  // A group by its id or by its name. Null when `to` names no group.
  async function findGroup(to) {
    const text = String(to ?? '').trim();
    const looksLikeGroup = GROUP_CHAT.test(text) || /^\d{15,}$/.test(text) || !/^[\d\s+()-]+$/.test(toLatinDigits(text));
    if (!looksLikeGroup) return null;
    const groups = await groupList();
    const idShaped = GROUP_CHAT.test(text) || /^\d{15,}$/.test(text);
    const id = GROUP_CHAT.test(text) ? text : `${text}@g.us`;
    const exact = groups.find((group) => group.id === id || normalizeText(group.name ?? '') === normalizeText(text));
    if (exact) return { group: exact };
    // An id works even when the group list cannot be read; WhatsApp refuses it if the number is not in it.
    if (idShaped) return { group: { id, name: id.split('@')[0] } };
    const wanted = normalizeText(text);
    const matches = wanted.length >= 2 ? groups.filter((group) => normalizeText(group.name ?? '').includes(wanted)) : [];
    if (matches.length === 1) return { group: matches[0] };
    if (matches.length > 1) return { error: `فيه أكثر من قروب بهذا الاسم: ${matches.map((group) => `${group.name} (${group.id})`).join('، ')}. حدد واحد.` };
    return { error: `ما لقيت قروب اسمه "${text}".` };
  }

  // Where a message or file goes: a group by id or name, or a phone number.
  async function findTarget(to) {
    const found = await findGroup(to);
    if (found?.error) return found;
    if (found) return { chatId: found.group.id, key: found.group.id, label: `قروب ${found.group.name}` };
    const number = toInternationalNumber(to);
    const chatId = number ? await wa.chatIdForNumber(number) : null;
    if (!chatId) return { error: `الرقم ${to} ليس عليه واتساب.` };
    return { chatId, key: number, label: number };
  }

  async function readConversations(number) {
    const groups = await groupList();
    const groupName = (key) => groups.find((group) => group.id === key)?.name;
    if (number) {
      const found = await findGroup(number);
      if (found?.error) return found.error;
      if (found) {
        // Groups where Claude is off keep no history here, so their messages come from WhatsApp.
        const recent = wa.recentMessages ? await wa.recentMessages(found.group.id, 40).catch(() => []) : [];
        const lines = recent.map((item) => `${item.sender}: ${item.text}`);
        if (lines.length === 0) lines.push(...store.rawHistory(found.group.id).map((item) => `${item.role === 'user' ? '' : 'الرد: '}${item.content}`));
        return `قروب ${found.group.name} (${found.group.id}):\n${lines.join('\n') || 'لا توجد رسائل نصية.'}`;
      }
      const key = store.conversationKeys().find((item) => item === number || item === toInternationalNumber(number));
      if (!key) return 'لا توجد محادثة بهذا الرقم.';
      return store.rawHistory(key).map((item) => `${item.role === 'user' ? 'هو' : 'الرد'}: ${item.content}`).join('\n');
    }
    const listing = store.conversationKeys()
      .map((key) => {
        const name = GROUP_CHAT.test(key) ? `قروب ${groupName(key) ?? 'بدون اسم'} (${key})` : key;
        return `${name}: ${String(store.rawHistory(key).at(-1)?.content ?? '').slice(0, 150)}`;
      })
      .join('\n') || 'لا توجد محادثات.';
    if (groups.length === 0) return listing;
    return `${listing}\n\nكل القروبات:\n${groups.slice(0, 60).map((group) => `- ${group.name} (${group.id})`).join('\n')}`;
  }

  async function sendWhatsapp(to, message, historyKey, actor) {
    const target = await findTarget(to);
    if (target.error) return target.error;
    await sendTracked(target.chatId, message);
    store.addMessage(target.key, 'assistant', message);
    store.recordAction(historyKey, `أرسلت إلى ${target.label}: ${message.slice(0, 100)}`);
    log.message({ number: target.key, incoming: `من ${actor}`, reply: message, reason: 'claude_message_sent' });
    return `وصلت الرسالة إلى ${target.label}.`;
  }

  // Forwards the last image or document sent in this chat, as is.
  async function sendAttachment(to, caption, chat, historyKey, actor) {
    const media = chat.media && Date.now() - chat.media.at < config.attachmentTtlMs ? chat.media : null;
    if (!media) return 'ما فيه ملف أو صورة وصلت في هذه المحادثة خلال آخر نص ساعة. اطلب من الشخص يرسله هنا أول.';
    const target = await findTarget(to);
    if (target.error) return target.error;
    const text = String(caption ?? '').trim();
    // The echo carries the caption, or nothing, as its body. Unmarked it would read as the owner taking over.
    expectEcho(text);
    await wa.sendFile(target.chatId, media.data, media.filename, text, media.mimetype).catch((err) => {
      dropEcho(text);
      throw err;
    });
    store.addMessage(target.key, 'assistant', text ? `${text}\n${fileLabel(media)}` : fileLabel(media));
    store.recordAction(historyKey, `أرسلت ${media.filename} إلى ${target.label}${text ? ` مع: ${text.slice(0, 80)}` : ''}`);
    log.message({ number: target.key, incoming: `من ${actor}`, reply: media.filename, reason: 'claude_file_sent' });
    return `وصل الملف ${media.filename} إلى ${target.label}.`;
  }

  async function saveNote(content, historyKey, actor) {
    const text = String(content || '').trim();
    if (!text) return 'الملاحظة فارغة.';
    try {
      const noteId = await notes.add(text);
      store.recordAction(historyKey, `سجلت ملاحظة في الموقع: ${text.slice(0, 100)}`);
      log.message({ number: actor, incoming: text, reply: noteId, reason: 'note_created' });
      return `سجلت الملاحظة رقم ${noteId} في صفحة الملاحظات.`;
    } catch (err) {
      log.system('note_error', err.message);
      return 'تعذر تسجيل الملاحظة في الموقع.';
    }
  }

  async function deleteNote(id, historyKey) {
    try {
      await notes.remove(id);
      store.recordAction(historyKey, `حذفت الملاحظة رقم ${id}`);
      return `حذفت الملاحظة رقم ${id}.`;
    } catch (err) {
      log.system('note_error', err.message);
      return `تعذر حذف الملاحظة رقم ${id}.`;
    }
  }

  // Every finance call goes to the tasks site. A refused call returns the site's reason,
  // so Claude can tell the owner what was wrong instead of claiming it saved.
  function controlTools(historyKey, actor) {
    const today = () => dayKey(config.timeZone);
    const money = (n) => `${Number(n).toLocaleString('en-US')} ريال`;
    const act = async (action, body, done) => {
      try {
        const summary = done(await control(action, body));
        store.recordAction(historyKey, summary);
        log.message({ number: actor, incoming: summary, reason: 'control_saved' });
        return `${summary}.`;
      } catch (err) {
        log.system('control_error', err.message);
        return err.userMessage ? `رفض الموقع: ${err.userMessage}` : 'تعذر الوصول لموقع المهام.';
      }
    };
    const STATUS = { completed: 'خلصت', in_progress: 'قيد التنفيذ', pending: 'بانتظار' };
    return {
      task_update: (input) =>
        act('task_update', input, (r) => (input.changes?.status ? `${r.title}: ${STATUS[input.changes.status]}` : `عدلت مهمة ${r.title}`)),
      task_remove: ({ mode, ...ref }) =>
        act(mode === 'delete' ? 'task_delete' : 'task_archive', ref, (r) => `${mode === 'delete' ? 'حذفت' : 'أرشفت'} مهمة ${r.title}`),
      transaction_fix: (input) => act('transaction_update', input, (r) => `صححت ${r.title} إلى ${money(r.amount)}`),
      transaction_delete: (input) => act('transaction_delete', input, (r) => `حذفت العملية ${r.title}`),
      plan_add: (input) => act('plan_add', input, (r) => `أضفت للخطة ${r.title} ${money(r.amount)}`),
      plan_stop: (input) => act('plan_stop', input, (r) => `أوقفت بند ${r.title} من هذا الشهر`),
      plan_update: (input) => act('plan_update', input, (r) => `عدلت بند ${r.title}: ${money(r.amount)}`),
      plan_delete: (input) => act('plan_delete', input, (r) => `حذفت بند ${r.title} من الخطة`),
      budget_set: (input) => act('budget_set', input, (r) => (r.amount ? `ميزانية ${r.category}: ${money(r.amount)} بالشهر` : `ألغيت ميزانية ${r.category}`)),
      goal_add: (input) => act('goal_add', input, (r) => `أضفت هدف ادخار ${r.title}`),
      goal_move: ({ title, amount, date }) =>
        act('goal_move', { title, amount, date: date || today() }, (r) => `${amount > 0 ? 'أضفت' : 'سحبت'} ${money(Math.abs(amount))} ${amount > 0 ? 'لـ' : 'من '}${r.title}، الرصيد ${money(r.saved)}`),
    };
  }

  function financeTools(historyKey, actor) {
    const today = () => dayKey(config.timeZone);
    const money = (n) => `${Number(n).toLocaleString('en-US')} ريال`;
    const act = async (call, done) => {
      try {
        const result = await call();
        const summary = done(result);
        store.recordAction(historyKey, summary);
        log.message({ number: actor, incoming: summary, reason: 'finance_saved' });
        return `${summary}.`;
      } catch (err) {
        log.system('finance_error', err.message);
        return err.userMessage ? `رفض الموقع: ${err.userMessage}` : 'تعذر الوصول لموقع المالية.';
      }
    };

    return {
      finance_status: async ({ month } = {}) => {
        try {
          return JSON.stringify(await finance.status(month || today().slice(0, 7)));
        } catch (err) {
          log.system('finance_error', err.message);
          return 'تعذر الوصول لموقع المالية.';
        }
      },
      finance_record: ({ kind, amount, title = '', category = null, date, account }) =>
        act(
          () => finance.record({ kind, amount, title, category, date: date || today(), ...(account && { account }) }),
          (r) => `سجلت ${kind === 'income' ? 'دخل' : 'مصروف'} ${money(amount)}${title ? ` (${title})` : ''}${r?.account ? ` على ${r.account}` : ''}`,
        ),
      account_balance: ({ account, balance }) =>
        act(() => finance.setBalance(account, balance), (r) => `رصيد ${r.name} صار ${money(r.balance)}`),
      account_transfer: ({ from, to, amount, date }) =>
        act(() => finance.transfer({ from, to, amount, date: date || today() }), (r) => `حولت ${money(r.amount)} من ${r.from} إلى ${r.to}`),
      finance_forecast: async ({ months } = {}) => {
        try {
          return JSON.stringify(await finance.forecast(months || 6));
        } catch (err) {
          log.system('finance_error', err.message);
          return 'تعذر الوصول لموقع المالية.';
        }
      },
      plan_done: ({ id, amount, month }) =>
        act(
          () => finance.completePlan({ id, amount, month: month || today().slice(0, 7), date: today() }),
          () => `سجلت بند الخطة رقم ${id} لشهر ${month || today().slice(0, 7)}`,
        ),
      debt_add: ({ person, direction, amount, dueDate, installmentAmount, installmentDay, note }) =>
        act(
          () => finance.addDebt({
            person, direction, amount, date: today(), due_date: dueDate || null, note,
            ...(installmentAmount && { installment_amount: installmentAmount, installment_day: installmentDay ?? null, installment_start: today().slice(0, 7) }),
          }),
          () => (direction === 'lent' ? `سجلت إن ${person} عليه لك ${money(amount)}` : `سجلت إن عليك لـ${person} ${money(amount)}`)
            + (installmentAmount ? `، بقسط ${money(installmentAmount)} شهرياً${installmentDay ? ` يوم ${installmentDay}` : ''}` : '')
            + (dueDate ? `، موعدها ${dueDate}` : ''),
        ),
      debt_payment: ({ id, amount }) =>
        act(
          () => finance.payDebt({ id, amount, date: today() }),
          (result) => `سجلت سداد السلفة رقم ${id}، والباقي ${money(result.remaining)}`,
        ),
    };
  }

  function realEstateTools(historyKey, actor) {
    const money = (n) => `${Number(n).toLocaleString('en-US')} ريال`;
    const act = async (call, done) => {
      try {
        const summary = done(await call());
        store.recordAction(historyKey, summary);
        log.message({ number: actor, incoming: summary, reason: 'realestate_saved' });
        return `${summary}.`;
      } catch (err) {
        log.system('realestate_error', err.message);
        return err.userMessage ? `رفض الموقع: ${err.userMessage}` : 'تعذر الوصول لقسم العقارات.';
      }
    };
    const KINDS = { property: 'العقار', unit: 'الوحدة', payment: 'استلام الدفعة' };
    return {
      realestate_status: async () => {
        try {
          return JSON.stringify(await finance.realEstate());
        } catch (err) {
          log.system('realestate_error', err.message);
          return 'تعذر الوصول لقسم العقارات.';
        }
      },
      property_save: ({ id, name, city }) =>
        act(() => finance.saveProperty({ id, name, city }), () => (id ? `عدلت العقار رقم ${id}` : `أضفت عقار ${name}`)),
      unit_save: (unit) =>
        act(
          () => finance.saveUnit(unit),
          (r) => (unit.id
            ? `عدلت الوحدة رقم ${unit.id}`
            : `أضفت ${unit.label} في ${r.property ?? unit.property}${unit.tenant_name ? ` للمستأجر ${unit.tenant_name}` : ''}${unit.rent ? ` بإيجار ${money(unit.rent)}` : ''}`),
        ),
      rent_paid: ({ unit_id, due_date, amount, date }) =>
        act(
          () => finance.payRent({ unit_id, due_date, amount, date: date || dayKey(config.timeZone) }),
          (r) => `سجلت استلام إيجار الوحدة رقم ${unit_id} عن دفعة ${r.due_date ?? due_date}، وانضاف دخل في المالية`,
        ),
      realestate_delete: ({ kind, id }) =>
        act(() => finance.deleteRealEstate({ kind, id }), () => `حذفت ${KINDS[kind] ?? kind} رقم ${id}`),
    };
  }

  // The tools this person may use here. Whatever is not listed cannot be called at all.
  function claudeTools({ chatId, historyKey, chat, actor }) {
    const isOwner = actor === config.adminNumber || actor === config.ownerNumber;
    const inAdminChat = actor === config.adminNumber && !GROUP_CHAT.test(chatId);
    // Work tools add to the owner's task list, so in other groups only the owner gets them.
    const canWork = isOwner || !GROUP_CHAT.test(chatId) || config.workGroups.includes(chatId);
    // Text without the "كلود:" mark could pass for the owner's own words, so only they and work groups get it.
    const canSendPlain = GROUP_CHAT.test(chatId) ? isOwner || config.workGroups.includes(chatId) : inAdminChat;

    const handlers = {
      find_message: ({ question }) => answerFindRequest(chatId, question, chat.lastText, historyKey),
      ...(canSendPlain && { send_copyable: ({ text }) => sendCopyable(chatId, historyKey, text) }),
      remember: ({ fact }) => {
        store.addNote(historyKey, fact);
        return 'حُفظت.';
      },
      forget: ({ number }) => {
        store.removeNote(historyKey, number - 1);
        return 'حُذفت.';
      },
    };
    if (createTask && canWork) {
      handlers.task_create = ({ title, description = '', dueDate = '' }) =>
        saveChatTask({ title, description, dueDate, action: null }, actor, historyKey);
    }
    if (listTasks && isOwner) handlers.task_list = async () => JSON.stringify(await listTasks());
    if (notes && isOwner) handlers.note_add = ({ content }) => saveNote(content, historyKey, actor);
    // Notes and money are private, so they are read and changed only in the admin's own chat.
    if (notes && inAdminChat) {
      // Listing reads the site's database, so it exists only where TASKS_DB_PATH is set.
      if (notes.list) handlers.note_list = async () => JSON.stringify(await notes.list());
      handlers.note_delete = ({ id }) => deleteNote(id, historyKey);
    }
    if (finance && inAdminChat) Object.assign(handlers, financeTools(historyKey, actor));
    if (finance && config.realEstate && inAdminChat) Object.assign(handlers, realEstateTools(historyKey, actor));
    if (control && inAdminChat) Object.assign(handlers, controlTools(historyKey, actor));
    if (inAdminChat) {
      Object.assign(handlers, {
        proposal_action: ({ id, action }) => taskCommand(`${PROPOSAL_VERBS[action]} ${id}`),
        read_conversations: ({ number }) => readConversations(number),
        send_whatsapp: ({ to, message }) => sendWhatsapp(to, message, historyKey, actor),
        send_file: ({ to, caption }) => sendAttachment(to, caption, chat, historyKey, actor),
      });
    }
    // Tool texts say {owner} wherever they mean the owner, so each install reads its own owner's name.
    return Object.entries(handlers).map(([name, run]) => ({
      ...JSON.parse(JSON.stringify(TOOLS[name]).replaceAll('{owner}', config.ownerName)),
      name,
      run,
    }));
  }

  // A message ready to copy or forward: the text alone, with no "كلود:" at its start. In a group a short
  // marked line goes first, so everyone still sees it came from Claude.
  async function sendCopyable(chatId, historyKey, text) {
    const body = toWhatsApp(String(text ?? '')).slice(0, MAX_GROUP_REPLY);
    if (!body) return 'النص فاضي.';
    if (GROUP_CHAT.test(chatId)) await sendTracked(chatId, `${GROUP_PREFIX}للنسخ 👇`);
    await sendTracked(chatId, body);
    store.addMessage(historyKey, 'assistant', body);
    return `أرسلته في رسالة لحالها. لا تكرره ولا تضف عليه، واكتب ${NO_REPLY} إذا ما عندك شي ثاني تقوله.`;
  }

  // Sends what Claude says, and keeps it in memory only if it really went out.
  async function sayAsClaude(chatId, historyKey, text) {
    const reply = toWhatsApp(text).slice(0, MAX_GROUP_REPLY);
    if (!reply) return;
    const entry = store.addMessage(historyKey, 'assistant', reply);
    try {
      await sendClaudeText(chatId, reply);
    } catch (err) {
      store.removeMessage(historyKey, entry);
      throw err;
    }
  }

  async function claudeTurn(chatId, historyKey, chat) {
    const { lastText: incoming, actor } = chat;
    const image = chat.image && Date.now() - chat.image.at < config.attachmentTtlMs ? chat.image : null;
    // A document is read on the turn it arrives only, since it can be large. It stays for send_file.
    const file = chat.file;
    chat.file = null;
    await wa.showTyping(chatId).catch((err) => log.system('typing_error', err.message));

    let reply;
    try {
      reply = await converse({
        history: store.history(historyKey),
        image,
        file,
        state: liveState(chatId, historyKey, actor),
        tools: claudeTools({ chatId, historyKey, chat, actor }),
        onText: (text) => sayAsClaude(chatId, historyKey, text),
      });
    } catch (err) {
      log.system('claude_error', err.message);
      log.message({ number: actor, incoming, reason: 'claude_failed' });
      await sendClaudeText(chatId, 'تعذر الرد الآن، جرب بعد شوي.').catch((sendErr) => log.system('send_error', sendErr.message));
      return;
    }

    if (!reply || reply === NO_REPLY) return log.message({ number: actor, incoming, reason: 'no_reply_needed' });
    try {
      await sayAsClaude(chatId, historyKey, reply);
    } catch (err) {
      log.system('send_error', err.message);
      return log.message({ number: actor, incoming, reason: 'send_failed' });
    }
    chat.talkers.set(actor, Date.now());
    if (GROUP_CHAT.test(chatId)) store.recordGroupSend();
    log.message({ number: actor, incoming, reply, reason: 'replied' });
  }

  // One turn at a time per chat. Tools have side effects, so a turn is never thrown away:
  // messages that arrive during it wait for the next turn.
  async function respondAsClaude(chatId, historyKey, chat) {
    if (chat.busy) {
      chat.rerun = true;
      return;
    }
    const isGroup = GROUP_CHAT.test(chatId);
    if (store.isPaused() || (isGroup && !store.isGroupActive(chatId))) return;
    if (isGroup && store.groupLimitReached()) return log.message({ number: chat.actor, incoming: chat.lastText, reason: 'limit_group' });

    chat.busy = true;
    try {
      await claudeTurn(chatId, historyKey, chat);
    } finally {
      chat.busy = false;
      for (const content of chat.held.splice(0)) store.addMessage(historyKey, 'user', content);
      if (chat.rerun) {
        chat.rerun = false;
        scheduleClaude(chatId, historyKey, chat);
      }
    }
  }

  async function onGroupMessage(msg, groupId) {
    if (msg.fromMe && dropEcho(msg.body)) return;
    const text = msg.body?.trim() ?? '';
    const claude = claudeChat(groupId);

    if (msg.fromMe) {
      const groupCommand = normalizeText(text);
      if (groupCommand === 'تفعيل كلود' || groupCommand === 'تعطيل كلود') {
        const active = groupCommand === 'تفعيل كلود';
        store.setGroupActive(groupId, active);
        await sendTracked(groupId, `${GROUP_PREFIX}${active ? 'جاهز' : 'تم الإيقاف في هذه المجموعة'}`);
        return;
      }
    }
    if (store.isPaused() || !store.isGroupActive(groupId) || !features.get().groups) return;

    const senderId = msg.fromMe ? msg.from : (msg.author ?? msg.from);
    const sender = await wa.resolve(senderId);
    // A sender may be known by phone number or by @lid, and either can be on the list.
    if (store.isIgnored(sender.number) || store.isIgnored(normalizeNumber(withoutDevice(senderId)))) {
      return log.message({ number: sender.number, incoming: text, reason: 'ignored' });
    }

    const attached = await captureAttachment(msg, claude, sender.number);
    const voice = !text && isVoice(msg) ? await hear(msg) : null;
    if (!text && !attached && !voice) return;
    const said = text || voice || '';

    const watched = said ? watchedKey(sender.number, senderId) : null;
    if (watched) watchForTask(watched, sender.name, said);

    // Messages not meant for Claude stay as context so it can follow the conversation.
    const label = messageLabel(text, voice, attached);
    rememberForClaude(groupId, claude, `${sender.name || sender.number}: ${label}`);
    const addressed = addressesClaude(said) || isTalking(claude, sender.number) || (await wa.quotesClaude(msg).catch(() => false));
    if (addressed) queueClaude(groupId, groupId, claude, sender.number, label);
  }

  async function onOwnMessage(msg) {
    if (dropEcho(msg.body)) return;

    const toSelf = msg.to === msg.from || wa.isOwnId(msg.to);
    if (!toSelf && !INDIVIDUAL_CHAT.test(msg.to)) return;

    const { number } = toSelf ? { number: config.ownerNumber } : await wa.resolve(msg.to);
    if (number === config.ownerNumber) {
      const reply = await command(msg.body ?? '');
      if (reply) return sendToOwner(reply);
      // Single-number mode: anything else the owner writes to themself goes to Claude.
      if (toSelf && config.adminNumber === config.ownerNumber && !store.isPaused()) {
        return adminMessage(msg, `${config.ownerNumber}@c.us`, config.ownerNumber);
      }
      return;
    }

    store.setTakeover(number);
    cancel(number);
    if (msg.body?.trim()) store.addMessage(number, 'assistant', msg.body.trim());
    log.message({ number, reason: 'owner_took_over' });
  }

  async function onMessage(msg) {
    // Current WhatsApp Web keeps the serialized id in $1, not _serialized.
    const id = msg.id?._serialized ?? msg.id?.$1;
    if (id) {
      if (seen.has(id)) return;
      seen.add(id);
      if (seen.size > SEEN_LIMIT) seen.delete(seen.values().next().value);
    }
    if (msg.timestamp < startedAt) return;
    const chatId = msg.fromMe ? msg.to : msg.from;
    if (GROUP_CHAT.test(chatId)) return onGroupMessage(msg, chatId);
    if (msg.fromMe) return onOwnMessage(msg);
    if (msg.isStatus || msg.broadcast || !INDIVIDUAL_CHAT.test(msg.from)) return;
    return onIncoming(msg);
  }

  // Goes in Claude's memory too, so "الأولى خلصت" has something to refer to.
  async function remind(text) {
    const chatId = (await wa.chatIdForNumber(config.adminNumber)) ?? `${config.adminNumber}@c.us`;
    await sendTracked(chatId, text);
    store.addMessage(`claude:${config.adminNumber}`, 'assistant', text);
    log.message({ number: config.adminNumber, reply: text, reason: 'reminder_sent' });
  }

  // Tasks come from the site's database and money from its finance webhook; either is enough.
  const reminders = (listTasks || finance) && config.adminNumber
    ? createReminders({ config, store, listTasks, finance, log, send: remind, isConnected: wa.isConnected, features })
    : null;

  // A restart drops the reply timers, so messages that were still waiting get answered now.
  // respond() checks takeovers, quiet hours and limits again before anything is sent.
  async function resumePending() {
    const since = Date.now() - config.resumeWindowMs;
    for (const number of store.conversationKeys()) {
      if ((store.lastIncomingAt(number) ?? 0) < since || store.isIgnored(number) || chats.get(number)?.pending.length) continue;
      const history = store.rawHistory(number);
      const waiting = [];
      for (let i = history.length - 1; i >= 0 && history[i].role === 'user'; i -= 1) waiting.unshift(history[i].content);
      if (waiting.length === 0) continue;
      const chatId = (await wa.chatIdForNumber(number).catch(() => null)) ?? `${number}@c.us`;
      const chat = { pending: waiting, attempts: 0, firstAt: Date.now(), generation: 0, timer: null, chatId, name: null };
      chats.set(number, chat);
      log.message({ number, incoming: waiting.join('\n'), reason: 'resumed_after_restart' });
      schedule(number, chat);
    }
  }

  return { onMessage, command, resumePending, tickReminders: () => reminders?.tick() };
}
