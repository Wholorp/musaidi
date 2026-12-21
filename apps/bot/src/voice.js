import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, statSync } from 'node:fs';
import { setPriority, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const WORKER = fileURLToPath(new URL('./voice-worker.js', import.meta.url));
const LOW_PRIORITY = 10;
// More than one bot can run on the server; this lock lets only one Whisper run at a time across all of them.
const LOCK = join(tmpdir(), 'whatsapp-voice.lock');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function acquire(timeoutMs, lock = LOCK) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      mkdirSync(lock);
      return () => rmSync(lock, { recursive: true, force: true });
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      // A bot that died mid-note leaves its lock; one older than the timeout is abandoned.
      try {
        if (Date.now() - statSync(lock).mtimeMs > timeoutMs) rmSync(lock, { recursive: true, force: true });
      } catch {
        // It was released between the two checks.
      }
      if (Date.now() > deadline) throw new Error('voice worker failed: another bot is still transcribing');
      await sleep(1000);
    }
  }
}

// Whisper needs over a gigabyte while it runs, so each note gets its own process that gives the
// memory back on exit, and notes wait in line so two never compete for this small server.
export function createTranscriber({ model, cacheDir, timeoutMs, lockPath = LOCK }) {
  let line = Promise.resolve();

  function run(audio) {
    return new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [WORKER], {
        // The worker needs no secrets, so it does not inherit the bot's environment.
        env: { PATH: process.env.PATH, HOME: process.env.HOME, VOICE_MODEL: model, VOICE_CACHE: cacheDir },
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      try {
        setPriority(child.pid, LOW_PRIORITY);
      } catch {
        // WhatsApp stays responsive either way, only a little slower.
      }
      let out = '';
      let err = '';
      const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
      child.stdout.on('data', (chunk) => { out += chunk; });
      child.stderr.on('data', (chunk) => { err += chunk; });
      child.on('error', reject);
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code === 0) return resolve(out.trim());
        // Node ends a crash with its version line, so the error line is the useful one.
        const lines = err.trim().split('\n');
        const reason = code === null ? 'timed out' : (lines.find((l) => /^\w*Error:/.test(l)) ?? lines.at(-1))?.slice(0, 200);
        reject(new Error(`voice worker failed: ${reason}`));
      });
      child.stdin.end(Buffer.from(audio, 'base64'));
    });
  }

  async function runLocked(audio) {
    const release = await acquire(timeoutMs, lockPath);
    try {
      return await run(audio);
    } finally {
      release();
    }
  }

  return function transcribe(audio) {
    const job = line.then(() => runLocked(audio));
    line = job.catch(() => {});
    return job;
  };
}
