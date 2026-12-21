// Turns one WhatsApp voice note (Ogg Opus on stdin) into Arabic text on stdout, then exits.
import { env, pipeline } from '@huggingface/transformers';
import { OggOpusDecoder } from 'ogg-opus-decoder';

const WHISPER_RATE = 16000;

async function readInput() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return new Uint8Array(Buffer.concat(chunks));
}

// Averaging each window, rather than picking one sample, keeps high tones from folding into speech.
function toWhisperRate(samples, rate) {
  const step = rate / WHISPER_RATE;
  const out = new Float32Array(Math.floor(samples.length / step));
  for (let i = 0; i < out.length; i++) {
    const start = Math.floor(i * step);
    const end = Math.max(start + 1, Math.floor((i + 1) * step));
    let sum = 0;
    for (let j = start; j < end; j++) sum += samples[j];
    out[i] = sum / (end - start);
  }
  return out;
}

env.cacheDir = process.env.VOICE_CACHE;

const decoder = new OggOpusDecoder();
await decoder.ready;
const { channelData, sampleRate } = await decoder.decodeFile(await readInput());
decoder.free();
if (!channelData?.[0]?.length) throw new Error('no audio in the note');

const recognize = await pipeline('automatic-speech-recognition', process.env.VOICE_MODEL, { dtype: 'q8' });
const { text } = await recognize(toWhisperRate(channelData[0], sampleRate), { language: 'arabic', task: 'transcribe', chunk_length_s: 30 });
process.stdout.write(text.trim());
