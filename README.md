# Musaidi · مساعدي

مساعد شخصي بالعربي: مهامك، فلوسك وإيجاراتك على الويب، وسكرتير على الواتساب يرد عنك ويسجّل لك.

A personal assistant in Arabic: tasks, money and rent tracking on the web, plus a WhatsApp secretary bot that answers people for you and records things on request.

<p align="center">
  <img src="docs/screenshots/home.png" alt="Home: today's tasks, what's left this month and late rent" width="900">
</p>

## Screenshots

<table>
  <tr>
    <td><img src="docs/screenshots/tasks.png" alt="Tasks board"></td>
    <td><img src="docs/screenshots/calendar.png" alt="Tasks calendar"></td>
  </tr>
  <tr>
    <td align="center">Tasks · board</td>
    <td align="center">Tasks · calendar</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/money.png" alt="Money: this month's summary"></td>
    <td><img src="docs/screenshots/plan.png" alt="Money: the monthly plan"></td>
  </tr>
  <tr>
    <td align="center">Money · this month</td>
    <td align="center">Money · plan</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/rent.png" alt="Rent: late and upcoming payments"></td>
    <td><img src="docs/screenshots/notes.png" alt="Notes"></td>
  </tr>
  <tr>
    <td align="center">Rent</td>
    <td align="center">Notes</td>
  </tr>
</table>

On the phone:

<p align="center">
  <img src="docs/screenshots/mobile-home.png" alt="Home on a phone" width="260">
  <img src="docs/screenshots/mobile-tasks.png" alt="Tasks on a phone" width="260">
  <img src="docs/screenshots/mobile-money.png" alt="Money on a phone" width="260">
</p>

All names and numbers in the screenshots are made up (see *Demo data* below).

## What's inside

| Folder | What it is |
|---|---|
| `apps/api` | Express + SQLite API: accounts, tasks, notes, calendar (ICS) feed, monthly budget plan, transactions, debts, saving goals, rental properties. |
| `apps/web` | React + Vite + Tailwind web app (RTL Arabic). |
| `apps/bot` | WhatsApp bot (whatsapp-web.js + Claude): secretary for incoming chats and an assistant for the owner that talks to the API. |

The web app has five sections: **Home**, **Tasks** (board, calendar, archive), **Money** (month, planning, obligations), **Notes** and **Secretary**, plus **Settings**.

## Requirements

**Software:** Node.js 22.13 or newer (see `.nvmrc`) and git. Tested on macOS and Linux. Windows 10/11 should work too, but nobody has tried it yet.

**Hardware.** These numbers were measured on a running install:

| What you run | Free memory (RAM) | Disk |
|---|---|---|
| Website only (tasks, money, rent, notes) | about 150 MB | about 1.2 GB after `npm install` |
| Each WhatsApp bot | about 400 MB more (the bot plus its own Chrome) | 350–800 MB for its WhatsApp session (a Chrome profile that grows with use) |
| Voice notes in a bot (`BOT_VOICE_MODEL`) | up to 1.3 GB more while a voice note is being transcribed | about 250 MB for each bot's copy of the speech model |

Any computer from the last ten years runs the website. A small server with 2 GB of RAM and 5 GB of free disk runs the website plus two or three bots.

**For the bot you also need:**

