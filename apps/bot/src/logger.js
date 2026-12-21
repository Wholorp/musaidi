import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { dayKey } from './policy.js';

const oneLine = (value) => String(value ?? '-').replace(/\s*\n\s*/g, ' / ').replace(/\t/g, ' ');

export function createLogger(dir, timeZone) {
  mkdirSync(dir, { recursive: true });
  const timeFormat = new Intl.DateTimeFormat('sv-SE', { timeZone, dateStyle: 'short', timeStyle: 'medium' });

  function write(fields) {
    const line = [timeFormat.format(new Date()), ...fields.map(oneLine)].join('\t');
    console.log(line);
    appendFileSync(join(dir, `${dayKey(timeZone)}.log`), `${line}\n`);
  }

  return {
    // One line per decision: number, incoming text, sent reply, or why nothing was sent.
    message: ({ number, incoming, reply, reason }) => write([number, incoming, reply, reason]),
    system: (event, detail) => write(['system', event, detail]),
  };
}
