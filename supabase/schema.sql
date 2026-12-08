-- edMotion CRM database schema for Supabase.
-- Run in your Supabase project: Dashboard > SQL Editor > New query > paste > Run.
-- Safe to run again: it creates what is missing and upgrades older versions in place.
--
-- Multi-tenancy
--   orgs         one row per organisation (tenant), with its Organization-Wide Defaults (sharing)
--   org_members  users of an org: profile (System Administrator / Standard User), role, Marketing User
--   org_roles    the role hierarchy of an org
--   invites      pending invitations by email; accepted automatically when that email signs in
--   records      every CRM record as JSON, tagged with org_id
--
-- Security model
--   Profiles     System Administrator: sees and changes everything, runs Setup.
--                Standard User: Read/Create/Edit/Delete on leads, accounts, contacts, opportunities,
--                invoices, knowledge, activities; Read/Create/Edit on cases; Read on campaigns,
--                products, price books, quick text. Marketing User adds full campaign rights.
--   Role hierarchy  users get full access to records owned by users in roles below theirs.
--   Organization-Wide Defaults  per object: Private, Public Read Only, Public Read/Write, ...
-- The same rules run in the browser (assets/js/access.js) so buttons match what the database allows.

create extension if not exists pgcrypto;

create table if not exists public.orgs (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 120),
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.orgs add column if not exists sharing jsonb not null default '{}'::jsonb;
alter table public.orgs drop constraint if exists orgs_visibility_check;
alter table public.orgs drop column if exists visibility;

-- Invitation-only access: organisation status and edMotion platform administrators
alter table public.orgs add column if not exists status text not null default 'active';
alter table public.orgs drop constraint if exists orgs_status_check;
alter table public.orgs add constraint orgs_status_check check (status in ('active','suspended'));

create table if not exists public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text,
  added_at timestamptz not null default now()
);
-- Emails that become platform administrators as soon as their account exists
create table if not exists public.platform_admin_emails (email text primary key);
insert into public.platform_admin_emails(email) values ('byron.neji@gmail.com') on conflict do nothing;
insert into public.platform_admins(user_id, email)
  select u.id, lower(u.email) from auth.users u join public.platform_admin_emails e on lower(u.email) = lower(e.email)
  on conflict do nothing;

create or replace function public.grant_platform_admin() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from platform_admin_emails where lower(email) = lower(new.email)) then
    insert into platform_admins(user_id, email) values (new.id, lower(new.email)) on conflict do nothing;
  end if;
  return new;
end $$;
drop trigger if exists on_auth_user_created_platform on auth.users;
create trigger on_auth_user_created_platform after insert on auth.users for each row execute function public.grant_platform_admin();

create table if not exists public.org_roles (
  org_id uuid not null references public.orgs(id) on delete cascade,
  id text not null,
  name text not null check (length(name) between 1 and 80),
  parent_id text,
  primary key (org_id, id)
);

