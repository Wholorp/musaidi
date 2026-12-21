// node:sqlite loads only when a database reader is used, so the bot still starts on a Node
// without it as long as TASKS_DB_PATH is unset.
let sqlite = null;
async function openReadOnly(path) {
  sqlite ??= await import('node:sqlite');
  return new sqlite.DatabaseSync(path, { readOnly: true });
}

// Creates tasks on the tasks site through its existing token webhook.
export function createTaskClient({ url, token }) {
  return async function createTask(task, requester) {
    // الموقع يستقبل المهمة جاهزة. لو ما فيه webhook المهام، نجرب الطريق القديم عبر الإيميل.
    const direct = await fetch(`${url}/api/tasks/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token,
        title: task.title,
        description: [task.description, `الطلب من: ${requester}`].filter(Boolean).join('\n'),
        due_date: task.dueDate || null,
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (direct.status !== 404) {
      const result = await direct.json().catch(() => ({}));
      if (!direct.ok || !result.taskId) throw new Error(`tasks api ${direct.status}`);
      return result.taskId;
    }
    const body = [task.description, `الطلب من: ${requester}`, task.dueDate ? `الموعد: ${task.dueDate}` : null]
      .filter(Boolean).join('\n');
    const response = await fetch(`${url}/api/gmail/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token,
        subject: task.title,
        from: 'whatsapp-bot',
        body,
        messageId: `whatsapp-${Date.now()}`,
      }),
      signal: AbortSignal.timeout(90_000),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.taskId) throw new Error(`tasks api ${response.status} ${result.skipped ?? ''}`);
    return result.taskId;
  };
}

// The site's read API needs a browser login, so this reads its database directly, read-only.
export function createTaskReader({ path, userId }) {
  return async function listTasks() {
    const db = await openReadOnly(path);
    try {
      return db.prepare(
        `SELECT id, title, description, type, due_date, priority, status FROM tasks
         WHERE user_id = ? AND COALESCE(archived, 0) = 0 AND status != 'completed'
         ORDER BY due_date IS NULL, due_date ASC`,
      ).all(userId);
    } finally {
      db.close();
    }
  };
}

// Notes go through the site's notes webhook, with the same token as tasks.
export function createNoteClient({ url, token }) {
  async function post(body) {
    const response = await fetch(`${url}/api/notes/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, ...body }),
      signal: AbortSignal.timeout(30_000),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(`notes api ${response.status} ${result.error ?? ''}`);
    return result;
  }
  return {
    add: async (content) => (await post({ action: 'add', content })).noteId,
    remove: (id) => post({ action: 'delete', id }),
  };
}

// The site keeps all money logic; the bot only sends actions to its finance webhook.
export function createFinanceClient({ url, token }) {
  async function post(action, body = {}) {
    const response = await fetch(`${url}/api/finance/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, action, ...body }),
      signal: AbortSignal.timeout(30_000),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      const err = new Error(`finance api ${response.status} ${result.error ?? ''}`);
      err.userMessage = result.error;
      throw err;
    }
    return result;
  }
  return {
    status: (month) => post('status', { month }),
    due: (today) => post('due', { today }),
    record: (transaction) => post('transaction', transaction),
    addDebt: (debt) => post('debt', debt),
    payDebt: (payment) => post('debt_payment', payment),
    completePlan: (item) => post('plan_done', item),
    setBalance: (account, balance) => post('account_balance', { account, balance }),
    transfer: (transfer) => post('transfer', transfer),
    forecast: (months) => post('forecast', { months }),
    realEstate: () => post('realestate'),
    saveProperty: (property) => post('re_property', property),
    saveUnit: (unit) => post('re_unit', unit),
    payRent: (payment) => post('re_pay', payment),
    deleteRealEstate: (item) => post('re_delete', item),
  };
}

// Changes to existing tasks and money, through the site's control webhook. The site finds each item
// by id or by description, so the bot never needs hidden numbers.
export function createControlClient({ url, token }) {
  return async function control(action, body = {}) {
    const response = await fetch(`${url}/api/control/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, action, ...body }),
      signal: AbortSignal.timeout(30_000),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      const err = new Error(`control api ${response.status} ${result.error ?? ''}`);
      err.userMessage = result.error;
      throw err;
    }
    return result;
  };
}

// Empty until the site's backend creates the notes table.
export function createNoteReader({ path, userId }) {
  return async function listNotes() {
    const db = await openReadOnly(path);
    try {
      const exists = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'notes'").get();
      if (!exists) return [];
      return db.prepare(
        `SELECT id, content, pinned, created_at FROM notes WHERE user_id = ?
         ORDER BY pinned DESC, created_at DESC, id DESC LIMIT 100`,
      ).all(userId);
    } finally {
      db.close();
    }
  };
}

export function formatTaskProposal(id, task, requester) {
  const lines = [
    `مهمة مقترحة رقم ${id}`,
    `من: ${requester}`,
    task.title,
    task.description,
    task.dueDate ? `الموعد: ${task.dueDate}` : null,
  ];
  if (task.action) {
    const channel = task.action.kind === 'email' ? 'إيميل' : 'واتساب';
    lines.push('', `رسالة مقترحة عبر ${channel} إلى ${task.action.to || 'غير محدد'}:`, task.action.message);
  }
  lines.push('', `للتسجيل اكتب: سجل ${id}`);
  if (task.action?.kind === 'whatsapp') lines.push(`للإرسال اكتب: ارسل ${id}`);
  lines.push(`للإلغاء اكتب: الغي ${id}`);
  return lines.filter((line) => line !== null).join('\n');
}
