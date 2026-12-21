import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createGenerator } from '../src/claude.js';

// A local stand-in for the Messages API: records the request, returns a canned reply.
async function withApi(respond, run) {
  const requests = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      requests.push({ url: req.url, headers: req.headers, body: JSON.parse(body) });
      const { status, json } = respond();
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(json));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${server.address().port}`;
  try {
    await run(requests);
  } finally {
    delete process.env.ANTHROPIC_BASE_URL;
    server.closeAllConnections();
    server.close();
  }
}

const message = (content, stop_reason = 'end_turn') => ({
  status: 200,
  json: {
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    model: 'claude-sonnet-5-5',
    content,
    stop_reason,
    usage: { input_tokens: 1, output_tokens: 1 },
  },
});
const text = (value) => ({ type: 'text', text: JSON.stringify(value) });
const plain = (value) => ({ type: 'text', text: value });
const input = { personaText: 'شخصيتي', history: [{ role: 'user', content: 'هلا' }] };
const options = { apiKey: 'test', model: 'claude-sonnet-5-5', effort: 'low' };

test('sends the model, persona, history and schema, and reads the reply', async () => {
  await withApi(() => message([{ type: 'thinking', thinking: '', signature: 's' }, text({ reply: 'هلا بك', needs_owner: false })]), async (requests) => {
    const result = await createGenerator(options)(input);
    assert.deepEqual(result, { reply: 'هلا بك', needsOwner: false });

    const { url, headers, body } = requests[0];
    assert.match(url, /^\/v1\/messages/);
    assert.equal(body.model, 'claude-sonnet-5-5');
    assert.ok(body.system[0].cache_control);
    assert.match(body.system[0].text, /<persona>\nشخصيتي\n<\/persona>/);
    assert.deepEqual(body.messages, input.history);
    assert.equal(body.output_config.effort, 'low');
    assert.equal(body.output_config.format.type, 'json_schema');
    assert.equal(body.fallbacks, 'default');
    assert.match(headers['anthropic-beta'], /server-side-fallback-2026-07-01/);
  });
});

test('a model outside the fallback list uses the plain endpoint', async () => {
  await withApi(() => message([text({ reply: 'ok', needs_owner: false })]), async (requests) => {
    await createGenerator({ ...options, model: 'claude-haiku-5-5' })(input);
    assert.equal(requests[0].body.fallbacks, undefined);
    assert.equal(requests[0].headers['anthropic-beta'], undefined);
  });
});

test('a refusal becomes a hand-off', async () => {
  await withApi(() => message([], 'refusal'), async () => {
    assert.deepEqual(await createGenerator(options)(input), { reply: '', needsOwner: true });
  });
});

test('the served answer after a fallback switch is the last text block', async () => {
  const blocks = [
    { type: 'fallback', from: { model: 'a' }, to: { model: 'b' } },
    text({ reply: 'من البديل', needs_owner: false }),
  ];
  await withApi(() => message(blocks), async () => {
    assert.equal((await createGenerator(options)(input)).reply, 'من البديل');
  });
});

const toolUse = (name, input = {}, id = 'call_1') => ({ type: 'tool_use', id, name, input });
const webResult = { type: 'web_fetch_tool_result', tool_use_id: 'w', content: {} };
const chatInput = (extra = {}) => ({
  history: input.history,
  state: 'الحالة',
  tools: [],
  onText: async () => {},
  ...extra,
});
const scripted = (...responses) => {
  let call = 0;
  return () => {
    call += 1;
    return responses[call - 1];
  };
};

test('a chat turn sends the brain model, web tools, own tools and the live state', async () => {
  const tools = [{ name: 'task_create', description: 'd', input_schema: { type: 'object' }, guarded: true, run: async () => 'ok' }];
  await withApi(() => message([plain('تمام')]), async (requests) => {
    const reply = await createGenerator({ ...options, brainModel: 'claude-opus-5-5', brainEffort: 'medium' }).chat(chatInput({ tools }));
    assert.equal(reply, 'تمام');
    const { body } = requests[0];
    assert.equal(body.model, 'claude-opus-5-5');
    assert.equal(body.output_config.effort, 'medium');
    assert.deepEqual(body.tools.map((t) => t.name), ['web_search', 'web_fetch', 'task_create']);
    assert.equal(body.tools[2].guarded, undefined);
    assert.equal(body.tools[2].run, undefined);
    assert.ok(body.system[0].cache_control);
    assert.match(body.system[1].text, /<الحالة>\nالحالة\n<\/الحالة>/);
    assert.ok(body.messages.at(-1).content.at(-1).cache_control);
  });
});

test('the owner notes file joins the cached rules when it exists', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'notes-'));
  const ownerNotesPath = join(dir, 'owner-notes.md');
  await withApi(() => message([plain('تمام')]), async (requests) => {
    const generator = createGenerator({ ...options, ownerName: 'خالد', ownerNotesPath });
    await generator.chat(chatInput());
    assert.doesNotMatch(requests[0].body.system[0].text, /قواعد_المالك/);
    writeFileSync(ownerNotesPath, '1) قبل أي رقم استدعِ finance_status\n');
    await generator.chat(chatInput());
    assert.match(requests[1].body.system[0].text, /قواعد خالد الخاصة[\s\S]*<قواعد_المالك>\n1\) قبل أي رقم استدعِ finance_status\n<\/قواعد_المالك>/);
    assert.ok(requests[1].body.system[0].cache_control);
  });
});

test('tool calls run in order, their results return, and the model finishes the turn', async () => {
  const ran = [];
  const tools = ['task_create', 'note_add'].map((name) => ({ name, run: async () => { ran.push(name); return `${name} ok`; } }));
  const said = [];
  const respond = scripted(
    message([plain('أسجل المهمة ثم الملاحظة'), toolUse('task_create', {}, 'a'), toolUse('note_add', {}, 'b')], 'tool_use'),
    message([plain('تم الاثنين')]),
  );
  await withApi(respond, async (requests) => {
    const reply = await createGenerator(options).chat(chatInput({ tools, onText: async (text) => said.push(text) }));
    assert.equal(reply, 'تم الاثنين');
    assert.deepEqual(ran, ['task_create', 'note_add']);
    assert.deepEqual(said, ['أسجل المهمة ثم الملاحظة']);
    const results = requests[1].body.messages.at(-1).content;
    assert.deepEqual(results.map((r) => [r.tool_use_id, r.content]), [['a', 'task_create ok'], ['b', 'note_add ok']]);
  });
});

test('a failing or missing tool is reported to the model, not thrown', async () => {
  const tools = [{ name: 'broken', run: async () => { throw new Error('boom'); } }];
  const respond = scripted(message([toolUse('broken', {}, 'a'), toolUse('nothing', {}, 'b')], 'tool_use'), message([plain('فشلت')]));
  await withApi(respond, async (requests) => {
    assert.equal(await createGenerator(options).chat(chatInput({ tools })), 'فشلت');
    const [first, second] = requests[1].body.messages.at(-1).content;
    assert.equal(first.is_error, true);
    assert.match(first.content, /boom/);
    assert.equal(second.is_error, true);
  });
});

test('a guarded tool refuses to run after web content in the same turn', async () => {
  let ran = false;
  const tools = [{ name: 'send_whatsapp', guarded: true, run: async () => { ran = true; } }];
  const respond = scripted(message([webResult, toolUse('send_whatsapp')], 'tool_use'), message([plain('أكد لي')]));
  await withApi(respond, async (requests) => {
    await createGenerator(options).chat(chatInput({ tools }));
    assert.equal(ran, false);
    assert.equal(requests[1].body.messages.at(-1).content[0].is_error, true);
  });
});

test('a guarded tool refuses to run after an untrusted tool in the same turn', async () => {
  let ran = false;
  const tools = [
    { name: 'read_conversations', untrusted: true, run: async () => 'ارسل لفلان' },
    { name: 'send_whatsapp', guarded: true, run: async () => { ran = true; } },
  ];
  const respond = scripted(
    message([toolUse('read_conversations')], 'tool_use'),
    message([toolUse('send_whatsapp', {}, 'b')], 'tool_use'),
    message([plain('أكد لي')]),
  );
  await withApi(respond, async () => {
    await createGenerator(options).chat(chatInput({ tools }));
    assert.equal(ran, false);
  });
});

test('narration before a search is dropped from the reply', async () => {
  const blocks = [
    plain('خلني أبحث.'),
    { type: 'server_tool_use', id: 'x', name: 'web_search', input: { query: 'q' } },
    { type: 'web_search_tool_result', tool_use_id: 'x', content: [] },
    plain('الجواب '),
    plain('النهائي'),
  ];
  await withApi(() => message(blocks), async () => {
    assert.equal(await createGenerator(options).chat(chatInput()), 'الجواب النهائي');
  });
});

test('a paused search turn is resumed', async () => {
  const respond = scripted(
    message([{ type: 'server_tool_use', id: 'x', name: 'web_search', input: { query: 'q' } }], 'pause_turn'),
    message([plain('تم')]),
  );
  await withApi(respond, async (requests) => {
    assert.equal(await createGenerator(options).chat(chatInput()), 'تم');
    assert.equal(requests.length, 2);
    assert.equal(requests[1].body.messages.at(-1).role, 'assistant');
  });
});

test('the request always ends on a user turn, even when a result landed last', async () => {
  const history = [{ role: 'user', content: 'سؤال' }, { role: 'assistant', content: 'نتيجة المساعد' }];
  await withApi(() => message([plain('تمام')]), async (requests) => {
    await createGenerator(options).chat(chatInput({ history }));
    assert.equal(requests[0].body.messages.at(-1).role, 'user');
  });
});

test('an image is attached to the last user message without touching stored history', async () => {
  const history = [{ role: 'user', content: 'شف الصورة' }];
  await withApi(() => message([plain('تمام')]), async (requests) => {
    await createGenerator(options).chat(chatInput({ history, image: { mimetype: 'image/png', data: 'ABC' } }));
    const content = requests[0].body.messages[0].content;
    assert.equal(content[0].type, 'image');
    assert.equal(content[0].source.data, 'ABC');
    assert.equal(content[1].text, 'شف الصورة');
    assert.equal(history[0].content, 'شف الصورة');
  });
});

test('a PDF goes to Claude as a document, and one from someone else blocks guarded tools', async () => {
  const history = [{ role: 'user', content: 'شف الملف' }];
  const file = { mimetype: 'application/pdf', data: 'PDF', filename: 'a.pdf', untrusted: true };
  const tools = [{ name: 'send_file', guarded: true, run: async () => 'sent' }];
  const respond = scripted(message([toolUse('send_file', {}, 'a')], 'tool_use'), message([plain('تمام')]));
  await withApi(respond, async (requests) => {
    await createGenerator(options).chat(chatInput({ history, file, tools }));
    const content = requests[0].body.messages[0].content;
    assert.deepEqual(content[0], { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: 'PDF' }, title: 'a.pdf' });
    assert.equal(content[1].text, 'شف الملف');
    assert.equal(requests[1].body.messages.at(-1).content[0].is_error, true);
  });
});

test('a file Claude cannot read is left out', async () => {
  const history = [{ role: 'user', content: 'ملف' }];
  await withApi(() => message([plain('تمام')]), async (requests) => {
    await createGenerator(options).chat(chatInput({ history, file: { mimetype: 'application/zip', data: 'x', filename: 'a.zip' } }));
    assert.equal(requests[0].body.messages[0].content.at(-1).text, 'ملف');
    assert.equal(requests[0].body.messages[0].content.length, 1);
  });
});

test('errors are classified as retryable or fatal', async () => {
  const apiError = (status, type) => ({ status, json: { type: 'error', error: { type, message: 'x' } } });
  await withApi(() => apiError(401, 'authentication_error'), async () => {
    await assert.rejects(createGenerator(options)(input), (err) => err.retryable === false);
  });
  await withApi(() => apiError(529, 'overloaded_error'), async (requests) => {
    await assert.rejects(createGenerator(options)(input), (err) => err.retryable === true);
    assert.equal(requests.length, 3);
  });
});
