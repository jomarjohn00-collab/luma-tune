-- =====================================================================================================
-- LUMA TUNE V4.0 — Supabase schema (free app, no subscriptions). Run in the Supabase SQL editor.
-- Idempotent: safe to run again on a V3 or V4 database (tested by running it twice in CI-style tests).
--
-- !! BEFORE RUNNING: confirm the owner email below is an inbox you control. Whoever VERIFIES this exact
-- !! address first (while no owner exists) is promoted to owner BY THE DATABASE (never by the frontend).
-- =====================================================================================================
create extension if not exists pgcrypto;

-- ---------- private configuration (no client access at all) ----------
create table if not exists app_config (key text primary key, value text);
insert into app_config values ('owner_email', 'jomarjohn00@gmail.com') on conflict (key) do nothing;
insert into app_config values ('schema_version', '4.1.1') on conflict (key) do update set value = excluded.value;

-- ---------- profiles ----------
create table if not exists profiles (
  id uuid primary key references auth.users on delete cascade, email text, display_name text, avatar_url text,
  role text not null default 'user', suspended boolean not null default false, created_at timestamptz default now());
alter table profiles add column if not exists suspended_reason text;
alter table profiles add column if not exists last_seen_at timestamptz;
alter table profiles add column if not exists updated_at timestamptz default now();
alter table profiles add column if not exists language text default 'en';
alter table profiles drop constraint if exists profiles_role_check;
update profiles set role = 'system_admin' where role = 'admin';
alter table profiles add constraint profiles_role_check check (role in ('user','owner','system_admin','music_admin','community_admin','support_admin','moderator','analytics_viewer'));
alter table profiles drop constraint if exists profiles_name_len;
alter table profiles add constraint profiles_name_len check (char_length(coalesce(display_name,'')) <= 60 and char_length(coalesce(avatar_url,'')) <= 500 and char_length(coalesce(suspended_reason,'')) <= 300) not valid;
alter table profiles drop constraint if exists profiles_lang;
alter table profiles add constraint profiles_lang check (language in ('en','fil')) not valid;
create unique index if not exists one_owner on profiles ((role)) where role = 'owner';

-- ---------- roles & permissions ----------
create table if not exists role_permissions (role text not null, permission text not null, primary key (role, permission));
create table if not exists permissions (key text primary key, description text not null);
insert into permissions values
 ('users.view','View and search users'), ('users.suspend','Suspend / restore non-staff accounts'), ('announcements.manage','Create and edit announcements'),
 ('features.manage','Toggle feature flags'), ('maintenance.manage','Maintenance mode and message'), ('branding.manage','App name, tagline, logo, default theme/accent'),
 ('releases.manage','App versions and release notes'), ('logs.view','Audit log and client errors'), ('analytics.view','Dashboard statistics'),
 ('music.manage','Curated music catalogue'), ('playlists.manage','Moderate shared playlists'), ('reports.manage','Handle user reports'),
 ('security.view','Security events'), ('devices.view','View devices / sessions'), ('notifications.send','Send in-app notifications'),
 ('ai.manage','AI assistant configuration'), ('settings.manage','General settings'), ('cloud.view','Cloud and database status')
on conflict (key) do update set description = excluded.description;
-- Seed default role permissions only ONCE, so re-running the script never re-grants permissions the owner removed.
do $$ begin
  if not exists (select 1 from app_config where key = 'seeded_role_permissions_v4') then
    insert into role_permissions values
     ('system_admin','users.view'),('system_admin','users.suspend'),('system_admin','announcements.manage'),('system_admin','features.manage'),('system_admin','logs.view'),('system_admin','analytics.view'),('system_admin','security.view'),('system_admin','devices.view'),('system_admin','cloud.view'),('system_admin','reports.manage'),
     ('music_admin','music.manage'),('music_admin','announcements.manage'),('music_admin','playlists.manage'),
     ('community_admin','users.view'),('community_admin','announcements.manage'),('community_admin','reports.manage'),('community_admin','playlists.manage'),('community_admin','notifications.send'),
     ('support_admin','users.view'),('support_admin','reports.manage'),('support_admin','devices.view'),
     ('moderator','reports.manage'),('moderator','playlists.manage'),
     ('analytics_viewer','analytics.view'),('analytics_viewer','users.view')
    on conflict do nothing;
    insert into app_config values ('seeded_role_permissions_v4', now()::text) on conflict do nothing;
  end if;
end $$;

-- ---------- settings, flags, content ----------
create table if not exists app_settings (key text primary key, value text);
alter table app_settings add column if not exists updated_at timestamptz default now();
-- Which permission may change each setting, and how long it may be (validated server-side in save_setting).
create table if not exists setting_defs (key text primary key, perm text not null, max_len int not null default 500, kind text not null default 'text');
insert into setting_defs values
 ('app_name','branding.manage',40,'text'),('tagline','branding.manage',80,'text'),('default_accent','branding.manage',7,'hex'),('default_theme','branding.manage',10,'theme'),
 ('welcome_text','branding.manage',300,'text'),('onboarding_text','branding.manage',1000,'text'),('logo_url','branding.manage',500,'url'),
 ('app_version','releases.manage',30,'version'),('release_notes','releases.manage',4000,'text'),
 ('maintenance_message','maintenance.manage',300,'text'),
 ('ai_system_prompt','ai.manage',2000,'text'),('ai_rate_per_min','ai.manage',3,'int'),('ai_model','ai.manage',60,'text'),
 ('support_email','settings.manage',120,'email'),('default_language','settings.manage',3,'lang'),('registration_message','settings.manage',300,'text'),
 ('require_owner_mfa','owner',5,'bool')
on conflict (key) do update set perm = excluded.perm, max_len = excluded.max_len, kind = excluded.kind;
insert into app_settings(key, value) values ('app_name','LUMA TUNE'),('tagline','PLAY. DISCOVER. FEEL.'),('default_accent','#8b5cf6'),('default_theme','dark'),
 ('welcome_text','Your music, your space.'),('onboarding_text',''),('logo_url',''),('app_version','4.6.0'),('release_notes',''),('maintenance_message',''),
 ('ai_system_prompt',''),('ai_rate_per_min','10'),('ai_model',''),('support_email',''),('default_language','en'),('registration_message',''),('require_owner_mfa','false')
on conflict (key) do nothing;
update app_settings set value = '4.2.0' where key = 'app_version' and value in ('3.0.0', '4.0.0', '4.1.0', '4.1.1', '');

