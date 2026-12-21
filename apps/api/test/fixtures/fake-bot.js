// Stands in for apps/bot in tests: answers the panel socket, never opens WhatsApp.
import net from 'node:net';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const home = process.env.BOT_HOME;
mkdirSync(join(home, 'data'), { recursive: true });
writeFileSync(join(home, 'env.json'), JSON.stringify({
  phone: process.env.PAIR_PHONE, owner: process.env.OWNER_NUMBER, admin: process.env.ADMIN_NUMBER,
  key: process.env.ANTHROPIC_API_KEY, token: process.env.TASKS_WEBHOOK_TOKEN, voice: process.env.VOICE_MODEL,
}));
const sock = join(home, 'data', 'bot.sock');
rmSync(sock, { force: true });
net.createServer((socket) => {
  socket.setEncoding('utf8');
  let buffer = '';
  socket.on('data', (chunk) => {
    buffer += chunk;
    if (!buffer.includes('\n')) return;
    const request = JSON.parse(buffer);
    const reply = request.op === 'pairing' ? { ok: true, connected: false, code: 'AB12CD34', at: '2026-12-21T10:00:00.000Z' } : { ok: true };
    socket.end(`${JSON.stringify(reply)}\n`);
  });
}).listen(sock);
process.on('SIGTERM', () => process.exit(0));
