# Musaidi · مساعدي

مساعد شخصي بالعربي: مهامك، فلوسك وإيجاراتك على الويب، وسكرتير على الواتساب يرد عنك ويسجّل لك.

A personal assistant in Arabic: tasks, money and rent tracking on the web, plus a WhatsApp secretary bot that answers people for you and records things on request.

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

## Linking the bot to a web account

Each web user can have their own bot. After the bot is running on the same server:

```bash
node apps/api/scripts/link-bot.js you@example.com /path/to/bot/data/bot.sock
```

It prints `TASKS_USER_ID` and `TASKS_WEBHOOK_TOKEN` to put in the bot's `.env`.

## Security notes

- Never commit `.env` files, the bot's `data/` and `.wwebjs_auth/` folders, or any database file. The root `.gitignore` covers them.
- The bot's webhook token can edit and delete everything for that user. Keep it secret and rotate it if it leaks.
