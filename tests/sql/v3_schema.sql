-- Frozen copy of the LUMA TUNE V3 schema, used ONLY by tests/sql/run_sql_tests.py to test the V3 -> V4 upgrade path. Do not run in production.
-- LUMA TUNE (FREE app, no subscriptions) — run once in Supabase SQL editor. Safe to re-run.
-- !! Set YOUR verified owner email in the INSERT below BEFORE running (check the spelling of the domain). !!
create extension if not exists pgcrypto;
create table if not exists app_config (key text primary key, value text);
insert into app_config values ('owner_email','jomarjohn00@gmail.com') on conflict (key) do nothing;

create table if not exists profiles (id uuid primary key references auth.users on delete cascade, email text, display_name text, avatar_url text, role text not null default 'user', suspended boolean not null default false, created_at timestamptz default now());
alter table profiles drop constraint if exists profiles_role_check;
update profiles set role='system_admin' where role='admin';
alter table profiles add constraint profiles_role_check check (role in ('user','owner','system_admin','music_admin','community_admin','support_admin','moderator','analytics_viewer'));
create table if not exists role_permissions (role text not null, permission text not null, primary key(role,permission));
insert into role_permissions values
 ('system_admin','users.view'),('system_admin','users.suspend'),('system_admin','announcements.manage'),('system_admin','features.manage'),('system_admin','logs.view'),('system_admin','analytics.view'),
 ('music_admin','music.manage'),('music_admin','announcements.manage'),
 ('community_admin','users.view'),('community_admin','announcements.manage'),('community_admin','reports.manage'),
 ('support_admin','users.view'),('support_admin','reports.manage'),
 ('moderator','reports.manage'),('analytics_viewer','analytics.view'),('analytics_viewer','users.view') on conflict do nothing;
create table if not exists app_settings (key text primary key, value text);
insert into app_settings values ('app_name','LUMA TUNE'),('tagline','PLAY. DISCOVER. FEEL.'),('default_accent','#8b5cf6'),('welcome_text','Your music, your space.'),('app_version','3.0.0'),('release_notes',''),('maintenance_message','') on conflict do nothing;
create table if not exists user_data (user_id uuid primary key references auth.users on delete cascade, data jsonb not null default '{}', updated_at timestamptz default now());
create table if not exists admin_applications (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users on delete cascade, message text check (char_length(message)<=1000), status text not null default 'pending' check (status in ('pending','approved','rejected')), reviewed_by uuid, reviewed_at timestamptz, created_at timestamptz default now());
create unique index if not exists one_pending_app on admin_applications(user_id) where status='pending';
create table if not exists announcements (id uuid primary key default gen_random_uuid(), title text not null check (char_length(title)<=120), body text not null check (char_length(body)<=2000), kind text default 'info' check (kind in ('info','update','maintenance','feature')), pinned boolean default false, publish_at timestamptz default now(), expires_at timestamptz, created_by uuid default auth.uid(), created_at timestamptz default now());
create table if not exists feature_flags (key text primary key, enabled boolean not null default true, note text);
insert into feature_flags values ('maintenance_mode',false,'Show maintenance banner'),('ai_assistant',true,'AI assistant'),('lyrics_lookup',true,'Online lyrics lookup'),('discover',true,'Online 30s previews'),('signups',true,'Allow new registrations') on conflict do nothing;
create table if not exists audit_log (id bigserial primary key, actor uuid, action text, target text, detail jsonb, result text default 'ok', at timestamptz default now());

create or replace function has_perm(p text) returns boolean language sql stable security definer set search_path=public as $$
  select exists(select 1 from profiles me where me.id=auth.uid() and not me.suspended and (me.role='owner' or exists(select 1 from role_permissions rp where rp.role=me.role and rp.permission=p))) $$;
create or replace function is_owner() returns boolean language sql stable security definer set search_path=public as $$ select exists(select 1 from profiles where id=auth.uid() and role='owner' and not suspended) $$;
create or replace function my_permissions() returns setof text language sql stable security definer set search_path=public as $$
  select permission from role_permissions rp join profiles p on p.role=rp.role where p.id=auth.uid() and not p.suspended $$;

-- Secure owner provisioning (server-side): only a VERIFIED email equal to app_config.owner_email, and only while no owner exists.
create or replace function handle_user() returns trigger language plpgsql security definer set search_path=public as $$
declare om text; r text := 'user';
begin select value into om from app_config where key='owner_email';
  if new.email_confirmed_at is not null and lower(new.email)=lower(om) and not exists(select 1 from profiles where role='owner' and id<>new.id) then r:='owner'; end if;
  insert into profiles(id,email,display_name,role) values (new.id,new.email,split_part(new.email,'@',1),r)
  on conflict (id) do update set email=excluded.email, role=case when profiles.role='user' and excluded.role='owner' then 'owner' else profiles.role end;
  return new; end $$;
drop trigger if exists on_auth_user on auth.users;
create trigger on_auth_user after insert or update of email_confirmed_at on auth.users for each row execute function handle_user();

