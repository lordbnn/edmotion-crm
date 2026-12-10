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

## 2b. Super Admin console (edMotion staff)

edMotion CRM is closed to the public: nobody can create an account by themselves. Platform administrators run the platform from **Super Admin** in the left rail (only they see it).

| Section | What you do there |
|---|---|
| **Overview** | Launch checklist: what's set up and what's left. |
| **Organisations** | Create a customer organisation and invite its first administrator; suspend or reactivate organisations (suspending cuts access but deletes nothing). |
| **Users** | Everyone with an account across all organisations: resend an invitation, send a password reset, block or unblock a person. |
| **Platform Admins** | Add or remove edMotion staff who can use this console. |
| **Sign-up & Sign-in** | Public sign-up on/off (keep it off), email confirmation, the site address used in email links. |
| **Bot Protection** | Cloudflare Turnstile: paste the Site Key and Secret Key, switch it on. |
| **Email** | Your own SMTP sender (needed before real customers: Supabase's built-in sender allows only a few emails an hour) and the invitation and password-reset email templates, with a one-click edMotion branded design. |
| **Users → Send password reset** | Email any user on the platform a reset link. Each organisation's System Administrators can also do this for their own users from Setup → Users → Reset Password. |
| **Connection** | Paste a Supabase personal access token once, so the console can change the settings above. Make the token for the edmotion-crm project only, preset "No access", then **Project settings: Read and write** and **Auth config: Read and write**. |

**How customers get in:** Super Admin → Organisations → *Create and invite* → their administrator gets an email, sets a password, becomes System Administrator, and invites their team from Setup → Users.

**One-time technical setup** (already done for edMotion's project):
- Two Edge Functions, both with *Verify JWT with legacy secret* turned off because they check the caller themselves: `invite-user` ([code](../supabase/functions/invite-user/index.ts)) and `platform-admin` ([code](../supabase/functions/platform-admin/index.ts)).
- The first platform administrator comes from the `platform_admin_emails` table (`byron.neji@gmail.com`). Because sign-up is closed, that person's very first invitation is sent from the Supabase dashboard: **Authentication → Users → Add user → Send invitation**. After that, everything happens in the console.
- Secrets typed into the console (SMTP password, Turnstile secret, the access token) go to Supabase or to a table only the server function can read. They are never shown again in the browser.

## 3. Host on GitHub Pages

1. Repository **Settings → Pages**.
2. **Source:** *Deploy from a branch*. **Branch:** `main`, folder `/ (root)`. **Save**.
3. After a minute the site is live at `https://lordbnn.github.io/edmotion-crm/`.
4. Every commit to `main` redeploys automatically.

**Custom domain (optional):** in Settings → Pages, set e.g. `crm.edmotion.co`, then add a CNAME record at your DNS provider pointing to `lordbnn.github.io`. Update the Site URL in Supabase to match.

---

## 4. Run your organisation

### Add your team
1. **Setup → Users → New User.** Enter their **full name** and work email, choose a **Profile** (Standard User or System Administrator), a **Role** if you use them, and tick **Marketing User** if they run campaigns. Click **Send Invitation**.
2. They get an edMotion email that greets them by name ("Hi Tola,") with a button to set their password. The set-password screen welcomes them by first name, and they join with the name you entered (they can change it).
3. Pending invitations are listed under the form with the person's name; **Revoke** cancels one.
4. Super Admins can also add someone to any organisation from **Super Admin → Users → Add user**, and create a new customer with its first administrator (name and email) from **Super Admin → Organisations**.

### Profiles, roles and sharing

Setup has three controls:

- **Users**: each person has a **Profile** (System Administrator or Standard User), an optional **Role**, a **Marketing User** checkbox and an **Active** checkbox. Deactivate people who leave instead of deleting them, so their records keep an owner.
- **Roles**: build the hierarchy (Add Role, Edit, Del). A role "reports to" another role. Users in a role get full access to records owned by users in roles below.
- **Profiles**: shows exactly what each profile can do per object (Read, Create, Edit, Delete).
- **Sharing Settings**: Organization-Wide Defaults per object, with the standard options. Click **Edit**, change, **Save**.

| Standard User object permissions | Read | Create | Edit | Delete |
|---|:-:|:-:|:-:|:-:|
| Leads, Accounts, Contacts, Opportunities, Invoices, Knowledge, Tasks and Events | ✓ | ✓ | ✓ | ✓ |
| Cases | ✓ | ✓ | ✓ | |
| Campaigns (full rights with Marketing User) | ✓ | | | |
| Products, Price Books, Quick Text | ✓ | | | |

The database enforces all of this (`access_level` and `put_records` in `schema.sql`), so it can't be bypassed from the browser. At least one active System Administrator must always remain.

**Not yet available:** sharing rules, manual sharing (the Sharing button on a record), public groups, queues, permission sets and field-level security.

**Upgrading:** running the current `schema.sql` again converts databases from the earlier version (owner/admin become System Administrator) without losing records.

### First-week checklist
- [ ] Choose your **country**, **date format** and **currency** (Setup → Company Information). Do this before entering prices and targets: changing it later changes the symbol, not the amounts.
- [ ] Choose the **target period** (Setup → Company Information) and set each person's **target** (Setup → Users), and decide whether people may set their own (Setup → Company). Leave the company target empty to use the total, or type a company figure.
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

## Sending email from records

The **Email** tab on a lead, contact, account, opportunity or case sends real email through Resend, and logs a copy on the record's timeline.

- It arrives as **"Your Name (edMotion)" <crm@teams.edmotion.co>**. Replies go to the sender's own email address.
- Each person can send up to 50 emails a day (change with the `EMAIL_DAILY_CAP` secret). Resend's free plan allows 100 a day in total, shared with invitations and password resets.
- If sending fails, the email is not logged and the error is shown.

**One-time setup (Supabase → Edge Functions):**
1. Deploy the `send-email` function from `supabase/functions/send-email/index.ts` and turn **off** *Verify JWT with legacy secret*. Redeploy it whenever that file changes (for example, email signatures need the December 2026 version).
   Company logos are stored in a public storage bucket called `brand`, created by `schema.sql`.
2. **Secrets → Add new secret:** name `RESEND_API_KEY`, value: a Resend API key with sending access for your domain.
3. Optional secrets: `RESEND_FROM` (another verified sender address, e.g. `crm@edmotion.co` once that domain is verified) and `EMAIL_DAILY_CAP`.

## Prospecting tools: setup and settings

**1. Load the course catalogue** (once): **Setup → Products and Sample Data → Load the course catalogue**, then set each per-seat price in the Standard Price Book.

**2. Set targets and reminders:** **Setup → Company Information → Prospecting targets and health**.

| Setting | Default | Used for |
|---|---|---|
| Touches per person per working day | 60 | The activity signal and the Prospecting Report |
| Pipeline coverage goal | 3× | The coverage signal |
| Top-of-pyramid goal | 10 | Hot leads or buying windows within 60 days |
| Reminder switches | All on | Turn any reminder type off for the whole organisation |
| Replace after / going cold after / window within / referral after | 7 / 14 / 30 / 30 days | When reminders appear |
| Weekly email digest | On | Tuesday-evening email to each person; people can turn theirs off |

**3. Share list views:** build a list view and choose **All users can see this list view** to give everyone the same pyramid view. Only administrators can share; everyone can make private views.

**4. Weekly digest (one time, Supabase):**
1. **Edge Functions → Deploy a new function → Via Editor**, name it `weekly-digest`, paste `supabase/functions/weekly-digest/index.ts`, deploy, and turn **off** *Verify JWT with legacy secret*. It uses the same `RESEND_API_KEY` secret as email sending.
2. **SQL Editor:** run `supabase/digest-schedule.sql`. It schedules the digest for Tuesdays at 18:00 Lagos time.
3. The function only emails each person about their own records, at most once a week (recorded in the `digest_log` table), so an accidental extra run can't spam anyone.

**Database:** these features use the `listview` record type, the `digest` column on `org_members` and the `digest_log` table, all created by `supabase/schema.sql`. Re-run the schema after updating.

## Product lines

If you sell more than one product line, set them up in **Setup → Product Lines** (see How to, section 21): a name per line (matching Product Family), touches per person per day, coverage goal, top-of-pyramid goal and quarterly target, then tick who sells each line. Settings are stored with the organisation, so no database change is needed. Loading sample data never overwrites your product lines or company settings. **Clear sample data** (the banner, or Setup → Products and Sample Data) removes every sample record for all users in the organisation in one step; only System Administrators see the button. It uses the `clear_sample` database function created by `supabase/schema.sql`.

## Sample data

**Setup → Products and Sample Data → Sample Data** (System Administrators only):

- **For:** choose *Everyone (shared sample data)* or one person. Sample data loaded for one person is owned by them and marked as theirs, so it can be cleared on its own.
- **Load sample data** is available only while the organisation is new, with no real leads, accounts, contacts, opportunities, cases, tasks, events, invoices or campaigns. Once real work starts, loading is switched off so sample records never mix with real ones.
- **Clear** stays available whenever sample data exists: all of it, or one person's. It removes the records for every user in one step, whoever owns them, and keeps real records, product lines and settings.
- **If sample and real records are mixed,** the banner at the top turns amber, the Sample Data card shows a red note, and administrators get a reminder every day under the bell ("Clear the sample data") until it's cleared. Reports, targets and pipeline health count both until then.

Clearing uses the `clear_sample` database function in `supabase/schema.sql`; re-run the schema after updating.

## Stage requirements

**Setup → Stage Requirements** sets what must be true before a lead converts or a deal moves stage (How to, section 23). Stages can't move forward, and leads can't convert, until the checklist is met; this applies to every organisation. Requirements are stored with the organisation's settings; no database change is needed.

**Replacement win rate:** in **Setup → Company Information → Prospecting targets and health**, *Win rate for replacement (%)* is blank by default, so the CRM uses your real win rate from the last 6 months. Type a figure to fix it.

### Data Recovery (Super Admin)

**Super Admin → Data Recovery** puts an organisation's records back to how they were at an earlier date and time, or clears them completely.
- Both need a written request from one of that organisation's active System Administrators. Enter who sent it, their email, the date and the text of the request. The CRM refuses the action if the email isn't one of the organisation's System Administrators.
- **Check what would change** shows how many records would change, be removed or come back, before anything happens. You then type the organisation's name to confirm.
- **Reset data** removes every record. Tick *Keep settings* to keep targets, stages, product lines, templates, scripts and signatures. Users and sign-in are not affected.
- Every version of every record is kept from the day history was switched on, so a revert or reset can be undone by reverting to just before it. Every action is listed under *History of resets and reverts*.

### Email digest schedule

**Setup → Company Information → Email digest** sets the company default: **Weekly**, **Every 2 weeks**, **Monthly** or **Off**, plus the day (or day of the month), time and time zone.
**Setup → Users → Digest** gives any person their own schedule, for example Monday 08:00 for someone whose week starts on Monday. Each person can still turn their own digest off. The report covers their period (7, 14 or about 30 days).
After changing `supabase/functions/weekly-digest/index.ts`, redeploy it, then run `supabase/digest-schedule.sql` so it runs every hour.

### Top-of-pyramid goal: per salesperson or combined

**Setup → Company Information → Top-of-pyramid goal counts** decides how the goal (Hot leads or buying within 60 days) is measured:
- **For everyone combined** (default): the number is the total for whoever is in view. "Whole company" with five salespeople still aims for 10.
- **Per salesperson**: the number is multiplied by the people in view. Five salespeople aim for 50 combined; each person's own view aims for 10. Product-line goals multiply by the people who sell that line.

### Set-up checklist (first run)

New organisations see a **Set up** card on Home (administrators only) with six steps: target period and target, product lines (optional), invite the team, stage requirements (optional), email signature and templates, and importing records. Each step ticks itself off when done; optional steps can be skipped. **Hide** removes the card for everyone. Values that came from sample data don't count as done.
New team members see a one-time **Welcome** card linking to Start here, their leads, their target and their signature.

### Sales Teams and targets

- **Individual targets:** Setup → Users → target column (choose the period at the top for coming periods).
- **Sales Teams:** Setup → Sales Teams → **New Team**. Give it a name, a manager and members, and a target for the current and next four periods. Leave a period blank to use the sum of the members' personal targets.
- On Home, administrators pick **Whole company**, any team, or **Only mine** in the banner. Managers and members see their team or only their own numbers. Team views count the deals owned by the team's manager and members.

