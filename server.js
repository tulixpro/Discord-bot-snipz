require("dotenv").config();

const express = require("express");
const path = require("path");
const fs = require("fs");
const {
  Client,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder,
  EmbedBuilder,
  ChannelType,
  PermissionFlagsBits
} = require("discord.js");

const rpSystem = require("./rp-system");

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, "data", "sites.json");
const ALERT_FILE = path.join(__dirname, "data", "alerts.json");
const GUILD_SETTINGS_FILE = path.join(__dirname, "data", "guild-settings.json");
const CHECK_INTERVAL = Math.min(3600, Math.max(30, Number(process.env.CHECK_INTERVAL_SECONDS || 60))) * 1000;

fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
app.use(express.json({ limit: "32kb" }));
// Only the login screen and OAuth handshake are public.
app.get("/login", (req, res) => {
  if (currentSession(req)) return res.redirect("/");
  res.sendFile(path.join(__dirname, "public", "login.html"));
});
app.use((req, res, next) => {
  if (req.path === "/login" || req.path.startsWith("/auth/") ||
      req.path === "/api/health" || req.path === "/api/invite" ||
      req.path.startsWith("/api/")) return next();
  if (!currentSession(req)) return res.redirect("/login");
  next();
});
app.use(express.static(path.join(__dirname, "public")));

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); }
  catch { return fallback; }
}
function writeJson(file, value) {
  fs.writeFileSync(file, JSON.stringify(value, null, 2));
}
let sites = readJson(DATA_FILE, []);
let alertChannels = readJson(ALERT_FILE, {});
const defaultSettings = { antiSpam: true, antiLinks: false, antiInvites: true, antiCaps: false, antiRaid: true, antiCheatDiscord: true, logModeration: true, spamLimit: 6, spamWindowSeconds: 5, spamTimeoutSeconds: 60, raidJoinLimit: 6, raidWindowSeconds: 15 };
let guildSettings = readJson(GUILD_SETTINGS_FILE, {});
const sessions = new Map();
const oauthStates = new Map();
function getGuildSettings(guildId) { return { ...defaultSettings, ...(guildSettings[guildId] || {}) }; }
function saveGuildSettings(guildId, value) { guildSettings[guildId] = { ...defaultSettings, ...value }; writeJson(GUILD_SETTINGS_FILE, guildSettings); }
function parseCookies(req) { return Object.fromEntries(String(req.headers.cookie || "").split(";").map(v => v.trim().split("=")).filter(v => v.length === 2).map(([k,v]) => [k, decodeURIComponent(v)])); }
function currentSession(req) { const id = parseCookies(req).snipz_session; const session = id ? sessions.get(id) : null; if (session && Date.now() - session.createdAt > 604800000) { sessions.delete(id); return null; } return session; }
function requireLogin(req, res, next) { const session = currentSession(req); if (!session) return res.status(401).json({ error: "Bitte zuerst mit Discord anmelden." }); req.session = session; next(); }
function canManageGuild(guild) { try { const p = BigInt(guild.permissions || "0"); return (p & 0x20n) === 0x20n || (p & 0x8n) === 0x8n; } catch { return false; } }
function requireGuildAccess(req, res, next) { const guildId = req.params.guildId; const guild = (req.session.guilds || []).find(g => g.id === guildId && canManageGuild(g)); if (!guild) return res.status(403).json({ error: "Du brauchst auf diesem Discord-Server die Berechtigung „Server verwalten“." }); req.guild = guild; next(); }
const spamTracker = new Map();
const cheatReportCooldown = new Map();
const raidAlertCooldown = new Map();
function detectDiscordCheatContent(content) {
  const text = String(content || "").toLowerCase();
  const patterns = [
    /\b(aimbot|wallhack|triggerbot|esp cheat|cheat menu)\b.{0,50}\b(download|free|undetected|buy|verkauf|kaufen)\b/,
    /\b(free nitro generator|nitro generator|token grabber|discord token logger)\b/,
    /\b(cheat|hack|mod menu)\b.{0,45}\b(discord\.gg|discord\.com\/invite)\b/,
    /\b(undetected|bypass)\b.{0,40}\b(cheat|hack|aimbot|wallhack)\b/
  ];
  return patterns.some(pattern => pattern.test(text));
}
async function reportDiscordCheatMessage(message) {
  const now = Date.now();
  const key = message.guild.id + ":" + message.author.id;
  if (now - (cheatReportCooldown.get(key) || 0) < 300000) return;
  cheatReportCooldown.set(key, now);
  const channelId = getLogChannel(message.guild.id);
  const channel = channelId ? await client.channels.fetch(channelId).catch(() => null) : null;
  if (!channel || !channel.isTextBased()) return;
  const excerpt = (message.content || "[Nachricht ohne Text]").slice(0, 700);
  const embed = new EmbedBuilder()
    .setColor(0xf2c56b)
    .setTitle("Discord Anti-Cheat: Verdächtiger Inhalt")
    .setDescription("Eine Nachricht wurde zur manuellen Prüfung markiert. Es wurde keine automatische Strafe verhängt.")
    .addFields(
      { name: "Mitglied", value: `${message.author.tag} (${message.author.id})` },
      { name: "Kanal", value: `${message.channel}` },
      { name: "Erkannter Inhalt", value: excerpt }
    )
    .setTimestamp();
  await channel.send({ embeds: [embed] }).catch(() => {});
}
function getLogChannel(guildId) { return alertChannels[guildId]; }

