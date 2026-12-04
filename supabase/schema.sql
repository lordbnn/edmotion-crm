-- edMotion CRM database schema for Supabase.
-- Run this once in your Supabase project: Dashboard > SQL Editor > New query > paste > Run.
-- It is safe to run again; it only creates what is missing.
--
-- Multi-tenancy model
--   orgs         one row per organisation (tenant)
--   org_members  who belongs to which org, with a role: owner, admin, manager or member
--   invites      pending invitations by email; accepted automatically when that email signs in
--   records      every CRM record (lead, account, opportunity, case ...) as JSON, tagged with org_id
-- Row-level security makes sure a signed-in user can only see and change rows of orgs they belong to.

create extension if not exists pgcrypto;

create table if not exists public.orgs (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 120),
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

create table if not exists public.org_members (
  org_id uuid not null references public.orgs(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner','admin','manager','member')),
  display_name text,
  email text,
  joined_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index if not exists org_members_user_idx on public.org_members(user_id);

create table if not exists public.invites (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs(id) on delete cascade,
  email text not null,
  role text not null default 'member' check (role in ('admin','manager','member')),
  invited_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (org_id, email)
);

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
-- Upgrades for databases created by an earlier version of this file
alter table public.orgs add column if not exists visibility text not null default 'team';
alter table public.orgs drop constraint if exists orgs_visibility_check;
alter table public.orgs add constraint orgs_visibility_check check (visibility in ('team','own'));
alter table public.org_members drop constraint if exists org_members_role_check;
alter table public.org_members add constraint org_members_role_check check (role in ('owner','admin','manager','member'));
alter table public.invites drop constraint if exists invites_role_check;
alter table public.invites add constraint invites_role_check check (role in ('admin','manager','member'));

create index if not exists records_org_idx on public.records(org_id) where not deleted;

create or replace function public.touch_record() returns trigger language plpgsql as $$
begin new.updated_at := now(); new.updated_by := auth.uid(); return new; end $$;
drop trigger if exists records_touch on public.records;
create trigger records_touch before insert or update on public.records for each row execute function public.touch_record();

-- Helpers (security definer so policies can call them without recursion)
create or replace function public.is_member(o uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from org_members where org_id = o and user_id = auth.uid()) $$;

create or replace function public.is_admin(o uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from org_members where org_id = o and user_id = auth.uid() and role in ('owner','admin')) $$;

-- Owners, admins and managers see every record in the org
create or replace function public.sees_all(o uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from org_members where org_id = o and user_id = auth.uid() and role in ('owner','admin','manager')) $$;

-- Record visibility.
--   orgs.visibility = 'team': every member sees every record.
--   orgs.visibility = 'own' : members (reps) see only records they own, records with no owner,
--                             and shared reference data (products, price books, knowledge, quick text,
--                             segments, settings). Owners, admins and managers still see everything.
create or replace function public.can_see(o uuid, c text, d jsonb) returns boolean
language sql stable security definer set search_path = public as $$
  select is_member(o) and (
    sees_all(o)
    or (select visibility from orgs where id = o) = 'team'
    or c not in ('lead','account','contact','opp','case','campaign','task','event','invoice')
    or coalesce(d->>'owner','') = ''
    or d->>'owner' = auth.uid()::text
  ) $$;

-- Create an organisation and make the caller its owner
create or replace function public.create_org(org_name text, member_name text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare new_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  insert into orgs(name, created_by) values (org_name, auth.uid()) returning id into new_id;
  insert into org_members(org_id, user_id, role, display_name, email)
    values (new_id, auth.uid(), 'owner', member_name, (select email from auth.users where id = auth.uid()));
  return new_id;
end $$;

-- Accept every pending invite for the caller's email
create or replace function public.accept_invites(member_name text default null) returns integer
language plpgsql security definer set search_path = public as $$
declare my_email text; n integer := 0; inv record;
begin
  select lower(email) into my_email from auth.users where id = auth.uid();
  if my_email is null then return 0; end if;
  for inv in select * from invites where lower(email) = my_email loop
    insert into org_members(org_id, user_id, role, display_name, email)
      values (inv.org_id, auth.uid(), inv.role, member_name, my_email)
      on conflict (org_id, user_id) do nothing;
    delete from invites where id = inv.id;
    n := n + 1;
  end loop;
  return n;
end $$;

alter table public.orgs enable row level security;
alter table public.org_members enable row level security;
alter table public.invites enable row level security;
alter table public.records enable row level security;

drop policy if exists orgs_select on public.orgs;
create policy orgs_select on public.orgs for select using (is_member(id));
drop policy if exists orgs_update on public.orgs;
create policy orgs_update on public.orgs for update using (is_admin(id));
drop policy if exists orgs_delete on public.orgs;
create policy orgs_delete on public.orgs for delete using (exists (select 1 from public.org_members m where m.org_id = orgs.id and m.user_id = auth.uid() and m.role = 'owner'));

drop policy if exists members_select on public.org_members;
create policy members_select on public.org_members for select using (is_member(org_id));
drop policy if exists members_update on public.org_members;
create policy members_update on public.org_members for update using (is_admin(org_id) or user_id = auth.uid());
drop policy if exists members_delete on public.org_members;
create policy members_delete on public.org_members for delete using ((is_admin(org_id) or user_id = auth.uid()) and role <> 'owner');

drop policy if exists invites_select on public.invites;
create policy invites_select on public.invites for select using (is_admin(org_id));
drop policy if exists invites_insert on public.invites;
create policy invites_insert on public.invites for insert with check (is_admin(org_id));
drop policy if exists invites_update on public.invites;
create policy invites_update on public.invites for update using (is_admin(org_id));
drop policy if exists invites_delete on public.invites;
create policy invites_delete on public.invites for delete using (is_admin(org_id));

drop policy if exists records_all on public.records;
drop policy if exists records_select on public.records;
create policy records_select on public.records for select using (can_see(org_id, coll, data));
drop policy if exists records_insert on public.records;
create policy records_insert on public.records for insert with check (is_member(org_id));
drop policy if exists records_update on public.records;
create policy records_update on public.records for update using (can_see(org_id, coll, data)) with check (is_member(org_id));
drop policy if exists records_delete on public.records;
create policy records_delete on public.records for delete using (is_admin(org_id));

-- Save records. Checks access itself, so a rep in Private mode can hand a record to a colleague
-- (a plain upsert would be refused because the new owner's row is not visible to the rep).
create or replace function public.put_records(o uuid, items jsonb) returns integer
language plpgsql security definer set search_path = public as $$
declare it jsonb; ex record; n integer := 0;
begin
  if not is_member(o) then raise exception 'You are not a member of this organisation'; end if;
  for it in select * from jsonb_array_elements(items) loop
    select * into ex from records where org_id = o and coll = it->>'coll' and id = it->>'id';
    if found and not ex.deleted and not can_see(o, ex.coll, ex.data) then
      raise exception 'You do not have access to this record';
    end if;
    insert into records(org_id, coll, id, data, deleted)
      values (o, it->>'coll', it->>'id', coalesce(it->'data', '{}'::jsonb), coalesce((it->>'deleted')::boolean, false))
      on conflict (org_id, coll, id) do update set data = excluded.data, deleted = excluded.deleted;
    n := n + 1;
  end loop;
  return n;
end $$;

-- A member may only change their own display name, not their role
create or replace function public.guard_role() returns trigger language plpgsql as $$
begin
  if new.role <> old.role and not is_admin(old.org_id) then raise exception 'Only admins can change roles'; end if;
  if old.role = 'owner' and new.role <> 'owner' then raise exception 'The owner role cannot be changed'; end if;
  if new.role = 'owner' and old.role <> 'owner' then raise exception 'There is only one owner'; end if;
  return new;
end $$;
drop trigger if exists members_guard on public.org_members;
create trigger members_guard before update on public.org_members for each row execute function public.guard_role();

-- Live updates for records
do $$ begin
  alter publication supabase_realtime add table public.records;
exception when duplicate_object then null; end $$;
