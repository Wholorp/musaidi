import { existsSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';

// Secretary switches the owner flips from the app. They live in data/features.json and are re-read
// when the file changes, so a change applies to the next message without a restart.
export const FEATURE_DEFAULTS = Object.freeze({
  strangers: true,      // replies to people who message the number
  groups: true,         // answers in groups where it was turned on
  priceHandoff: true,   // price and "how much" questions go to the owner untouched
  morningSummary: true, // one summary each morning
  dueAlerts: true,      // a heads-up before anything due within a day
  quiet: { on: false, start: 0, end: 8 },
  speed: 'normal',      // fast | normal | slow
  perPersonDaily: 8,
});

const SPEEDS = { fast: 0.35, normal: 1, slow: 1.8 };
const hour = (value, fallback) => (Number.isInteger(value) && value >= 0 && value <= 23 ? value : fallback);

// Keeps only known keys with valid values, so a bad request can't break the bot.
export function cleanFeatures(input = {}, base = FEATURE_DEFAULTS) {
  const out = { ...base, quiet: { ...base.quiet } };
  for (const key of ['strangers', 'groups', 'priceHandoff', 'morningSummary', 'dueAlerts']) {
    if (typeof input[key] === 'boolean') out[key] = input[key];
  }
  if (input.quiet && typeof input.quiet === 'object') {
    if (typeof input.quiet.on === 'boolean') out.quiet.on = input.quiet.on;
    out.quiet.start = hour(input.quiet.start, out.quiet.start);
    out.quiet.end = hour(input.quiet.end, out.quiet.end);
  }
  if (input.speed in SPEEDS) out.speed = input.speed;
  if (Number.isInteger(input.perPersonDaily) && input.perPersonDaily >= 1 && input.perPersonDaily <= 30) {
    out.perPersonDaily = input.perPersonDaily;
  }
  return out;
}

export function createFeatures(path, { quietStartHour = 0, quietEndHour = 0, maxPerNumberPerDay = 8 } = {}) {
  // Without a saved file, .env's quiet hours and per-person limit stay in charge.
  const fromConfig = cleanFeatures({
    quiet: { on: quietStartHour !== quietEndHour, start: quietStartHour, end: quietEndHour },
    perPersonDaily: maxPerNumberPerDay,
  });
  let cached = fromConfig;
  let mtime = 0;

  function get() {
    if (!path || !existsSync(path)) return cached = fromConfig;
    const changed = statSync(path).mtimeMs;
    if (changed !== mtime) {
      try {
        cached = cleanFeatures(JSON.parse(readFileSync(path, 'utf8')), fromConfig);
        mtime = changed;
      } catch {
        // A half-written or hand-broken file keeps the last good switches.
      }
    }
    return cached;
  }

  function set(patch) {
    const next = cleanFeatures(patch, get());
    writeFileSync(`${path}.tmp`, `${JSON.stringify(next, null, 2)}\n`);
    renameSync(`${path}.tmp`, path);
    return get();
  }

  return { get, set, speedFactor: () => SPEEDS[get().speed] ?? 1 };
}

// Everything on and .env-driven, for tests and callers that don't pass features.
export const defaultFeatures = (config = {}) => createFeatures(null, config);