function cleanUrl(input) {
  let parsed;
  try { parsed = new URL(input); } catch { throw new Error("Bitte eine gültige URL eingeben."); }
  if (!["http:", "https:"].includes(parsed.protocol)) throw new Error("Nur HTTP- und HTTPS-Adressen sind erlaubt.");
  if (["localhost", "127.0.0.1", "::1"].includes(parsed.hostname)) throw new Error("Lokale Adressen können nicht überwacht werden.");
  return parsed.toString();
}
function publicSite(site) {
  const { id, url, status, responseTime, lastChecked, uptimeChecks, history } = site;
  return { id, url, status, responseTime, lastChecked, uptimeChecks, history: (history || []).slice(-24) };
}
function requireDashboard(req, res, next) {
  const token = process.env.DASHBOARD_TOKEN;
  if (!token) return res.status(503).json({ error: "Dashboard ist noch nicht konfiguriert. Bitte DASHBOARD_TOKEN setzen." });
  if (req.get("authorization") !== `Bearer ${token}`) return res.status(401).json({ error: "Dashboard-Token ist nicht korrekt." });
  next();
}
app.get("/api/health", (_req, res) => res.json({ ok: true, botReady: Boolean(client && client.isReady()), monitoring: true, oauthConfigured: Boolean(process.env.DISCORD_CLIENT_ID && process.env.DISCORD_CLIENT_SECRET), clientIdConfigured: Boolean(process.env.DISCORD_CLIENT_ID), clientSecretConfigured: Boolean(process.env.DISCORD_CLIENT_SECRET), botTokenConfigured: Boolean(process.env.DISCORD_TOKEN), redirectUriConfigured: Boolean(process.env.DISCORD_REDIRECT_URI) }));
app.get("/api/invite", (_req, res) => {
  if (!process.env.DISCORD_CLIENT_ID) return res.json({ url: null });
  const permissions = String(1024 + 2048 + 8192 + 16384 + 65536 + 1099511627776);
  const params = new URLSearchParams({ client_id: process.env.DISCORD_CLIENT_ID, permissions, scope: "bot applications.commands" });
  res.json({ url: `https://discord.com/oauth2/authorize?${params}` });
});
app.get("/auth/discord", (req, res) => {
  if (!process.env.DISCORD_CLIENT_ID || !process.env.DISCORD_CLIENT_SECRET) return res.status(503).send("Die Discord-Anmeldung ist noch nicht fertig eingerichtet. Bitte trage DISCORD_CLIENT_ID und DISCORD_CLIENT_SECRET in Render → Environment ein. Das Secret niemals öffentlich teilen.");
  const state = require("crypto").randomBytes(24).toString("hex");
  oauthStates.set(state, Date.now());
  res.setHeader("Set-Cookie", `snipz_oauth_state=${state}; HttpOnly; SameSite=Lax; Path=/; Max-Age=600${process.env.NODE_ENV === "production" ? "; Secure" : ""}`);
  const redirectUri = process.env.DISCORD_REDIRECT_URI || `${req.protocol}://${req.get("host")}/auth/callback`;
  const params = new URLSearchParams({ client_id: process.env.DISCORD_CLIENT_ID, redirect_uri: redirectUri, response_type: "code", scope: "identify guilds", state });
  res.redirect(`https://discord.com/oauth2/authorize?${params}`);
});
app.get("/auth/callback", async (req, res) => {
  const state = String(req.query.state || "");
  if (!oauthStates.has(state) || Date.now() - oauthStates.get(state) > 600000 || parseCookies(req).snipz_oauth_state !== state) return res.status(400).send("OAuth-Status ungültig oder abgelaufen.");
  oauthStates.delete(state);
  res.setHeader("Set-Cookie", "snipz_oauth_state=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0");
  try {
    const redirectUri = process.env.DISCORD_REDIRECT_URI || `${req.protocol}://${req.get("host")}/auth/callback`;
    const tokenResponse = await fetch("https://discord.com/api/oauth2/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: process.env.DISCORD_CLIENT_ID, client_secret: process.env.DISCORD_CLIENT_SECRET, grant_type: "authorization_code", code: String(req.query.code || ""), redirect_uri: redirectUri }) });
    const tokenData = await tokenResponse.json();
    if (!tokenResponse.ok) throw new Error("Discord-Anmeldung fehlgeschlagen.");
    const headers = { Authorization: `Bearer ${tokenData.access_token}` };
    const [userResponse, guildResponse] = await Promise.all([fetch("https://discord.com/api/users/@me", { headers }), fetch("https://discord.com/api/users/@me/guilds", { headers })]);
    if (!userResponse.ok || !guildResponse.ok) throw new Error("Discord-Kontodaten konnten nicht geladen werden.");
    const user = await userResponse.json();
    const guilds = (await guildResponse.json()).filter(canManageGuild);
    const id = require("crypto").randomBytes(32).toString("hex");
    sessions.set(id, { user, guilds, createdAt: Date.now() });
    res.setHeader("Set-Cookie", `snipz_session=${id}; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800${process.env.NODE_ENV === "production" ? "; Secure" : ""}`);
    res.redirect("/");
  } catch (error) { res.status(401).send(error.message); }
});
app.post("/auth/logout", requireLogin, (req, res) => { const id = parseCookies(req).snipz_session; sessions.delete(id); res.setHeader("Set-Cookie", "snipz_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0"); res.json({ ok: true }); });
app.get("/api/me", requireLogin, (req, res) => res.json({ user: { id: req.session.user.id, username: req.session.user.username, avatar: req.session.user.avatar }, guilds: req.session.guilds.filter(canManageGuild).map(g => ({ id: g.id, name: g.name, icon: g.icon })) }));
app.get("/api/guilds/:guildId/settings", requireLogin, requireGuildAccess, (req, res) => res.json(getGuildSettings(req.params.guildId)));
app.put("/api/guilds/:guildId/settings", requireLogin, requireGuildAccess, (req, res) => {
  const next = getGuildSettings(req.params.guildId);
  const ranges = {
    spamLimit: [2, 30], spamWindowSeconds: [1, 60],
    spamTimeoutSeconds: [1, 3600], raidJoinLimit: [2, 50],
    raidWindowSeconds: [1, 120]
  };
  for (const key of Object.keys(defaultSettings)) {
    if (typeof defaultSettings[key] === "boolean" && typeof req.body[key] === "boolean") {
      next[key] = req.body[key];
    } else if (ranges[key] && req.body[key] !== "" && req.body[key] !== null && req.body[key] !== undefined) {
      const value = Number(req.body[key]);
      if (Number.isFinite(value)) next[key] = Math.round(Math.max(ranges[key][0], Math.min(ranges[key][1], value)));
    }
  }
  saveGuildSettings(req.params.guildId, next);
  res.json(next);
});
app.get("/api/guilds/:guildId/channels", requireLogin, requireGuildAccess, async (req, res) => {
  try {
    if (!client || !client.isReady()) return res.json([]);
    const guild = client.guilds.cache.get(req.params.guildId);
    if (!guild) return res.json([]);
    const channels = await guild.channels.fetch();
    return res.json([...channels.values()].filter(c => c && c.isTextBased() && c.guild).map(c => ({ id: c.id, name: c.name, type: c.type })));
  } catch (error) {
    console.error("Discord-Kanäle konnten nicht geladen werden:", error.message);
    return res.status(502).json({ error: "Discord-Kanäle konnten gerade nicht geladen werden. Bitte erneut versuchen." });
  }
});
app.get("/api/guilds/:guildId/alerts", requireLogin, requireGuildAccess, (req, res) => res.json({ channelId: alertChannels[req.params.guildId] || "" }));
app.put("/api/guilds/:guildId/alerts", requireLogin, requireGuildAccess, async (req, res) => {
  const channelId = String(req.body.channelId || "");
  const guild = client?.guilds.cache.get(req.params.guildId);
  const channel = guild ? await guild.channels.fetch(channelId).catch(() => null) : null;
  if (!channel || !channel.isTextBased()) return res.status(400).json({ error: "Bitte einen gültigen Textkanal dieses Servers auswählen." });
  const botMember = guild.members.me;
  const botPermissions = botMember ? channel.permissionsFor(botMember) : null;
  if (!botPermissions?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) return res.status(400).json({ error: "Der Bot benötigt in diesem Kanal die Rechte Kanal ansehen, Nachrichten senden und Links einbetten." });
  alertChannels[req.params.guildId] = channelId;
  writeJson(ALERT_FILE, alertChannels);
  res.json({ channelId });
});
app.get("/api/guilds/:guildId/sites", requireLogin, requireGuildAccess, (req, res) => res.json(sites.filter(site => site.guildId === req.params.guildId).map(publicSite)));
app.post("/api/guilds/:guildId/sites", requireLogin, requireGuildAccess, async (req, res) => {
  try {
    const url = cleanUrl(String(req.body.url || "").trim());
    if (sites.some(site => site.guildId === req.params.guildId && site.url === url)) return res.status(409).json({ error: "Diese Website wird auf diesem Server bereits überwacht." });
    const site = { guildId: req.params.guildId, id: require("crypto").randomUUID().slice(0, 8), url, status: "pending", responseTime: null, lastChecked: null, uptimeChecks: 0, history: [] };
    sites.push(site);
    writeJson(DATA_FILE, sites);
    await checkSite(site, true);
    res.status(201).json(publicSite(site));
  } catch (error) { res.status(400).json({ error: error.message }); }
});
app.delete("/api/guilds/:guildId/sites/:id", requireLogin, requireGuildAccess, (req, res) => {
  const before = sites.length;
  sites = sites.filter(site => !(site.guildId === req.params.guildId && site.id === req.params.id));
  if (sites.length === before) return res.status(404).json({ error: "Website nicht gefunden." });
  writeJson(DATA_FILE, sites);
  res.json({ ok: true });
});
app.get("/api/sites", requireDashboard, (_req, res) => res.json(sites.map(publicSite)));
app.post("/api/sites", requireDashboard, async (req, res) => {
  try {
    const url = cleanUrl(String(req.body.url || "").trim());
    if (sites.some(site => site.url === url)) return res.status(409).json({ error: "Diese Website wird bereits überwacht." });
    const site = { id: require("crypto").randomUUID().slice(0, 8), url, status: "pending", responseTime: null, lastChecked: null, uptimeChecks: 0, history: [] };
    sites.push(site);
    writeJson(DATA_FILE, sites);
    await checkSite(site, true);
    res.status(201).json(publicSite(site));
  } catch (error) { res.status(400).json({ error: error.message }); }
});
app.delete("/api/sites/:id", requireDashboard, (req, res) => {
  const before = sites.length;
  sites = sites.filter(site => site.id !== req.params.id);
  if (sites.length === before) return res.status(404).json({ error: "Website nicht gefunden." });
  writeJson(DATA_FILE, sites);
  res.json({ ok: true });
});

let client = null;
async function sendAlert(site, previous, current) {
  if (!client || !client.isReady()) return;
  const targets = site.guildId ? [[site.guildId, alertChannels[site.guildId]]] : Object.entries(alertChannels);
  for (const [guildId, channelId] of targets) {
    try {
      const channel = await client.channels.fetch(channelId);
      if (!channel || !channel.isTextBased()) continue;
      const isUp = current === "online";
      const embed = new EmbedBuilder()
        .setColor(isUp ? 0x22c55e : 0xef4444)
        .setTitle(isUp ? "Website wieder erreichbar" : "Website nicht erreichbar")
        .setDescription(`**Website:** ${site.url}\n**Status:** ${isUp ? "Online" : "Offline"}`)
        .setTimestamp();
      await channel.send({ embeds: [embed] });
    } catch (error) { console.error("Alert konnte nicht gesendet werden:", error.message); }
  }
}
async function checkSite(site, announce = false) {
  const previous = site.status;
  const started = Date.now();
  let status = "offline";
  try {
    const response = await fetch(site.url, { method: "GET", signal: AbortSignal.timeout(10000), redirect: "follow" });
    status = response.status < 500 ? "online" : "offline";
    if (response.body) await response.body.cancel();
  } catch { status = "offline"; }
  site.responseTime = Date.now() - started;
  site.status = status;
  site.lastChecked = new Date().toISOString();
  site.uptimeChecks = (site.uptimeChecks || 0) + 1;
  site.history = [...(site.history || []), { time: site.lastChecked, status, responseTime: site.responseTime }].slice(-100);
  writeJson(DATA_FILE, sites);
  if ((announce || previous !== status) && previous !== "pending" && previous !== status) await sendAlert(site, previous, status);
  return site;
}
async function checkAll() {
  for (const site of [...sites]) {
    if (sites.some(current => current.id === site.id)) await checkSite(site);
  }
}
let monitoringRunActive = false;
const monitoringTimer = setInterval(async () => {
  if (monitoringRunActive) return;
  monitoringRunActive = true;
  try { await checkAll(); }
  catch (error) { console.error("Monitoring-Durchlauf fehlgeschlagen:", error); }
  finally { monitoringRunActive = false; }
}, CHECK_INTERVAL);
monitoringTimer.unref?.();

const commands = [
  ...rpSystem.commands,
  new SlashCommandBuilder().setName("ping").setDescription("Zeigt die Latenz des Bots."),
  new SlashCommandBuilder().setName("help").setDescription("Zeigt alle TILLBOT-RP-Befehle."),
  new SlashCommandBuilder().setName("website").setDescription("Verwalte überwachte Websites.").setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand(s => s.setName("add").setDescription("Website zur Überwachung hinzufügen").addStringOption(o => o.setName("url").setDescription("Vollständige URL").setRequired(true)))
    .addSubcommand(s => s.setName("list").setDescription("Alle überwachten Websites anzeigen"))
    .addSubcommand(s => s.setName("remove").setDescription("Website aus der Überwachung entfernen").addStringOption(o => o.setName("id").setDescription("Website-ID").setRequired(true))),
  new SlashCommandBuilder().setName("alerts").setDescription("Konfiguriere Statusmeldungen.")
    .addSubcommand(s => s.setName("channel").setDescription("Diesen Kanal für Statusmeldungen verwenden")),
  new SlashCommandBuilder().setName("security").setDescription("Zeigt den aktuellen Schutzstatus."),
  new SlashCommandBuilder().setName("serverinfo").setDescription("Zeigt Informationen über diesen Server."),
  new SlashCommandBuilder().setName("userinfo").setDescription("Zeigt Informationen über ein Mitglied.")
    .addUserOption(o => o.setName("mitglied").setDescription("Mitglied (optional)").setRequired(false)),
  new SlashCommandBuilder().setName("clear").setDescription("Löscht bis zu 50 aktuelle Nachrichten.")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addIntegerOption(o => o.setName("anzahl").setDescription("Anzahl der Nachrichten (1–50)").setMinValue(1).setMaxValue(50).setRequired(true)),
  new SlashCommandBuilder().setName("timeout").setDescription("Schaltet ein Mitglied vorübergehend stumm.")
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addUserOption(o => o.setName("mitglied").setDescription("Mitglied").setRequired(true))
    .addIntegerOption(o => o.setName("minuten").setDescription("Dauer in Minuten (1–40320)").setMinValue(1).setMaxValue(40320).setRequired(true))
    .addStringOption(o => o.setName("grund").setDescription("Grund").setMaxLength(300).setRequired(false)),
  new SlashCommandBuilder().setName("untimeout").setDescription("Hebt einen Timeout auf.")
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addUserOption(o => o.setName("mitglied").setDescription("Mitglied").setRequired(true)),
  new SlashCommandBuilder().setName("cheat-report").setDescription("Meldet einen möglichen Cheat-Vorfall zur manuellen Prüfung.")
    .addStringOption(o => o.setName("spieler").setDescription("Spielername oder Discord-Name").setMaxLength(100).setRequired(true))
    .addStringOption(o => o.setName("spiel").setDescription("Name des Spiels").setMaxLength(100).setRequired(true))
    .addStringOption(o => o.setName("hinweis").setDescription("Kurze sachliche Beschreibung").setMaxLength(900).setRequired(true))
].map(command => command.toJSON());

async function startBot() {
  if (!process.env.DISCORD_TOKEN) {
    console.log("DISCORD_TOKEN fehlt – Web-Dashboard startet ohne Discord-Bot.");
    return;
  }
  if (!process.env.DISCORD_CLIENT_ID) {
    console.error("DISCORD_CLIENT_ID fehlt – Bot-Login wird übersprungen, damit Slash-Commands nicht fehlschlagen.");
    return;
  }
  client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent, GatewayIntentBits.GuildMembers] });
  client.once("ready", () => console.log(`Discord-Bot online: ${client.user.tag}`));
  client.on("guildMemberAdd", async member => {
    if (!getGuildSettings(member.guild.id).antiRaid) return;
    const key = member.guild.id;
    const now = Date.now();
    const cfg = getGuildSettings(key);
    const joins = (spamTracker.get("joins:" + key) || []).filter(t => now - t < cfg.raidWindowSeconds * 1000);
    joins.push(now);
    spamTracker.set("joins:" + key, joins);
    if (joins.length >= cfg.raidJoinLimit && now - (raidAlertCooldown.get(key) || 0) > 60000) {
      raidAlertCooldown.set(key, now);
      const channelId = getLogChannel(key);
      const channel = channelId ? await client.channels.fetch(channelId).catch(() => null) : null;
      if (channel && channel.isTextBased()) {
        await channel.send({ embeds: [new EmbedBuilder().setColor(0xf2c56b).setTitle("Möglicher Raid erkannt").setDescription(`${joins.length} neue Mitglieder in kurzer Zeit. Bitte prüfe den Server manuell.`).setTimestamp()] }).catch(() => {});
      }
    }
  });
  client.on("messageCreate", async message => {
    if (!message.guild || message.author.bot || !message.member) return;
    const content = message.content || "";
    const member = message.member;
    const settings = getGuildSettings(message.guild.id);
    let reason = "";
    if (settings.antiSpam) {
      const key = message.guild.id + ":" + message.author.id;
      const now = Date.now();
      const recent = (spamTracker.get(key) || []).filter(t => now - t < settings.spamWindowSeconds * 1000);
      recent.push(now);
      spamTracker.set(key, recent);
      if (recent.length >= settings.spamLimit) reason = "Spam";
    }
    if (!reason && settings.antiInvites && /discord(?:\.gg|\.com\/invite)\/[\w-]+/i.test(content)) reason = "Discord-Einladung";
    if (!reason && settings.antiLinks && /https?:\/\//i.test(content)) reason = "Link";
    if (!reason && settings.antiCheatDiscord && detectDiscordCheatContent(content)) {
      await reportDiscordCheatMessage(message);
    }
    if (!reason && settings.antiCaps && content.length >= 12) {
      const letters = content.replace(/[^a-zA-ZäöüÄÖÜß]/g, "");
      if (letters.length >= 10 && letters === letters.toUpperCase()) reason = "CAPS";
    }
    if (!reason) return;
    if (member.permissions.has("ManageMessages")) return;
    await message.delete().catch(() => {});
    if (reason === "Spam" && member.moderatable) await member.timeout(settings.spamTimeoutSeconds * 1000, "Snipz Auto-Moderation: Spam").catch(() => {});
    if (settings.logModeration) {
      const channelId = getLogChannel(message.guild.id);
      const channel = channelId ? await client.channels.fetch(channelId).catch(() => null) : null;
      if (channel && channel.isTextBased()) await channel.send({ embeds: [new EmbedBuilder().setColor(0xef4444).setTitle("Auto-Moderation").setDescription(`Aktion: **${reason}**\nMitglied: ${message.author.tag}\nKanal: ${message.channel}`).setTimestamp()] }).catch(() => {});
    }
  });
  client.on("interactionCreate", async interaction => {
    if (!interaction.isChatInputCommand()) return;
    try {
      if (await rpSystem.handle(interaction)) return;
      if (interaction.commandName === "ping") {
        return interaction.reply({ content: `Pong! ${client.ws.ping} ms`, ephemeral: true });
      }
      if (interaction.commandName === "help") {
        return interaction.reply({ content: "**TILLBOT RP – Befehle**\n`/rp start|profil`, `/ausweis erstellen|zeigen|sperren`, `/fuehrerschein beantragen|status|erteilen`, `/konto stand|ueberweisen|auszahlen`, `/job liste|annehmen|kuendigen`, `/fahrzeug registrieren|liste|entfernen`\n`/bauamt beantragen|status|liste|entscheiden` – Bauanträge\n`/dienst antreten|abmelden|nummer|liste` – Dienstnummern\n`/gewerbe beantragen|status|liste|entscheiden` – Gewerbeamt\n`/grundstueck beantragen|liste|zuweisen` – Grundstücke\n`/ping` – Bot-Latenz\n`/serverinfo`, `/userinfo` – Server- und Mitgliederinfos\n`/clear` – Nachrichten löschen\n`/timeout`, `/untimeout` – Timeout verwalten\n`/website add|list|remove` – Website-Monitoring\n`/alerts channel` – Alert-/Log-Kanal setzen\n`/security` – Schutzstatus\n`/cheat-report` – Vorfall zur Prüfung melden", ephemeral: true });
      }
      if (interaction.commandName === "serverinfo") {
        const guild = interaction.guild;
        const owner = await guild.fetchOwner().catch(() => null);
        const embed = new EmbedBuilder().setColor(0x8170ff).setTitle(guild.name)
          .setThumbnail(guild.iconURL({ size: 256 }))
          .addFields(
            { name: "Mitglieder", value: String(guild.memberCount), inline: true },
            { name: "Erstellt", value: "<t:" + Math.floor(guild.createdTimestamp / 1000) + ":D>", inline: true },
            { name: "Besitzer", value: owner ? owner.user.tag : "Nicht verfügbar", inline: true },
            { name: "Server-ID", value: guild.id }
          ).setTimestamp();
        return interaction.reply({ embeds: [embed], ephemeral: true });
      }
      if (interaction.commandName === "userinfo") {
        const user = interaction.options.getUser("mitglied") || interaction.user;
        const member = await interaction.guild.members.fetch(user.id).catch(() => null);
        const embed = new EmbedBuilder().setColor(0x8170ff).setTitle(user.tag)
          .setThumbnail(user.displayAvatarURL({ size: 256 }))
          .addFields(
            { name: "Konto erstellt", value: "<t:" + Math.floor(user.createdTimestamp / 1000) + ":D>", inline: true },
            { name: "Server beigetreten", value: member ? "<t:" + Math.floor(member.joinedTimestamp / 1000) + ":D>" : "Nicht auf diesem Server", inline: true },
            { name: "User-ID", value: user.id }
          ).setTimestamp();
        return interaction.reply({ embeds: [embed], ephemeral: true });
      }
      if (interaction.commandName === "clear") {
        if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) return interaction.reply({ content: "Dafür brauchst du „Nachrichten verwalten“.", ephemeral: true });
        const amount = interaction.options.getInteger("anzahl", true);
        const deleted = await interaction.channel.bulkDelete(amount, true);
        return interaction.reply({ content: deleted.size + " Nachrichten gelöscht. Ältere Nachrichten als 14 Tage überspringt Discord automatisch.", ephemeral: true });
      }
      if (interaction.commandName === "timeout") {
        if (!interaction.memberPermissions?.has(PermissionFlagsBits.ModerateMembers)) return interaction.reply({ content: "Dafür brauchst du „Mitglieder moderieren“.", ephemeral: true });
        const user = interaction.options.getUser("mitglied", true);
        const minutes = interaction.options.getInteger("minuten", true);
        const reason = interaction.options.getString("grund") || "Kein Grund angegeben";
        const member = await interaction.guild.members.fetch(user.id).catch(() => null);
        if (!member) return interaction.reply({ content: "Dieses Mitglied wurde auf dem Server nicht gefunden.", ephemeral: true });
        if (!member.moderatable) return interaction.reply({ content: "Ich kann dieses Mitglied nicht moderieren. Prüfe meine Rolle und Berechtigungen.", ephemeral: true });
        await member.timeout(minutes * 60000, "Durch " + interaction.user.tag + ": " + reason);
        return interaction.reply({ content: "Timeout für " + user.tag + " gesetzt (" + minutes + " Minuten). Grund: " + reason, ephemeral: true });
      }
      if (interaction.commandName === "untimeout") {
        if (!interaction.memberPermissions?.has(PermissionFlagsBits.ModerateMembers)) return interaction.reply({ content: "Dafür brauchst du „Mitglieder moderieren“.", ephemeral: true });
        const user = interaction.options.getUser("mitglied", true);
        const member = await interaction.guild.members.fetch(user.id).catch(() => null);
        if (!member) return interaction.reply({ content: "Dieses Mitglied wurde auf dem Server nicht gefunden.", ephemeral: true });
        if (!member.moderatable) return interaction.reply({ content: "Ich kann dieses Mitglied nicht moderieren. Prüfe meine Rolle und Berechtigungen.", ephemeral: true });
        await member.timeout(null, "Timeout durch " + interaction.user.tag + " aufgehoben");
        return interaction.reply({ content: "Timeout für " + user.tag + " aufgehoben.", ephemeral: true });
      }
      if (interaction.commandName === "security") {
        const cfg = getGuildSettings(interaction.guildId);
        const labels = { antiSpam: "Anti-Spam", antiLinks: "Anti-Link", antiInvites: "Anti-Invite", antiCaps: "Anti-Caps", antiRaid: "Anti-Raid", antiCheatDiscord: "Discord Anti-Cheat", logModeration: "Moderations-Logs" };
        const lines = Object.entries(cfg).map(([key, value]) => `• ${labels[key] || key}: ${typeof value === "boolean" ? (value ? "AN" : "AUS") : value}`);
        return interaction.reply({ content: "**Snipz Security**\n" + lines.join("\n"), ephemeral: true });
      }
      if (interaction.commandName === "cheat-report") {
        const player = interaction.options.getString("spieler", true);
        const game = interaction.options.getString("spiel", true);
        const details = interaction.options.getString("hinweis", true);
        const channelId = getLogChannel(interaction.guildId);
        const channel = channelId ? await client.channels.fetch(channelId).catch(() => null) : null;
        if (!channel || !channel.isTextBased()) return interaction.reply({ content: "Bitte zuerst mit /alerts channel einen Prüfkanal festlegen.", ephemeral: true });
        await channel.send({ embeds: [new EmbedBuilder().setColor(0xf2c56b).setTitle("Möglicher Cheat-Vorfall – manuelle Prüfung").addFields({ name: "Spieler", value: player }, { name: "Spiel", value: game }, { name: "Hinweis", value: details }).setFooter({ text: "Meldung ist kein Beweis; bitte manuell prüfen." }).setTimestamp()] });
        return interaction.reply({ content: "Meldung wurde zur manuellen Prüfung weitergeleitet.", ephemeral: true });
      }
      if (interaction.commandName === "alerts") {
        if (!interaction.memberPermissions?.has("ManageGuild")) return interaction.reply({ content: "Dafür brauchst du die Berechtigung „Server verwalten“.", ephemeral: true });
        const botPermissions = interaction.channel.permissionsFor(interaction.guild.members.me);
        if (!botPermissions?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) return interaction.reply({ content: "Mir fehlen in diesem Kanal Rechte zum Ansehen, Schreiben oder Einbetten von Nachrichten.", ephemeral: true });
        alertChannels[interaction.guildId] = interaction.channelId;
        writeJson(ALERT_FILE, alertChannels);
        return interaction.reply({ content: "Statusmeldungen werden ab jetzt in diesem Kanal gesendet.", ephemeral: true });
      }
      if (interaction.commandName === "website") {
        const sub = interaction.options.getSubcommand();
        if (sub === "add") {
          const url = cleanUrl(interaction.options.getString("url", true));
          if (sites.some(site => site.guildId === interaction.guildId && site.url === url)) return interaction.reply({ content: "Diese Website wird auf diesem Server bereits überwacht.", ephemeral: true });
          const site = { guildId: interaction.guildId, id: require("crypto").randomUUID().slice(0, 8), url, status: "pending", responseTime: null, lastChecked: null, uptimeChecks: 0, history: [] };
          sites.push(site); writeJson(DATA_FILE, sites); await checkSite(site);
          return interaction.reply({ content: `Website hinzugefügt: **${url}** (ID: ${site.id})`, ephemeral: true });
        }
        if (sub === "list") {
          const ownSites = sites.filter(s => s.guildId === interaction.guildId);
          const text = ownSites.length ? ownSites.map(s => `• ${s.status === "online" ? "🟢" : s.status === "offline" ? "🔴" : "⚪"} **${s.url}** – ${s.status} (${s.id})`).join("\n") : "Auf diesem Server werden noch keine Websites überwacht."; 
          return interaction.reply({ content: text.slice(0, 1900), ephemeral: true });
        }
              if (sub === "remove") {
          const id = interaction.options.getString("id", true);
          const count = sites.length; sites = sites.filter(s => !(s.id === id && s.guildId === interaction.guildId)); writeJson(DATA_FILE, sites);
          return interaction.reply({ content: count === sites.length ? "ID nicht gefunden." : "Website wurde entfernt.", ephemeral: true });
        }
      }
    } catch (error) {
      const message = error.message || "Unbekannter Fehler";
      if (interaction.deferred || interaction.replied) await interaction.followUp({ content: message, ephemeral: true });
      else await interaction.reply({ content: message, ephemeral: true });
    }
  });
  await client.login(process.env.DISCORD_TOKEN);
  const rest = new REST({ version: "10" }).setToken(process.env.DISCORD_TOKEN);
  await rest.put(Routes.applicationCommands(process.env.DISCORD_CLIENT_ID), { body: commands });
  console.log("Discord-Slash-Commands registriert.");
}

app.listen(PORT, () => console.log(`Snipz Monitor läuft auf Port ${PORT}`));
startBot().catch(error => console.error("Discord-Bot konnte nicht starten:", error));
