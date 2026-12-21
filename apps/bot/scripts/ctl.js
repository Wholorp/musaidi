import net from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const socketPath = join(dirname(fileURLToPath(import.meta.url)), '..', 'data', 'bot.sock');
const text = process.argv.slice(2).join(' ').trim();

if (!text) {
  console.error('الاستخدام: npm run ctl -- حالة');
  process.exit(1);
}

const socket = net.createConnection(socketPath, () => socket.write(text));
socket.setEncoding('utf8');
socket.on('data', (reply) => process.stdout.write(`${reply}\n`));
socket.on('error', () => {
  console.error('البوت غير مشغّل');
  process.exit(1);
});
