import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { dayKey } from './policy.js';

const HOUR_MS = 60 * 60 * 1000;
const ACTION_LIMIT = 15;

const isClaudeKey = (key) => key.startsWith('claude:') || key.endsWith('@g.us');

function readJson(path, fallback) {
  if (!existsSync(path)) return fallback;
  return JSON.parse(readFileSync(path, 'utf8'));
}

function writeJson(path, value) {
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 2));
  renameSync(tmp, path);
}

export function createStore(dir, config) {
  mkdirSync(dir, { recursive: true });
  const paths = {
    conversations: join(dir, 'conversations.json'),
    ignore: join(dir, 'ignore.json'),
    state: join(dir, 'state.json'),
  };

  const conversations = readJson(paths.conversations, {});
  const ignored = new Set(readJson(paths.ignore, []));
  const state = {
    paused: false,
    takeovers: {},
    groups: [],
    groupSentAt: [],
    taskPeople: [],
    proposals: {},
    nextProposalId: 1,
    actions: {},
    notes: {},
    summaryDay: null,
    reminded: {},
    sentAt: [],
    day: dayKey(config.timeZone),
    dayTotal: 0,
    perNumber: {},
    handoffs: 0,
    incomingAt: {},
    ...readJson(paths.state, {}),
  };

  writeJson(paths.conversations, conversations);
  writeJson(paths.ignore, [...ignored]);

  const saveState = () => writeJson(paths.state, state);
  saveState();

  function rollWindows() {
    const today = dayKey(config.timeZone);
    if (state.day !== today) {
      state.day = today;
      state.dayTotal = 0;
      state.perNumber = {};
      state.handoffs = 0;
    }
    const cutoff = Date.now() - HOUR_MS;
    state.sentAt = state.sentAt.filter((at) => at > cutoff);
  }

  return {
    // Conversation memory. Entries are objects so a failed send can remove its own.
    addMessage(number, role, content) {
      const entry = { role, content };
      // When an outside person last wrote, so a restart can pick up messages still waiting for a reply.
      if (role === 'user' && !isClaudeKey(number)) {
        state.incomingAt[number] = Date.now();
        saveState();
      }
      const history = conversations[number] ?? [];
      history.push(entry);
      conversations[number] = history.slice(-(isClaudeKey(number) ? config.claudeHistoryLimit : config.historyLimit));
      writeJson(paths.conversations, conversations);
      return entry;
    },
    removeMessage(number, entry) {
      conversations[number] = (conversations[number] ?? []).filter((item) => item !== entry);
      writeJson(paths.conversations, conversations);
    },
    history(number) {
      const history = conversations[number] ?? [];
      const firstUser = history.findIndex((item) => item.role === 'user');
      return firstUser === -1 ? [] : history.slice(firstUser);
    },

    // Every chat with outside people, for Claude to read on the owner's behalf.
    conversationKeys: () => Object.keys(conversations).filter((key) => !key.startsWith('claude:')),
    rawHistory: (key) => conversations[key] ?? [],
    lastIncomingAt: (number) => state.incomingAt[number] ?? null,

    isIgnored: (number) => ignored.has(number),
    ignore(number) {
      ignored.add(number);
      writeJson(paths.ignore, [...ignored]);
    },
    ignoredCount: () => ignored.size,
    ignoredList: () => [...ignored],
    unignore(number) {
      ignored.delete(number);
      writeJson(paths.ignore, [...ignored]);
    },

    isPaused: () => state.paused,
    setPaused(paused) {
      state.paused = paused;
      saveState();
    },

    isTakenOver(number) {
      return (state.takeovers[number] ?? 0) > Date.now();
    },
    setTakeover(number) {
      state.takeovers[number] = Date.now() + config.takeoverMs;
      saveState();
    },
    takeoverCount() {
      return Object.values(state.takeovers).filter((until) => until > Date.now()).length;
    },

    isTaskPerson: (id) => state.taskPeople.includes(id),
    addTaskPerson(id) {
      if (!state.taskPeople.includes(id)) state.taskPeople.push(id);
      saveState();
    },
    removeTaskPerson(id) {
      state.taskPeople = state.taskPeople.filter((item) => item !== id);
      saveState();
    },
    taskPeopleCount: () => state.taskPeople.length,
    taskPeopleList: () => [...state.taskPeople],

    addProposal(proposal) {
      const id = state.nextProposalId;
      state.nextProposalId += 1;
      state.proposals[id] = proposal;
      saveState();
      return id;
    },
    proposal: (id) => state.proposals[id] ?? null,
    removeProposal(id) {
      delete state.proposals[id];
      saveState();
    },
    proposals: () => Object.entries(state.proposals).map(([id, proposal]) => ({ id, ...proposal })),

    // What was really done in a chat, so Claude never has to guess from old messages.
    recordAction(key, text) {
      state.actions[key] = [...(state.actions[key] ?? []), { at: Date.now(), text }].slice(-ACTION_LIMIT);
      saveState();
    },
    actions: (key) => state.actions[key] ?? [],

    summaryDay: () => state.summaryDay,
    setSummaryDay(day) {
      state.summaryDay = day;
      saveState();
    },
    // Keyed by due time too, so moving a task's date earns a new reminder.
    wasReminded: (taskId, stamp) => state.reminded[taskId] === stamp,
    markReminded(taskId, stamp) {
      state.reminded[taskId] = stamp;
      saveState();
    },

    notes: (key) => state.notes[key] ?? [],
    addNote(key, fact) {
      state.notes[key] = [...(state.notes[key] ?? []), fact].slice(-config.maxNotes);
      saveState();
    },
    removeNote(key, index) {
      state.notes[key] = (state.notes[key] ?? []).filter((_, position) => position !== index);
      saveState();
    },

    isGroupActive: (groupId) => state.groups.includes(groupId),
    setGroupActive(groupId, active) {
      state.groups = state.groups.filter((id) => id !== groupId);
      if (active) state.groups.push(groupId);
      saveState();
    },
    groupCount: () => state.groups.length,

    groupLimitReached() {
      const cutoff = Date.now() - HOUR_MS;
      state.groupSentAt = state.groupSentAt.filter((at) => at > cutoff);
      return state.groupSentAt.length >= config.maxGroupPerHour;
    },
    recordGroupSend() {
      state.groupSentAt.push(Date.now());
      saveState();
    },

    // Returns the name of the limit that blocks a send, or null.
    limitReached(number, perNumber = config.maxPerNumberPerDay) {
      rollWindows();
      if (state.sentAt.length >= config.maxPerHour) return 'limit_hour';
      if (state.dayTotal >= config.maxPerDay) return 'limit_day';
      if ((state.perNumber[number] ?? 0) >= perNumber) return 'limit_number';
      return null;
    },
    recordSend(number) {
      rollWindows();
      const at = Date.now();
      state.sentAt.push(at);
      state.dayTotal += 1;
      state.perNumber[number] = (state.perNumber[number] ?? 0) + 1;
      saveState();
      return at;
    },
    releaseSend(number, at) {
      state.sentAt = state.sentAt.filter((item) => item !== at);
      state.dayTotal = Math.max(0, state.dayTotal - 1);
      state.perNumber[number] = Math.max(0, (state.perNumber[number] ?? 1) - 1);
      saveState();
    },
    recordHandoff() {
      rollWindows();
      state.handoffs += 1;
      saveState();
    },
    stats() {
      rollWindows();
      return {
        lastHour: state.sentAt.length,
        today: state.dayTotal,
        people: Object.keys(state.perNumber).length,
        handoffs: state.handoffs,
      };
    },
  };
}
