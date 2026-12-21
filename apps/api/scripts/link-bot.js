// يربط مستخدم ببوته بعد ما يمسح QR: يحفظ مسار منفذ البوت، ويطلع توكن تحطه في .env حق البوت
// الاستخدام: node scripts/link-bot.js user@example.com /path/to/bot/data/bot.sock
import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import db from '../src/models/db.js';

const [email, socket] = process.argv.slice(2);
if (!email || !socket) {
  console.error('الاستخدام: node scripts/link-bot.js <الإيميل> <مسار bot.sock>');
  process.exit(1);
}
const user = db.prepare('SELECT id, full_name, phone, webhook_token FROM users WHERE lower(email) = ?').get(email.toLowerCase());
if (!user) {
  console.error('ما فيه مستخدم بهالإيميل');
  process.exit(1);
}
const token = user.webhook_token || randomBytes(24).toString('hex');
db.prepare('UPDATE users SET bot_socket = ?, webhook_token = ? WHERE id = ?').run(socket, token, user.id);
console.log(`انربط ${user.full_name || email} (id ${user.id})`);
console.log('حط هذي في .env حق البوت:');
console.log(`TASKS_USER_ID=${user.id}`);
console.log(`TASKS_WEBHOOK_TOKEN=${token}`);
if (user.phone) console.log(`ADMIN_NUMBER=${user.phone}`);
