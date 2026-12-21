// أنواع المهام وترتيبها، مشتركة بين الرئيسية ولوحة المهام
export const TASK_TYPES = {
  academic: 'دراسة',
  project: 'عمل',
  personal_dev: 'شخصي'
};

// الأقرب موعداً أولاً، وبدون موعد في الآخر
export function byDue(a, b) {
  if (!a.due_date) return b.due_date ? 1 : 0;
  if (!b.due_date) return -1;
  return a.due_date.localeCompare(b.due_date);
}

export const byLatestDone = (a, b) => (b.completed_at || '').localeCompare(a.completed_at || '');
