// تحليل رسائل عامة عبر Claude: استخراج مهمة + تفكيكها لمهام فرعية + خطة زمنية
import Anthropic from '@anthropic-ai/sdk';
import { localDate } from './time.js';

const MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-5-5';

// تحويل تاريخ هجري (تقريبي) إلى ميلادي
function hijriToGregorianApprox(day, month, year) {
  const jd = Math.floor((11 * year + 3) / 30) + 354 * year + 30 * month
           - Math.floor((month - 1) / 2) + day + 1948440 - 385;
  let l = jd + 68569;
  const n = Math.floor((4 * l) / 146097);
  l = l - Math.floor((146097 * n + 3) / 4);
  const i = Math.floor((4000 * (l + 1)) / 1461001);
  l = l - Math.floor((1461 * i) / 4) + 31;
  const j = Math.floor((80 * l) / 2447);
  const d = l - Math.floor((2447 * j) / 80);
  l = Math.floor(j / 11);
  const m = j + 2 - 12 * l;
  const y = 100 * (n - 49) + i + l;
  return `${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
}

// مُحلّل عام: يقبل أي رسالة (دكتور، عميل، مشروع، تكليف) ويُرجع خطة كاملة
// existingTasks: array اختياري من { title, due_date, priority, estimated_hours } لتفادي التعارض
export async function analyzeMessage(message, existingTasks = []) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return fallbackParse(message);

  const client = new Anthropic({ apiKey });
  const today = localDate();

  const systemPrompt = `أنت مساعد ذكي لتنظيم المهام. تُحلّل رسالة (من دكتور، عميل، مشروع، أو أي تكليف) وتُرجع JSON خالص بلا شرح أو markdown.

اليوم: ${today}

الهيكل المطلوب:

{
  "title": "عنوان مختصر واضح",
  "description": "وصف كامل",
  "type": "academic | project | personal_dev",
  "due_date_hijri": "DD/MM/YYYY أو null",
  "due_date_gregorian": "YYYY-MM-DD أو null",
  "time": "HH:MM 24h أو null",
  "location": "المكان أو null",
  "chapters": "الفصول/المحتوى إن وُجد",
  "exam_type": "midterm | final | quiz | project | homework | other",
  "priority": "low | medium | high | urgent",
  "estimated_total_hours": رقم تقديري للوقت الكلي,

  "subtasks": [
    { "order": 1, "title": "خطوة قصيرة وعملية", "hours": رقم },
    { "order": 2, "title": "...", "hours": رقم }
  ],

  "study_plan": [
    { "date": "YYYY-MM-DD", "action": "ماذا يفعل اليوم", "hours": رقم }
  ],

  "suggested_deadline": "YYYY-MM-DD (قبل due_date بيوم أو اثنين على الأقل للأمان)",
  "notes": "ملاحظات ذكية: تعارضات، نصائح"
}

قواعد مهمة:
1. **فكّك المهمة لخطوات عملية صغيرة** في subtasks (3-8 عناصر). لو فيه 3 شابترات، كل شابتر مهمة فرعية.
2. **ابدأ بالأصعب/الأهم أولاً** في ترتيب subtasks.
3. **جدول زمني واقعي** في study_plan: وزّع الأيام بحيث ينتهي قبل due_date بيومين (buffer). احسب من اليوم (${today}).
4. **راعِ المهام القائمة**: لو المستخدم عنده مهام في يوم معين، لا تُحمّله نفس اليوم. اترك له أيام خفيفة.
5. **لا تخترع تواريخ** غير مذكورة. لو ما فيه due_date في الرسالة، ضع null واجعل suggested_deadline = اليوم + أسبوع تقديرياً.
6. العناوين مختصرة ومحددة (مثال: "اقرأ الفصل 1 - الأساسيات"، "حلّ تمارين الفصل 2").
7. الحقول الاختيارية: اجعلها null لو غير مذكورة.
8. لو الرسالة هجرية، حوّل التاريخ (لا تترك due_date_gregorian فارغاً لو hijri موجود).

المهام القائمة للمستخدم (راعِها عند جدولة study_plan):
${existingTasks.length === 0 ? 'لا توجد.' : JSON.stringify(existingTasks, null, 2)}`;

  const response = await client.messages.create({
    model: MODEL,
    max_tokens: 2048,
    system: systemPrompt,
    messages: [{ role: 'user', content: message }]
  });

  const text = response.content[0]?.type === 'text' ? response.content[0].text : '';
  const cleaned = text.replace(/```json\s*|```/g, '').trim();

  let parsed;
  try { parsed = JSON.parse(cleaned); }
  catch { throw new Error('فشل قراءة JSON من Claude'); }

  // أكمل due_date_gregorian لو الهجري موجود وحده
  if (parsed.due_date_hijri && !parsed.due_date_gregorian) {
    const m = String(parsed.due_date_hijri).match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{3,4})/);
    if (m) parsed.due_date_gregorian = hijriToGregorianApprox(Number(m[1]), Number(m[2]), Number(m[3]));
  }

  return parsed;
}

function fallbackParse(msg) {
  const hijriMatch = msg.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](14\d{2})/);
  const timeMatch = msg.match(/الساعة?\s*([٠-٩0-9]{1,2})/);
  let gregorian = null;
  if (hijriMatch) gregorian = hijriToGregorianApprox(Number(hijriMatch[1]), Number(hijriMatch[2]), Number(hijriMatch[3]));
  return {
    title: msg.slice(0, 60).replace(/\s+/g, ' ').trim() + '…',
    description: msg,
    type: 'academic',
    due_date_hijri: hijriMatch ? hijriMatch[0] : null,
    due_date_gregorian: gregorian,
    time: timeMatch ? timeMatch[1] + ':00' : null,
    location: null,
    chapters: null,
    exam_type: 'other',
    priority: 'medium',
    estimated_total_hours: 6,
    subtasks: [],
    study_plan: [],
    suggested_deadline: null,
    notes: 'تحليل تقريبي بدون AI - أضف ANTHROPIC_API_KEY لخطة مفصلة'
  };
}

// رسالة بنك (SMS) أو إشعار بطاقة → عملية مالية. Claude يفهم صيغ البنوك المختلفة، والاحتياط يقرأ المبلغ فقط.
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
  const digits = String(message).replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660));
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

export async function parseBankMessage(message, today = localDate()) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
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
