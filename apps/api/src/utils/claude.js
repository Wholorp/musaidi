// قراءة رسائل البنك (مبلغ، جهة، فئة، تاريخ) عبر Claude، مع قارئ بسيط بدون مفتاح
import Anthropic from '@anthropic-ai/sdk';
import { localDate } from './time.js';

const MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-5-5';

const SMS_CATEGORIES = ['سكن', 'فواتير', 'أكل', 'مواصلات', 'تسوق', 'صحة', 'تعليم', 'ترفيه', 'اشتراكات', 'أقساط', 'أهل وهدايا', 'أخرى', 'راتب', 'عمل حر', 'مكافأة', 'دخل آخر'];

// تخمين الفئة من اسم المتجر لما ما فيه Claude
const GUESS = [
  ['أكل', /(banda|بنده|panda|danube|الدانوب|othaim|العثيم|carrefour|كارفور|lulu|لولو|tamimi|التميمي|starbucks|ستاربكس|mcdonald|ماكدونالدز|kfc|albaik|البيك|hunger|هنقرستيشن|jahez|جاهز|cafe|coffee|كوفي|مطعم|restaurant)/i],
  ['مواصلات', /(petrol|aldrees|الدريس|sasco|ساسكو|naft|نفط|fuel|وقود|محطة|uber|اوبر|careem|كريم)/i],
  ['صحة', /(nahdi|النهدي|aldawaa|الدواء|pharmacy|صيدلية|hospital|مستشفى|clinic|عيادة)/i],
  ['فواتير', /(stc|mobily|موبايلي|zain|زين|سداد|sadad|electric|الكهرباء)/i],
  ['تسوق', /(amazon|امازون|noon|نون|shein|ikea|ايكيا|jarir|جرير|extra|اكسترا)/i],
  ['اشتراكات', /(netflix|نتفلكس|shahid|شاهد|spotify|apple\.com|google|youtube)/i],
];
const guessCategory = (text, income) => (income ? null : GUESS.find(([, re]) => re.test(String(text)))?.[0] ?? null);

function smsFallback(message, today = localDate()) {
  // أرقام عربية، والفاصلة العربية للآلاف (٬) والعشرية (٫)
  const digits = String(message)
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/٬/g, ',')
    .replace(/٫/g, '.');
  const amount = digits.match(/(?:SAR|ر\.?س|ريال|مبلغ|Amount)\s*:?\s*([\d,]+(?:\.\d+)?)/i) || digits.match(/([\d,]+\.\d{2})/);
  const last4 = digits.match(/(?:\*|x|X|بطاقة|Card)\D{0,6}(\d{4})/);
  const income = /(إيداع|ايداع|حوالة واردة|وارد|راتب|Credit|Deposit|received)/i.test(digits);
  // اسم الجهة لين أول تاريخ أو "في" أو "رصيد" أو نهاية السطر
  const merchant = digits.match(/(?:لدى|من|عند|At|Merchant)\s*:?\s*(.+?)(?=\s+(?:في|بتاريخ|on|رصيد|الرصيد|Balance|بطاقة|بطاقه|Card|مدى|عبر|via)(?=\s|:|$)|\s+\d{1,4}[-/]\d{1,2}|\n|$)/i);
  const date = digits.match(/(\d{4}-\d{2}-\d{2})/);
  return {
    kind: income ? 'income' : 'expense',
    amount: amount ? Number(amount[1].replace(/,/g, '')) : null,
    title: merchant ? merchant[1].trim().slice(0, 80) : null,
    category: guessCategory(merchant ? merchant[1] : digits, income),
    date: date ? date[1] : today,
    last4: last4 ? last4[1] : null,
  };
}

export async function parseBankMessage(message, today = localDate(), apiKey = process.env.ANTHROPIC_API_KEY) {
  if (!apiKey) return smsFallback(message, today);
  try {
    const client = new Anthropic({ apiKey });
    const response = await client.messages.create({
      model: MODEL,
      max_tokens: 400,
      system: `تستخرج عملية مالية واحدة من رسالة بنك أو إشعار بطاقة سعودي. ارجع JSON فقط بدون شرح:
{"kind":"expense|income","amount":رقم,"title":"اسم المتجر أو الجهة باختصار","category":"واحدة من: ${SMS_CATEGORIES.join('، ')}","date":"YYYY-MM-DD","last4":"آخر 4 أرقام البطاقة أو الحساب أو null"}
- الشراء والخصم والسحب والدفع والتحويل الصادر = expense. الإيداع والراتب والحوالة الواردة والاسترداد = income.
- المبلغ بالريال كما خُصم فعلاً (بعد التحويل إن وُجد). إذا ما فيه تاريخ استخدم ${today}. السنة إذا ناقصة من ${today}.
- إذا الرسالة ما فيها عملية مالية تمت فعلاً ارجع {"amount":null}: رمز تحقق، عملية مرفوضة أو معلقة، إعلان أو عرض، تنبيه رصيد أو كشف حساب.`,
      messages: [{ role: 'user', content: String(message).slice(0, 2000) }],
    });
    const text = response.content.find((b) => b.type === 'text')?.text || '';
    const parsed = JSON.parse(text.replace(/```json\s*|```/g, '').trim());
    return {
      kind: parsed.kind === 'income' ? 'income' : 'expense',
      amount: Number(parsed.amount) > 0 ? Number(parsed.amount) : null,
      title: parsed.title ? String(parsed.title).slice(0, 80) : null,
      category: SMS_CATEGORIES.includes(parsed.category) ? parsed.category : null,
      date: /^\d{4}-\d{2}-\d{2}$/.test(parsed.date || '') ? parsed.date : today,
      last4: /^\d{4}$/.test(String(parsed.last4 || '')) ? String(parsed.last4) : null,
    };
  } catch (err) {
    console.error('parseBankMessage:', err.message);
    return smsFallback(message, today);
  }
}
