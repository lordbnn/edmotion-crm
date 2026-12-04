// edMotion CRM: invite-user Edge Function.
// Public sign-up is switched off, so this is the only way new people get an account.
//   action "invite":     a System Administrator of an organisation invites a teammate to it.
//   action "create_org": an edMotion platform administrator creates a new organisation
//                        and invites its first System Administrator.
//   action "reset_password": a System Administrator emails a password-reset link to a user
//                        of their organisation (Salesforce: Setup > Users > Reset Password).
// It sends Supabase's invitation email (the invitee clicks the link and sets a password).
// If the person already has an account, the invitation is saved and accepted at their next sign-in.
// Deploy: Supabase Dashboard > Edge Functions > Deploy a new function > Via Editor, name it "invite-user".
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    // Legacy service_role key, or the default key of the newer secret-key system
    let service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!service) {
      try { const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}"); service = keys.default || Object.values(keys)[0] || ""; } catch (_) { /* ignore */ }
    }
    if (!service) return json({ error: "The function has no service key configured." }, 500);
    const admin = createClient(url, service, { auth: { persistSession: false } });

    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const { data: who, error: whoErr } = await admin.auth.getUser(token);
    if (whoErr || !who?.user) return json({ error: "Sign in first." }, 401);
    const caller = who.user;

    const body = await req.json();
    const redirect = typeof body.redirectTo === "string" ? body.redirectTo : undefined;

    if (body.action === "reset_password") {
      const org = String(body.org_id || ""), target = String(body.user_id || "");
      const { data: m } = await admin.from("org_members").select("profile, active").eq("org_id", org).eq("user_id", caller.id).maybeSingle();
      const { data: g } = await admin.from("orgs").select("status").eq("id", org).maybeSingle();
      if (!m || !m.active || m.profile !== "System Administrator" || !g || g.status !== "active") {
        return json({ error: "Only a System Administrator of this organisation can reset passwords." }, 403);
      }
      const { data: t } = await admin.from("org_members").select("email").eq("org_id", org).eq("user_id", target).maybeSingle();
      if (!t) return json({ error: "That person isn't a user of this organisation." }, 404);
      let to = t.email as string | null;
      if (!to) { const { data: u } = await admin.auth.admin.getUserById(target); to = u?.user?.email ?? null; }
      if (!to) return json({ error: "That user has no email address." }, 400);
      const { error } = await admin.auth.resetPasswordForEmail(to, { redirectTo: redirect });
      if (error) throw error;
      return json({ ok: true, email: to });
    }

    const email = String(body.email || "").trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(email)) return json({ error: "Enter a valid email." }, 400);
    const redirectTo = typeof body.redirectTo === "string" ? body.redirectTo : undefined;

    let orgId: string = body.org_id;
    let profile = body.profile === "System Administrator" ? "System Administrator" : "Standard User";
    let marketing = !!body.marketing_user;
    const roleId = body.role_id || null;
    const fullName = String(body.full_name || "").trim().slice(0, 120) || null;

    if (body.action === "create_org") {
      const { data: pa } = await admin.from("platform_admins").select("user_id").eq("user_id", caller.id).maybeSingle();
      if (!pa) return json({ error: "Only edMotion platform administrators can create organisations." }, 403);
      const name = String(body.org_name || "").trim();
      if (!name) return json({ error: "Enter the organisation name." }, 400);
      const { data: org, error } = await admin.from("orgs").insert({ name, created_by: caller.id }).select("id").single();
      if (error) throw error;
      orgId = org.id;
      profile = "System Administrator";
      marketing = true;
    } else {
      const { data: m } = await admin.from("org_members").select("profile, active").eq("org_id", orgId).eq("user_id", caller.id).maybeSingle();
      const { data: g } = await admin.from("orgs").select("status").eq("id", orgId).maybeSingle();
      // edMotion platform administrators may add a user to any organisation (Super Admin > Users > Add user)
      const { data: pa } = await admin.from("platform_admins").select("user_id").eq("user_id", caller.id).maybeSingle();
      if (!g) return json({ error: "That organisation doesn't exist." }, 404);
      if (!pa && (!m || !m.active || m.profile !== "System Administrator" || g.status !== "active")) {
        return json({ error: "Only a System Administrator of this organisation can invite users." }, 403);
      }
    }

    const { error: invErr } = await admin.from("invites").upsert(
      { org_id: orgId, email, profile, role_id: roleId, marketing_user: marketing, invited_by: caller.id, full_name: fullName },
      { onConflict: "org_id,email" },
    );
    if (invErr) throw invErr;

    let emailed = true, existing = false;
    // the name goes into the user's profile, so the email template can say "Hi Tola" ({{ .Data.name }})
    const { error: mailErr } = await admin.auth.admin.inviteUserByEmail(email, { redirectTo, data: fullName ? { name: fullName } : undefined });
    if (mailErr) {
      if (/already|registered|exists/i.test(mailErr.message)) { emailed = false; existing = true; }
      else return json({ ok: false, org_id: orgId, error: "Invitation saved, but the email could not be sent: " + mailErr.message }, 200);
    }
    return json({ ok: true, org_id: orgId, emailed, existing });
  } catch (e) {
    return json({ error: (e as Error).message || String(e) }, 400);
  }
});