create table if not exists public.org_members (
  org_id uuid not null references public.orgs(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text,
  email text,
  joined_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index if not exists org_members_user_idx on public.org_members(user_id);
alter table public.org_members add column if not exists profile text not null default 'Standard User';
alter table public.org_members add column if not exists role_id text;
alter table public.org_members add column if not exists marketing_user boolean not null default false;
alter table public.org_members add column if not exists active boolean not null default true;
alter table public.org_members add column if not exists quota numeric check (quota is null or quota >= 0);  -- personal quarterly revenue target
alter table public.org_members add column if not exists digest boolean not null default true;  -- weekly prospecting email; each person can switch theirs off
-- upgrade from the older owner/admin/manager/member roles: remove old rules that depend on the old columns
drop policy if exists members_delete on public.org_members;
drop policy if exists members_update on public.org_members;
drop policy if exists orgs_delete on public.orgs;
drop trigger if exists members_guard on public.org_members;
do $$ begin
  if to_regclass('public.records') is not null then
    drop policy if exists records_all on public.records;
    drop policy if exists records_select on public.records;
    drop policy if exists records_insert on public.records;
    drop policy if exists records_update on public.records;
    drop policy if exists records_delete on public.records;
  end if;
end $$;
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema='public' and table_name='org_members' and column_name='role') then
    update public.org_members set profile = 'System Administrator' where role in ('owner','admin');
    drop trigger if exists members_guard on public.org_members;
    alter table public.org_members drop column role;
  end if;
end $$;
alter table public.org_members drop constraint if exists org_members_profile_check;
alter table public.org_members add constraint org_members_profile_check check (profile in ('System Administrator','Standard User'));

create table if not exists public.invites (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs(id) on delete cascade,
  email text not null,
  invited_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (org_id, email)
);
alter table public.invites add column if not exists profile text not null default 'Standard User';
alter table public.invites add column if not exists role_id text;
alter table public.invites add column if not exists marketing_user boolean not null default false;
alter table public.invites add column if not exists full_name text;  -- so emails and the app can greet people by name
alter table public.invites drop column if exists role;
alter table public.invites drop constraint if exists invites_profile_check;
alter table public.invites add constraint invites_profile_check check (profile in ('System Administrator','Standard User'));

create table if not exists public.records (
  org_id uuid not null references public.orgs(id) on delete cascade,
  coll text not null,
  id text not null,
  data jsonb not null default '{}'::jsonb,
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid(),
  primary key (org_id, coll, id)
);
create index if not exists records_org_idx on public.records(org_id) where not deleted;

create or replace function public.touch_record() returns trigger language plpgsql set search_path = public as $$
begin new.updated_at := now(); new.updated_by := auth.uid(); return new; end $$;
drop trigger if exists records_touch on public.records;
create trigger records_touch before insert or update on public.records for each row execute function public.touch_record();

-- ---------- helpers ----------
drop policy if exists records_select on public.records;
drop function if exists public.sees_all(uuid);
drop function if exists public.can_see(uuid, text, jsonb);

create or replace function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from platform_admins where user_id = auth.uid()) $$;

-- Members of a suspended organisation lose access until it is reactivated
create or replace function public.is_member(o uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from org_members m join orgs g on g.id = m.org_id
                 where m.org_id = o and m.user_id = auth.uid() and m.active and g.status = 'active') $$;

create or replace function public.is_admin(o uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from org_members m join orgs g on g.id = m.org_id
                 where m.org_id = o and m.user_id = auth.uid() and m.active and m.profile = 'System Administrator' and g.status = 'active') $$;

-- Default sharing, as configured for the edMotion org
create or replace function public.owd_default(k text) returns text language sql immutable set search_path = public as $$
  select case k
    when 'lead' then 'Public Read/Write/Transfer' when 'account' then 'Public Read/Write'
    when 'contact' then 'Controlled by Parent' when 'opp' then 'Public Read/Write'
    when 'case' then 'Public Read/Write/Transfer' when 'campaign' then 'Public Full Access'
    when 'activity' then 'Private' when 'calendar' then 'Hide Details and Add Events'
    when 'pricebook' then 'Use' when 'product' then 'Public Read/Write'
    when 'invoice' then 'Public Read/Write' when 'quicktext' then 'Private'
    when 'article' then 'Public Read/Write' else null end $$;

-- Standard User profile object permissions
create or replace function public.obj_perms(prof text, mkt boolean, c text) returns text language sql immutable set search_path = public as $$
  select case when prof = 'System Administrator' then 'CRED'
    when c in ('campaign','segment') and mkt then 'CRED'
    else coalesce((select p from (values
      ('lead','CRED'),('account','CRED'),('contact','CRED'),('opp','CRED'),('case','CRE'),
      ('campaign','R'),('segment','R'),('product','R'),('pricebook','R'),('article','CRED'),
      ('quicktext','R'),('invoice','CRED'),('task','CRED'),('event','CRED'),('settings','R'),('member','R'),('listview','CRED'),('emailtpl','CRED'),('mysig','CRED'),('ptarget','CRED')
    ) as t(k, p) where k = c), 'R') end $$;

-- Is the record owner in a role below mine?
create or replace function public.role_is_above(o uuid, my_role text, owner_id text) returns boolean
language sql stable security definer set search_path = public as $$
  with recursive up(id, parent_id, depth) as (
    select r.id, r.parent_id, 0 from org_roles r
      join org_members m on m.org_id = r.org_id and m.role_id = r.id
     where r.org_id = o and m.user_id::text = owner_id
    union all
    select r.id, r.parent_id, up.depth + 1 from org_roles r join up on r.id = up.parent_id
     where r.org_id = o and up.depth < 50
  )
  select my_role is not null and exists (select 1 from up where parent_id = my_role) $$;

