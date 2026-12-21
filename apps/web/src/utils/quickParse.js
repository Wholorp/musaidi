// يفهم سطراً سريعاً مثل "كويز محاسبة الأحد 10ص !عاجل #جامعة" بدون انتظار Claude:
// الموعد والوقت والأولوية والنوع، والباقي هو العنوان.
const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAYS = { 'الاحد': 0, 'الأحد': 0, 'الاثنين': 1, 'الإثنين': 1, 'الثلاثاء': 2, 'الاربعاء': 3, 'الأربعاء': 3, 'الخميس': 4, 'الجمعة': 5, 'الجمعه': 5, 'السبت': 6 };
const TYPE_TAGS = { 'جامعة': 'academic', 'جامعه': 'academic', 'دراسة': 'academic', 'عمل': 'project', 'شغل': 'project', 'مشروع': 'project', 'تطوير': 'personal_dev', 'ذاتي': 'personal_dev' };
const ACADEMIC_WORDS = /(واجب|كويز|اختبار|امتحان|محاضر[ةه]|مذاكر[ةه]|ميد|فاينل|بحث|تقرير مادة)/;
const WORK_WORDS = /(اجتماع|عميل|عرض سعر|فاتور[ةه]|تسليم مشروع)/;
const PRIORITIES = { 'عاجل': 'urgent', 'مهم': 'high', 'عادي': 'medium', 'خفيف': 'low' };

const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const toLatin = (s) => s.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0));
const atMidnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

export function quickParse(input, now = new Date()) {
  let text = ` ${toLatin(String(input || '')).replace(/\s+/g, ' ')} `;
  const take = (re) => {
    const m = text.match(re);
    if (m) text = text.replace(m[0], ' ');
    return m;
  };
  const today = atMidnight(now);
  let day = null;
  let time = null;
  let priority = null;
  let type = null;

  // الأولوية: !عاجل، !مهم، أو !! و !
  let m = take(/\s!(عاجل|مهم|عادي|خفيف)(?=\s)/);
  if (m) priority = PRIORITIES[m[1]];
  else if ((m = take(/\s(!{1,3})(?=\s)/))) priority = m[1].length > 1 ? 'urgent' : 'high';

  // النوع: #جامعة #عمل #تطوير
  m = take(/\s#(\S+)(?=\s)/);
  if (m && TYPE_TAGS[m[1]]) type = TYPE_TAGS[m[1]];

  // الوقت: 10ص، 7:30م، 19:00، الساعة 9
  if ((m = take(/\s(?:الساع[ةه]\s*)?(\d{1,2})(?::(\d{2}))?\s*(ص|م|صباحا|صباحاً|مساء|مساءً|الصبح|بالليل)(?=\s)/))) {
    let h = Number(m[1]) % 12;
    if (/^(م|مساء|مساءً|بالليل)$/.test(m[3])) h += 12;
    time = `${pad(h)}:${m[2] || '00'}`;
  } else if ((m = take(/\s([01]?\d|2[0-3]):([0-5]\d)(?=\s)/))) {
    time = `${pad(m[1])}:${m[2]}`;
  } else if ((m = take(/\sالساع[ةه]\s*(\d{1,2})(?=\s)/))) {
    const h = Number(m[1]);
    time = `${pad(h >= 1 && h <= 7 ? h + 12 : h)}:00`; // "الساعة 3" تعني العصر غالباً
  }

  // اليوم
  if (take(/\sبعد\s+(بكر[ةه]|بكرا)(?=\s)/)) day = new Date(today.getTime() + 2 * DAY_MS);
  else if (take(/\s(بكر[ةه]|بكرا|غدا|غداً|باكر)(?=\s)/)) day = new Date(today.getTime() + DAY_MS);
  else if (take(/\s(اليوم|الليل[ةه])(?=\s)/)) day = today;
  else if ((m = take(/\sبعد\s+(\d{1,2})\s*(يوم|ايام|أيام)(?=\s)/))) day = new Date(today.getTime() + Number(m[1]) * DAY_MS);
  else if ((m = take(/\s(?:الأسبوع|الاسبوع)\s+(?:الجاي|القادم)(?=\s)/))) day = new Date(today.getTime() + 7 * DAY_MS);
  else if ((m = take(/\s(?:يوم\s+)?(الأحد|الاحد|الإثنين|الاثنين|الثلاثاء|الأربعاء|الاربعاء|الخميس|الجمع[ةه]|السبت)(?:\s+(?:الجاي|القادم))?(?=\s)/))) {
    const target = WEEKDAYS[m[1]];
    // اسم اليوم يعني القادم منه، واليوم نفسه يعني الأسبوع الجاي.
    const diff = (target - today.getDay() + 7) % 7 || 7;
    day = new Date(today.getTime() + diff * DAY_MS);
  } else if ((m = take(/\s(\d{4})-(\d{1,2})-(\d{1,2})(?=\s)/))) {
    day = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  } else if ((m = take(/\s(\d{1,2})[/\-](\d{1,2})(?=\s)/))) {
    // يوم/شهر، والتاريخ الماضي يعني السنة الجاية
    day = new Date(today.getFullYear(), Number(m[2]) - 1, Number(m[1]));
    if (day < today) day = new Date(today.getFullYear() + 1, Number(m[2]) - 1, Number(m[1]));
  }
  if (time && !day) day = today;

  const title = text.replace(/\s+/g, ' ').trim();
  if (!type) type = ACADEMIC_WORDS.test(title) ? 'academic' : WORK_WORDS.test(title) ? 'project' : null;
  const due_date = day ? (time ? `${dayKey(day)}T${time}` : dayKey(day)) : null;
  return { title, due_date, priority, type };
}
