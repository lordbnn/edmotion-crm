// edMotion CRM: weekly-digest Edge Function.
// Emails each active person their prospecting status and top three actions on their own schedule:
// the company default (Setup → Company Information → Email digest) or a personal one set by an admin
// (Setup → Users → Digest): weekly, every 2 weeks or monthly, on a chosen day, hour and time zone.
// Runs every hour (supabase/digest-schedule.sql) and sends to whoever is due.
//
// Safe to call without signing in: it only ever emails each person about their own records,
// and never more than once per person per period (digest_log), so a stray call can't spam anyone.
//
// Uses the same Supabase secrets as send-email:
//   RESEND_API_KEY (required), RESEND_FROM (optional, default crm@teams.edmotion.co)
//   APP_URL (optional, default https://lordbnn.github.io/edmotion-crm/)
// Deploy: Dashboard > Edge Functions > Deploy a new function > Via Editor, name it "weekly-digest",
// then turn OFF "Verify JWT with legacy secret".
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const esc = (s: string) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const day = (d: Date) => d.toISOString().slice(0, 10);
const addD = (s: string, n: number) => { const d = new Date(s + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return day(d); };
const isoWeek = (d: Date) => { const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); const n = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - n); const y = new Date(Date.UTC(t.getUTCFullYear(), 0, 1)); return `${t.getUTCFullYear()}-W${String(Math.ceil(((+t - +y) / 864e5 + 1) / 7)).padStart(2, "0")}`; };
// amounts in the organisation's currency (Setup → Company Information → Currency); same list as the app
const CUR_LOC: Record<string, string> = { NGN: "en-NG", GHS: "en-GH", KES: "en-KE", ZAR: "en-ZA", EGP: "en-EG", MAD: "fr-MA", XOF: "fr-SN", XAF: "fr-CM", UGX: "en-UG", TZS: "en-TZ", RWF: "en-RW", ETB: "en-ET", USD: "en-US", CAD: "en-CA", EUR: "en-IE", GBP: "en-GB", CHF: "de-CH", AED: "en-AE", SAR: "en-SA", INR: "en-IN", CNY: "zh-CN", JPY: "ja-JP", SGD: "en-SG", AUD: "en-AU", BRL: "pt-BR", MXN: "es-MX" };
// default digest time zone from the organisation's country (Setup → Company Information → Country); same list as the app
const CTRY_TZ: Record<string, string> = { NG: "Africa/Lagos", GH: "Africa/Accra", KE: "Africa/Nairobi", ZA: "Africa/Johannesburg", EG: "Africa/Cairo", MA: "Africa/Casablanca", SN: "Africa/Dakar", CI: "Africa/Abidjan", CM: "Africa/Douala", UG: "Africa/Kampala", TZ: "Africa/Dar_es_Salaam", RW: "Africa/Kigali", ET: "Africa/Addis_Ababa", US: "America/New_York", CA: "America/Toronto", GB: "Europe/London", IE: "Europe/Dublin", DE: "Europe/Berlin", FR: "Europe/Paris", NL: "Europe/Amsterdam", CH: "Europe/Zurich", AE: "Asia/Dubai", SA: "Asia/Riyadh", IN: "Asia/Kolkata", CN: "Asia/Shanghai", JP: "Asia/Tokyo", SG: "Asia/Singapore", AU: "Australia/Sydney", BR: "America/Sao_Paulo", MX: "America/Mexico_City" };
const moneyFmt = (code = "NGN") => { try { const f = new Intl.NumberFormat(CUR_LOC[code] || "en-US", { style: "currency", currency: code, notation: "compact", minimumFractionDigits: 0, maximumFractionDigits: 2 }); return (v: number) => f.format(v || 0); } catch (_) { return (v: number) => code + " " + Math.round(v || 0).toLocaleString(); } };
const TOUCH = ["Call", "Email", "WhatsApp", "LinkedIn"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
type Sched = { freq: string; dow: number; dom: number | "last"; hour: number; tz: string };
// local date parts in a time zone
function local(now: Date, tz: string) {
  let p: Record<string, string> = {};
  try { for (const x of new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23", weekday: "short" }).formatToParts(now)) p[x.type] = x.value; }
  catch (_) { return local(now, "Africa/Lagos"); }
  const y = +p.year, mo = +p.month, d = +p.day, h = +p.hour % 24;
  const dow = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday);
  return { y, mo, d, h, dow, date: `${p.year}-${p.month}-${p.day}` };
}
// is this person due now? returns the period key and its length in days, or null
function due(now: Date, c: Sched): { key: string; days: number } | null {
  if (c.freq === "off") return null;
  const L = local(now, c.tz || "Africa/Lagos");
  if (L.h < (Number(c.hour) || 0)) return null;
  if (c.freq === "monthly") {
    const last = new Date(Date.UTC(L.y, L.mo, 0)).getUTCDate();
    const want = c.dom === "last" ? last : Math.min(Number(c.dom) || 1, last);
    if (L.d !== want) return null;
    const prevLast = new Date(Date.UTC(L.y, L.mo - 1, 0)).getUTCDate();
    return { key: `M${L.y}-${String(L.mo).padStart(2, "0")}`, days: Math.max(28, Math.min(31, prevLast)) };
  }
  if (L.dow !== Number(c.dow)) return null;
  const wk = isoWeek(new Date(L.date + "T12:00:00Z"));
  if (c.freq === "biweekly") {
    const weeks = Math.floor((Date.parse(L.date + "T12:00:00Z") - Date.parse("2024-01-01T12:00:00Z")) / (7 * 864e5));
    if (weeks % 2 !== 0) return null;
    return { key: wk, days: 14 };
  }
  return { key: wk, days: 7 };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    let service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!service) { try { const k = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}"); service = k.default || Object.values(k)[0] || ""; } catch (_) { /* ignore */ } }
    const resendKey = Deno.env.get("RESEND_API_KEY") || "";
    if (!service || !resendKey) return json({ error: "Missing service key or RESEND_API_KEY." }, 503);
    const from = (Deno.env.get("RESEND_FROM") || "crm@teams.edmotion.co").trim();
    const app = Deno.env.get("APP_URL") || "https://lordbnn.github.io/edmotion-crm/";
    const db = createClient(url, service, { auth: { persistSession: false } });
    const now = new Date(), today = day(now), m14 = addD(today, -14);
    let sent = 0, skipped = 0;
    const { data: orgs } = await db.from("orgs").select("id, name, status").eq("status", "active");
    for (const org of orgs || []) {
      const { data: recs } = await db.from("records").select("coll, id, data").eq("org_id", org.id).eq("deleted", false).in("coll", ["task", "opp", "lead", "settings", "event"]);
      const R = (c: string) => (recs || []).filter((r) => r.coll === c).map((r) => ({ id: r.id, ...(r.data as Record<string, any>) }));
      const settings = R("settings").find((s) => s.id === "main") || {};
      const naira = moneyFmt(settings.currency || "NGN");
      const dc = settings.digestCfg || {};
      const base: Sched = { freq: settings.digest === false ? "off" : (dc.freq || "weekly"), dow: dc.dow ?? 2, dom: dc.dom ?? 1, hour: dc.hour ?? 18, tz: dc.tz || CTRY_TZ[settings.country] || "Africa/Lagos" };
      const people: Record<string, Partial<Sched>> = settings.digestPeople || {};
      const daily = Number(settings.dailyTouches ?? 60) || 60;
      const tasks = R("task"), opps = R("opp"), leads = R("lead"), events = R("event");
      // last activity per record key
      const last: Record<string, string> = {}, next: Record<string, boolean> = {};
      for (const t of tasks) { const k = t.rel; if (!k) continue; if (t.status === "Completed") { const d = String(t.doneAt || t.due || "").slice(0, 10); if (!last[k] || d > last[k]) last[k] = d; } else next[k] = true; }
      for (const e of events) { const k = e.rel; if (!k) continue; const d = String(e.start || "").slice(0, 10); if (d <= today) { if (!last[k] || d > last[k]) last[k] = d; } else next[k] = true; }
      const { data: members } = await db.from("org_members").select("user_id, display_name, email, active, digest").eq("org_id", org.id).eq("active", true);
      for (const m of members || []) {
        if (m.digest === false || !m.email) continue;
        const sched: Sched = { ...base, ...(people[m.user_id] || {}) } as Sched;
        const dn = due(now, sched);
        if (!dn) continue;
        const week = dn.key, wk = addD(today, -(dn.days - 1));
        const { data: done } = await db.from("digest_log").select("week").eq("org_id", org.id).eq("user_id", m.user_id).eq("week", week).maybeSingle();
        if (done) { skipped++; continue; }
        const mine = (r: any) => r.owner === m.user_id;
        const T = tasks.filter((t) => mine(t) && t.status === "Completed" && TOUCH.includes(t.type) && String(t.doneAt || t.due || "").slice(0, 10) >= wk);
        const target = daily * Math.round(dn.days * 5 / 7);
        const pw = dn.days === 7 ? "week" : dn.days === 14 ? "fortnight" : "month";
        const when = sched.freq === "monthly" ? `on ${sched.dom === "last" ? "the last day" : "day " + sched.dom} of each month` : `${sched.freq === "biweekly" ? "every other" : "every"} ${DAYS[Number(sched.dow)] || "week"}`;
        const calls = T.filter((t) => t.type === "Call"), booked = T.filter((t) => t.callResult === "Meeting booked");
        const mo = opps.filter(mine), isClosed = (o: any) => String(o.stage || "").startsWith("Closed");
        const newO = mo.filter((o) => String(o.createdAt || "").slice(0, 10) >= wk), closed = mo.filter((o) => isClosed(o) && String(o.closeDate || "").slice(0, 10) >= wk && String(o.closeDate || "").slice(0, 10) <= today);
        const open = mo.filter((o) => !isClosed(o)), openAmt = open.reduce((a, o) => a + (Number(o.amount) || 0), 0);
        const openL = leads.filter((l) => mine(l) && !["Converted", "Unqualified"].includes(l.status));
        const pool = [...openL.filter((l) => ["Hot", "Warm"].includes(l.rating)).map((l) => "lead:" + l.id), ...open.map((o) => "opp:" + o.id)];
        const stale = pool.filter((k) => !last[k] || last[k] < m14), nonext = pool.filter((k) => !next[k]);
        const overdue = tasks.filter((t) => mine(t) && t.status !== "Completed" && t.due && t.due < today);
        const top = openL.filter((l) => l.rating === "Hot" || (l.buyingWindow && l.buyingWindow >= today && l.buyingWindow <= addD(today, 60)));
        const actPct = Math.round((T.length / target) * 100);
        const reds = [actPct < 60, closed.length > newO.length * 2, pool.length > 0 && stale.length / pool.length > 0.4].filter(Boolean).length;
        const ambers = [actPct < 90, closed.length > newO.length, nonext.length > 0].filter(Boolean).length;
        const status = reds >= 2 ? ["Drying up", "#c0392b", "#fbeeec"] : reds || ambers >= 2 ? ["Weakening", "#8a5a00", "#fff3d6"] : ["Healthy", "#11713f", "#e6f6ed"];
        const actions: string[] = [];
        if (closed.length > newO.length) actions.push(`Open ${closed.length - newO.length} new ${closed.length - newO.length === 1 ? "opportunity" : "opportunities"} to replace what closed (Law of Replacement).`);
        if (actPct < 90) actions.push(`Book a prospecting block every working day: you logged ${T.length} of ${target} touches this ${pw}.`);
        if (stale.length) actions.push(`Call the ${stale.length} ${stale.length === 1 ? "prospect" : "prospects"} with no contact for 14 days.`);
        if (nonext.length) actions.push(`Set a dated next step on ${nonext.length} open ${nonext.length === 1 ? "record" : "records"}.`);
        if (overdue.length) actions.push(`Clear ${overdue.length} overdue ${overdue.length === 1 ? "task" : "tasks"}.`);
        if (!actions.length) actions.push("Keep the daily blocks going and bring one win to your next team review.");
        const first = String(m.display_name || "").split(" ")[0];
        const row = (l: string, v: string) => `<tr><td style="padding:8px 0;color:#5b6472;border-bottom:1px solid #eef2f7">${l}</td><td style="padding:8px 0;text-align:right;font-weight:700;color:#0f1b2d;border-bottom:1px solid #eef2f7">${v}</td></tr>`;
        const html = `<div style="font-family:Montserrat,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#1f2937">
<img src="${app}assets/img/logo.png" alt="edMotion" width="96" style="display:block;margin:0 0 18px">
<p style="margin:0 0 6px">${first ? "Hi " + esc(first) + "," : "Hello,"}</p>
<h2 style="margin:0 0 12px;color:#0f1b2d;font-size:20px">Your prospecting ${pw} at ${esc(org.name)}</h2>
<p style="display:inline-block;margin:0 0 16px;padding:5px 12px;border-radius:99px;background:${status[2]};color:${status[1]};font-weight:700;font-size:13px">Pipeline: ${status[0]}</p>
<table style="width:100%;border-collapse:collapse;font-size:14px">${row(`Touches logged (last ${dn.days} days)`, `${T.length} of ${target}`)}${row("Calls · meetings booked", `${calls.length} · ${booked.length}`)}${row("New vs closed opportunities", `${newO.length} new · ${closed.length} closed`)}${row("Open pipeline", naira(openAmt))}${row("Top of the pyramid (Hot or buying soon)", String(top.length))}${row("Going cold · no next step", `${stale.length} · ${nonext.length}`)}</table>
<h3 style="margin:22px 0 8px;color:#0077E3;font-size:15px">Your top actions this ${pw}</h3>
<ol style="margin:0;padding-left:20px;font-size:14px;line-height:1.6">${actions.slice(0, 3).map((a) => `<li>${esc(a)}</li>`).join("")}</ol>
<p style="text-align:center;margin:26px 0"><a href="${app}#sales-rep-prospect" style="background:#0077E3;color:#fff;text-decoration:none;padding:12px 26px;border-radius:24px;font-weight:700">Open your Prospecting Report</a></p>
<p style="font-size:12px;color:#5b6472">You get this ${when} at ${String(sched.hour).padStart(2, "0")}:00. Turn it off in the CRM: Setup → Company Information → Your digest.</p></div>`;
        const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({ from: `edMotion CRM <${from}>`, to: [m.email], subject: `Your prospecting ${pw}: ${status[0].toLowerCase()} (${T.length} touches, ${newO.length} new deals)`, html, tags: [{ name: "source", value: "weekly_digest" }] }) });
        if (r.ok) { await db.from("digest_log").insert({ org_id: org.id, user_id: m.user_id, week }); sent++; } else { skipped++; }
      }
    }
    return json({ ok: true, sent, skipped });
  } catch (e) {
    return json({ error: (e as Error).message || String(e) }, 500);
  }
});