-- 0 none, 1 read, 2 read/edit, 3 read/edit/transfer, 4 full access
create or replace function public.access_level(o uuid, c text, d jsonb, depth integer default 0) returns integer
language plpgsql stable security definer set search_path = public as $$
declare m record; own text; k text; v text; hier boolean; pdata jsonb; pc text; pid text; pl integer; sh jsonb;
begin
  if not is_member(o) then return 0; end if;
  select * into m from org_members where org_id = o and user_id = auth.uid() and active;
  if m.profile = 'System Administrator' then return 4; end if;
  own := coalesce(nullif(d->>'owner',''), d->>'createdBy', '');
  if own <> '' and own = auth.uid()::text then return 4; end if;
  -- list views: private to their owner (handled above) unless an admin shared them with all users
  if c = 'listview' then return case when d->>'share' = 'all' then 1 else 0 end; end if;
  k := case when c in ('task','event') then 'activity' else c end;
  select sharing into sh from orgs where id = o;
  hier := case when k = 'article' then coalesce((sh->>'articleHierarchy')::boolean, true) else true end;
  if hier and own <> '' and role_is_above(o, m.role_id, own) then return 4; end if;
  if owd_default(k) is null then
    if c in ('settings','member') then return 1; end if;
    return case when c = 'segment' and m.marketing_user then 2 else 1 end;
  end if;
  v := coalesce(sh->>k, owd_default(k));
  if k = 'contact' and v = 'Controlled by Parent' then
    if coalesce(d->>'accountId','') = '' or depth > 3 then return 0; end if;
    select data into pdata from records where org_id = o and coll = 'account' and id = d->>'accountId' and not deleted;
    if not found then return 0; end if;
    return access_level(o, 'account', pdata, depth + 1);
  end if;
  if k = 'activity' then
    if coalesce(d->>'rel','') = '' or depth > 3 then return 0; end if;
    pc := split_part(d->>'rel', ':', 1); pid := split_part(d->>'rel', ':', 2);
    select data into pdata from records where org_id = o and coll = pc and id = pid and not deleted;
    if not found then return 0; end if;
    pl := access_level(o, pc, pdata, depth + 1);
    return case when v = 'Private' then least(pl, 1) else pl end;
  end if;
  return case v when 'Private' then 0 when 'Public Read Only' then 1 when 'Public Read/Write' then 2
    when 'Public Read/Write/Transfer' then 3 when 'Public Full Access' then 4
    when 'No Access' then 0 when 'View Only' then 1 when 'Use' then 1 else 0 end;
end $$;

