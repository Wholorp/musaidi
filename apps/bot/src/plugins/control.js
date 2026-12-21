// Change or remove tasks and money items on the site by description, through /api/control/webhook.
import { actor, money, today } from './shared.js';

const STATUS = { completed: 'خلصت', in_progress: 'قيد التنفيذ', pending: 'بانتظار' };

export function controlTools({ control, config, ...ctx }) {
  const { act: run } = actor(ctx, 'control', 'تعذر الوصول لموقع المهام.');
  const act = (action, body, done) => run(() => control(action, body), done);
  return {
    task_update: (input) =>
      act('task_update', input, (r) => (input.changes?.status ? `${r.title}: ${STATUS[input.changes.status]}` : `عدلت مهمة ${r.title}`)),
    task_remove: ({ mode, ...ref }) =>
      act(mode === 'delete' ? 'task_delete' : 'task_archive', ref, (r) => `${mode === 'delete' ? 'حذفت' : 'أرشفت'} مهمة ${r.title}`),
    transaction_fix: (input) => act('transaction_update', input, (r) => `صححت ${r.title} إلى ${money(r.amount)}`),
    transaction_delete: (input) => act('transaction_delete', input, (r) => `حذفت العملية ${r.title}`),
    plan_add: (input) => act('plan_add', input, (r) => `أضفت للخطة ${r.title} ${money(r.amount)}`),
    plan_stop: (input) => act('plan_stop', input, (r) => `أوقفت بند ${r.title} من هذا الشهر`),
    plan_update: (input) => act('plan_update', input, (r) => `عدلت بند ${r.title}: ${money(r.amount)}`),
    plan_delete: (input) => act('plan_delete', input, (r) => `حذفت بند ${r.title} من الخطة`),
    budget_set: (input) => act('budget_set', input, (r) => (r.amount ? `ميزانية ${r.category}: ${money(r.amount)} بالشهر` : `ألغيت ميزانية ${r.category}`)),
    goal_add: (input) => act('goal_add', input, (r) => `أضفت هدف ادخار ${r.title}`),
    goal_move: ({ title, amount, date }) =>
      act('goal_move', { title, amount, date: date || today(config) }, (r) => `${amount > 0 ? 'أضفت' : 'سحبت'} ${money(Math.abs(amount))} ${amount > 0 ? 'لـ' : 'من '}${r.title}، الرصيد ${money(r.saved)}`),
  };
}
