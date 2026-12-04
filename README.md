<p align="center"><img src="assets/img/logo.png" alt="edMotion" width="160"></p>

# edMotion CRM

A multi-tenant CRM for sales, service, marketing and commerce, built for edMotion Technologies. It covers the whole customer journey: lead → convert → account, contact and opportunity → products and price books → closed won → invoice → support cases and knowledge, plus campaigns, segments, a calendar, to-do lists, automations, reports and dashboards.

**Live site:** https://lordbnn.github.io/edmotion-crm/

## What's inside

| Workspace | Features |
|---|---|
| **Home** | Quarterly revenue vs target, revenue by product family, pipeline and weighted pipeline, key deals, today's tasks and events, recent records. "Show only mine" switch. |
| **Sales** | Leads with status path, guidance and People Score; lead conversion; accounts; contacts; opportunities with stage path, probability, forecast category, contact roles, products from price books, stage history, Closed Won/Lost with loss reasons; Kanban drag-and-drop; calendar; invoices; analytics. |
| **Service** | Cases with status path, priority, origin, reasons, comments, Close Case; Knowledge search, attach, insert into email, views and votes; Quick Text. |
| **Marketing** | Campaigns with members, member status, response rate, cost, won revenue and ROI; rule-based segments; email activity. |
| **Commerce** | Invoices from won deals with lines, Draft → Posted → Paid; products and price books. |
| **Automation** | Kickoff task and draft invoice on Closed Won, discovery task on conversion, urgent task on escalation, acknowledgement on new cases. |
| **Analytics** | 12 reports (pipeline, forecast, sales performance, wins, top accounts, revenue by family, leads by source, cases by status/origin, article views, campaign ROI, email activity), Sales and Service dashboards, My/All filter. |
| **Learn** | Built-in guides for sales and marketing beginners (the `docs` folder). |
| **Super Admin** | edMotion staff only: organisations, all users, platform admins, sign-up rules, bot protection, email sender and templates, Supabase connection. |
| **Setup** | Company information, Users (profile, role, Marketing User, active), Roles (hierarchy), Profiles, Sharing Settings (Organization-Wide Defaults), sample data. |

Every list has views, search, sort, bulk Change Owner / Add to Campaign / Change Stage / Delete, and CSV import. Every record has a timeline for emails, tasks, calls and meetings.

## Multi-tenancy and access

Access is invitation-only: public sign-up is off, edMotion creates customer organisations from the Platform console, and each organisation's administrator invites their team. Sign-in is protected by Cloudflare Turnstile.


Each organisation's records are isolated by Postgres row-level security in Supabase. People can belong to several organisations and switch between them. Security copies Salesforce: Profiles (System Administrator, Standard User), Marketing User, a role hierarchy, and Organization-Wide Defaults per object, all enforced by the database. Teammates join through email invites.

## Run it

- **Try it now:** open the live site. Without a database configured it runs in **Demo mode** (data stays in your browser).
- **Use it for real:** create a free Supabase project, run [`supabase/schema.sql`](supabase/schema.sql), and put the project URL and anon key in [`config.js`](config.js). Full steps: [docs/05-admin-setup.md](docs/05-admin-setup.md).
- **Locally:** `python3 -m http.server 8000` in this folder, then open http://localhost:8000.

## Documentation

1. [Start here](docs/01-start-here.md): what a CRM is and how everything connects
2. [Glossary](docs/02-glossary.md): every sales, marketing and service term, in plain English
3. [How to](docs/03-how-to.md): step-by-step workflows
4. [Daily and weekly routines](docs/04-routines.md)
5. [Admin and setup](docs/05-admin-setup.md)

## Structure

```
index.html              app shell, brand tokens
config.js               Supabase URL + anon key (empty = demo mode)
assets/js/access.js     Salesforce-style permission rules (shared with the database)
assets/js/store.js      data layer: Supabase (cloud) or localStorage (demo)
assets/js/app.js        the CRM: records, pages, flows, reports
assets/js/seed.js       sample data for new organisations
assets/css/app.css      styles
supabase/schema.sql     tables, row-level security, functions
supabase/functions/     Edge Functions: invite-user (invitations), platform-admin (super-admin console)
docs/                   user documentation (also shown in the app under Learn)
```

Brand: edMotion Primary Blue `#0077E3`, white, Montserrat.

## Design principles

The interface follows Brent Dykes' *Effective Data Storytelling*: **data + narrative + visuals**. Styles live in `assets/css/swd.css` (clean base: decluttered tables, direct labels) and `assets/css/dykes.css` (the storytelling layer: brand colour, cards, hero banners, callouts).

- **Story arc on the key pages.** Home and Marketing Home open with a blue hero that sets the scene (the headline number and what it means). Below it, "What stands out" gives the aha moment, for example how close the deals due this quarter would take you to target. "What to do next" lists numbered actions with links. The supporting charts and tables follow under "The details behind it".
- **Every report ends in an action.** The headline is the finding ("The largest share is Negotiate: ₦8.40M, 38% of the total"), and a Next step bar suggests what to do, with a button to the right list.
- **Visuals point at the insight.** Context bars are a light brand tint, the insight bar is full blue and annotated "biggest". Trends use a line with the latest value labelled; progress to target uses a bullet bar with a gold target marker. Ties are never highlighted.
- **Narrative beside every number.** Each tile leads with a sentence explaining the "so what"; the plain label sits above it in small blue capitals.
- **Brand presence.** edMotion Blue sidebar and hero banners, Montserrat throughout, one warm gold accent kept for the aha moment.