create table if not exists user_data (user_id uuid primary key references auth.users on delete cascade, data jsonb not null default '{}', updated_at timestamptz default now());
create table if not exists admin_applications (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users on delete cascade, message text check (char_length(message) <= 1000), status text not null default 'pending' check (status in ('pending','approved','rejected')), reviewed_by uuid, reviewed_at timestamptz, created_at timestamptz default now());
alter table admin_applications add column if not exists review_note text;
alter table admin_applications add column if not exists granted_role text;
alter table admin_applications drop constraint if exists app_msg_min;
alter table admin_applications add constraint app_msg_min check (char_length(trim(coalesce(message,''))) >= 10) not valid;
create unique index if not exists one_pending_app on admin_applications(user_id) where status = 'pending';
create table if not exists announcements (id uuid primary key default gen_random_uuid(), title text not null check (char_length(title) <= 120), body text not null check (char_length(body) <= 2000), kind text default 'info' check (kind in ('info','update','maintenance','feature')), pinned boolean default false, publish_at timestamptz default now(), expires_at timestamptz, created_by uuid default auth.uid(), created_at timestamptz default now());
create table if not exists feature_flags (key text primary key, enabled boolean not null default true, note text);
insert into feature_flags values ('maintenance_mode',false,'Show maintenance banner'),('ai_assistant',true,'AI assistant (cloud chat)'),('lyrics_lookup',true,'Online lyrics lookup (LRCLIB)'),
 ('discover',true,'Online music sources (Luma Music Hub)'),('signups',true,'Allow new registrations'),('voice_commands',true,'Voice commands'),('pitch_shift',true,'Independent pitch shift'),
 ('word_lyrics',true,'Word-by-word lyrics'),('collab_playlists',true,'Shared / collaborative playlists'),('reports',true,'User reports'),('cloud_sync',true,'Cloud sync'),
 ('discover_archive',true,'Luma Music Hub: Internet Archive + MusicBrainz'),('admin_applications',true,'Accept admin applications')
on conflict (key) do nothing;
-- v4.6.0: the old video-embed flag is retired (the integration was removed from the app)
delete from feature_flags where key = 'youtube_embed';
create table if not exists audit_log (id bigserial primary key, actor uuid, action text, target text, detail jsonb, result text default 'ok', at timestamptz default now());
create index if not exists audit_at on audit_log(at desc);

-- ---------- V4 tables ----------
create table if not exists notifications (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users on delete cascade,
  title text not null check (char_length(title) <= 120), body text check (char_length(body) <= 1000), kind text not null default 'info', link text, read_at timestamptz, created_at timestamptz default now());
create index if not exists notif_user on notifications(user_id, created_at desc);
create table if not exists reports (id uuid primary key default gen_random_uuid(), reporter uuid not null default auth.uid() references auth.users on delete cascade,
  target_type text not null check (target_type in ('user','playlist','track','announcement','app','other')), target_id text check (char_length(target_id) <= 120),
  reason text not null check (char_length(trim(reason)) between 5 and 1000), status text not null default 'open' check (status in ('open','reviewing','resolved','dismissed')),
  resolution text check (char_length(resolution) <= 1000), handled_by uuid, handled_at timestamptz, created_at timestamptz default now());
create table if not exists security_events (id bigserial primary key, user_id uuid references auth.users on delete cascade, kind text not null, detail jsonb, at timestamptz default now());
create index if not exists sec_at on security_events(at desc);
create table if not exists devices (user_id uuid not null references auth.users on delete cascade, device_id text not null check (char_length(device_id) between 8 and 64),
  label text check (char_length(label) <= 80), platform text check (char_length(platform) <= 40), user_agent text check (char_length(user_agent) <= 300),
  first_seen timestamptz default now(), last_seen timestamptz default now(), revoked boolean not null default false, revoked_at timestamptz, revoked_by uuid, primary key (user_id, device_id));
create table if not exists client_errors (id bigserial primary key, user_id uuid default auth.uid(), message text check (char_length(message) <= 500), context jsonb, at timestamptz default now());
create table if not exists rate_events (id bigserial primary key, user_id uuid, action text, at timestamptz default now());
create index if not exists rate_idx on rate_events(user_id, action, at);
create table if not exists curated_tracks (id uuid primary key default gen_random_uuid(), title text not null check (char_length(title) <= 150), artist text check (char_length(artist) <= 150),
  link_url text check (link_url is null or link_url ~ '^https://'), artwork_url text check (artwork_url is null or artwork_url ~ '^https://'), note text check (char_length(note) <= 300),
  featured boolean default true, sort int default 0, created_by uuid default auth.uid(), created_at timestamptz default now());
create table if not exists releases (id uuid primary key default gen_random_uuid(), version text not null unique check (version ~ '^\d{1,3}\.\d{1,3}\.\d{1,3}([-+][0-9A-Za-z.-]{1,20})?$'),
  notes text check (char_length(notes) <= 4000), channel text default 'stable' check (channel in ('stable','beta')), published_at timestamptz default now(), created_by uuid default auth.uid());
create table if not exists shared_playlists (id uuid primary key default gen_random_uuid(), owner_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 60), description text check (char_length(description) <= 300), is_public boolean not null default false,
  items jsonb not null default '[]' check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) <= 500), version int not null default 1,
  updated_by uuid, updated_at timestamptz default now(), created_at timestamptz default now());
create table if not exists playlist_members (playlist_id uuid references shared_playlists on delete cascade, user_id uuid references auth.users on delete cascade,
  role text not null default 'editor' check (role in ('editor','viewer')), added_at timestamptz default now(), primary key (playlist_id, user_id));

-- V3 signatures that V4 replaces with extended ones (dropped first so RPC calls are never ambiguous).
drop function if exists set_suspended(uuid, boolean);
drop function if exists review_application(uuid, boolean, text);

-- ---------- helper functions ----------
create or replace function is_owner() returns boolean language sql stable security definer set search_path = public as $$
  select exists(select 1 from profiles where id = auth.uid() and role = 'owner' and not suspended) $$;
