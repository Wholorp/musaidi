import { existsSync, readFileSync } from 'node:fs';
import { normalizeText } from './policy.js';

const NEUTRAL_PREFIX = 'الرد المحايد:';
const HANDOFF_HEADING = normalizeText('متى أحوّل للمالك');

// Parsed on every use so edits to persona.md apply without a restart. A missing file reads as
// empty, which keeps the secretary silent until the owner writes one (see persona.example.md).
export function readPersona(path) {
  const text = existsSync(path) ? readFileSync(path, 'utf8').trim() : '';
  const sections = new Map();
  let current = null;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    const heading = line.match(/^#+\s*(.+)$/);
    if (heading) {
      current = normalizeText(heading[1]);
      sections.set(current, []);
    } else if (line && current) {
      sections.get(current).push(line);
    }
  }

  const neutralReplies = (sections.get(HANDOFF_HEADING) ?? [])
    .filter((line) => line.startsWith(NEUTRAL_PREFIX))
    .map((line) => line.slice(NEUTRAL_PREFIX.length).trim())
    .filter(Boolean);

  return { text, isEmpty: [...sections.values()].every((lines) => lines.length === 0), neutralReplies };
}
