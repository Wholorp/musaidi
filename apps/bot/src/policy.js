// Pure rules with no I/O: timing, quiet hours, hand-off detection, reply cleanup.

export function toLatinDigits(text) {
  return text
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

export function normalizeNumber(text) {
  return toLatinDigits(text).replace(/\D/g, '');
}

// A linked device addresses itself as 123:1@lid, which is the same account as 123@lid.
export function withoutDevice(id) {
  return id.replace(/:\d+(?=@)/, '');
}

export function addressesClaude(text) {
  return /^(?:كلود|كلاود|claude)(?=$|[\s,:،!؟?])/i.test(text.trim());
}

// WhatsApp marks bold with one star and has no headings.
export function toWhatsApp(text) {
  return text.trim().replace(/\*\*(.+?)\*\*/g, '*$1*').replace(/^#{1,6}\s+(.+)$/gm, '*$1*');
}

// A Saudi number written locally (05...) needs the country code for WhatsApp.
export function toInternationalNumber(text) {
  const digits = normalizeNumber(text);
  return /^05\d{8}$/.test(digits) ? `966${digits.slice(1)}` : digits;
}

export function normalizeText(text) {
  return toLatinDigits(text)
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .toLowerCase()
    .trim();
}

// Random within [min, max], biased upward for longer incoming text.
export function replyDelayMs(textLength, { minDelayMs, maxDelayMs }, random = Math.random) {
  const lengthFactor = Math.min(1, textLength / 400);
  return Math.round(minDelayMs + (maxDelayMs - minDelayMs) * (0.7 * random() + 0.3 * lengthFactor));
}

export function typingMs(replyLength, { typingCharsPerSecond, maxTypingMs }) {
  return Math.min(maxTypingMs, (replyLength / typingCharsPerSecond) * 1000);
}

export function hourIn(timeZone, date = new Date()) {
  const hour = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone }).format(date);
  return Number(hour);
}

export function dayKey(timeZone, date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

export function isQuietHour(hour, start, end) {
  if (start === end) return false;
  return start < end ? hour >= start && hour < end : hour >= start || hour < end;
}

// Patterns run on normalizeText() output, so hamza and ta-marbuta are already folded.
const WORD_START = '(?<![\\p{L}\\p{N}])';
const WORD_END = '(?![\\p{L}\\p{N}])';
const PREFIX = '[وفبلك]?(?:ال|ل)?';
const SUFFIX = '(?:ا|ه|ها|هم|هن|ك|كم|نا|ي|ات|ين|ون)?';
const STEMS = [
  'سعر', 'اسعار', 'تسعير', 'تسعيره', 'تكلفه', 'تكاليف',
  'موعد', 'مواعيد', 'ميعاد',
  'دفع', 'دفعه', 'ادفع', 'ندفع', 'تدفع', 'يدفع',
  'تحويل', 'حواله', 'احول', 'نحول', 'حولت',
  'عقد', 'عقود',
];
const HANDOFF_PATTERNS = [
  new RegExp(`${WORD_START}${PREFIX}(?:${STEMS.join('|')})${SUFFIX}${WORD_END}`, 'u'),
  // "لكم" means "for you", so the how-much words take a narrower prefix.
  new RegExp(`${WORD_START}[وفب]?(?:كم|كام|قديش)${WORD_END}`, 'u'),
  /\b(?:prices?|pricing|quotes?|costs?|how much|payments?|pay|invoices?|transfers?|contracts?|appointments?)\b/,
];

export function needsHandoff(text) {
  const normalized = normalizeText(text);
  return HANDOFF_PATTERNS.some((pattern) => pattern.test(normalized));
}

// The variation selector and zero-width joiner are meant to match on their own.
// eslint-disable-next-line no-misleading-character-class
const EMOJI = /[\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}️‍]/gu;
const LINK = /https?:\/\/|www\.|wa\.me|\b[\w-]+\.(?:com|net|org|io|co|sa|me|ly|gg|app|dev|ai|info)\b/i;
const MONEY = /[$€£٪%]|ريال|ر\.س|دولار|درهم|دينار|جنيه|\b(?:sar|usd|aed)\b/i;

export function hasEmoji(text) {
  return /\p{Extended_Pictographic}/u.test(text);
}

export function isUnsafeReply(text) {
  return LINK.test(text) || MONEY.test(text);
}

export function cleanReply(text, { allowEmoji }) {
  let cleaned = text.replace(/[*`~]|__+/g, '');
  if (!allowEmoji) cleaned = cleaned.replace(EMOJI, '');
  return cleaned
    .split('\n')
    .map((line) => line.replace(/^\s*(?:#+\s+|>\s*|[-•]\s+|\d+[.)]\s+)/, '').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .slice(0, 3)
    .join('\n');
}