-- owner_ok(): owner AND (MFA not required OR the session is AAL2). Used by every owner-only operation.
create or replace function owner_ok() returns boolean language sql stable security definer set search_path = public as $$
  select is_owner() and (coalesce((select value from app_settings where key = 'require_owner_mfa'), 'false') <> 'true' or coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2') $$;
create or replace function has_perm(p text) returns boolean language sql stable security definer set search_path = public as $$
  select owner_ok() or exists(select 1 from profiles me join role_permissions rp on rp.role = me.role where me.id = auth.uid() and not me.suspended and me.role <> 'owner' and rp.permission = p) $$;
create or replace function my_permissions() returns setof text language sql stable security definer set search_path = public as $$
  select key from permissions where owner_ok()
  union select permission from role_permissions rp join profiles p on p.role = rp.role where p.id = auth.uid() and not p.suspended and p.role <> 'owner' $$;
create or replace function log_it(a text, t text, d jsonb default null, r text default 'ok') returns void language sql security definer set search_path = public as $$
  insert into audit_log(actor, action, target, detail, result) values (auth.uid(), a, t, d, r) $$;
create or replace function rate_check(p_action text, p_max int, p_window interval) returns void language plpgsql security definer set search_path = public as $$
declare n int; begin
  if auth.uid() is null then return; end if; -- SQL editor / service role
  select count(*) into n from rate_events where user_id = auth.uid() and action = p_action and at > now() - p_window;
  if n >= p_max then raise exception 'Rate limit reached for %. Please try again later.', p_action using errcode = 'P0001'; end if;
  insert into rate_events(user_id, action) values (auth.uid(), p_action);
  delete from rate_events where at < now() - interval '2 days' and random() < 0.01;
end $$;
create or replace function notify_user(target uuid, t text, b text, k text default 'info', l text default null) returns void language sql security definer set search_path = public as $$
  insert into notifications(user_id, title, body, kind, link) values (target, left(t, 120), left(b, 1000), k, l) $$;

-- ---------- owner protection & column guard ----------
-- Clients (roles anon/authenticated) can never change role, suspension or email directly, whatever request they craft.
-- Only SECURITY DEFINER functions below (which check permissions first) can. The owner row can't be demoted, suspended or deleted
-- except by transfer_ownership() (owner-only) — protects against accidental demotion/deletion.
create or replace function guard_profiles() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if old.role = 'owner' and coalesce(current_setting('luma.owner_change', true), '') <> 'on' then raise exception 'The owner account is protected and cannot be deleted. Transfer ownership first.'; end if;
    return old;
  end if;
  if current_user in ('anon', 'authenticated') and (new.role is distinct from old.role or new.suspended is distinct from old.suspended or new.email is distinct from old.email or new.id is distinct from old.id or new.suspended_reason is distinct from old.suspended_reason or new.created_at is distinct from old.created_at) then
    raise exception 'You cannot change role, suspension or email of a profile';
  end if;
  if old.role = 'owner' and (new.role <> 'owner' or new.suspended) and coalesce(current_setting('luma.owner_change', true), '') <> 'on' then raise exception 'The owner account is protected (cannot be demoted or suspended)'; end if;
  if new.role = 'owner' and old.role <> 'owner' and coalesce(current_setting('luma.owner_change', true), '') <> 'on' then raise exception 'Owner role can only be assigned by verified owner provisioning'; end if;
  new.updated_at := now(); return new;
end $$;
drop trigger if exists guard_profiles on profiles;
create trigger guard_profiles before update or delete on profiles for each row execute function guard_profiles();
create or replace function guard_profile_insert() returns trigger language plpgsql set search_path = public as $$
begin if new.role <> 'user' and coalesce(current_setting('luma.owner_change', true), '') <> 'on' then raise exception 'New profiles start as user'; end if; return new; end $$;
drop trigger if exists guard_profile_insert on profiles;
create trigger guard_profile_insert before insert on profiles for each row execute function guard_profile_insert();

-- ---------- secure owner provisioning (server-side) ----------
-- v4.1.1: e-mail sign-ups are auto-confirmed (no confirmation step), so a confirmed e-mail no longer proves anything.
-- Owner is granted ONLY when the account has a VERIFIED GOOGLE identity for app_config.owner_email (Google proved the mailbox),
-- and no owner exists yet. Checked inside auth triggers (users + identities), so the frontend cannot influence it.
create or replace function owner_google_verified(uid uuid, em text) returns boolean language sql stable security definer set search_path = public, auth as $$
  select coalesce(em, '') like '%@%' and exists(select 1 from auth.identities i where i.user_id = uid and i.provider = 'google'
    and lower(coalesce(i.identity_data->>'email', '')) = lower(em) and lower(coalesce(i.identity_data->>'email_verified', 'false')) in ('true', 't', '1')) $$;
revoke all on function owner_google_verified(uuid, text) from public, anon, authenticated;
create or replace function promote_owner_if_eligible(uid uuid) returns boolean language plpgsql security definer set search_path = public as $$
declare om text; em text;
begin
  select value into om from app_config where key = 'owner_email'; select email into em from auth.users where id = uid;
  if om is null or em is null or lower(em) <> lower(om) or not owner_google_verified(uid, om) or exists(select 1 from profiles where role = 'owner' and id <> uid) then return false; end if;
  perform set_config('luma.owner_change', 'on', true);
  insert into profiles(id, email, display_name, role) values (uid, em, split_part(em, '@', 1), 'owner') on conflict (id) do update set role = 'owner', suspended = false where profiles.role <> 'owner';
  perform set_config('luma.owner_change', 'off', true);
  insert into audit_log(actor, action, target, detail) values (uid, 'owner_provisioned', uid::text, jsonb_build_object('email', em, 'via', 'google'));
  -- Pre-account-takeover guard: with auto-confirmed e-mail sign-ups, someone could have obtained a session on an UNVERIFIED
  -- e-mail/password account that uses the owner address before the real owner linked Google. On promotion, sign out every
  -- session that existed before this Google sign-in and clear any e-mail password (the owner can set a new one with
  -- "Forgot password?"). Never blocks the sign-in.
  begin
    if to_regclass('auth.sessions') is not null then execute 'delete from auth.sessions where user_id = $1 and created_at < now()' using uid; end if;
    if to_regclass('auth.refresh_tokens') is not null then execute 'delete from auth.refresh_tokens where user_id = $1::text and created_at < now()' using uid; end if;
    execute 'update auth.users set encrypted_password = '''' where id = $1' using uid;
  exception when others then null; end;
  return true;
end $$;
revoke all on function promote_owner_if_eligible(uuid) from public, anon, authenticated;
create or replace function handle_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform set_config('luma.owner_change', 'off', true);
  insert into profiles(id, email, display_name, role) values (new.id, new.email, split_part(new.email, '@', 1), 'user')
  on conflict (id) do update set email = excluded.email;
  perform promote_owner_if_eligible(new.id);
  return new;
end $$;
drop trigger if exists on_auth_user on auth.users;
create trigger on_auth_user after insert or update of email_confirmed_at, email on auth.users for each row execute function handle_user();
-- Google identity created or linked (first Google sign-in, or Google linked to an existing e-mail account): re-check ownership.
-- Never blocks sign-in: any error here is swallowed.
create or replace function handle_identity() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.provider = 'google' then begin perform promote_owner_if_eligible(new.user_id); exception when others then null; end; end if;
  return new;
end $$;
drop trigger if exists on_auth_identity on auth.identities;
create trigger on_auth_identity after insert or update of identity_data on auth.identities for each row execute function handle_identity();

-- Owner setup status screen: booleans only + masked email; safe to call before anyone signs in.
create or replace function owner_setup_status() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare om text; u record; o boolean;
begin
  select value into om from app_config where key = 'owner_email';
  select id, email_confirmed_at into u from auth.users where lower(email) = lower(coalesce(om, '')) limit 1;
  o := exists(select 1 from profiles where role = 'owner');
  -- v4.4: once an owner exists, only the owner sees the details; everyone else (anon or signed in) learns nothing but that.
  if o and not is_owner() then return jsonb_build_object('owner_exists', true, 'you_are_owner', false); end if;
  return jsonb_build_object('email_configured', om is not null and om like '%@%.%',
    'owner_email_masked', case when om is null then null else left(om, 2) || repeat('*', greatest(position('@' in om) - 3, 1)) || substr(om, position('@' in om)) end,
    'registered', u.id is not null, 'verified', u.id is not null and owner_google_verified(u.id, om), 'google_linked', u.id is not null and owner_google_verified(u.id, om),
    'role_assigned', exists(select 1 from profiles where id = u.id and role = 'owner'), 'owner_exists', o,
    'you_are_owner', is_owner(), 'schema_version', (select value from app_config where key = 'schema_version'));
end $$;
-- If the profile existed before the owner email was configured: the owner-email account with a verified Google identity may claim ownership itself (still server-checked).
create or replace function claim_ownership() returns boolean language plpgsql security definer set search_path = public as $$
declare om text; ok boolean;
begin
  select value into om from app_config where key = 'owner_email';
  select exists(select 1 from auth.users where id = auth.uid() and lower(email) = lower(om)) and owner_google_verified(auth.uid(), om) into ok;
  if not ok or exists(select 1 from profiles where role = 'owner') then perform log_it('claim_ownership', auth.uid()::text, null, 'denied'); return false; end if;
  perform set_config('luma.owner_change', 'on', true);
  update profiles set role = 'owner', suspended = false where id = auth.uid();
  perform set_config('luma.owner_change', 'off', true);
  perform log_it('owner_provisioned', auth.uid()::text, jsonb_build_object('via', 'claim')); return true;
end $$;
-- Ownership transfer (owner only; target must be an existing, verified, non-suspended account).
create or replace function transfer_ownership(new_owner uuid) returns void language plpgsql security definer set search_path = public as $$
declare em text;
begin
  if not owner_ok() then perform log_it('transfer_ownership', new_owner::text, null, 'denied'); raise exception 'owner only'; end if;
  if new_owner = auth.uid() then raise exception 'already owner'; end if;
  select u.email into em from auth.users u join profiles p on p.id = u.id where u.id = new_owner and u.email_confirmed_at is not null and not p.suspended;
  if em is null then raise exception 'target must be a verified, active account'; end if;
  perform set_config('luma.owner_change', 'on', true);
  update profiles set role = 'system_admin' where id = auth.uid();
  update profiles set role = 'owner' where id = new_owner;
  update app_config set value = em where key = 'owner_email';
  perform set_config('luma.owner_change', 'off', true);
  perform log_it('transfer_ownership', new_owner::text, jsonb_build_object('email', em));
end $$;

-- ---------- Row Level Security ----------
do $$ declare t text; begin foreach t in array array['profiles','role_permissions','permissions','app_settings','setting_defs','user_data','admin_applications','announcements','feature_flags','audit_log','app_config',
  'notifications','reports','security_events','devices','client_errors','rate_events','curated_tracks','releases','shared_playlists','playlist_members'] loop
  execute format('alter table %I enable row level security', t); end loop; end $$;
drop policy if exists p_sel on profiles; create policy p_sel on profiles for select using (id = auth.uid() or has_perm('users.view'));
drop policy if exists p_edit on profiles; create policy p_edit on profiles for update using (id = auth.uid()) with check (id = auth.uid());
drop policy if exists rp_sel on role_permissions; create policy rp_sel on role_permissions for select using (owner_ok() or role = (select role from profiles where id = auth.uid()));
drop policy if exists pm_sel on permissions; create policy pm_sel on permissions for select using (auth.uid() is not null);
drop policy if exists s_sel on app_settings; create policy s_sel on app_settings for select using (true);
drop policy if exists sd_sel on setting_defs; create policy sd_sel on setting_defs for select using (has_perm('settings.manage') or has_perm('branding.manage'));
drop policy if exists d_own on user_data; create policy d_own on user_data for all using (user_id = auth.uid()) with check (user_id = auth.uid() and not exists(select 1 from profiles where id = auth.uid() and suspended));
drop policy if exists a_ins on admin_applications; create policy a_ins on admin_applications for insert with check (user_id = auth.uid() and status = 'pending' and reviewed_by is null and granted_role is null
  and exists(select 1 from profiles where id = auth.uid() and role = 'user' and not suspended) and coalesce((select enabled from feature_flags where key = 'admin_applications'), true));
drop policy if exists a_sel on admin_applications; create policy a_sel on admin_applications for select using (user_id = auth.uid() or owner_ok());
drop policy if exists n_sel on announcements; create policy n_sel on announcements for select using ((publish_at <= now() and (expires_at is null or expires_at > now())) or has_perm('announcements.manage'));
drop policy if exists n_all on announcements; create policy n_all on announcements for all using (has_perm('announcements.manage')) with check (has_perm('announcements.manage'));
drop policy if exists f_sel on feature_flags; create policy f_sel on feature_flags for select using (true);
drop policy if exists f_all on feature_flags; -- V3 direct update replaced by set_flag() RPC (audited)
drop policy if exists l_sel on audit_log; create policy l_sel on audit_log for select using (has_perm('logs.view'));
drop policy if exists no_sel on notifications; create policy no_sel on notifications for select using (user_id = auth.uid());
drop policy if exists no_upd on notifications; create policy no_upd on notifications for update using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists no_del on notifications; create policy no_del on notifications for delete using (user_id = auth.uid());
drop policy if exists r_ins on reports; create policy r_ins on reports for insert with check (reporter = auth.uid() and status = 'open' and handled_by is null and resolution is null
  and not exists(select 1 from profiles where id = auth.uid() and suspended) and coalesce((select enabled from feature_flags where key = 'reports'), true));
drop policy if exists r_sel on reports; create policy r_sel on reports for select using (reporter = auth.uid() or has_perm('reports.manage'));
drop policy if exists se_sel on security_events; create policy se_sel on security_events for select using (user_id = auth.uid() or has_perm('security.view'));
drop policy if exists dv_sel on devices; create policy dv_sel on devices for select using (user_id = auth.uid() or has_perm('devices.view'));
drop policy if exists ce_sel on client_errors; create policy ce_sel on client_errors for select using (has_perm('logs.view'));
drop policy if exists ct_sel on curated_tracks; create policy ct_sel on curated_tracks for select using (featured or has_perm('music.manage'));
drop policy if exists ct_all on curated_tracks; create policy ct_all on curated_tracks for all using (has_perm('music.manage')) with check (has_perm('music.manage'));
drop policy if exists rl_sel on releases; create policy rl_sel on releases for select using (true);
-- shared playlists: helper functions avoid recursive policies
create or replace function pl_role(pl uuid) returns text language sql stable security definer set search_path = public as $$
  select case when exists(select 1 from shared_playlists where id = pl and owner_id = auth.uid()) then 'owner'
              else (select role from playlist_members where playlist_id = pl and user_id = auth.uid()) end $$;
drop policy if exists sp_sel on shared_playlists; create policy sp_sel on shared_playlists for select using (owner_id = auth.uid() or is_public or pl_role(id) is not null or has_perm('playlists.manage'));
drop policy if exists sp_ins on shared_playlists; create policy sp_ins on shared_playlists for insert with check (owner_id = auth.uid() and not exists(select 1 from profiles where id = auth.uid() and suspended));
drop policy if exists sp_upd on shared_playlists; create policy sp_upd on shared_playlists for update using (owner_id = auth.uid() or pl_role(id) = 'editor') with check (pl_role(id) in ('owner','editor'));
drop policy if exists sp_del on shared_playlists; create policy sp_del on shared_playlists for delete using (owner_id = auth.uid() or has_perm('playlists.manage'));
drop policy if exists pm2_sel on playlist_members; create policy pm2_sel on playlist_members for select using (user_id = auth.uid() or pl_role(playlist_id) = 'owner' or has_perm('playlists.manage'));
drop policy if exists pm2_del on playlist_members; create policy pm2_del on playlist_members for delete using (user_id = auth.uid() or pl_role(playlist_id) = 'owner');
-- app_config, rate_events: no client policies at all (RPC only).

create or replace function shared_playlist_touch() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    if new.owner_id is distinct from old.owner_id then raise exception 'owner_id cannot change'; end if;
    if new.version <> old.version then raise exception 'version conflict: playlist was changed by someone else (reload and retry)'; end if;
    new.version := old.version + 1;
  end if;
  new.updated_at := now(); new.updated_by := auth.uid(); return new;
end $$;
drop trigger if exists shared_playlist_touch on shared_playlists;
create trigger shared_playlist_touch before insert or update on shared_playlists for each row execute function shared_playlist_touch();

-- ---------- triggers: rate limits + notifications ----------
create or replace function app_before_insert() returns trigger language plpgsql security definer set search_path = public as $$
begin perform rate_check('admin_application', 3, interval '1 day'); return new; end $$;
drop trigger if exists app_before_insert on admin_applications;
create trigger app_before_insert before insert on admin_applications for each row execute function app_before_insert();
create or replace function app_after_insert() returns trigger language plpgsql security definer set search_path = public as $$
declare o uuid; em text; begin
  select email into em from profiles where id = new.user_id;
  for o in select id from profiles where role = 'owner' loop perform notify_user(o, 'New administrator application', coalesce(em, 'A user') || ' applied to become an administrator.', 'admin_application', '#admin/apps'); end loop;
  perform log_it('admin_application_submitted', new.user_id::text); return new; end $$;
drop trigger if exists app_after_insert on admin_applications;
create trigger app_after_insert after insert on admin_applications for each row execute function app_after_insert();
create or replace function report_before_insert() returns trigger language plpgsql security definer set search_path = public as $$
begin perform rate_check('report', 10, interval '1 hour'); return new; end $$;
drop trigger if exists report_before_insert on reports;
create trigger report_before_insert before insert on reports for each row execute function report_before_insert();
create or replace function report_after_insert() returns trigger language plpgsql security definer set search_path = public as $$
declare o uuid; begin
  for o in select p.id from profiles p where not p.suspended and (p.role = 'owner' or exists(select 1 from role_permissions rp where rp.role = p.role and rp.permission = 'reports.manage')) loop
    perform notify_user(o, 'New report', left(new.target_type || ': ' || new.reason, 200), 'report', '#admin/reports'); end loop;
  return new; end $$;
drop trigger if exists report_after_insert on reports;
create trigger report_after_insert after insert on reports for each row execute function report_after_insert();

-- ---------- RPCs: users / roles ----------
create or replace function review_application(app_id uuid, approve boolean, grant_role text default 'support_admin', note text default null) returns void language plpgsql security definer set search_path = public as $$
declare u uuid; begin
  if not owner_ok() then perform log_it('review_application', app_id::text, null, 'denied'); raise exception 'owner only'; end if;
  if grant_role not in ('system_admin','music_admin','community_admin','support_admin','moderator','analytics_viewer') then raise exception 'invalid role'; end if;
  if char_length(coalesce(note, '')) > 500 then raise exception 'note too long'; end if;
  update admin_applications set status = case when approve then 'approved' else 'rejected' end, reviewed_by = auth.uid(), reviewed_at = now(), review_note = note, granted_role = case when approve then grant_role end
    where id = app_id and status = 'pending' and user_id <> auth.uid() returning user_id into u;
  if u is null then raise exception 'application not pending'; end if;
  if approve then update profiles set role = grant_role where id = u and role = 'user'; end if;
  perform notify_user(u, case when approve then 'Administrator application approved' else 'Administrator application reviewed' end,
    case when approve then 'You are now: ' || grant_role || '.' else 'Your application was not approved this time.' end || coalesce(' Note: ' || note, ''), 'admin_application');
  perform log_it(case when approve then 'approve_admin' else 'reject_admin' end, u::text, jsonb_build_object('role', grant_role, 'application', app_id)); end $$;
create or replace function set_role(target uuid, new_role text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not owner_ok() then perform log_it('set_role', target::text, jsonb_build_object('role', new_role), 'denied'); raise exception 'owner only'; end if;
  if new_role not in ('user','system_admin','music_admin','community_admin','support_admin','moderator','analytics_viewer') then raise exception 'invalid role (owner cannot be granted here)'; end if;
  if target = auth.uid() then raise exception 'you cannot change your own role'; end if;
  update profiles set role = new_role where id = target and role <> 'owner';
  if not found then raise exception 'user not found or protected'; end if;
  perform notify_user(target, 'Your role changed', 'Your LUMA TUNE role is now: ' || new_role, 'role');
  perform log_it('set_role', target::text, jsonb_build_object('role', new_role)); end $$;
create or replace function set_suspended(target uuid, flag boolean, reason text default null) returns void language plpgsql security definer set search_path = public as $$
declare tr text; begin
  if not has_perm('users.suspend') then perform log_it('suspend', target::text, null, 'denied'); raise exception 'not allowed'; end if;
  if target = auth.uid() then raise exception 'you cannot suspend yourself'; end if;
  select role into tr from profiles where id = target; if tr is null then raise exception 'user not found'; end if;
  if tr = 'owner' then perform log_it('suspend', target::text, null, 'denied'); raise exception 'The owner account is protected'; end if;
  if tr <> 'user' and not owner_ok() then perform log_it('suspend', target::text, null, 'denied'); raise exception 'only the owner can suspend administrators'; end if;
  if char_length(coalesce(reason, '')) > 300 then raise exception 'reason too long'; end if;
  update profiles set suspended = flag, suspended_reason = case when flag then reason end where id = target;
  insert into security_events(user_id, kind, detail) values (target, case when flag then 'suspended' else 'restored' end, jsonb_build_object('by', auth.uid(), 'reason', reason));
  perform log_it('suspend', target::text, jsonb_build_object('suspended', flag, 'reason', reason)); end $$;
create or replace function set_role_permission(r text, p text, on_ boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  if not owner_ok() then perform log_it('role_permission', r, null, 'denied'); raise exception 'owner only'; end if;
  if r not in ('system_admin','music_admin','community_admin','support_admin','moderator','analytics_viewer') then raise exception 'invalid role'; end if;
  if not exists(select 1 from permissions where key = p) then raise exception 'unknown permission'; end if;
  if on_ then insert into role_permissions values (r, p) on conflict do nothing; else delete from role_permissions where role = r and permission = p; end if;
  perform log_it('role_permission', r, jsonb_build_object('permission', p, 'enabled', on_)); end $$;
create or replace function admin_search_users(q text default '', lim int default 100) returns setof profiles language plpgsql stable security definer set search_path = public as $$
begin
  if not has_perm('users.view') then raise exception 'not allowed'; end if;
  return query select * from profiles where q is null or q = '' or email ilike '%' || replace(replace(q, '%', '\%'), '_', '\_') || '%' or display_name ilike '%' || replace(replace(q, '%', '\%'), '_', '\_') || '%'
    order by created_at desc limit least(greatest(coalesce(lim, 100), 1), 500);
end $$;

-- ---------- RPCs: settings, flags, releases, notifications ----------
create or replace function save_setting(k text, v text) returns void language plpgsql security definer set search_path = public as $$
declare d setting_defs; begin
  select * into d from setting_defs where key = k; if d.key is null then raise exception 'unknown setting'; end if;
  if (d.perm = 'owner' and not owner_ok()) or (d.perm <> 'owner' and not has_perm(d.perm)) then perform log_it('save_setting', k, null, 'denied'); raise exception 'not allowed'; end if;
  v := coalesce(v, ''); if char_length(v) > d.max_len then raise exception 'value too long (max % characters)', d.max_len; end if;
  if d.kind = 'hex' and v !~* '^#[0-9a-f]{6}$' then raise exception 'accent must be a hex colour like #8b5cf6'; end if;
  if d.kind = 'version' and v !~ '^\d{1,3}\.\d{1,3}\.\d{1,3}([-+][0-9A-Za-z.-]{1,20})?$' then raise exception 'version must look like 4.0.0'; end if;
  if d.kind = 'theme' and v not in ('dark','amoled','light','system') then raise exception 'invalid theme'; end if;
  if d.kind = 'lang' and v not in ('en','fil') then raise exception 'invalid language'; end if;
  if d.kind = 'bool' and v not in ('true','false') then raise exception 'must be true or false'; end if;
  if d.kind = 'int' and v !~ '^\d{1,3}$' then raise exception 'must be a number'; end if;
  if d.kind = 'url' and v <> '' and v !~ '^https://' then raise exception 'must be an https:// URL'; end if;
  if d.kind = 'email' and v <> '' and v !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'invalid email'; end if;
  if k = 'require_owner_mfa' and v = 'true' and coalesce(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' then raise exception 'enrol and verify two-factor authentication in this session before requiring it'; end if;
  insert into app_settings(key, value, updated_at) values (k, v, now()) on conflict (key) do update set value = excluded.value, updated_at = now();
  perform log_it('save_setting', k, jsonb_build_object('length', char_length(v))); end $$;
create or replace function set_flag(k text, on_ boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  if not has_perm(case when k = 'maintenance_mode' then 'maintenance.manage' else 'features.manage' end) then perform log_it('set_flag', k, null, 'denied'); raise exception 'not allowed'; end if;
  update feature_flags set enabled = on_ where key = k; if not found then raise exception 'unknown feature flag'; end if;
  perform log_it('set_flag', k, jsonb_build_object('enabled', on_)); end $$;
create or replace function publish_release(ver text, notes text, chan text default 'stable', make_current boolean default true) returns void language plpgsql security definer set search_path = public as $$
begin
  if not has_perm('releases.manage') then perform log_it('publish_release', ver, null, 'denied'); raise exception 'not allowed'; end if;
  insert into releases(version, notes, channel) values (ver, notes, chan) on conflict (version) do update set notes = excluded.notes, channel = excluded.channel, published_at = now();
  if make_current then perform save_setting('app_version', ver); perform save_setting('release_notes', coalesce(notes, '')); end if;
  perform log_it('publish_release', ver); end $$;
create or replace function send_notification(target uuid, t text, b text) returns int language plpgsql security definer set search_path = public as $$
declare n int := 0; u uuid; begin
  if not has_perm('notifications.send') then perform log_it('send_notification', coalesce(target::text, 'all'), null, 'denied'); raise exception 'not allowed'; end if;
  if char_length(coalesce(t, '')) not between 1 and 120 or char_length(coalesce(b, '')) > 1000 then raise exception 'invalid title or message'; end if;
  perform rate_check('send_notification', 30, interval '1 hour');
  for u in select id from profiles where (target is null or id = target) and not suspended loop perform notify_user(u, t, b, 'admin'); n := n + 1; end loop;
  perform log_it('send_notification', coalesce(target::text, 'all'), jsonb_build_object('count', n)); return n; end $$;
create or replace function handle_report(rid uuid, new_status text, note text default null) returns void language plpgsql security definer set search_path = public as $$
declare rep uuid; begin
  if not has_perm('reports.manage') then perform log_it('handle_report', rid::text, null, 'denied'); raise exception 'not allowed'; end if;
  if new_status not in ('open','reviewing','resolved','dismissed') then raise exception 'invalid status'; end if;
  update reports set status = new_status, resolution = left(note, 1000), handled_by = auth.uid(), handled_at = now() where id = rid returning reporter into rep;
  if rep is null then raise exception 'report not found'; end if;
  if new_status in ('resolved','dismissed') then perform notify_user(rep, 'Your report was ' || new_status, coalesce(note, ''), 'report'); end if;
  perform log_it('handle_report', rid::text, jsonb_build_object('status', new_status)); end $$;

-- ---------- RPCs: devices, sessions, security ----------
create or replace function record_device(p_device text, p_label text, p_platform text, p_ua text) returns jsonb language plpgsql security definer set search_path = public as $$
declare me profiles; existing devices; is_new boolean; others int; begin
  if auth.uid() is null then raise exception 'sign in required'; end if;
  if p_device is null or char_length(p_device) not between 8 and 64 then raise exception 'invalid device id'; end if;
  select * into me from profiles where id = auth.uid();
  select * into existing from devices where user_id = auth.uid() and device_id = p_device;
  is_new := existing.device_id is null;
  select count(*) into others from devices where user_id = auth.uid() and device_id <> p_device;
  if is_new then perform rate_check('new_device', 20, interval '1 day'); end if;
  insert into devices(user_id, device_id, label, platform, user_agent) values (auth.uid(), p_device, left(p_label, 80), left(p_platform, 40), left(p_ua, 300))
    on conflict (user_id, device_id) do update set last_seen = now(), label = excluded.label, platform = excluded.platform, user_agent = excluded.user_agent;
  update profiles set last_seen_at = now() where id = auth.uid();
  if is_new then
    insert into security_events(user_id, kind, detail) values (auth.uid(), case when others > 0 then 'new_device_login' else 'first_login' end, jsonb_build_object('device', p_device, 'label', left(p_label, 80), 'platform', left(p_platform, 40)));
    if others > 0 then perform notify_user(auth.uid(), 'New sign-in to your account', 'A new device signed in: ' || coalesce(left(p_label, 80), 'unknown device') || '. If this was not you, revoke it in Settings → Devices and change your password.', 'security', '#settings'); end if;
  end if;
  return jsonb_build_object('new_device', is_new, 'revoked', coalesce(existing.revoked, false), 'suspended', coalesce(me.suspended, false), 'role', me.role);
end $$;
create or replace function revoke_device(p_user uuid, p_device text, p_revoked boolean default true) returns void language plpgsql security definer set search_path = public as $$
begin
  if p_user <> auth.uid() and not owner_ok() then perform log_it('revoke_device', p_user::text, null, 'denied'); raise exception 'not allowed'; end if;
  update devices set revoked = p_revoked, revoked_at = case when p_revoked then now() end, revoked_by = auth.uid() where user_id = p_user and device_id = p_device;
  if not found then raise exception 'device not found'; end if;
  insert into security_events(user_id, kind, detail) values (p_user, case when p_revoked then 'device_revoked' else 'device_restored' end, jsonb_build_object('device', p_device, 'by', auth.uid()));
  perform log_it('revoke_device', p_user::text, jsonb_build_object('device', p_device, 'revoked', p_revoked)); end $$;
create or replace function report_auth_event(kind text, detail jsonb default null) returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'sign in required'; end if;
  if kind not in ('mfa_enrolled','mfa_removed','password_changed','signout_all','reauth_failed','reauth_ok') then raise exception 'invalid event'; end if;
  perform rate_check('auth_event', 30, interval '1 hour');
  insert into security_events(user_id, kind, detail) values (auth.uid(), kind, detail); end $$;
create or replace function log_client_error(msg text, ctx jsonb default null) returns void language plpgsql security definer set search_path = public as $$
begin perform rate_check('client_error', 30, interval '1 hour'); insert into client_errors(user_id, message, context) values (auth.uid(), left(msg, 500), ctx); end $$;
create or replace function mark_notifications_read(ids uuid[] default null) returns void language sql security definer set search_path = public as $$
  update notifications set read_at = now() where user_id = auth.uid() and read_at is null and (ids is null or id = any(ids)) $$;

-- ---------- RPCs: cloud sync with conflict detection ----------
-- Optimistic concurrency: the client sends the updated_at it last saw. If the row changed since, nothing is written and the
-- current server copy is returned so the client can merge (js/core.js mergeSync) and retry. Runs as the caller (RLS applies).
create or replace function push_user_data(p_data jsonb, p_base timestamptz default null) returns jsonb language plpgsql security invoker set search_path = public as $$
declare cur user_data; now_ts timestamptz := clock_timestamp(); begin
  if auth.uid() is null then raise exception 'sign in required'; end if;
  if pg_column_size(p_data) > 2000000 then raise exception 'sync data too large'; end if;
  select * into cur from user_data where user_id = auth.uid() for update;
  if cur.user_id is not null and p_base is not null and cur.updated_at > p_base then
    return jsonb_build_object('conflict', true, 'data', cur.data, 'updated_at', cur.updated_at);
  end if;
  insert into user_data(user_id, data, updated_at) values (auth.uid(), p_data, now_ts) on conflict (user_id) do update set data = excluded.data, updated_at = excluded.updated_at;
  return jsonb_build_object('conflict', false, 'updated_at', now_ts);
end $$;

-- ---------- RPCs: shared playlists ----------
create or replace function share_playlist(pl uuid, member_email text, member_role text default 'editor') returns void language plpgsql security definer set search_path = public as $$
declare u uuid; begin
  if pl_role(pl) is distinct from 'owner' then raise exception 'only the playlist owner can share it'; end if;
  if member_role not in ('editor','viewer') then raise exception 'invalid role'; end if;
  perform rate_check('share_playlist', 30, interval '1 hour');
  select id into u from profiles where lower(email) = lower(trim(member_email)) and not suspended;
  if u is null then raise exception 'no LUMA TUNE account with that email'; end if;
  if u = auth.uid() then raise exception 'you already own this playlist'; end if;
  insert into playlist_members(playlist_id, user_id, role) values (pl, u, member_role) on conflict (playlist_id, user_id) do update set role = excluded.role;
  perform notify_user(u, 'A playlist was shared with you', (select name from shared_playlists where id = pl), 'playlist', '#library');
end $$;

-- ---------- RPCs: dashboard, status, backups ----------
create or replace function admin_overview() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not has_perm('analytics.view') then raise exception 'not allowed'; end if;
  return jsonb_build_object(
    'total_users', (select count(*) from profiles), 'active_users_7d', (select count(*) from profiles where last_seen_at > now() - interval '7 days'),
    'new_users_30d', (select count(*) from profiles where created_at > now() - interval '30 days'), 'suspended', (select count(*) from profiles where suspended),
    'pending_applications', (select count(*) from admin_applications where status = 'pending'), 'active_admins', (select count(*) from profiles where role <> 'user' and not suspended),
    'open_reports', (select count(*) from reports where status in ('open','reviewing')), 'security_events_24h', (select count(*) from security_events where at > now() - interval '1 day'),
    'errors_24h', (select count(*) from client_errors where at > now() - interval '1 day'), 'denied_actions_24h', (select count(*) from audit_log where result = 'denied' and at > now() - interval '1 day'),
    'synced_plays', (select coalesce(sum(case when jsonb_typeof(data->'history') = 'array' then jsonb_array_length(data->'history') else 0 end), 0) from user_data),
    'shared_playlists', (select count(*) from shared_playlists), 'app_version', (select value from app_settings where key = 'app_version'),
    'maintenance', (select enabled from feature_flags where key = 'maintenance_mode'), 'server_time', now());
end $$;
create or replace function system_status() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not has_perm('cloud.view') then raise exception 'not allowed'; end if;
  return jsonb_build_object('database_size', pg_size_pretty(pg_database_size(current_database())), 'postgres', current_setting('server_version'),
    'schema_version', (select value from app_config where key = 'schema_version'), 'server_time', now(),
    'tables', (select jsonb_object_agg(relname, n_live_tup) from pg_stat_user_tables where schemaname = 'public'),
    'auth_users', (select count(*) from auth.users), 'rls_enabled_all', not exists(select 1 from pg_tables where schemaname = 'public' and not rowsecurity));
end $$;
create or replace function export_backup() returns jsonb language plpgsql volatile security definer set search_path = public as $$
begin
  if not owner_ok() then raise exception 'owner only'; end if;
  perform log_it('export_backup', 'app');
  return jsonb_build_object('format', 'luma-tune-admin-backup', 'version', 1, 'exported_at', now(),
    'app_settings', (select coalesce(jsonb_agg(to_jsonb(s)), '[]') from app_settings s), 'feature_flags', (select coalesce(jsonb_agg(to_jsonb(f)), '[]') from feature_flags f),
    'announcements', (select coalesce(jsonb_agg(to_jsonb(a)), '[]') from announcements a), 'role_permissions', (select coalesce(jsonb_agg(to_jsonb(r)), '[]') from role_permissions r),
    'releases', (select coalesce(jsonb_agg(to_jsonb(r)), '[]') from releases r), 'curated_tracks', (select coalesce(jsonb_agg(to_jsonb(c)), '[]') from curated_tracks c),
    'staff', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'email', email, 'role', role)), '[]') from profiles where role <> 'user'));
end $$;
-- Restores CONFIGURATION (settings, flags, announcements, role permissions, releases, curated music). Never touches users, roles or private data.
create or replace function restore_backup(b jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare n int := 0; x jsonb; begin
  if not owner_ok() then perform log_it('restore_backup', 'app', null, 'denied'); raise exception 'owner only'; end if;
  if b ->> 'format' <> 'luma-tune-admin-backup' then raise exception 'not a LUMA TUNE admin backup'; end if;
  for x in select * from jsonb_array_elements(coalesce(b -> 'app_settings', '[]')) loop
    if exists(select 1 from setting_defs where key = x ->> 'key' and key <> 'require_owner_mfa') then
      insert into app_settings(key, value) values (x ->> 'key', left(x ->> 'value', 4000)) on conflict (key) do update set value = excluded.value; n := n + 1; end if; end loop;
  for x in select * from jsonb_array_elements(coalesce(b -> 'feature_flags', '[]')) loop update feature_flags set enabled = (x ->> 'enabled')::boolean where key = x ->> 'key'; n := n + 1; end loop;
  for x in select * from jsonb_array_elements(coalesce(b -> 'announcements', '[]')) loop
    insert into announcements(id, title, body, kind, pinned, publish_at, expires_at) values ((x ->> 'id')::uuid, x ->> 'title', x ->> 'body', coalesce(x ->> 'kind', 'info'), coalesce((x ->> 'pinned')::boolean, false), coalesce((x ->> 'publish_at')::timestamptz, now()), (x ->> 'expires_at')::timestamptz)
    on conflict (id) do update set title = excluded.title, body = excluded.body, kind = excluded.kind, pinned = excluded.pinned, publish_at = excluded.publish_at, expires_at = excluded.expires_at; n := n + 1; end loop;
  if jsonb_typeof(b -> 'role_permissions') = 'array' then
    delete from role_permissions;
    insert into role_permissions select e ->> 'role', e ->> 'permission' from jsonb_array_elements(b -> 'role_permissions') e
      where e ->> 'role' in ('system_admin','music_admin','community_admin','support_admin','moderator','analytics_viewer') and exists(select 1 from permissions pm where pm.key = e ->> 'permission') on conflict do nothing;
  end if;
  for x in select * from jsonb_array_elements(coalesce(b -> 'releases', '[]')) loop
    insert into releases(version, notes, channel, published_at) values (x ->> 'version', x ->> 'notes', coalesce(x ->> 'channel', 'stable'), coalesce((x ->> 'published_at')::timestamptz, now())) on conflict (version) do update set notes = excluded.notes; n := n + 1; end loop;
  for x in select * from jsonb_array_elements(coalesce(b -> 'curated_tracks', '[]')) loop
    insert into curated_tracks(id, title, artist, link_url, artwork_url, note, featured, sort) values ((x ->> 'id')::uuid, x ->> 'title', x ->> 'artist', x ->> 'link_url', x ->> 'artwork_url', x ->> 'note', coalesce((x ->> 'featured')::boolean, true), coalesce((x ->> 'sort')::int, 0))
    on conflict (id) do update set title = excluded.title, artist = excluded.artist, link_url = excluded.link_url, artwork_url = excluded.artwork_url, note = excluded.note, featured = excluded.featured, sort = excluded.sort; n := n + 1; end loop;
  perform log_it('restore_backup', 'app', jsonb_build_object('items', n)); return jsonb_build_object('restored', n);
end $$;

-- ---------- account deletion ----------
create or replace function delete_my_account() returns void language plpgsql security definer set search_path = public, auth as $$
begin
  if auth.uid() is null then raise exception 'sign in required'; end if;
  if exists(select 1 from profiles where id = auth.uid() and role = 'owner') then raise exception 'owner cannot self-delete; transfer ownership first'; end if;
  insert into audit_log(actor, action, target) values (auth.uid(), 'delete_account', auth.uid()::text);
  delete from auth.users where id = auth.uid(); end $$;

-- ---------- branding logo storage (Supabase Storage; skipped when the storage schema is absent) ----------
do $$ begin
  if exists(select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    insert into storage.buckets(id, name, public) values ('branding', 'branding', true) on conflict (id) do nothing;
    begin execute 'update storage.buckets set file_size_limit = 1048576, allowed_mime_types = array[''image/png'',''image/svg+xml'',''image/webp'',''image/jpeg''] where id = ''branding'''; exception when others then null; end;
    execute 'drop policy if exists luma_branding_read on storage.objects';
    execute 'create policy luma_branding_read on storage.objects for select using (bucket_id = ''branding'')';
    execute 'drop policy if exists luma_branding_write on storage.objects';
    execute 'create policy luma_branding_write on storage.objects for insert with check (bucket_id = ''branding'' and public.has_perm(''branding.manage''))';
    execute 'drop policy if exists luma_branding_update on storage.objects';
    execute 'create policy luma_branding_update on storage.objects for update using (bucket_id = ''branding'' and public.has_perm(''branding.manage''))';
    execute 'drop policy if exists luma_branding_delete on storage.objects';
    execute 'create policy luma_branding_delete on storage.objects for delete using (bucket_id = ''branding'' and public.has_perm(''branding.manage''))';
  end if;
end $$;

-- ---------- function privileges ----------
-- Supabase grants EXECUTE on new functions to anon/authenticated by default; lock everything down, then grant what clients need.
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
    and p.proname in ('is_owner','owner_ok','has_perm','my_permissions','log_it','rate_check','notify_user','guard_profiles','guard_profile_insert','handle_user','handle_identity','owner_google_verified','promote_owner_if_eligible','owner_setup_status','claim_ownership','transfer_ownership',
      'pl_role','shared_playlist_touch','app_before_insert','app_after_insert','report_before_insert','report_after_insert','review_application','set_role','set_suspended','set_role_permission','admin_search_users',
      'save_setting','set_flag','publish_release','send_notification','handle_report','record_device','revoke_device','report_auth_event','log_client_error','mark_notifications_read','push_user_data',
      'share_playlist','admin_overview','system_status','export_backup','restore_backup','delete_my_account')
  loop execute format('revoke all on function %s from public, anon, authenticated', f.sig); end loop;
end $$;
grant execute on function owner_setup_status() to anon, authenticated;
-- Helpers used inside RLS policies must be executable by every API role (they simply return false for anon).
grant execute on function is_owner(), owner_ok(), has_perm(text), pl_role(uuid) to anon;
grant execute on function is_owner(), owner_ok(), has_perm(text), my_permissions(), pl_role(uuid), claim_ownership(), transfer_ownership(uuid), review_application(uuid, boolean, text, text), set_role(uuid, text),
  set_suspended(uuid, boolean, text), set_role_permission(text, text, boolean), admin_search_users(text, int), save_setting(text, text), set_flag(text, boolean), publish_release(text, text, text, boolean),
  send_notification(uuid, text, text), handle_report(uuid, text, text), record_device(text, text, text, text), revoke_device(uuid, text, boolean), report_auth_event(text, jsonb), log_client_error(text, jsonb),
  mark_notifications_read(uuid[]), push_user_data(jsonb, timestamptz), share_playlist(uuid, text, text), admin_overview(), system_status(), export_backup(), restore_backup(jsonb), delete_my_account() to authenticated;

-- Table privileges (newer Supabase projects no longer grant these by default). Row Level Security still decides which rows each user can touch.
grant usage on schema public to anon, authenticated, service_role;
grant select, insert, update, delete on all tables in schema public to anon, authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to anon, authenticated, service_role;
alter default privileges in schema public grant select, insert, update, delete on tables to anon, authenticated;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant usage, select on sequences to anon, authenticated, service_role;
