import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { readPersona } from '../src/persona.js';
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
  replyDelayMs,
  toInternationalNumber,
  toWhatsApp,
  typingMs,
  withoutDevice,
} from '../src/policy.js';

const timing = { minDelayMs: 25000, maxDelayMs: 120000, typingCharsPerSecond: 15, maxTypingMs: 25000 };

test('reply delay stays within 25-120 seconds and grows with length', () => {
  assert.equal(replyDelayMs(0, timing, () => 0), 25000);
  assert.equal(replyDelayMs(5000, timing, () => 1), 120000);
  assert.ok(replyDelayMs(400, timing, () => 0.5) > replyDelayMs(10, timing, () => 0.5));
  for (let i = 0; i < 500; i += 1) {
    const delay = replyDelayMs(i * 3, timing);
    assert.ok(delay >= 25000 && delay <= 120000);
  }
});

test('typing lasts one second per 15 characters, capped at 25 seconds', () => {
  assert.equal(typingMs(15, timing), 1000);
  assert.equal(typingMs(150, timing), 10000);
  assert.equal(typingMs(1000, timing), 25000);
});

test('quiet hours handle plain, overnight and disabled ranges', () => {
  assert.equal(isQuietHour(0, 0, 8), true);
  assert.equal(isQuietHour(7, 0, 8), true);
  assert.equal(isQuietHour(8, 0, 8), false);
  assert.equal(isQuietHour(23, 22, 6), true);
  assert.equal(isQuietHour(5, 22, 6), true);
  assert.equal(isQuietHour(12, 22, 6), false);
  assert.equal(isQuietHour(3, 5, 5), false);
});

test('time helpers use the configured zone', () => {
  const date = new Date('2026-10-31T21:30:00Z');
  assert.equal(hourIn('Asia/Riyadh', date), 0);
  assert.equal(dayKey('Asia/Riyadh', date), '2026-11-01');
});

test('hand-off words match in their common forms', () => {
  const hits = [
    'كم السعر', 'بكم هذا', 'وكم المدة', 'كم', 'أسعاركم؟', 'ابغى عرض سعر', 'التسعيرة', 'تسعير',
    'موعد', 'نحدد موعداً', 'مواعيدكم', 'الدفع كيف', 'للدفع', 'تحويل بنكي', 'بالتحويل',
    'العقد جاهز', 'عقد', 'بكام', 'How much is it', 'what is the price', 'مَوْعِد',
  ];
  for (const text of hits) assert.equal(needsHandoff(text), true, text);
});

test('hand-off words do not fire inside unrelated words', () => {
  const misses = ['السلام عليكم', 'شكرا لكم', 'كمان شوي', 'حكم المباراة', 'مساء الخير', 'كيف حالك', 'تمام'];
  for (const text of misses) assert.equal(needsHandoff(text), false, text);
});

test('clean reply strips markdown, lists, extra lines and emoji', () => {
  assert.equal(cleanReply('**أهلاً** بك', { allowEmoji: false }), 'أهلاً بك');
  assert.equal(cleanReply('- واحد\n* اثنين\n1. ثلاثة\nأربعة', { allowEmoji: false }), 'واحد\nاثنين\nثلاثة');
  assert.equal(cleanReply('تمام 😀👍🏽', { allowEmoji: false }), 'تمام');
  assert.equal(cleanReply('تمام 😀', { allowEmoji: true }), 'تمام 😀');
  assert.equal(hasEmoji('هلا 😀'), true);
  assert.equal(hasEmoji('هلا 123'), false);
});

test('links and money are flagged as unsafe replies', () => {
  for (const text of ['شوف https://a.co', 'www.site.net', 'موقعنا example.com', 'wa.me/966', 'الباقة 500 ريال', '20%']) {
    assert.equal(isUnsafeReply(text), true, text);
  }
  assert.equal(isUnsafeReply('تمام أبشر، أرجع لك قريب'), false);
});

test('only messages opening with the name address Claude', () => {
  for (const text of ['كلود ما رأيك؟', 'كلود', 'كلود، شوف هذا', 'Claude help', '  كلود: سؤال', 'كلاود هل فيه مهام ؟']) {
    assert.equal(addressesClaude(text), true, text);
  }
  for (const text of ['ما رأيك يا كلود', 'كلودي', 'مرحبا', 'claudette']) {
    assert.equal(addressesClaude(text), false, text);
  }
});

test('markdown from Claude becomes WhatsApp formatting', () => {
  assert.equal(toWhatsApp('## البنية\n**مهم** جداً\n- بند'), '*البنية*\n*مهم* جداً\n- بند');
});

test('a device suffix does not change which account an id belongs to', () => {
  assert.equal(withoutDevice('738:1@lid'), '738@lid');
  assert.equal(withoutDevice('966500000000:12@c.us'), '966500000000@c.us');
  assert.equal(withoutDevice('738@lid'), '738@lid');
});

test('local Saudi numbers gain the country code', () => {
  assert.equal(toInternationalNumber('0501234567'), '966501234567');
  assert.equal(toInternationalNumber('٠٥٠١٢٣٤٥٦٧'), '966501234567');
  assert.equal(toInternationalNumber('966501234567'), '966501234567');
  assert.equal(toInternationalNumber('+971501234567'), '971501234567');
  assert.equal(toInternationalNumber(''), '');
});

test('numbers normalize from any format', () => {
  assert.equal(normalizeNumber('+966 50-123 4567'), '966501234567');
  assert.equal(normalizeNumber('٩٦٦٥٠١٢٣'), '96650123');
});

test('a persona with headings only counts as empty', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'persona-')), 'persona.md');
  writeFileSync(path, '# من أنا\n\n# كيف أرد\n\n# ما لا أرد عليه\n\n# متى أحوّل للمالك\n');
  const persona = readPersona(path);
  assert.equal(persona.isEmpty, true);
  assert.deepEqual(persona.neutralReplies, []);
});

test('neutral replies come from the hand-off section', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'persona-')), 'persona.md');
  writeFileSync(path, '# من أنا\nمصمم\n\n# متى أحوّل للمالك\nأي طلب سعر\nالرد المحايد: أرجع لك قريب\nالرد المحايد: خلني أتأكد وأرد عليك\n');
  const persona = readPersona(path);
  assert.equal(persona.isEmpty, false);
  assert.deepEqual(persona.neutralReplies, ['أرجع لك قريب', 'خلني أتأكد وأرد عليك']);
});