-- ---------- functions the app calls ----------
create or replace function public.create_org(org_name text, member_name text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare new_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not is_platform_admin() then raise exception 'Only edMotion platform administrators can create organisations.'; end if;
  -- a repeated click within a minute returns the organisation just created instead of making a copy
  select id into new_id from orgs where created_by = auth.uid() and lower(name) = lower(org_name) and created_at > now() - interval '1 minute' order by created_at limit 1;
  if new_id is not null then return new_id; end if;
  insert into orgs(name, created_by) values (org_name, auth.uid()) returning id into new_id;
  insert into org_members(org_id, user_id, profile, display_name, email, marketing_user)
    values (new_id, auth.uid(), 'System Administrator', member_name, (select email from auth.users where id = auth.uid()), true);
  return new_id;
end $$;

create or replace function public.accept_invites(member_name text default null) returns integer
language plpgsql security definer set search_path = public as $$
declare my_email text; n integer := 0; inv record;
begin
  select lower(email) into my_email from auth.users where id = auth.uid();
  if my_email is null then return 0; end if;
  for inv in select * from invites where lower(email) = my_email loop
    insert into org_members(org_id, user_id, profile, role_id, marketing_user, display_name, email)
      values (inv.org_id, auth.uid(), inv.profile, inv.role_id, inv.marketing_user, coalesce(nullif(trim(member_name), ''), inv.full_name), my_email)
      on conflict (org_id, user_id) do nothing;
    delete from invites where id = inv.id;
    n := n + 1;
  end loop;
  return n;
end $$;

-- Save records, applying profile permissions and record access.
create or replace function public.put_records(o uuid, items jsonb) returns integer
language plpgsql security definer set search_path = public as $$
declare it jsonb; ex record; m record; c text; p text; lvl integer; del boolean; n integer := 0;
begin
  if not is_member(o) then raise exception 'You are not a member of this organisation'; end if;
  select * into m from org_members where org_id = o and user_id = auth.uid() and active;
  for it in select * from jsonb_array_elements(items) loop
    c := it->>'coll';
    del := coalesce((it->>'deleted')::boolean, false);
    select * into ex from records where org_id = o and coll = c and id = it->>'id';
    if m.profile <> 'System Administrator' then
      p := obj_perms(m.profile, m.marketing_user, c);
      if c in ('settings','member') then raise exception 'Only a System Administrator can change this.'; end if;
      if c = 'listview' and coalesce(it->'data'->>'share','') = 'all' then raise exception 'Only a System Administrator can share a list view with all users.'; end if;
      if not found or ex.deleted then
        if del then continue; end if;
        if position('C' in p) = 0 then raise exception 'Your profile does not allow you to create this kind of record.'; end if;
      else
        lvl := access_level(o, c, ex.data);
        if del then
          if position('D' in p) = 0 then raise exception 'Your profile does not allow deleting this kind of record.'; end if;
          if lvl < 4 then raise exception 'Only the owner, someone above them in the role hierarchy, or an administrator can delete this record.'; end if;
        else
          if position('E' in p) = 0 then raise exception 'Your profile does not allow editing this kind of record.'; end if;
          if lvl < 2 then raise exception 'You have read-only access to this record.'; end if;
          if coalesce(it->'data'->>'owner','') <> coalesce(ex.data->>'owner','') and lvl < 3 then
            raise exception 'Only the owner, someone above them in the role hierarchy, or an administrator can change the owner.';
          end if;
        end if;
      end if;
    end if;
    insert into records(org_id, coll, id, data, deleted)
      values (o, c, it->>'id', case when del then '{}'::jsonb else coalesce(it->'data', '{}'::jsonb) end, del)
      on conflict (org_id, coll, id) do update set data = excluded.data, deleted = excluded.deleted;
    n := n + 1;
  end loop;
  return n;
end $$;

-- Platform console (edMotion staff only)
create or replace function public.platform_orgs() returns table(id uuid, name text, status text, created_at timestamptz, users bigint, admins text, pending_invites bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_platform_admin() then raise exception 'Only edMotion platform administrators can see this.'; end if;
  return query
    select g.id, g.name, g.status, g.created_at,
      (select count(*) from org_members m where m.org_id = g.id and m.active),
      (select string_agg(coalesce(m.email, ''), ', ') from org_members m where m.org_id = g.id and m.profile = 'System Administrator' and m.active),
      (select count(*) from invites i where i.org_id = g.id)
    from orgs g order by g.created_at desc;
end $$;

create or replace function public.platform_set_status(o uuid, new_status text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_platform_admin() then raise exception 'Only edMotion platform administrators can do this.'; end if;
  update orgs set status = new_status where id = o;
end $$;

-- Platform settings (super-admin console)
--   platform_settings: values the console manages; rows marked is_public (e.g. the Turnstile site key)
--                      can be read by the sign-in page before anyone signs in.
--   platform_secrets:  values only the platform-admin Edge Function can read (row-level security on, no policies).
create table if not exists public.platform_settings (
  key text primary key,
  value text,
  is_public boolean not null default false,
  updated_at timestamptz not null default now()
);
create table if not exists public.platform_secrets (
  key text primary key,
  value text,
  updated_at timestamptz not null default now()
);

-- Emails sent from records through Resend (written only by the send-email function).
-- Used for the per-person daily limit and as an audit trail; System Administrators can read their org's.
create table if not exists public.email_log (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.orgs(id) on delete cascade,
  user_id uuid not null,
  to_list text not null,
  subject text,
  rel text,
  provider_id text,
  sent_at timestamptz not null default now()
);
create index if not exists email_log_user_sent on public.email_log(user_id, sent_at);

-- One weekly digest per person per week (written only by the weekly-digest function).
create table if not exists public.digest_log (
  org_id uuid not null references public.orgs(id) on delete cascade,
  user_id uuid not null,
  week text not null,
  sent_at timestamptz not null default now(),
  primary key (org_id, user_id, week)
);

-- ---------- row-level security ----------
alter table public.platform_admins enable row level security;
alter table public.platform_admin_emails enable row level security;
drop policy if exists platform_admins_self on public.platform_admins;
create policy platform_admins_self on public.platform_admins for select using (user_id = auth.uid() or is_platform_admin());
drop policy if exists platform_admin_emails_read on public.platform_admin_emails;
create policy platform_admin_emails_read on public.platform_admin_emails for select using (is_platform_admin());
alter table public.platform_settings enable row level security;
alter table public.platform_secrets enable row level security;
drop policy if exists platform_settings_read on public.platform_settings;
create policy platform_settings_read on public.platform_settings for select using (is_public);
drop policy if exists platform_settings_admin_read on public.platform_settings;
create policy platform_settings_admin_read on public.platform_settings for select to authenticated using (is_platform_admin());
drop policy if exists platform_settings_write on public.platform_settings;
create policy platform_settings_write on public.platform_settings for all to authenticated using (is_platform_admin()) with check (is_platform_admin());
revoke all on public.platform_secrets from anon, authenticated;
alter table public.digest_log enable row level security;
revoke all on public.digest_log from anon, authenticated;
alter table public.email_log enable row level security;
revoke all on public.email_log from anon;
grant select on public.email_log to authenticated;
drop policy if exists email_log_read on public.email_log;
create policy email_log_read on public.email_log for select to authenticated using (is_admin(org_id) or user_id = auth.uid());
alter table public.orgs enable row level security;
alter table public.org_members enable row level security;
alter table public.org_roles enable row level security;
alter table public.invites enable row level security;
alter table public.records enable row level security;

drop policy if exists orgs_select on public.orgs;
create policy orgs_select on public.orgs for select using (is_member(id));
drop policy if exists orgs_update on public.orgs;
create policy orgs_update on public.orgs for update using (is_admin(id));
drop policy if exists orgs_delete on public.orgs;
create policy orgs_delete on public.orgs for delete using (is_admin(id));

drop policy if exists members_select on public.org_members;
create policy members_select on public.org_members for select using (is_member(org_id) or user_id = auth.uid());
drop policy if exists members_update on public.org_members;
create policy members_update on public.org_members for update using (is_admin(org_id) or user_id = auth.uid());
drop policy if exists members_delete on public.org_members;
create policy members_delete on public.org_members for delete using (is_admin(org_id) or user_id = auth.uid());

drop policy if exists roles_select on public.org_roles;
create policy roles_select on public.org_roles for select using (is_member(org_id));
drop policy if exists roles_write on public.org_roles;
create policy roles_write on public.org_roles for all using (is_admin(org_id)) with check (is_admin(org_id));

drop policy if exists invites_select on public.invites;
create policy invites_select on public.invites for select using (is_admin(org_id));
drop policy if exists invites_insert on public.invites;
create policy invites_insert on public.invites for insert with check (is_admin(org_id));
drop policy if exists invites_update on public.invites;
create policy invites_update on public.invites for update using (is_admin(org_id));
drop policy if exists invites_delete on public.invites;
create policy invites_delete on public.invites for delete using (is_admin(org_id));

drop policy if exists records_all on public.records;
create policy records_select on public.records for select to authenticated using (not deleted and access_level(org_id, coll, data) >= 1);
drop policy if exists records_insert on public.records;
drop policy if exists records_update on public.records;
drop policy if exists records_delete on public.records;
-- Writes go only through put_records(), which applies the permission rules.

-- Users can change their own name, but only a System Administrator can change profile, role,
-- Marketing User or active; and the last active System Administrator can't be removed or demoted.
create or replace function public.guard_member() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    if (new.profile, coalesce(new.role_id,''), new.marketing_user, new.active) is distinct from (old.profile, coalesce(old.role_id,''), old.marketing_user, old.active)
       and not is_admin(old.org_id) then
      raise exception 'Only a System Administrator can change profiles, roles or user settings';
    end if;
    -- personal target: admins set anyone's; a user may set their own unless the company turned that off
    if new.quota is distinct from old.quota and not is_admin(old.org_id) then
      if old.user_id <> auth.uid() or coalesce((select (r.data->>'selfGoals')::boolean from records r
           where r.org_id = old.org_id and r.coll = 'settings' and r.id = 'main' and not r.deleted), true) = false then
        raise exception 'Only a System Administrator can set this target';
      end if;
    end if;
    if old.profile = 'System Administrator' and (new.profile <> 'System Administrator' or not new.active)
       and not exists (select 1 from org_members where org_id = old.org_id and user_id <> old.user_id and profile = 'System Administrator' and active) then
      raise exception 'Keep at least one active System Administrator';
    end if;
    return new;
  else
    if old.profile = 'System Administrator'
       and exists (select 1 from orgs where id = old.org_id)
       and not exists (select 1 from org_members where org_id = old.org_id and user_id <> old.user_id and profile = 'System Administrator' and active) then
      raise exception 'Keep at least one active System Administrator';
    end if;
    return old;
  end if;
end $$;
drop trigger if exists members_guard on public.org_members;
create trigger members_guard before update or delete on public.org_members for each row execute function public.guard_member();
drop function if exists public.guard_role();
drop function if exists public.sees_all(uuid);

-- Live updates for records
do $$ begin
  alter publication supabase_realtime add table public.records;
exception when duplicate_object then null; end $$;

-- ---------- function privileges ----------

-- Clear every sample record in an organisation, whoever owns it or can see it (System Administrators only)
drop function if exists public.clear_sample(uuid);
create or replace function public.clear_sample(o uuid, u text default null) returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if not is_admin(o) then raise exception 'Only a System Administrator can clear sample data.'; end if;
  update records set data = '{}'::jsonb, deleted = true
    where org_id = o and not deleted and coalesce(data->>'sample','') = 'true'
      and (u is null or data->>'sampleFor' = u);
  get diagnostics n = row_count;
  return n;
end $$;

-- Nobody signed out may call these. Signed-in users may call only what the app needs; each function
-- checks the caller itself. Trigger functions are not callable through the API at all.
do $$
declare f text;
begin
  foreach f in array array[
    'public.is_member(uuid)','public.is_admin(uuid)','public.is_platform_admin()',
    'public.role_is_above(uuid,text,text)','public.access_level(uuid,text,jsonb,integer)',
    'public.create_org(text,text)','public.accept_invites(text)','public.put_records(uuid,jsonb)','public.clear_sample(uuid,text)',
    'public.platform_orgs()','public.platform_set_status(uuid,text)',
    'public.owd_default(text)','public.obj_perms(text,boolean,text)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array['public.touch_record()','public.guard_member()','public.grant_platform_admin()'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;

-- Company logos for email signatures: a public bucket; only an org's System Administrators can upload to its folder.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('brand', 'brand', true, 524288, array['image/png','image/jpeg','image/gif'])
  on conflict (id) do update set public = true, file_size_limit = 524288, allowed_mime_types = array['image/png','image/jpeg','image/gif'];
drop policy if exists brand_admin_insert on storage.objects;
create policy brand_admin_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'brand' and (public.is_admin(((storage.foldername(name))[1])::uuid) or public.is_platform_admin()));
drop policy if exists brand_admin_select on storage.objects;
create policy brand_admin_select on storage.objects for select to authenticated
  using (bucket_id = 'brand' and (public.is_admin(((storage.foldername(name))[1])::uuid) or public.is_platform_admin()));
drop policy if exists brand_admin_update on storage.objects;
create policy brand_admin_update on storage.objects for update to authenticated
  using (bucket_id = 'brand' and (public.is_admin(((storage.foldername(name))[1])::uuid) or public.is_platform_admin()));
drop policy if exists brand_admin_delete on storage.objects;
create policy brand_admin_delete on storage.objects for delete to authenticated
  using (bucket_id = 'brand' and (public.is_admin(((storage.foldername(name))[1])::uuid) or public.is_platform_admin()));

-- ---------- Record history, reset and revert (Super Admin → Data Recovery) ----------
-- Every saved version of every record is kept in record_history, so an organisation can be put back
-- to how it was at any moment since its history began. Reverts and resets are themselves saved as new
-- versions, so they can be undone too. Only platform administrators can use these, and only with the
-- details of a written request from one of the organisation's System Administrators.
create table if not exists public.record_history (
  hid bigserial primary key,
  org_id uuid not null references public.orgs(id) on delete cascade,
  coll text not null,
  id text not null,
  data jsonb not null,
  deleted boolean not null default false,
  changed_at timestamptz not null default now(),
  changed_by uuid
);
create index if not exists record_history_lookup on public.record_history(org_id, coll, id, changed_at desc);
alter table public.record_history enable row level security;

create table if not exists public.history_start (
  org_id uuid primary key references public.orgs(id) on delete cascade,
  started_at timestamptz not null default now()
);
alter table public.history_start enable row level security;

create table if not exists public.platform_actions (
  id bigserial primary key,
  org_id uuid references public.orgs(id) on delete set null,
  org_name text,
  action text not null,
  detail jsonb not null default '{}'::jsonb,
  request jsonb not null default '{}'::jsonb,
  done_by uuid default auth.uid(),
  done_by_email text,
  done_at timestamptz not null default now()
);
alter table public.platform_actions enable row level security;

create or replace function public.log_record_version() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.data is not distinct from old.data and new.deleted = old.deleted then return new; end if;
  insert into record_history(org_id, coll, id, data, deleted, changed_at, changed_by)
    values (new.org_id, new.coll, new.id, new.data, new.deleted, new.updated_at, new.updated_by);
  return new;
end $$;
drop trigger if exists records_history on public.records;
create trigger records_history after insert or update on public.records for each row execute function public.log_record_version();

-- First run: record the current state of every organisation as its starting point.
do $$
begin
  insert into history_start(org_id, started_at) select id, now() from orgs on conflict do nothing;
  insert into record_history(org_id, coll, id, data, deleted, changed_at, changed_by)
    select r.org_id, r.coll, r.id, r.data, r.deleted, least(r.updated_at, now()), r.updated_by from records r
    where not exists (select 1 from record_history h where h.org_id = r.org_id and h.coll = r.coll and h.id = r.id);
end $$;
create or replace function public.org_history_start() returns trigger language plpgsql security definer set search_path = public as $$
begin insert into history_start(org_id, started_at) values (new.id, now()) on conflict do nothing; return new; end $$;
drop trigger if exists orgs_history_start on public.orgs;
create trigger orgs_history_start after insert on public.orgs for each row execute function public.org_history_start();

-- The written request: who asked (must be one of the org's active System Administrators), when, and what it says.
create or replace function public.check_written_request(o uuid, req jsonb) returns void language plpgsql stable security definer set search_path = public as $$
begin
  if coalesce(trim(req->>'name'), '') = '' or coalesce(trim(req->>'email'), '') = '' or coalesce(trim(req->>'date'), '') = ''
     or length(coalesce(trim(req->>'text'), '')) < 20 then
    raise exception 'Fill in the written request: who sent it, their email, the date, and the request itself (at least 20 characters).';
  end if;
  if not exists (select 1 from org_members m where m.org_id = o and m.active and m.profile = 'System Administrator'
                 and lower(m.email) = lower(trim(req->>'email'))) then
    raise exception 'The request must come from one of this organisation''s active System Administrators. % is not one.', req->>'email';
  end if;
end $$;

create or replace function public.platform_history_info(o uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not is_platform_admin() then raise exception 'Only edMotion platform administrators can see this.'; end if;
  return jsonb_build_object(
    'started', (select coalesce(s.started_at, g.created_at) from orgs g left join history_start s on s.org_id = g.id where g.id = o),
    'records', (select count(*) from records where org_id = o and not deleted),
    'versions', (select count(*) from record_history where org_id = o),
    'admins', (select coalesce(jsonb_agg(m.email order by m.email), '[]'::jsonb) from org_members m where m.org_id = o and m.active and m.profile = 'System Administrator'),
    'actions', (select coalesce(jsonb_agg(jsonb_build_object('action', a.action, 'detail', a.detail, 'request', a.request, 'by', a.done_by_email, 'at', a.done_at) order by a.done_at desc), '[]'::jsonb)
                from (select * from platform_actions where org_id = o order by done_at desc limit 20) a));
end $$;

-- What a revert to "at" would change, without changing anything.
create or replace function public.platform_restore_preview(o uuid, at timestamptz) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare st timestamptz; n_change integer; n_remove integer; n_back integer;
begin
  if not is_platform_admin() then raise exception 'Only edMotion platform administrators can do this.'; end if;
  select coalesce(s.started_at, g.created_at) into st from orgs g left join history_start s on s.org_id = g.id where g.id = o;
  if at < st then raise exception 'History for this organisation starts on %. Choose a later date.', to_char(st, 'DD Mon YYYY HH24:MI'); end if;
  if at > now() then raise exception 'Choose a date in the past.'; end if;
  with t as (select distinct on (coll, id) coll, id, data, deleted from record_history where org_id = o and changed_at <= at order by coll, id, changed_at desc, hid desc)
  select count(*) filter (where not r.deleted and not t.deleted and r.data is distinct from t.data),
         count(*) filter (where t.deleted and not r.deleted),
         count(*) filter (where r.deleted and not t.deleted)
    into n_change, n_remove, n_back from records r join t on t.coll = r.coll and t.id = r.id where r.org_id = o;
  n_remove := n_remove + (select count(*) from records r where r.org_id = o and not r.deleted
    and not exists (select 1 from record_history h where h.org_id = o and h.coll = r.coll and h.id = r.id and h.changed_at <= at));
  return jsonb_build_object('changed', n_change, 'removed', n_remove, 'brought_back', n_back);
end $$;

create or replace function public.platform_restore_org(o uuid, at timestamptz, req jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare pv jsonb;
begin
  if not is_platform_admin() then raise exception 'Only edMotion platform administrators can do this.'; end if;
  perform check_written_request(o, req);
  pv := platform_restore_preview(o, at);
  create temp table if not exists _restore_target (coll text, id text, data jsonb, deleted boolean) on commit drop;
  delete from _restore_target;
  insert into _restore_target select distinct on (coll, id) coll, id, data, deleted from record_history
    where org_id = o and changed_at <= at order by coll, id, changed_at desc, hid desc;
  update records r set data = t.data, deleted = t.deleted from _restore_target t
    where r.org_id = o and r.coll = t.coll and r.id = t.id and (r.data is distinct from t.data or r.deleted <> t.deleted);
  update records r set data = '{}'::jsonb, deleted = true where r.org_id = o and not r.deleted
    and not exists (select 1 from _restore_target t where t.coll = r.coll and t.id = r.id);
  insert into platform_actions(org_id, org_name, action, detail, request, done_by_email)
    values (o, (select name from orgs where id = o), 'revert', pv || jsonb_build_object('to', at), req, (select email from auth.users where id = auth.uid()));
  return pv;
end $$;

create or replace function public.platform_reset_org(o uuid, keep_settings boolean, req jsonb) returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if not is_platform_admin() then raise exception 'Only edMotion platform administrators can do this.'; end if;
  perform check_written_request(o, req);
  update records set data = '{}'::jsonb, deleted = true
    where org_id = o and not deleted and (not keep_settings or coll not in ('settings', 'emailtpl', 'quicktext', 'mysig'));
  get diagnostics n = row_count;
  insert into platform_actions(org_id, org_name, action, detail, request, done_by_email)
    values (o, (select name from orgs where id = o), 'reset', jsonb_build_object('removed', n, 'kept_settings', keep_settings), req, (select email from auth.users where id = auth.uid()));
  return n;
end $$;

do $$
declare f text;
begin
  foreach f in array array['public.platform_history_info(uuid)','public.platform_restore_preview(uuid,timestamptz)',
    'public.platform_restore_org(uuid,timestamptz,jsonb)','public.platform_reset_org(uuid,boolean,jsonb)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array['public.log_record_version()','public.org_history_start()','public.check_written_request(uuid,jsonb)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;
