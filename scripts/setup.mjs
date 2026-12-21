// First-time setup: checks Node, then creates apps/api/.env from the example with a random
// JWT_SECRET. Safe to run again: an existing .env is left alone.
//   npm run setup
import { randomBytes } from 'node:crypto';
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  console.error(`Node.js ${process.versions.node} is too old. Install Node.js 22.13 or newer from https://nodejs.org`);
  process.exit(1);
}

const env = new URL('../apps/api/.env', import.meta.url);
const example = new URL('../apps/api/.env.example', import.meta.url);

if (existsSync(env)) {
  console.log('apps/api/.env already exists, left as it is.');
} else {
  copyFileSync(example, env);
  const text = readFileSync(env, 'utf8').replace(/^JWT_SECRET=.*$/m, `JWT_SECRET=${randomBytes(32).toString('hex')}`);
  writeFileSync(env, text);
  console.log('Created apps/api/.env with a random JWT_SECRET.');
}
console.log('Next: npm run dev, then open http://localhost:5175');
