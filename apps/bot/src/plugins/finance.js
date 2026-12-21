// Money: the month's status, recording income and expenses, accounts, plan items, debts and the forecast.
import { actor, money, today } from './shared.js';

export function financeTools({ finance, config, ...ctx }) {
  const { act, read } = actor(ctx, 'finance', 'تعذر الوصول لموقع المالية.');
  const day = () => today(config);
  return {
    finance_status: ({ month } = {}) => read(() => finance.status(month || day().slice(0, 7))),
    finance_record: ({ kind, amount, title = '', category = null, date, account }) =>
      act(
        () => finance.record({ kind, amount, title, category, date: date || day(), ...(account && { account }) }),
        (r) => `سجلت ${kind === 'income' ? 'دخل' : 'مصروف'} ${money(amount)}${title ? ` (${title})` : ''}${r?.account ? ` على ${r.account}` : ''}`,
      ),
    account_balance: ({ account, balance }) =>
      act(() => finance.setBalance(account, balance), (r) => `رصيد ${r.name} صار ${money(r.balance)}`),
    account_transfer: ({ from, to, amount, date }) =>
      act(() => finance.transfer({ from, to, amount, date: date || day() }), (r) => `حولت ${money(r.amount)} من ${r.from} إلى ${r.to}`),
    finance_forecast: ({ months } = {}) => read(() => finance.forecast(months || 6)),
    plan_done: ({ id, amount, month }) =>
      act(
        () => finance.completePlan({ id, amount, month: month || day().slice(0, 7), date: day() }),
        () => `سجلت بند الخطة رقم ${id} لشهر ${month || day().slice(0, 7)}`,
      ),
    debt_add: ({ person, direction, amount, dueDate, installmentAmount, installmentDay, note }) =>
      act(
        () => finance.addDebt({
          person, direction, amount, date: day(), due_date: dueDate || null, note,
          ...(installmentAmount && { installment_amount: installmentAmount, installment_day: installmentDay ?? null, installment_start: day().slice(0, 7) }),
        }),
        () => (direction === 'lent' ? `سجلت إن ${person} عليه لك ${money(amount)}` : `سجلت إن عليك لـ${person} ${money(amount)}`)
          + (installmentAmount ? `، بقسط ${money(installmentAmount)} شهرياً${installmentDay ? ` يوم ${installmentDay}` : ''}` : '')
          + (dueDate ? `، موعدها ${dueDate}` : ''),
      ),
    debt_payment: ({ id, amount }) =>
      act(
        () => finance.payDebt({ id, amount, date: day() }),
        (result) => `سجلت سداد السلفة رقم ${id}، والباقي ${money(result.remaining)}`,
      ),
  };
}
