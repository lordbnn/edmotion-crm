# Admin and setup

For whoever runs the CRM for an organisation (the owner or an admin), and for whoever hosts it.

---

## 1. How the system is built

| Part | What it is |
|---|---|
| **Website** | Plain HTML, CSS and JavaScript in this repository. No build step. Hosted free on **GitHub Pages**. |
| **Database and sign-in** | **Supabase** (hosted Postgres with authentication and live updates). Free tier is enough for a small team. |
| **Demo mode** | If `config.js` has no Supabase details, the app keeps data in the browser's local storage. Useful for trying it; not for real work, because nothing is shared or backed up and there are no passwords. |

**Multi-tenancy.** Every organisation (tenant) is a row in the `orgs` table. Every CRM record is a row in `records` with an `org_id`. Postgres **row-level security** only lets a signed-in user read or write rows of organisations they are a member of (`org_members`). One person can belong to several organisations and switch between them at the top of the screen.

---

## 2. Connect Supabase (one time, about 15 minutes)

1. Go to <https://supabase.com>, sign up (free) and click **New project**. Pick a name (e.g. `edmotion-crm`), a strong database password (store it safely), and the region closest to your users (for Nigeria, *West EU (London)* or *Central EU (Frankfurt)*).
2. When the project is ready, open **SQL Editor → New query**, paste the whole of [`supabase/schema.sql`](../supabase/schema.sql), and click **Run**. You should see "Success".
3. Open **Project Settings → API**. Copy the **Project URL** and the **anon public** key.
4. In this repository, edit [`config.js`](../config.js) and paste them:
   ```js
   window.EDM_CONFIG = {
     supabaseUrl: 'https://YOURPROJECT.supabase.co',
     supabaseAnonKey: 'eyJhbGciOi...'
   };
   ```
   Commit the change. The anon key is designed to be public; row-level security protects the data. **Never** put the `service_role` key here.
5. In Supabase, open **Authentication → URL Configuration**:
   - **Site URL:** `https://lordbnn.github.io/edmotion-crm/`
   - **Redirect URLs:** add the same URL (and `http://localhost:8000/` if you test locally).
6. Optional, under **Authentication → Providers → Email**: keep **Confirm email** on (recommended). New users then confirm by email before their first sign-in. Supabase's built-in email sender has a low hourly limit; for a real team, add your own SMTP under **Authentication → Emails → SMTP Settings** (e.g. Zoho, Brevo, Google Workspace).
7. Open the site, click **Create account**, confirm your email, sign in, and create your organisation. You are its **owner**.

---

## 3. Host on GitHub Pages

1. Repository **Settings → Pages**.
2. **Source:** *Deploy from a branch*. **Branch:** `main`, folder `/ (root)`. **Save**.
3. After a minute the site is live at `https://lordbnn.github.io/edmotion-crm/`.
4. Every commit to `main` redeploys automatically.

**Custom domain (optional):** in Settings → Pages, set e.g. `crm.edmotion.co`, then add a CNAME record at your DNS provider pointing to `lordbnn.github.io`. Update the Site URL in Supabase to match.

---

## 4. Run your organisation

### Invite your team
1. **Setup → Invite a teammate.** Enter their work email and a role (**Member** or **Admin**). **Send invite**.
2. The invite is saved, not emailed. Send them the CRM link and tell them to **Create account** with that exact email.
3. When they sign in, they join automatically and appear in **Team**.

### Roles

| Can… | Owner | Admin | Manager | Member (rep) |
|---|:-:|:-:|:-:|:-:|
| Create and edit records | ✓ | ✓ | ✓ | ✓ |
| See every record (even in Private mode) | ✓ | ✓ | ✓ | only in Team mode |
| See team-wide reports and dashboards | ✓ | ✓ | ✓ | only in Team mode |
| Invite people, revoke invites | ✓ | ✓ | | |
| Change roles, remove people | ✓ | ✓ | | |
| Rename the organisation, set the revenue target | ✓ | ✓ | | |
| Switch automations, choose record visibility | ✓ | ✓ | | |
| Delete the organisation | ✓ | | | |
| Leave the organisation | | ✓ | ✓ | ✓ |

