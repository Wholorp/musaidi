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

- Node.js 22.13 or newer (see `.nvmrc`)
- For the bot: a WhatsApp number to link and an Anthropic API key

## Run locally

```bash
npm install
cp apps/api/.env.example apps/api/.env   # set JWT_SECRET
npm run dev:api                          # http://127.0.0.1:5055
npm run dev:web                          # http://localhost:5175 (proxies /api)
```

The bot has its own setup: see [apps/bot/README.md](apps/bot/README.md).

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
