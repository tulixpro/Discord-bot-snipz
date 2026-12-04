# Snipz Monitor

A clean website-monitoring dashboard with a Discord bot for uptime alerts.

## Features

- Add and remove HTTP(S) monitoring targets from the dashboard.
- Periodic availability checks and response-time tracking.
- Discord alerts when a monitored website changes between online and offline.
- Slash commands: `/ping`, `/help`, `/website add`, `/website list`, `/website remove`, `/alerts channel`.
- Dashboard API protected with a bearer token.

## Requirements

- Node.js 20+
- A Discord application and bot created in the Discord Developer Portal.

## Run locally

1. Copy `.env.example` to `.env`.
2. Fill in `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, and a private `DASHBOARD_TOKEN`.
3. Install dependencies: `npm install`.
4. Start: `npm start`.
5. Open `http://localhost:3000`.

The dashboard can be previewed without Discord credentials, but real monitoring and Discord integration require the server to be running with the environment variables configured.

## Discord setup

1. Create a Discord application and add a Bot user in the Discord Developer Portal.
2. Copy the bot token and application ID into `.env`.
3. Enable the bot's ability to use application commands and invite it with the dashboard's **Bot einladen** button after setting the application ID.
4. In your server, run `/alerts channel` in the channel where status notifications should appear.
5. Add monitoring targets with `/website add` or from the dashboard.

## Deployment

Deploy as a Node web service on a host that supports a continuously running process. Set the environment variables from `.env.example` in the host's secret/environment settings. Attach persistent storage for the `data/` directory so monitored sites and alert-channel settings survive restarts.

## Important notes

- The dashboard API is protected by `DASHBOARD_TOKEN`; keep it private.
- This starter stores monitoring targets and alert-channel configuration in local JSON files. Use persistent storage in production.
- Checks use HTTP(S) requests from the server. Some sites may block automated requests; a failed check does not always mean the site is down for every visitor.
- Do not commit real Discord tokens or dashboard credentials.


## Security and moderation

The dashboard includes global switches for Anti-Spam, Anti-Link, Anti-Invite, Anti-Caps, Anti-Raid alerts, and moderation logs. Settings are stored in `data/settings.json` and apply to every guild connected to this bot instance.

The bot uses message content and member join events. In the Discord Developer Portal, enable the **Message Content Intent** and **Server Members Intent** under Bot -> Privileged Gateway Intents. The bot needs the permissions requested by its invite link, including Manage Messages and Moderate Members for the configured moderation actions.

Use `/alerts channel` to choose the channel for alerts and moderation logs. `/security` displays the current protection settings. `/cheat-report` sends a possible game-cheating report to the review channel; it does not automatically detect or prove cheating. Automatic game anti-cheat requires a supported game/server integration and should not be claimed without one.

For a production multi-server setup, move settings and alert-channel configuration to a database and scope each configuration by Discord guild ID. The current starter keeps security switches global to this bot instance.


### Discord Anti-Cheat content monitoring

The Security dashboard has an `antiCheatDiscord` switch. When enabled, the bot checks message text for a small set of explicit cheat-promotion and token-grabber scam patterns. Matches are sent to the configured review channel as an alert; messages are not automatically deleted and users are not automatically punished by this module. The check is heuristic and can produce false positives or miss content. Moderators should review reports before taking action.

This is Discord-server content moderation, not game-process anti-cheat: it cannot inspect running games, detect injected cheats, or verify whether a player is cheating in a game. The existing `/cheat-report` command remains a manual report workflow.