### Record visibility
**Setup → Record visibility** has two settings:
- **Team** (default): everyone in the organisation sees every record.
- **Private:** members (reps) only see leads, accounts, contacts, opportunities, cases, campaigns, tasks, events and invoices they **own**, plus records with no owner. Managers, admins and the owner see everything. Products, price books, Knowledge, Quick Text, segments and settings stay shared.

The rule is enforced by the database (the `can_see` function and the `records_select` policy in `schema.sql`), not just hidden on screen. In Private mode, give each new lead an owner, because a rep can't see records owned by someone else, even ones linked to their deal.

**Already ran an earlier `schema.sql`?** Run the current file again. It adds the Manager role, the visibility setting and the new policies without touching your data.

### First-week checklist
- [ ] Set the **quarterly revenue target** (Setup).
- [ ] Create your real **products** and the **Standard Price Book** with list prices.
- [ ] Decide which **automations** you want (Automation).
- [ ] Write 5 **Knowledge** articles for the questions you get most.
- [ ] Save 3–5 **Quick Text** snippets (greeting, sign-off, common answers).
- [ ] **Import** your existing leads and contacts (CSV).
- [ ] **Clear sample data** once everyone has practised.
- [ ] Agree the team rhythm in *Daily and weekly routines*.

### Several organisations
Use **+ New organisation…** in the organisation picker, for example to run a separate CRM for a partner programme or a client. Each has its own records, team, target and settings.

---

## 5. Customising

All business rules live in [`assets/js/app.js`](../assets/js/app.js), near the top:

| To change | Edit |
|---|---|
| Opportunity stages, probabilities, forecast categories, stage guidance | `OPP_ST` |
| Lead statuses and guidance | `LEAD_ST` |
| Case statuses and guidance | `CASE_ST` |
| Product families | `FAM` |
| Industries, lead sources | `IND`, `SRC` |
| Contact roles | `ROLES` |
| Fields, sections, list columns and list views of any record type | the object `O` (one entry per record type) |
| Workspaces and their tabs | `WS` |
| Sample data | [`assets/js/seed.js`](../assets/js/seed.js) |
| Colours and fonts | the `:root` block in [`index.html`](../index.html) and [`assets/css/app.css`](../assets/css/app.css) |

Records are stored as JSON, so adding a field needs no database change: add it to `O` and it appears in forms, detail pages and imports.

---

## 6. Backups, security and limits

- **Backups:** Supabase free projects keep daily backups for a limited time; on paid plans you get point-in-time recovery. For your own copy, run in SQL Editor: `select * from records where org_id = '<your org id>'` and download as CSV.
- **Deleted records** are soft-deleted (`deleted = true`) and can be restored in SQL Editor.
- **Passwords** are handled by Supabase Auth; the app never sees them after sign-in.
- **Supabase free tier pauses** a project after a week with no activity. Opening the CRM regularly keeps it awake; or upgrade.
- **Email sending:** the Email tab logs the message and opens the user's email app. To send and track opens and clicks from the CRM, connect an email service (future work).
- **Integrations** (QuickBooks, HubSpot, WhatsApp, Google Sheets) are listed on the Automation page as not connected; each needs its own API connection.

---

## 7. Troubleshooting

| Problem | Fix |
|---|---|
| "Demo mode" badge shows on the live site | `config.js` is empty or not committed. |
| Sign-up says to confirm email, but no email arrives | Check spam; Supabase's default sender is rate-limited. Set up SMTP, or turn off *Confirm email* while testing. |
| Confirmation link opens a blank or wrong page | Fix **Site URL** and **Redirect URLs** in Supabase (step 2.5). |
| "Can't reach the database" | Project paused (open Supabase and restore) or wrong URL/key in `config.js`. |
| Invited person sees "Create your organisation" | They signed up with a different email than the invite. Invite the email they used, then click *check again*. |
| Changes by a teammate don't appear live | Make sure the last statement of `schema.sql` (realtime publication) ran. Refreshing the page always shows the latest. |
