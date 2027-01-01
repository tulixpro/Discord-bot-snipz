# TILLBOT RP

Discord Roleplay bot starter with per-server fictional citizen records, RP identity cards, simulated driving licences, wallets, jobs and vehicle registration. The existing monitoring dashboard and moderation commands remain available.

## RP features

- `/rp start` opens a fictional RP account with a configurable starting balance.
- `/rp profil` shows a member's RP profile.
- `/ausweis erstellen|zeigen|sperren` creates and manages fictional character ID cards.
- `/fuehrerschein beantragen|status|erteilen` handles simulated licence applications and staff approval (classes A, B, BE, C, CE, D).
- `/konto stand|ueberweisen|auszahlen` provides server-specific RP money and staff payouts.
- `/job liste|annehmen|kuendigen` handles RP professions.
- `/fahrzeug registrieren|liste|entfernen` handles fictional vehicle registration.
- Existing moderation, server info, website monitoring, and security commands remain in the project.

## Important roleplay/privacy note

All identity-card details, dates of birth, addresses, licences, money, jobs and vehicles are **fictional game data only**. Never enter real identity documents, real dates of birth, home addresses, payment details or other sensitive personal information. The RP driving licence has no legal validity and does not authorize real-world driving.

## Setup

1. Create a Discord application in the Discord Developer Portal and add a Bot user.
2. Copy `.env.example` to `.env` locally, or set the values in your hosting provider's secret environment settings.
3. Set `DISCORD_TOKEN` to the new bot token and `DISCORD_CLIENT_ID` to the application ID. For the dashboard OAuth login, also set `DISCORD_CLIENT_SECRET` and the exact `DISCORD_REDIRECT_URI`.
4. Invite the bot with the `bot` and `applications.commands` scopes. It needs the permissions for the channels and moderation features you enable.
5. Deploy/start the service. On successful Discord login, the slash commands are registered automatically.
6. Run `/rp start` in your server and create a fictional character with `/ausweis erstellen`.

## Environment variables

- `DISCORD_TOKEN`: bot token (secret; never commit or share).
- `DISCORD_CLIENT_ID`: Discord application ID.
- `DISCORD_CLIENT_SECRET`: OAuth secret for the dashboard (optional if only using the bot).
- `DISCORD_REDIRECT_URI`: exact OAuth callback URL.
- `RP_START_BALANCE`: starting RP balance, default 500.
- `PORT`: HTTP port, supplied by the host in production.
- `DASHBOARD_TOKEN`: legacy dashboard API token, only if using those endpoints.

## Storage and hosting

RP records are separated by Discord server ID and stored in `data/rp-data.json`. This starter uses local file storage. On hosts with ephemeral filesystems, records can disappear after redeploy/restart; attach persistent storage before using it as a live RP economy. The bot needs a continuously running process with outbound Discord Gateway access. A sleeping free web-service instance is not a reliable always-online Discord bot. A dedicated worker/always-on service may require a paid hosting plan; do not activate one without the account owner's approval.

## Local development

- Node.js 20+
- `npm install`
- `npm start`
