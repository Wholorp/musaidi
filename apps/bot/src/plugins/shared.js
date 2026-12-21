// Shared by the tool plugins: run a site call, record what was done in the chat's history,
// and turn failures into a short line for the owner instead of an exception.
import { dayKey } from '../policy.js';

export const money = (n) => `${Number(n).toLocaleString('en-US')} ريال`;
export const today = (config) => dayKey(config.timeZone);

// ctx: { store, log, historyKey, actor }. name labels the log lines (finance → finance_saved / finance_error).
export function actor(ctx, name, unreachable) {
  const act = async (call, done) => {
    try {
      const summary = done(await call());
      ctx.store.recordAction(ctx.historyKey, summary);
      ctx.log.message({ number: ctx.actor, incoming: summary, reason: `${name}_saved` });
      return `${summary}.`;
    } catch (err) {
      ctx.log.system(`${name}_error`, err.message);
      return err.userMessage ? `رفض الموقع: ${err.userMessage}` : unreachable;
    }
  };
  // Read-only calls: the result goes back to Claude as JSON, and nothing is recorded.
  const read = async (call) => {
    try {
      return JSON.stringify(await call());
    } catch (err) {
      ctx.log.system(`${name}_error`, err.message);
      return unreachable;
    }
  };
  return { act, read };
}
