const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { SlashCommandBuilder, PermissionFlagsBits } = require("discord.js");
const FILE = path.join(__dirname, "data", "rp-data.json");
fs.mkdirSync(path.dirname(FILE), { recursive: true });
function load(){try{return JSON.parse(fs.readFileSync(FILE,"utf8"));}catch{return {};}}
let store=load();
function save(){const t=FILE+".tmp";fs.writeFileSync(t,JSON.stringify(store,null,2),{mode:0o600});fs.renameSync(t,FILE);}
function data(id){if(!store[id])store[id]={citizens:{},wallets:{},jobs:{},vehicles:{}};const g=store[id];g.citizens||={};g.wallets||={};g.jobs||={};g.vehicles||={};return g;}
function staff(i){return Boolean(i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)||i.memberPermissions?.has(PermissionFlagsBits.Administrator));}
function money(n){return new Intl.NumberFormat("de-DE").format(n)+" €";}
const START_BALANCE=Math.max(0,Math.min(1000000,Number(process.env.RP_START_BALANCE||500)));
function clean(s){return String(s||"").replace(/[\r\n\t]/g," ").trim().slice(0,80);}
const classes=["A","B","BE","C","CE","D"];
const jobs=["Polizei","Rettungsdienst","Feuerwehr","Mechaniker","Taxi","Busfahrer","Händler"];
const commands=[
new SlashCommandBuilder().setName("ausweis").setDescription("Fiktiven RP-Ausweis verwalten.")
.addSubcommand(s=>s.setName("erstellen").setDescription("Erstellt deinen RP-Ausweis.")
.addStringOption(o=>o.setName("vorname").setDescription("Vorname der RP-Figur").setMaxLength(40).setRequired(true))
.addStringOption(o=>o.setName("nachname").setDescription("Nachname der RP-Figur").setMaxLength(40).setRequired(true))
.addStringOption(o=>o.setName("geburtsdatum").setDescription("Fiktiv, Format TT.MM.JJJJ").setMaxLength(20).setRequired(true))
.addStringOption(o=>o.setName("wohnort").setDescription("Fiktiver RP-Wohnort").setMaxLength(60).setRequired(true)))
.addSubcommand(s=>s.setName("zeigen").setDescription("Zeigt einen RP-Ausweis.").addUserOption(o=>o.setName("mitglied").setDescription("Mitglied").setRequired(false)))
.addSubcommand(s=>s.setName("sperren").setDescription("Sperrt einen RP-Ausweis (Team).").addUserOption(o=>o.setName("mitglied").setDescription("Mitglied").setRequired(true)).addStringOption(o=>o.setName("grund").setDescription("RP-Grund").setMaxLength(200).setRequired(true))),
new SlashCommandBuilder().setName("fuehrerschein").setDescription("Fiktive RP-Führerscheine.")
.addSubcommand(s=>s.setName("beantragen").setDescription("Beantragt eine RP-Klasse.").addStringOption(o=>o.setName("klasse").setDescription("Klasse").setRequired(true).addChoices(...classes.map(v=>({name:v,value:v})))))
.addSubcommand(s=>s.setName("status").setDescription("Zeigt RP-Führerscheine.").addUserOption(o=>o.setName("mitglied").setDescription("Mitglied").setRequired(false)))
.addSubcommand(s=>s.setName("erteilen").setDescription("Erteilt eine RP-Klasse (Team).").addUserOption(o=>o.setName("mitglied").setDescription("Mitglied").setRequired(true)).addStringOption(o=>o.setName("klasse").setDescription("Klasse").setRequired(true).addChoices(...classes.map(v=>({name:v,value:v}))))),
new SlashCommandBuilder().setName("konto").setDescription("RP-Geld und Überweisungen.")
.addSubcommand(s=>s.setName("stand").setDescription("Zeigt den Kontostand.").addUserOption(o=>o.setName("mitglied").setDescription("Mitglied").setRequired(false)))
.addSubcommand(s=>s.setName("ueberweisen").setDescription("Überweist RP-Geld.").addUserOption(o=>o.setName("mitglied").setDescription("Empfänger").setRequired(true)).addIntegerOption(o=>o.setName("betrag").setDescription("Betrag in Euro").setMinValue(1).setMaxValue(100000).setRequired(true)))
.addSubcommand(s=>s.setName("auszahlen").setDescription("Zahlt RP-Geld aus (Team).").addUserOption(o=>o.setName("mitglied").setDescription("Mitglied").setRequired(true)).addIntegerOption(o=>o.setName("betrag").setDescription("Betrag in Euro").setMinValue(1).setMaxValue(1000000).setRequired(true)).addStringOption(o=>o.setName("grund").setDescription("RP-Grund").setMaxLength(150).setRequired(true))),
new SlashCommandBuilder().setName("job").setDescription("RP-Berufe.")
.addSubcommand(s=>s.setName("liste").setDescription("Zeigt RP-Berufe."))
.addSubcommand(s=>s.setName("annehmen").setDescription("Nimmt einen RP-Beruf an.").addStringOption(o=>o.setName("beruf").setDescription("Beruf").setRequired(true).addChoices(...jobs.map(v=>({name:v,value:v})))))
.addSubcommand(s=>s.setName("kuendigen").setDescription("Kündigt deinen RP-Beruf.")),
new SlashCommandBuilder().setName("fahrzeug").setDescription("Fiktive RP-Fahrzeuge.")
.addSubcommand(s=>s.setName("registrieren").setDescription("Registriert ein RP-Fahrzeug.").addStringOption(o=>o.setName("kennzeichen").setDescription("RP-Kennzeichen").setMaxLength(12).setRequired(true)).addStringOption(o=>o.setName("modell").setDescription("Modell").setMaxLength(60).setRequired(true)))
.addSubcommand(s=>s.setName("liste").setDescription("Zeigt RP-Fahrzeuge.").addUserOption(o=>o.setName("mitglied").setDescription("Mitglied").setRequired(false)))
.addSubcommand(s=>s.setName("entfernen").setDescription("Entfernt ein eigenes RP-Fahrzeug.").addStringOption(o=>o.setName("kennzeichen").setDescription("Kennzeichen").setMaxLength(12).setRequired(true))),
new SlashCommandBuilder().setName("rp").setDescription("Roleplay-Profil.")
.addSubcommand(s=>s.setName("start").setDescription("Erstellt dein RP-Konto mit Startguthaben."))
.addSubcommand(s=>s.setName("profil").setDescription("Zeigt ein RP-Profil.").addUserOption(o=>o.setName("mitglied").setDescription("Mitglied").setRequired(false)))
].map(c=>c.toJSON());
async function handle(i){
const group=i.commandName;if(!["ausweis","fuehrerschein","konto","job","fahrzeug","rp"].includes(group))return false;
if(!i.guildId){await i.reply({content:"Nur auf einem Discord-Server verfügbar.",ephemeral:true});return true;}
const g=data(i.guildId),uid=i.user.id,sub=i.options.getSubcommand(),target=i.options.getUser("mitglied")||i.user;
const citizen=id=>g.citizens[id];const wallet=id=>{if(!Number.isSafeInteger(g.wallets[id]))g.wallets[id]=START_BALANCE;return g.wallets[id];};
const reply=content=>i.reply({content,ephemeral:true});
if(group==="rp"&&sub==="start"){wallet(uid);save();return reply("RP-Konto eröffnet. Startguthaben: **"+money(wallet(uid))+"**. Danach kannst du /ausweis erstellen nutzen.");}
if(group==="rp"&&sub==="profil"){const c=citizen(target.id);return reply("**RP-Profil – "+target.username+"**\nAusweis: "+(c?(c.suspended?"GESPERRT":"Vorhanden"):"Nicht erstellt")+"\nBeruf: "+(g.jobs[target.id]||"Arbeitslos")+"\nKontostand: "+money(wallet(target.id))+"\nFahrzeuge: "+(g.vehicles[target.id]||[]).length);}
if(group==="ausweis"){
if(sub==="erstellen"){const first=clean(i.options.getString("vorname",true)),last=clean(i.options.getString("nachname",true)),birth=clean(i.options.getString("geburtsdatum",true)),city=clean(i.options.getString("wohnort",true));if(!/^\d{1,2}\.\d{1,2}\.\d{4}$/.test(birth))return reply("Bitte ein fiktives Datum im Format TT.MM.JJJJ eingeben.");g.citizens[uid]={id:crypto.randomBytes(4).toString("hex").toUpperCase(),first,last,birth,city,createdAt:new Date().toISOString(),suspended:false,licenses:[],licenseRequests:[]};wallet(uid);save();return reply("**Fiktiver RP-Ausweis erstellt**\nName: "+first+" "+last+"\nGeburtsdatum: "+birth+"\nWohnort: "+city+"\nNummer: "+g.citizens[uid].id);}
if(sub==="zeigen"){const c=citizen(target.id);if(!c)return reply("Kein RP-Ausweis gefunden.");return reply("**RP-Ausweis**\n"+c.first+" "+c.last+"\nGeburtsdatum: "+c.birth+"\nWohnort: "+c.city+"\nNummer: "+c.id+"\nStatus: "+(c.suspended?"GESPERRT":"Gültig"));}
if(!staff(i))return reply("Dafür brauchst du „Server verwalten“.");const c=citizen(target.id);if(!c)return reply("Kein RP-Ausweis gefunden.");c.suspended=true;c.suspendReason=clean(i.options.getString("grund",true));save();return reply("RP-Ausweis von "+target.username+" gesperrt. Grund: "+c.suspendReason);
}
if(group==="fuehrerschein"){
if(sub==="beantragen"){const c=citizen(uid),cl=i.options.getString("klasse",true);if(!c||c.suspended)return reply("Du brauchst einen gültigen RP-Ausweis.");if(c.licenses.includes(cl)||c.licenseRequests.includes(cl))return reply("Bereits vorhanden oder beantragt.");c.licenseRequests.push(cl);save();return reply("Antrag für RP-Führerscheinklasse "+cl+" eingereicht.");}
if(sub==="status"){const c=citizen(target.id);if(!c)return reply("Kein RP-Ausweis gefunden.");return reply("**RP-Führerschein – "+target.username+"**\nErteilt: "+(c.licenses.join(", ")||"Keine")+"\nAnträge: "+(c.licenseRequests.join(", ")||"Keine"));}
if(!staff(i))return reply("Dafür brauchst du „Server verwalten“.");const c=citizen(target.id);if(!c||c.suspended)return reply("Kein gültiger RP-Ausweis.");const cl=i.options.getString("klasse",true);if(!c.licenses.includes(cl))c.licenses.push(cl);c.licenseRequests=c.licenseRequests.filter(v=>v!==cl);save();return reply("RP-Führerscheinklasse "+cl+" an "+target.username+" erteilt.");
}
if(group==="konto"){
if(sub==="stand")return reply("Kontostand von "+target.username+": **"+money(wallet(target.id))+"**");
const amount=i.options.getInteger("betrag",true);if(sub==="ueberweisen"){if(target.bot||target.id===uid)return reply("Wähle ein anderes Mitglied.");if(wallet(uid)<amount)return reply("Dein Kontostand reicht nicht.");g.wallets[uid]=wallet(uid)-amount;g.wallets[target.id]=wallet(target.id)+amount;save();return reply(money(amount)+" an "+target.username+" überwiesen.");}
if(!staff(i))return reply("Auszahlungen sind nur dem Team erlaubt.");g.wallets[target.id]=wallet(target.id)+amount;save();return reply(money(amount)+" an "+target.username+" ausgezahlt. Grund: "+clean(i.options.getString("grund",true)));
}
if(group==="job"){if(sub==="liste")return reply("**RP-Berufe**\n"+jobs.map(v=>"• "+v).join("\n"));if(sub==="annehmen"){const job=i.options.getString("beruf",true);g.jobs[uid]=job;save();return reply("Du bist jetzt als **"+job+"** eingetragen.");}delete g.jobs[uid];save();return reply("Du bist jetzt arbeitslos.");}
if(group==="fahrzeug"){
if(sub==="registrieren"){const plate=clean(i.options.getString("kennzeichen",true)).toUpperCase(),model=clean(i.options.getString("modell",true));g.vehicles[uid]||=[];if(Object.values(g.vehicles).some(a=>a.some(v=>v.plate===plate)))return reply("Kennzeichen bereits vergeben.");g.vehicles[uid].push({plate,model});save();return reply("RP-Fahrzeug "+model+" mit Kennzeichen "+plate+" registriert.");}
if(sub==="liste"){const a=g.vehicles[target.id]||[];return reply("**RP-Fahrzeuge – "+target.username+"**\n"+(a.length?a.map(v=>v.plate+" – "+v.model).join("\n"):"Keine Fahrzeuge."));}
const plate=clean(i.options.getString("kennzeichen",true)).toUpperCase(),a=g.vehicles[uid]||[],next=a.filter(v=>v.plate!==plate);if(next.length===a.length)return reply("Kennzeichen nicht gefunden oder gehört dir nicht.");g.vehicles[uid]=next;save();return reply("RP-Fahrzeug "+plate+" entfernt.");
}
return false;
}
module.exports={commands,handle};