do $$ declare t text; begin foreach t in array array['profiles','role_permissions','app_settings','user_data','admin_applications','announcements','feature_flags','audit_log','app_config'] loop execute format('alter table %I enable row level security',t); end loop; end $$;
drop policy if exists p_sel on profiles; create policy p_sel on profiles for select using (id=auth.uid() or has_perm('users.view'));
drop policy if exists p_edit on profiles; create policy p_edit on profiles for update using (id=auth.uid()) with check (id=auth.uid() and role=(select role from profiles where id=auth.uid()) and suspended=(select suspended from profiles where id=auth.uid()));
drop policy if exists rp_sel on role_permissions; create policy rp_sel on role_permissions for select using (is_owner());
drop policy if exists s_sel on app_settings; create policy s_sel on app_settings for select using (true);
drop policy if exists d_own on user_data; create policy d_own on user_data for all using (user_id=auth.uid()) with check (user_id=auth.uid() and not exists(select 1 from profiles where id=auth.uid() and suspended));
drop policy if exists a_ins on admin_applications; create policy a_ins on admin_applications for insert with check (user_id=auth.uid() and status='pending');
drop policy if exists a_sel on admin_applications; create policy a_sel on admin_applications for select using (user_id=auth.uid() or is_owner());
drop policy if exists n_sel on announcements; create policy n_sel on announcements for select using ((publish_at<=now() and (expires_at is null or expires_at>now())) or has_perm('announcements.manage'));
drop policy if exists n_all on announcements; create policy n_all on announcements for all using (has_perm('announcements.manage')) with check (has_perm('announcements.manage'));
drop policy if exists f_sel on feature_flags; create policy f_sel on feature_flags for select using (true);
drop policy if exists f_all on feature_flags; create policy f_all on feature_flags for update using (has_perm('features.manage')) with check (has_perm('features.manage'));
drop policy if exists l_sel on audit_log; create policy l_sel on audit_log for select using (has_perm('logs.view'));
-- app_config and direct writes to roles/settings: no client policies (RPC only).

create or replace function log_it(a text, t text, d jsonb default null, r text default 'ok') returns void language sql security definer set search_path=public as $$ insert into audit_log(actor,action,target,detail,result) values (auth.uid(),a,t,d,r) $$;
create or replace function review_application(app_id uuid, approve boolean, grant_role text default 'support_admin') returns void language plpgsql security definer set search_path=public as $$
declare u uuid; begin
  if not is_owner() then perform log_it('review_application',app_id::text,null,'denied'); raise exception 'owner only'; end if;
  if grant_role not in ('system_admin','music_admin','community_admin','support_admin','moderator','analytics_viewer') then raise exception 'invalid role'; end if;
  update admin_applications set status=case when approve then 'approved' else 'rejected' end, reviewed_by=auth.uid(), reviewed_at=now() where id=app_id and status='pending' returning user_id into u;
  if u is null then raise exception 'application not pending'; end if;
  if approve then update profiles set role=grant_role where id=u and role='user'; end if;
  perform log_it(case when approve then 'approve_admin' else 'reject_admin' end,u::text,jsonb_build_object('role',grant_role)); end $$;
create or replace function set_role(target uuid, new_role text) returns void language plpgsql security definer set search_path=public as $$
begin if not is_owner() then perform log_it('set_role',target::text,jsonb_build_object('role',new_role),'denied'); raise exception 'owner only'; end if;
  if new_role not in ('user','system_admin','music_admin','community_admin','support_admin','moderator','analytics_viewer') then raise exception 'invalid role (owner cannot be granted here)'; end if;
  update profiles set role=new_role where id=target and role<>'owner'; perform log_it('set_role',target::text,jsonb_build_object('role',new_role)); end $$;
create or replace function set_suspended(target uuid, flag boolean) returns void language plpgsql security definer set search_path=public as $$
begin if not has_perm('users.suspend') then perform log_it('suspend',target::text,null,'denied'); raise exception 'not allowed'; end if;
  update profiles set suspended=flag where id=target and role<>'owner'; perform log_it('suspend',target::text,jsonb_build_object('suspended',flag)); end $$;
create or replace function set_role_permission(r text, p text, on_ boolean) returns void language plpgsql security definer set search_path=public as $$
begin if not is_owner() then raise exception 'owner only'; end if; if r in ('owner','user') then raise exception 'invalid role'; end if;
  if on_ then insert into role_permissions values (r,p) on conflict do nothing; else delete from role_permissions where role=r and permission=p; end if; perform log_it('role_permission',r,jsonb_build_object('permission',p,'enabled',on_)); end $$;
create or replace function save_setting(k text, v text) returns void language plpgsql security definer set search_path=public as $$
declare need text; begin
  need := case when k in ('app_name','tagline','default_accent','welcome_text') then 'branding.manage' when k in ('app_version','release_notes') then 'releases.manage' when k='maintenance_message' then 'features.manage' else null end;
  if need is null then raise exception 'unknown setting'; end if; if not has_perm(need) then perform log_it('save_setting',k,null,'denied'); raise exception 'not allowed'; end if;
  if char_length(v)>4000 then raise exception 'too long'; end if;
  insert into app_settings values (k,v) on conflict (key) do update set value=excluded.value; perform log_it('save_setting',k); end $$;
create or replace function delete_my_account() returns void language plpgsql security definer set search_path=public,auth as $$
begin if exists(select 1 from profiles where id=auth.uid() and role='owner') then raise exception 'owner cannot self-delete; transfer ownership first'; end if; delete from auth.users where id=auth.uid(); end $$;
revoke all on function review_application,set_role,set_suspended,set_role_permission,save_setting,delete_my_account,log_it from public, anon;
grant execute on function review_application,set_role,set_suspended,set_role_permission,save_setting,delete_my_account,my_permissions,has_perm,is_owner to authenticated;
