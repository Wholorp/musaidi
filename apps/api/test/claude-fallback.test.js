// The regex fallbacks in src/utils/claude.js, used when ANTHROPIC_API_KEY is empty (no network).
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import './helpers.js';

const { parseBankMessage } = await import('../src/utils/claude.js');
const TODAY = '2025-03-15';

describe('parseBankMessage fallback (no API key)', () => {
  test('API key is empty in tests', () => {
    assert.equal(process.env.ANTHROPIC_API_KEY, '');
  });

  test('Arabic POS purchase: amount, merchant, category guess, date, card last4', async () => {
    const r = await parseBankMessage('شراء عبر نقاط البيع\nبطاقة: ***1234\nمبلغ: SAR 45.50\nلدى: BANDA\nفي: 2025-03-10 14:22', TODAY);
    assert.deepEqual(r, { kind: 'expense', amount: 45.5, title: 'BANDA', category: 'أكل', date: '2025-03-10', last4: '1234' });
  });

  test('English POS message', async () => {
    const r = await parseBankMessage('POS Purchase\nCard: x4321\nAmount: SAR 89.00\nAt: ALDREES PETROL on 2025-03-01', TODAY);
    assert.deepEqual(r, { kind: 'expense', amount: 89, title: 'ALDREES PETROL', category: 'مواصلات', date: '2025-03-01', last4: '4321' });
  });

  test('amount written as 120.00 with no keyword, subscription category', async () => {
    const r = await parseBankMessage('شراء انترنت\nبطاقة مدى *5678\nبـ 120.00 ريال\nمن NETFLIX.COM\nفي 2025-03-02', TODAY);
    assert.deepEqual(r, { kind: 'expense', amount: 120, title: 'NETFLIX.COM', category: 'اشتراكات', date: '2025-03-02', last4: '5678' });
  });

  test('incoming transfer is income, with no category guess; thousands separators are removed', async () => {
    const r = await parseBankMessage('حوالة واردة\nمبلغ: 1,250.75 SAR\nمن: محمد\nبتاريخ 2025-02-28', TODAY);
    assert.deepEqual(r, { kind: 'income', amount: 1250.75, title: 'محمد', category: null, date: '2025-02-28', last4: null });
  });

  test('Arabic-Indic digits; date defaults to the given today', async () => {
    const r = await parseBankMessage('مبلغ: ٣٥٠ ر.س لدى صيدلية النهدي بطاقة 1111', TODAY);
    assert.deepEqual(r, { kind: 'expense', amount: 350, title: 'صيدلية النهدي', category: 'صحة', date: TODAY, last4: '1111' });
  });

  test('no amount (OTP message) gives amount null', async () => {
    const r = await parseBankMessage('رمز التحقق 4455 لا تشاركه', TODAY);
    assert.equal(r.amount, null);
    assert.equal(r.date, TODAY);
  });

  test('Arabic thousands and decimal separators (٬ ٫) are read as , and .', async () => {
    const r = await parseBankMessage('إيداع راتب\nحساب **9012\nمبلغ: ٥٬٠٠٠٫٠٠ ريال\nالرصيد: 7,000.00', TODAY);
    assert.equal(r.kind, 'income');
    assert.equal(r.amount, 5000);
    assert.equal(r.last4, '9012');
  });
});
