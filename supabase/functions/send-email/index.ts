// edMotion CRM: send-email Edge Function.
// Sends an email written on a record (lead, contact, opportunity, case...) through Resend,
// and logs it on the record.
//
// The email goes out from the platform sender address with the user's name, e.g.
//   "Byron Neji (edMotion)" <crm@teams.edmotion.co>
// and replies go straight to the user's own email address.
//
// Needs these Supabase secrets (Edge Functions > Secrets):
//   RESEND_API_KEY  (required)  a Resend API key with sending access
//   RESEND_FROM     (optional)  sender address; default crm@teams.edmotion.co
//   EMAIL_DAILY_CAP (optional)  emails one person may send per day; default 50
// Deploy: Dashboard > Edge Functions > Deploy a new function > Via Editor, name it "send-email",
// then turn OFF "Verify JWT with legacy secret" (this function checks the caller itself).
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const EMAIL = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    let service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!service) {
      try { const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}"); service = keys.default || Object.values(keys)[0] || ""; } catch (_) { /* ignore */ }
    }
    if (!service) return json({ error: "The function has no service key configured." }, 500);
    const resendKey = Deno.env.get("RESEND_API_KEY") || "";
    if (!resendKey) return json({ error: "Email sending isn't set up yet: add the RESEND_API_KEY secret in Supabase (Edge Functions > Secrets)." }, 503);
    const fromAddr = (Deno.env.get("RESEND_FROM") || "crm@teams.edmotion.co").trim();
    const cap = Math.max(1, parseInt(Deno.env.get("EMAIL_DAILY_CAP") || "50", 10) || 50);
    const admin = createClient(url, service, { auth: { persistSession: false } });

    // who is sending
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const { data: who, error: whoErr } = await admin.auth.getUser(token);
    if (whoErr || !who?.user) return json({ error: "Sign in first." }, 401);
    const caller = who.user;

    const body = await req.json();
    const org = String(body.org_id || "");
    const { data: m } = await admin.from("org_members").select("active, display_name, email").eq("org_id", org).eq("user_id", caller.id).maybeSingle();
    const { data: g } = await admin.from("orgs").select("status, name").eq("id", org).maybeSingle();
    if (!m || !m.active || !g || g.status !== "active") return json({ error: "You can only send email from an organisation you belong to." }, 403);

    // what to send
    const list = (v: unknown) => String(v || "").split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);
    const to = list(body.to), cc = list(body.cc), bcc = list(body.bcc);
    const all = [...to, ...cc, ...bcc];
    if (!to.length) return json({ error: "Add at least one recipient in To." }, 400);
    const bad = all.find((x) => !EMAIL.test(x));
    if (bad) return json({ error: `"${bad}" isn't a valid email address.` }, 400);
    if (all.length > 20) return json({ error: "Send to 20 people or fewer at a time." }, 400);
    const subject = String(body.subject || "").trim().slice(0, 250) || "(no subject)";
    const text = String(body.body || "").slice(0, 50000);
    if (!text.trim()) return json({ error: "Write a message before sending." }, 400);

    // daily limit per person (keeps the shared Resend allowance for invitations and resets)
    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const { count } = await admin.from("email_log").select("id", { count: "exact", head: true }).eq("user_id", caller.id).gte("sent_at", since);
    if ((count || 0) >= cap) return json({ error: `You've reached today's limit of ${cap} emails. Try again tomorrow.` }, 429);

    const senderName = (m.display_name || caller.user_metadata?.name || caller.email || "edMotion").replace(/["<>]/g, "").trim();
    const replyTo = caller.email || m.email || undefined;
    const sg = body.sig && typeof body.sig === "object" ? sigClean(body.sig, senderName, replyTo || "") : null;
    const html = `<div style="font-family:Montserrat,Arial,sans-serif;font-size:15px;line-height:1.6;color:#1f2937">${esc(text).replace(/\r?\n/g, "<br>")}</div>` +
      (sg ? `<div style="margin-top:20px">${sigHtml(sg)}</div>` : "");
    const textOut = sg ? `${text}\n\n--\n${sigTextOf(sg)}` : text;

    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: `${senderName} (${String(g.name || "CRM").replace(/["<>()]/g, "").trim()}) <${fromAddr}>`,
        to, cc: cc.length ? cc : undefined, bcc: bcc.length ? bcc : undefined,
        reply_to: replyTo, subject, text: textOut, html,
        tags: [{ name: "source", value: "crm_record" }],
      }),
    });
    const out = await r.json().catch(() => ({}));
    if (!r.ok) {
      const msg = out?.message || out?.error || `Resend returned ${r.status}`;
      return json({ error: `The email wasn't sent: ${msg}` }, 502);
    }

    await admin.from("email_log").insert({
      org_id: org, user_id: caller.id, to_list: all.join(", "), subject,
      rel: String(body.rel || "").slice(0, 200) || null, provider_id: out.id || null,
    });
    return json({ ok: true, id: out.id || null, from: fromAddr, reply_to: replyTo });
  } catch (e) {
    return json({ error: (e as Error).message || String(e) }, 500);
  }
});

