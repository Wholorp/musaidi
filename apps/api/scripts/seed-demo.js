// Demo account with made-up data, for screenshots and trying the app.
//   cd apps/api && node --env-file=.env scripts/seed-demo.js
// Removes the previous demo account first. Login: demo@example.com / demo-pass-123
import bcrypt from 'bcryptjs';
import db from '../src/models/db.js';
import * as fin from '../src/utils/finance.js';
import * as re from '../src/utils/realestate.js';

const EMAIL = 'demo@example.com';
const PASSWORD = 'demo-pass-123';

const pad = (n) => String(n).padStart(2, '0');
const now = new Date();
const day = (offset) => {
  const d = new Date(now);
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const month = (offset) => {
  const d = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
};
const must = (r, what) => {
  if (r?.error) throw new Error(`${what}: ${r.error}`);
  return r;
};

const old = db.prepare('SELECT id FROM users WHERE email = ?').get(EMAIL);
if (old) {
  db.pragma('foreign_keys = ON');
  for (const t of ['re_payments', 're_units', 're_properties', 'fin_budgets', 'fin_transactions', 'fin_recurring', 'fin_debts', 'fin_goals', 'notes', 'tasks']) {
    db.prepare(`DELETE FROM ${t} WHERE user_id = ?`).run(old.id);
  }
  db.prepare('DELETE FROM users WHERE id = ?').run(old.id);
}

const userId = Number(db.prepare(`
  INSERT INTO users (username, email, password_hash, full_name, city, occupation, points, onboarded_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
`).run('sara', EMAIL, bcrypt.hashSync(PASSWORD, 10), 'سارة', 'جدة', 'مهندسة برمجيات', 340).lastInsertRowid);

/* Tasks */
const task = db.prepare(`
  INSERT INTO tasks (user_id, title, description, type, due_date, priority, status, checklist, labels, completed_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`);
const tasks = [
  ['مراجعة عرض العميل', 'قبل الاجتماع الساعة 4', 'project', day(0), 'high', 'pending', null, [{ name: 'عمل', color: 'sky' }]],
  ['تسليم تقرير المشروع', 'النسخة النهائية مع الملاحق', 'project', day(1), 'urgent', 'in_progress', [{ text: 'المقدمة', done: true }, { text: 'النتائج', done: true }, { text: 'المراجعة', done: false }], [{ name: 'عمل', color: 'sky' }]],
  ['اجتماع الفريق الأسبوعي', null, 'project', day(2), 'medium', 'pending', null, [{ name: 'عمل', color: 'sky' }]],
  ['تجديد استمارة السيارة', 'قبل نهاية الشهر', 'personal_dev', day(5), 'high', 'pending', null, [{ name: 'شخصي', color: 'teal' }]],
  ['مذاكرة الفصل الرابع', 'الإحصاء: الانحدار الخطي', 'academic', day(3), 'medium', 'pending', [{ text: 'قراءة الفصل', done: false }, { text: 'حل التمارين', done: false }], [{ name: 'دراسة', color: 'amber' }]],
  ['حجز موعد الأسنان', null, 'personal_dev', day(7), 'low', 'pending', null, [{ name: 'صحة', color: 'green' }]],
  ['تحديث السيرة الذاتية', null, 'personal_dev', day(10), 'medium', 'in_progress', null, null],
  ['دفع فاتورة الإنترنت', null, 'personal_dev', day(-1), 'high', 'completed', null, [{ name: 'فواتير', color: 'rose' }]],
  ['قراءة 30 صفحة', null, 'personal_dev', day(-2), 'low', 'completed', null, [{ name: 'قراءة', color: 'slate' }]],
];
for (const [title, desc, type, due, priority, status, checklist, labels] of tasks) {
  task.run(userId, title, desc, type, due, priority, status,
    checklist ? JSON.stringify(checklist.map((item, i) => ({ id: i + 1, ...item }))) : null, labels ? JSON.stringify(labels) : null,
    status === 'completed' ? `${due} 18:00:00` : null);
}

/* Notes */
const note = db.prepare('INSERT INTO notes (user_id, content, pinned) VALUES (?, ?, ?)');
note.run(userId, 'أفكار للإجازة: العلا في فبراير، أو أبها لو الجو حلو', 1);
note.run(userId, 'رقم فني المكيف: يتواصل بعد العصر', 0);
note.run(userId, 'كتب أبغى أقرأها: العادات الذرية، فن اللامبالاة', 0);

/* Money */
const start = month(-2);
must(fin.addPlanItem(userId, { kind: 'income', title: 'الراتب', amount: 14000, day: 27, start_month: start, next_month: true }), 'salary');
must(fin.addPlanItem(userId, { kind: 'expense', title: 'إيجار الشقة', amount: 3000, day: 1, category: 'سكن', start_month: start }), 'rent');
must(fin.addPlanItem(userId, { kind: 'expense', title: 'فاتورة الإنترنت', amount: 299, day: 20, category: 'فواتير', start_month: start }), 'internet');
must(fin.addPlanItem(userId, { kind: 'expense', title: 'الكهرباء', amount: 350, day: 15, category: 'فواتير', start_month: start }), 'power');
must(fin.addPlanItem(userId, { kind: 'expense', title: 'اشتراك النادي', amount: 250, day: 5, category: 'صحة', start_month: start }), 'gym');
const goal = must(fin.addGoal(userId, { title: 'سيارة جديدة', target: 40000, target_date: `${now.getFullYear() + 1}-09-01` }), 'goal');
must(fin.addPlanItem(userId, { kind: 'saving', title: 'ادخار السيارة', amount: 2000, day: 28, goal_id: goal.id, start_month: start }), 'saving');
const goalRow = fin.goalsFor(userId).find((g) => g.id === goal.id);
must(fin.moveGoal(goalRow, 12500, day(-40)), 'goal move');

for (const [category, amount] of [['مطاعم', 1200], ['بقالة', 1800], ['مواصلات', 700]]) fin.setBudget(userId, category, amount);

const tx = (kind, title, amount, category, date) => must(fin.addTransaction(userId, { kind, title, amount, category, date }), title);
tx('expense', 'بنزين', 120, 'مواصلات', day(-1));
tx('expense', 'بقالة الأسبوع', 640, 'بقالة', day(-2));
tx('expense', 'عشاء مع الأهل', 285, 'مطاعم', day(-3));
tx('expense', 'قهوة', 24, 'مطاعم', day(-3));
tx('expense', 'أوبر', 46, 'مواصلات', day(-5));
tx('expense', 'صيدلية', 89, 'صحة', day(-6));
tx('income', 'مشروع تصميم جانبي', 1500, 'دخل إضافي', day(-8));
tx('expense', 'ملابس', 420, 'تسوق', day(-9));

must(fin.addDebt(userId, { person: 'خالد', direction: 'lent', amount: 2000, date: day(-20), due_date: day(10) }), 'debt lent');
must(fin.addDebt(userId, { person: 'البنك', direction: 'borrowed', amount: 18000, date: day(-120), installment_amount: 1500, installment_day: 25, installment_start: month(-3) }), 'debt borrowed');

// last month's salary arrived, and the loan installments so far are paid
for (const m of [month(-3), month(-2), month(-1)]) {
  for (const item of fin.planFor(userId, m)) {
    if ((item.title === 'الراتب' && m === month(-1)) || item.debt_id) {
      fin.completePlanItem(userId, item.id, { month: m, date: item.due || `${m}-25` });
    }
  }
}

const plan = fin.planFor(userId, month(0));
for (const item of plan) {
  if (['إيجار الشقة', 'اشتراك النادي', 'الكهرباء'].includes(item.title) && item.due && item.due <= day(0)) {
    fin.completePlanItem(userId, item.id, { month: month(0), date: item.due });
  }
}


/* Rent */
const tower = must(re.saveProperty(userId, { name: 'عمارة النخيل', city: 'جدة' }), 'property').id;
const villa = must(re.saveProperty(userId, { name: 'فيلا الشاطئ', city: 'جدة' }), 'property').id;
const unit = (property, body) => must(re.saveUnit(userId, { property_id: property, ...body }), body.label).id;
unit(tower, { label: 'شقة 1', tenant_name: 'أبو فهد', rent: 24000, period_months: 6, contract_start: `${now.getFullYear() - 1}-07-01` });
const late = unit(tower, { label: 'شقة 2', tenant_name: 'محمد', rent: 2000, period_months: 1, contract_start: day(-75), past_paid: false });
unit(tower, { label: 'شقة 3', tenant_name: 'عبدالله', rent: 18000, period_months: 4, contract_start: day(-110), contract_end: day(40) });
unit(villa, { label: 'الفيلا', tenant_name: 'أم سلطان', rent: 60000, period_months: 12, contract_start: day(-200) });
const firstDue = re.rentDues(userId).find((d) => d.unit_id === late && !d.payment);
if (firstDue) re.payRent(userId, late, { due_date: firstDue.due_date, date: firstDue.due_date });

console.log(`Demo account ready: ${EMAIL} / ${PASSWORD} (user ${userId})`);
