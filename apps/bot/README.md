# WhatsApp secretary bot

> سكرتير واتساب يرد على الناس نيابة عنك، ومساعد شخصي بـ Claude في محادثتك الخاصة وفي القروبات.

A WhatsApp bot built on [whatsapp-web.js](https://github.com/pedroslopez/whatsapp-web.js) and Claude. It runs on your own number and does two jobs:

- **Secretary** – answers people who message you, in their own language and dialect, from a persona you write. Anything that needs your decision (prices, appointments, commitments) gets a fixed neutral reply and is handed off to you.
- **Assistant** – Claude with real tools, in a private chat with your second number (or your own "message yourself" chat) and in groups where you turn it on. It can search the web, read images and PDFs, quote old messages, send messages and files on your command, and – with the optional tasks site – manage tasks, notes, money and rents.

User-facing text (replies, commands, logs) is Arabic.

## ⚠️ Risk of a ban

This is unofficial automation of WhatsApp Web and is against WhatsApp's terms. Your number can be **banned temporarily or permanently** without notice. The delays and limits in the bot lower the risk; they do not remove it. Do not use a number you cannot afford to lose.

WhatsApp Web changes often and can break the library until it is updated (`npm update whatsapp-web.js`).

## Requirements

- Node.js 22.13 or newer (`node:sqlite` is only needed if you set `TASKS_DB_PATH`)
- A Claude API key from [console.anthropic.com](https://console.anthropic.com)
- A phone with WhatsApp on the number the bot will run on
- Roughly 1.5 GB of free RAM if you enable voice notes

## Setup

```bash
npm install
cp .env.example .env              # then fill in ANTHROPIC_API_KEY and OWNER_NUMBER
cp persona.example.md persona.md  # then rewrite it for yourself
cp owner-notes.example.md owner-notes.md   # optional
```

In this monorepo you can also run `npm install` once from the repository root.

### Linking the number

```bash
npm start
```

A QR code appears in the terminal. On the phone: WhatsApp › Linked devices › Link a device.

If you cannot scan a screen, set `PAIR_PHONE` to the number and start again: the bot logs an 8-character pairing code (also written to `data/pairing-code.txt`, refreshed every few minutes) that you enter under Linked devices › Link with phone number instead.

The session is saved in `.wwebjs_auth/`, so you only link once.

### Running with pm2

After linking, stop `npm start` with Ctrl+C, then:

```bash
npm install -g pm2
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup        # start again after a reboot
pm2 logs whatsapp-bot
```

If the session expires a new QR code (or pairing code) shows up in `pm2 logs`.

## Configuration

All settings live in `.env`; `.env.example` lists every one with a comment.

| Variable | Default | Meaning |
|---|---|---|
| `ANTHROPIC_API_KEY` | – | **Required.** Claude API key |
| `OWNER_NUMBER` | – | **Required.** Number the bot runs on, international format without `+` (`966500000000`) |
| `OWNER_NAME` | `صاحب الرقم` | How Claude names you |
| `OWNER_ABOUT` | – | One line about you for the assistant's prompt |
| `ADMIN_NUMBER` | – | Your second number that talks to the assistant, or `self` for your own chat. Empty turns the assistant off |
| `HANDOFF_TO` | – | `admin` sends hand-off notices to `ADMIN_NUMBER` instead of the bot's own chat |
| `WORK_GROUPS` | – | Comma-separated group ids whose members may propose tasks and get copy-ready text |
| `MODEL` / `EFFORT` | `claude-opus-5-5` / `low` | Secretary model and effort |
| `BRAIN_MODEL` / `BRAIN_EFFORT` | `claude-opus-5-5` / `medium` | Assistant model and effort |
| `TIMEZONE` | `Asia/Riyadh` | Time zone for quiet hours, dates and reminders |
| `QUIET_START_HOUR` / `QUIET_END_HOUR` | `0` / `8` | Quiet hours (0–23); equal values turn them off |
| `BATCH_WINDOW_SECONDS` | `60` | Wait for more messages before answering |
| `REPLY_MIN_SECONDS` / `REPLY_MAX_SECONDS` | `25` / `120` | Random extra delay before a reply |
| `REMINDER_HOUR` | `8` | Hour of the morning summary |
| `VOICE_MODEL` | `onnx-community/whisper-small` | Local Whisper model for voice notes, or `off` |
| `TASKS_API_URL` | `http://127.0.0.1:5055` | Tasks site API |
| `TASKS_WEBHOOK_TOKEN` | – | Webhook token from the tasks site; enables its tools |
| `TASKS_SITE` | on | `off` hides the tasks site tools even with a token |
| `REAL_ESTATE` | off | `on` adds the real-estate tools |
| `TASKS_DB_PATH` / `TASKS_USER_ID` | – | Optional read-only access to the site's SQLite file |
| `PAIR_PHONE` | – | Link with a pairing code instead of a QR |
| `CHROME_PATH` | – | Chrome/Chromium to use instead of Puppeteer's |

### persona.md

The secretary answers only from this file, and **stays silent while it is missing or empty**. It is re-read on every reply, so edits apply at once. Sections (Arabic headings, as in `persona.example.md`):

- **من أنا** – who you are and what people should know.
- **كيف أرد** – tone and style.
- **ما لا أرد عليه** – topics to stay silent on.
- **متى أحوّل للمالك** – when to hand off, plus at least one neutral reply in exactly this form:

```text
الرد المحايد: نص الرد هنا
```

Several lines are allowed; one is picked at random and sent as is, without Claude. Without one, the person gets nothing and only you are notified.

### owner-notes.md

Optional standing rules for the assistant (for example "always call finance_status before quoting a balance"). They are added to its prompt on every turn; a missing file is simply skipped. See `owner-notes.example.md`.

## Commands

Send these in your own "message yourself" chat, type them in the `npm start` terminal, or use `npm run ctl -- <command>` while the bot runs under pm2:

| Command | Effect |
|---|---|
| `ايقاف` | Pause everything and cancel waiting replies |
| `تشغيل` | Resume |
| `حالة` | Today's numbers |
| `تجاهل <number>` | Never answer this number, in private or in groups |
| `تابع <number>` / `ألغي متابعة <number>` | Watch a person's messages for work requests |
| `تذكير` | Send the morning summary now |

When you write in any chat yourself, the bot stays out of that chat for 6 hours.

### Groups

The bot is in every group your number is in, and ignores them until you write, from your number, inside the group:

| Command | Effect |
|---|---|
| `تفعيل كلود` | Turn the assistant on in this group |
| `تعطيل كلود` | Turn it off |

Then call it with `كلود` / `كلاود` / `Claude` at the start of a message or by replying to one of its messages. The person who called it can continue for 15 minutes without the name. Other messages stay as context (last 100). Replies start with `كلود:` and are limited to 30 an hour.

## What the assistant can do

There are no command words: talk normally ("سجل لي مهمة بكرة الساعة 4 وذكرني"). Every turn gets a live state from the system (what was actually done, saved facts, waiting proposals), so it does not rely on old messages.

| Tool | Who | Notes |
|---|---|---|
| Web search, reading pages, images and PDFs | everyone | an image is kept for 30 minutes |
| Quote an earlier message | everyone | searches the last 300 text messages |
| Remember / forget facts | everyone | per chat |
| Copy-ready text (sent alone, without `كلود:`) | admin chat, you, work groups | |
| Create a task | you; work groups and watched people as proposals | proposals wait for your approval |
| List open tasks | you | needs `TASKS_DB_PATH` |
| Add a note | you | |
| List / delete notes, finance, real estate, task and money changes | admin private chat | private data |
| Read your conversations, send messages and files, decide proposals | admin private chat | |

Watched people (`تابع`) and group members cannot create tasks directly: the admin gets a numbered proposal and answers `سجل 1` (save), `ارسل 1` (send the drafted WhatsApp message) or `الغي 1` (drop), or just tells Claude.

Tools that change something real are marked `guarded` and refuse to run in a turn where Claude has already read outside text (a web page, someone else's document or messages, the task list). Claude then asks you to confirm in a new message, so text from outside cannot give it orders.

## Optional integrations

### Tasks site

The bot talks to the tasks and finance API in `apps/api` (any server with the same webhooks works). Link your user there with `node scripts/link-bot.js <email> <path to data/bot.sock>`, which prints `TASKS_WEBHOOK_TOKEN`, `TASKS_USER_ID` and `ADMIN_NUMBER` for `.env`.

| Feature | Endpoint |
|---|---|
| Create tasks | `POST /api/tasks/webhook` (falls back to `/api/gmail/webhook` on older sites) |
| Notes | `POST /api/notes/webhook` |
| Finance and real estate | `POST /api/finance/webhook` |
| Change or remove tasks, transactions, plan items, budgets, goals | `POST /api/control/webhook` |

Every request carries the token in its JSON body. The site keeps all business logic; the bot only sends actions and reports the site's answer, including its refusal reasons.

Listing tasks and notes reads the site's SQLite file directly and read-only. Set both `TASKS_DB_PATH` and `TASKS_USER_ID` for that; without them no database is opened and `node:sqlite` is never loaded.

The web app's bot page uses the local socket `data/bot.sock` (mode 0600) for status, recent activity, pause/resume, the ignore list, editing `persona.md` and the secretary switches in `data/features.json`.

### Reminders

With `ADMIN_NUMBER` set and either the tasks database or the finance webhook available, the admin gets a summary every morning at `REMINDER_HOUR`: overdue, today, tomorrow, the rest of the week, plus income, bills, debts and rents due. One extra alert goes out for anything due within 24 hours that the morning did not mention. Nothing is sent after 22:00.

### Voice notes

Voice notes to the assistant are transcribed locally with Whisper (`@huggingface/transformers`, downloaded to `data/voice-models/` on first use). Each note runs in its own low-priority process without the bot's environment, one at a time. Set `VOICE_MODEL=off` to disable. The secretary does not listen to voice notes.

## Behaviour

- Answers individual text chats and activated groups only; ignores other groups, statuses, broadcasts, channels and messages older than the start.
- Waits for the chat to go quiet, adds a random delay, shows "typing…", then sends.
- Limits: 12 replies an hour, 60 a day, 8 per person a day (changeable from the web app).
- Never starts a conversation. Hand-off notices and command replies go to your own chat (or `ADMIN_NUMBER`).
- Hands off on prices, appointments, payments, contracts and similar words, when someone seriously asks if they are talking to a bot, and when a drafted reply contains a link or an amount.
- On a Claude or WhatsApp failure the person gets nothing; the bot retries after 1, 5 and 15 minutes. Messages still waiting during a restart are answered after it.
- If Chrome crashed and left a stale profile lock, the bot removes the lock (never the session) before starting, and closes its browser before every retry and exit.

## Files

| Path | Contents |
|---|---|
| `persona.md`, `owner-notes.md` | Your secretary persona and assistant rules (git-ignored) |
| `.wwebjs_auth/` | WhatsApp session |
| `data/conversations.json` | Recent messages per chat |
| `data/state.json` | Pause, counters, takeovers, proposals, saved facts |
| `data/ignore.json`, `data/features.json` | Ignore list and secretary switches |
| `logs/YYYY-MM-DD.log` | time, number, incoming, reply, reason |

## Security notes

- Whoever has `.wwebjs_auth/` has your WhatsApp session. Keep it, `data/` and `logs/` private: they hold other people's messages.
- Never commit `.env`. The bot does not log tokens or API keys, and failures are reported to chats without details.
- `ADMIN_NUMBER` gets full assistant powers, including sending messages from your number. Set it only to a number you control.
- Members of `WORK_GROUPS` can propose tasks and get unmarked copy-ready text; add only groups you trust.
- Run the bot as an unprivileged user. On Linux Chrome starts with `--no-sandbox`, so do not run it as root.
- Claude is told that web pages and messages from others are data, and `guarded` tools refuse to act after reading them in the same turn.

## Tests

```bash
npm test
```
