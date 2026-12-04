// edMotion CRM: platform-admin Edge Function (super-admin console).
// Only edMotion platform administrators can call it. It manages:
//   - users across every organisation (list, resend invitation, send password reset, block/unblock)
//   - platform administrators (add by email, remove)
//   - Supabase Auth settings: public sign-up, email confirmation, site URL, CAPTCHA (Turnstile),
//     SMTP email sender, invitation and password-reset email templates.
// Auth settings are changed through the Supabase Management API, which needs a personal access token.
// The super-admin pastes it once in the console (stored in platform_secrets, readable only by this
// function), or sets an Edge Function secret named SUPABASE_MANAGEMENT_TOKEN.
// Secrets (SMTP password, CAPTCHA secret, the token) are written but never returned to the browser.
// Deploy: Supabase Dashboard > Edge Functions > Deploy a new function > Via Editor, name it "platform-admin",
// then turn off "Verify JWT with legacy secret" (the function checks the caller itself).
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

// Auth settings the console may read and change (Management API field names)
const READ_KEYS = [
  "disable_signup", "mailer_autoconfirm", "site_url", "uri_allow_list",
  "security_captcha_enabled", "security_captcha_provider",
  "smtp_admin_email", "smtp_host", "smtp_port", "smtp_user", "smtp_sender_name", "smtp_max_frequency",
  "mailer_subjects_invite", "mailer_templates_invite_content",
  "mailer_subjects_recovery", "mailer_templates_recovery_content",
  "rate_limit_email_sent",
];
const SECRET_KEYS = ["smtp_pass", "security_captcha_secret"];
const WRITE_KEYS = [...READ_KEYS, ...SECRET_KEYS];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    let service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!service) {
      try { const k = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}"); service = k.default || Object.values(k)[0] || ""; } catch (_) { /* ignore */ }
    }
    if (!service) return json({ error: "The function has no service key configured." }, 500);
    const admin = createClient(url, service, { auth: { persistSession: false } });

    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const { data: who, error: whoErr } = await admin.auth.getUser(token);
    if (whoErr || !who?.user) return json({ error: "Sign in first." }, 401);
    const caller = who.user;
    const { data: pa } = await admin.from("platform_admins").select("user_id").eq("user_id", caller.id).maybeSingle();
    if (!pa) return json({ error: "Only edMotion platform administrators can do this." }, 403);

    const body = await req.json();
    const action = String(body.action || "");
    const projectRef = new URL(url).hostname.split(".")[0];
    const redirectTo = typeof body.redirectTo === "string" ? body.redirectTo : undefined;

    const mgmtToken = async () => {
      const env = Deno.env.get("SUPABASE_MANAGEMENT_TOKEN");
      if (env) return env;
      const { data } = await admin.from("platform_secrets").select("value").eq("key", "management_token").maybeSingle();
      return data?.value || "";
    };
    const mgmt = async (method: string, payload?: unknown) => {
      const t = await mgmtToken();
      if (!t) throw new Error("NO_TOKEN");
      const r = await fetch(`https://api.supabase.com/v1/projects/${projectRef}/config/auth`, {
        method, headers: { Authorization: `Bearer ${t}`, "Content-Type": "application/json" },
        body: payload ? JSON.stringify(payload) : undefined,
      });
      const text = await r.text();
      if (!r.ok) throw new Error(`Supabase rejected the request (${r.status}): ${text.slice(0, 300)}`);
      return text ? JSON.parse(text) : {};
    };
    const sanitize = (cfg: Record<string, unknown>) => {
      const out: Record<string, unknown> = {};
      for (const k of READ_KEYS) out[k] = cfg[k] ?? null;
      out.smtp_pass_set = !!cfg.smtp_pass;
      out.security_captcha_secret_set = !!cfg.security_captcha_secret;
      return out;
    };

    switch (action) {
      case "status": {
        const hasToken = !!(await mgmtToken());
        let auth = null, authError = null;
        if (hasToken) { try { auth = sanitize(await mgmt("GET")); } catch (e) { authError = (e as Error).message; } }
        return json({ ok: true, project: projectRef, hasToken, auth, authError });
      }
      case "set_token": {
        const t = String(body.token || "").trim();
        if (!/^sbp_[A-Za-z0-9]+$/.test(t)) return json({ error: "That doesn't look like a Supabase access token (it starts with sbp_)." }, 400);
        const r = await fetch(`https://api.supabase.com/v1/projects/${projectRef}/config/auth`, { headers: { Authorization: `Bearer ${t}` } });
        if (!r.ok) return json({ error: `Supabase did not accept this token for project ${projectRef} (${r.status}).` }, 400);
        const { error } = await admin.from("platform_secrets").upsert({ key: "management_token", value: t, updated_at: new Date().toISOString() });
        if (error) throw error;
        return json({ ok: true });
      }
      case "clear_token": {
        await admin.from("platform_secrets").delete().eq("key", "management_token");
        return json({ ok: true });
      }
      case "auth_update": {
        const patch: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(body.patch || {})) {
          if (!WRITE_KEYS.includes(k)) continue;
          if (SECRET_KEYS.includes(k) && (v === "" || v == null)) continue; // blank secret = keep current
          patch[k] = v;
        }
        if (!Object.keys(patch).length) return json({ error: "Nothing to change." }, 400);
        const cfg = await mgmt("PATCH", patch);
        return json({ ok: true, auth: sanitize(cfg) });
      }
      case "users": {
        const users: any[] = [];
        for (let page = 1; page <= 20; page++) {
          const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
          if (error) throw error;
          users.push(...data.users);
          if (data.users.length < 200) break;
        }
        const { data: mem } = await admin.from("org_members").select("user_id, org_id, profile, active");
        const { data: orgs } = await admin.from("orgs").select("id, name");
        const { data: pas } = await admin.from("platform_admins").select("user_id");
        const { data: inv } = await admin.from("invites").select("email, org_id, profile");
        const orgName = Object.fromEntries((orgs || []).map((o: any) => [o.id, o.name]));
        const paSet = new Set((pas || []).map((p: any) => p.user_id));
        const list = users.map((u: any) => ({
          id: u.id, email: u.email, name: u.user_metadata?.name || "",
          created_at: u.created_at, last_sign_in_at: u.last_sign_in_at,
          confirmed: !!(u.email_confirmed_at || u.confirmed_at),
          invited_at: u.invited_at || null,
          banned: !!(u.banned_until && new Date(u.banned_until) > new Date()),
          platform_admin: paSet.has(u.id),
          orgs: (mem || []).filter((m: any) => m.user_id === u.id).map((m: any) => ({ id: m.org_id, name: orgName[m.org_id] || "", profile: m.profile, active: m.active })),
        }));
        const pending = (inv || []).filter((i: any) => !users.some((u: any) => (u.email || "").toLowerCase() === i.email))
          .map((i: any) => ({ email: i.email, org: orgName[i.org_id] || "", profile: i.profile }));
        return json({ ok: true, users: list, pending });
      }
      case "resend_invite": {
        const email = String(body.email || "").trim().toLowerCase();
        const { data: iv } = await admin.from("invites").select("full_name").eq("email", email).not("full_name", "is", null).limit(1).maybeSingle();
        const { error } = await admin.auth.admin.inviteUserByEmail(email, { redirectTo, data: iv?.full_name ? { name: iv.full_name } : undefined });
        if (error) {
          if (/already|registered|exists/i.test(error.message)) {
            const { error: e2 } = await admin.auth.resetPasswordForEmail(email, { redirectTo });
            if (e2) throw e2;
            return json({ ok: true, sent: "reset" });
          }
          throw error;
        }
        return json({ ok: true, sent: "invite" });
      }
      case "send_reset": {
        const email = String(body.email || "").trim().toLowerCase();
        const { error } = await admin.auth.resetPasswordForEmail(email, { redirectTo });
        if (error) throw error;
        return json({ ok: true });
      }
      case "set_blocked": {
        if (body.user_id === caller.id) return json({ error: "You can't block yourself." }, 400);
        const { error } = await admin.auth.admin.updateUserById(String(body.user_id), { ban_duration: body.blocked ? "876000h" : "none" });
        if (error) throw error;
        return json({ ok: true });
      }
      case "platform_admins": {
        const { data: emails } = await admin.from("platform_admin_emails").select("email");
        const { data: pas } = await admin.from("platform_admins").select("user_id, email, added_at");
        return json({ ok: true, emails: (emails || []).map((e: any) => e.email), admins: pas || [] });
      }
      case "add_platform_admin": {
        const email = String(body.email || "").trim().toLowerCase();
        if (!/^\S+@\S+\.\S+$/.test(email)) return json({ error: "Enter a valid email." }, 400);
        await admin.from("platform_admin_emails").upsert({ email });
        let existing: any = null;
        for (let page = 1; page <= 20 && !existing; page++) {
          const { data } = await admin.auth.admin.listUsers({ page, perPage: 200 });
          existing = data.users.find((u: any) => (u.email || "").toLowerCase() === email);
          if (data.users.length < 200) break;
        }
        if (existing) {
          await admin.from("platform_admins").upsert({ user_id: existing.id, email });
          return json({ ok: true, invited: false });
        }
        const { error } = await admin.auth.admin.inviteUserByEmail(email, { redirectTo });
        if (error) return json({ ok: true, invited: false, warning: "Saved, but the invitation email could not be sent: " + error.message });
        return json({ ok: true, invited: true });
      }
      case "remove_platform_admin": {
        const email = String(body.email || "").trim().toLowerCase();
        const { data: pas } = await admin.from("platform_admins").select("user_id, email");
        const others = (pas || []).filter((p: any) => p.email !== email);
        if (!others.length) return json({ error: "Keep at least one platform administrator." }, 400);
        await admin.from("platform_admin_emails").delete().eq("email", email);
        await admin.from("platform_admins").delete().eq("email", email);
        return json({ ok: true });
      }
      default:
        return json({ error: "Unknown action." }, 400);
    }
  } catch (e) {
    const msg = (e as Error).message || String(e);
    if (msg === "NO_TOKEN") return json({ error: "Connect a Supabase access token first (Platform → Connection)." }, 400);
    return json({ error: msg }, 400);
  }
});
