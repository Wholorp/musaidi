// نصوص تتغير على حسب المستخدم، بدل أمثلة مكتوبة لطالب جامعة
export const firstName = (user) => (user?.fullName || '').trim().split(/\s+/)[0] || user?.username || '';

export function greeting(date = new Date()) {
  const h = date.getHours();
  if (h < 5) return 'مساء الخير';
  if (h < 12) return 'صباح الخير';
  return 'مساء الخير';
}

const EXAMPLES = {
  student: { quick: 'مثال: كويز محاسبة الأحد 10ص !عاجل', message: 'الصق رسالة الدكتور أو إعلان الكويز، ونرتبها لك مهمة بموعدها.' },
  employee: { quick: 'مثال: اجتماع الفريق الأحد 9ص', message: 'الصق إيميل أو رسالة من الشغل، ونطلع منها المهام والمواعيد.' },
  business: { quick: 'مثال: توصيل طلب أم خالد بكرة 4م !عاجل', message: 'الصق رسالة عميل أو مورد، ونطلع منها المطلوب وموعده.' },
  freelancer: { quick: 'مثال: تسليم تصميم الشعار الخميس', message: 'الصق رسالة العميل، ونطلع منها المطلوب وموعد التسليم.' },
  other: { quick: 'مثال: موعد المستشفى الأحد 10ص', message: 'الصق أي رسالة فيها موعد أو طلب، ونرتبها لك مهمة.' }
};

export const examplesFor = (user) => EXAMPLES[user?.occupation] || EXAMPLES.other;

// الطالب مهامه الافتراضية جامعية، والباقي شخصية
export const defaultTaskType = (user) => (user?.occupation === 'student' ? 'academic' : 'project');

// يعرض الرقم السعودي بالصيغة اللي يعرفها الناس (05…)، والدولي مثل ما هو
export const localPhone = (n) => (/^9665\d{8}$/.test(n || '') ? `0${n.slice(3)}` : n || '');
