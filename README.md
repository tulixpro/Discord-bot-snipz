# Snipz Monitor

A clean website-monitoring dashboard with a Discord bot for uptime alerts.

## Features

- Add and remove HTTP(S) monitoring targets separately for each Discord server from the dashboard or slash commands.
- Periodic availability checks and response-time tracking.
- Discord alerts when a monitored website changes between online and offline.
- Slash commands: `/ping`, `/help`, `/website add`, `/website list`, `/website remove`, `/alerts channel`, `/security`, `/cheat-report`.
- Discord OAuth dashboard login with per-server settings, monitoring targets, and alert channels.

## Requirements

- Node.js 20+
- A Discord application and bot created in the Discord Developer Portal.

## Run locally

1. Copy `.env.example` to `.env`.
2. Fill in `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, and `DISCORD_REDIRECT_URI`. `DASHBOARD_TOKEN` is only needed if you use the legacy shared-monitoring API.
3. Install dependencies: `npm install`.
4. Start: `npm start`.
5. Open `http://localhost:3000`.

The dashboard can be previewed without Discord credentials. To use the live dashboard, configure the Discord OAuth credentials and sign in with Discord; monitoring targets and security settings are then scoped to the selected server.

## Discord setup

1. Create a Discord application and add a Bot user in the Discord Developer Portal.
2. Copy the bot token, application ID, and OAuth2 client secret into `.env`.
3. Under OAuth2 -> General, add the exact `DISCORD_REDIRECT_URI` value (for local testing: `http://localhost:3000/auth/callback`) to Redirects.
4. Under Bot -> Privileged Gateway Intents, enable **Message Content Intent** and **Server Members Intent**.
5. Start the app and use **Bot einladen** to add Snipz to your Discord server.
6. In the dashboard, choose **Mit Discord anmelden**, select the server, and choose a text channel for alerts and moderation logs. You can also run `/alerts channel` in the desired channel.
7. Add monitoring targets with `/website add` or from the dashboard. Targets are stored separately per server.

## Deployment

Deploy as a Node web service on a host that supports a continuously running process. Set the environment variables from `.env.example` in the host's secret/environment settings. Attach persistent storage for the `data/` directory so monitored sites and alert-channel settings survive restarts.

## Important notes

- The dashboard uses Discord OAuth. `DASHBOARD_TOKEN` is only used by legacy shared-monitoring API endpoints; keep it private if enabled.
- This starter stores monitoring targets, per-server settings, and alert-channel configuration in local JSON files. Use persistent storage in production.
- Checks use HTTP(S) requests from the server. Some sites may block automated requests; a failed check does not always mean the site is down for every visitor.
- Do not commit real Discord tokens or dashboard credentials.


## Dashboard login and server configuration

Sign in with Discord from the Security panel. The dashboard requests the `identify` and `guilds` OAuth scopes and only lists servers where your account has **Manage Server** (or Administrator) permission. Choose a server to load its settings and text channels. Security switches, spam thresholds/timeouts, raid thresholds/time windows, and the alert/moderation channel are stored separately by Discord guild ID in `data/guild-settings.json` and `data/alerts.json`; changing one server does not change another.

Configure the OAuth2 redirect URL in the Discord Developer Portal to exactly match `DISCORD_REDIRECT_URI` (for example, `https://your-domain.example/auth/callback`). The bot must also be invited to the server for channel selection and moderation to work. Enable **Message Content Intent** and **Server Members Intent** under Bot -> Privileged Gateway Intents. The invite URL requests View Channel, Send Messages, Embed Links, Read Message History, Manage Messages, and Moderate Members. The bot checks the alert channel permissions before saving it. The `/website` slash-command group is restricted to members with Manage Server permissions. Website targets created with `/website add` are scoped to the current Discord server; website targets added through the dashboard are also scoped to the selected server. The bot needs Manage Messages and Moderate Members permissions for the respective automatic moderation actions.

The dashboard uses Discord OAuth for server-specific monitoring targets, security settings, and alert channels. The separate `DASHBOARD_TOKEN` protects legacy shared-monitoring API endpoints only. Use persistent storage for `data/` in production. OAuth sessions are held in memory and will require users to sign in again after a restart.

`/security` displays the current server's protection settings. `/cheat-report` sends a possible game-cheating report to the review channel; it does not automatically detect or prove cheating. Automatic game anti-cheat requires a supported game/server integration and should not be claimed without one.


### Discord Anti-Cheat content monitoring

The Security dashboard has an `antiCheatDiscord` switch. When enabled, the bot checks message text for a small set of explicit cheat-promotion and token-grabber scam patterns. Matches are sent to the configured review channel as an alert; messages are not automatically deleted and users are not automatically punished by this module. The check is heuristic and can produce false positives or miss content. Moderators should review reports before taking action.

This is Discord-server content moderation, not game-process anti-cheat: it cannot inspect running games, detect injected cheats, or verify whether a player is cheating in a game. The existing `/cheat-report` command remains a manual report workflow.