- An Anthropic API key from [console.anthropic.com](https://console.anthropic.com). It is pay as you go, billed by Anthropic.
- A phone with WhatsApp on the number the bot will answer from. Read the ban warning at the top of [apps/bot/README.md](apps/bot/README.md) first.

## Can I run it on my own computer?

Yes. Everything runs locally. Your data stays in one SQLite file on your machine (`apps/api/data/`). Only two things leave the computer:

- requests to Claude, if you add a key;
- the bot's own WhatsApp connection.

A few things to know when it runs locally:

- **The bot answers only while the computer is on, awake and online.** For a bot that answers around the clock, put it on a server.
- **Your phone can open the website only on the same Wi-Fi**, at `http://<your computer's IP>:5175`.
- **`npm run dev` is for your own use, not for the open internet.** To put the website online, build it (`npm run build`) and serve it behind a web server with HTTPS.

## Run locally

```bash
git clone https://github.com/Wholorp/musaidi.git
cd musaidi
npm install       # about 1.2 GB, a few minutes the first time
npm run setup     # creates apps/api/.env with a random secret
npm run dev       # starts the API and the website; Ctrl+C stops both
```

Open http://localhost:5175 and create an account. To run the two parts in separate terminals instead, use `npm run dev:api` (http://127.0.0.1:5055) and `npm run dev:web`.

The bot has its own setup: see [apps/bot/README.md](apps/bot/README.md), or turn it on from the website (below).

## Let Claude install it for you

You need no programming experience. Install [Claude Code](https://claude.com/claude-code): the Claude desktop app's **Code** tab, or the `claude` command in a terminal. It can run the commands on your computer. A normal chat on claude.ai can't. Then paste this prompt:

```text
ثبّت لي مشروع «مساعدي» من https://github.com/Wholorp/musaidi على جهازي وشغّله محلياً.
أنا ما عندي خبرة برمجة، فاشرح لي كل خطوة بكلام بسيط، واسألني قبل أي شي يحتاج موافقتي.

1. تأكد إن عندي git وNode.js نسخة 22.13 أو أحدث. لو ناقص شي، قل لي وش أنزّل ومن موقعه الرسمي، ولا تثبّت شي بصلاحيات المدير بدون ما تسألني.
2. انسخ المشروع لمجلد اسمه musaidi داخل مجلد Documents.
3. داخل المجلد شغّل: npm install ثم npm run setup
4. شغّل npm run dev وخلّه شغال، وافتح لي http://localhost:5175
5. قل لي أسوي حساب من صفحة التسجيل بنفسي، وإن الموقع بيسألني بعدها كم سؤال ترحيبي. لا تسوي الحساب عني، ولا تطلب مني كلمة المرور.
6. لو أبي السكرتير (بوت الواتساب): غيّر BOT_HOSTING=off إلى BOT_HOSTING=on في الملف apps/api/.env، وأعد تشغيل npm run dev، وقل لي أفتح صفحة «السكرتير» وأكمل الخطوات. مفتاح Claude أكتبه أنا في الصفحة، فلا تطلبه مني في المحادثة. وقبلها نبّهني إن واتساب ممكن يحظر الرقم.
7. في الأخير قل لي كيف أشغّله مرة ثانية بعد ما أطفي الجهاز.

لو طلع خطأ، اقرأه وحاول تصلحه. لا تعدّل كود المشروع إلا إذا ما فيه حل ثاني، وقل لي وش عدّلت.
```

The same in English:

```text
Install the "Musaidi" project from https://github.com/Wholorp/musaidi on my computer and run it locally.
I have no programming experience: explain each step simply, and ask me before anything that needs my approval.

1. Check that I have git and Node.js 22.13 or newer. If something is missing, tell me what to download from its official site. Don't install anything with admin rights without asking me.
2. Clone the project into a folder called musaidi inside my Documents folder.
3. In that folder run: npm install, then npm run setup
4. Run npm run dev, keep it running, and open http://localhost:5175 for me.
5. Tell me to create an account on the sign-up page myself, and that the site then asks a few welcome questions. Don't create it for me, and never ask for my password.
6. If I want the WhatsApp secretary: change BOT_HOSTING=off to BOT_HOSTING=on in apps/api/.env, restart npm run dev, and tell me to open the "Secretary" page and follow its steps. I will type my Claude key on that page myself, so never ask me for it in the chat. Before that, warn me that WhatsApp may ban the number.
7. At the end, tell me how to start it again after I restart my computer.

If there is an error, read it and try to fix it. Only change the project's code if there is no other way, and tell me what you changed.
```

## Turning the bot on from the website

The API can run one bot per user, so nobody needs a terminal. In `apps/api/.env`:

```bash
BOT_HOSTING=on
BOT_ALLOWED_EMAILS=you@example.com,friend@example.com   # empty = every account
BOTS_MAX=3                                              # bots running at once
```

Then each user opens **Secretary** and follows three steps:

1. **Claude key**: paste an Anthropic API key. The server checks it with Anthropic, then stores it encrypted (AES-256-GCM, keyed from `SECRET_KEY`, or `JWT_SECRET` if that is unset). The page only ever shows its last four characters.
2. **Bot number**: the WhatsApp number that will answer people.
3. **Link WhatsApp**: the server starts the bot and shows an 8-character code. In WhatsApp on that phone, go to ⋮ → Linked devices → Link a device → *Link with phone number instead*, and type the code.

After that, the same page can change the key, stop or start the bot, and unlink WhatsApp. Bots that were on start again when the API restarts.

Each bot runs as its own process under `BOTS_DIR/u<id>` (default `apps/api/data/bots`), with its own WhatsApp session, logs and settings. WhatsApp limits how many link codes a number can request, so don't keep stopping and starting a bot that isn't linked yet: after too many requests, WhatsApp refuses new codes for a few hours.

### Linking a bot you run yourself

If you run the bot yourself (pm2, systemd, another machine), link it to a web account instead:

```bash
node apps/api/scripts/link-bot.js you@example.com /path/to/bot/data/bot.sock
```

It prints `TASKS_USER_ID` and `TASKS_WEBHOOK_TOKEN` to put in the bot's `.env`.

## Development

```bash
npm run lint    # ESLint for all three apps
npm test        # bot and API tests (node:test)
npm run build   # web app
npm run check   # all three
```

### Demo data and screenshots

```bash
(cd apps/api && node --env-file=.env scripts/seed-demo.js)   # login: demo@example.com / demo-pass-123
node scripts/screenshots.mjs                                 # with dev:api and dev:web running
```

The seed script replaces the demo account each time, with dates around today. The screenshot script saves to `docs/screenshots/`.

The database schema lives in numbered files in `apps/api/src/models/migrations`. They run in order on start, and `PRAGMA user_version` records the last one applied. To change the schema, add the next file, for example `002_add_task_color.sql`. Never edit a migration that has already shipped.

CI (`.github/workflows/ci.yml`) runs lint, tests and the build on every push and pull request, and scans the history for secrets with gitleaks.

## Security notes

- Never commit `.env` files, the bot's `data/` and `.wwebjs_auth/` folders, or any database file. The root `.gitignore` covers them.
- The bot's webhook token can edit and delete everything for that user. Keep it secret and rotate it if it leaks.
- Set `SECRET_KEY` before users save Claude keys. Changing `SECRET_KEY` (or `JWT_SECRET` while `SECRET_KEY` is unset) makes the saved keys unreadable, and users have to enter them again.

## License

[MIT](LICENSE)