// ---------- email signature (same layout as the CRM preview) ----------
type Sig = { logo: string; company: string; website: string; phone: string; address: string; color: string; note: string; name: string; email: string; title: string; uphone: string; linkedin: string };
function sigClean(raw: Record<string, unknown>, name: string, email: string): Sig {
  const t = (k: string, n = 200) => String(raw[k] ?? "").trim().slice(0, n);
  const logo = t("logo", 1000);
  const color = t("color", 7);
  return {
    logo: /^https:\/\//i.test(logo) ? logo : "", company: t("company"), website: t("website"), phone: t("phone", 60),
    address: t("address", 300), color: /^#[0-9a-f]{6}$/i.test(color) ? color : "#2563eb", note: t("note", 600),
    name, email, title: t("title", 120), uphone: t("uphone", 60), linkedin: t("linkedin", 300),
  };
}
const webUrl = (w: string) => !w ? "" : /^https?:\/\//i.test(w) ? w : "https://" + w;
function sigHtml(d: Sig): string {
  const c = d.color; const ph = d.uphone || d.phone;
  const line = [ph && esc(ph), d.email && `<a href="mailto:${esc(d.email)}" style="color:#374151;text-decoration:none">${esc(d.email)}</a>`].filter(Boolean).join(" &middot; ");
  const links = [d.website && `<a href="${esc(webUrl(d.website))}" style="color:${c};text-decoration:none">${esc(d.website.replace(/^https?:\/\//i, ""))}</a>`,
    d.linkedin && `<a href="${esc(webUrl(d.linkedin))}" style="color:${c};text-decoration:none">LinkedIn</a>`].filter(Boolean).join(" &middot; ");
  return `<table cellpadding="0" cellspacing="0" border="0" style="font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.5;color:#374151"><tr>` +
    (d.logo ? `<td style="vertical-align:middle;padding-right:14px;border-right:2px solid ${c}"><img src="${esc(d.logo)}" alt="${esc(d.company)}" style="display:block;max-width:130px;max-height:60px;height:auto;width:auto;border:0"></td>` : "") +
    `<td style="vertical-align:middle;${d.logo ? "padding-left:14px" : ""}"><div style="font-size:14px;font-weight:bold;color:#111827">${esc(d.name)}</div>` +
    (d.title ? `<div>${esc(d.title)}</div>` : "") + (d.company ? `<div style="color:${c};font-weight:bold">${esc(d.company)}</div>` : "") +
    (line ? `<div>${line}</div>` : "") + (links ? `<div>${links}</div>` : "") + (d.address ? `<div style="color:#6b7280">${esc(d.address)}</div>` : "") +
    `</td></tr></table>` + (d.note ? `<div style="font-family:Arial,Helvetica,sans-serif;font-size:11px;line-height:1.4;color:#9ca3af;margin-top:10px;max-width:520px">${esc(d.note)}</div>` : "");
}
function sigTextOf(d: Sig): string {
  const ph = d.uphone || d.phone;
  return [d.name, d.title, d.company, [ph, d.email].filter(Boolean).join(" · "), [d.website, d.linkedin].filter(Boolean).join(" · "), d.address, d.note ? "\n" + d.note : ""].filter(Boolean).join("\n");
}
