-- LUMA TUNE v4.4.0: hide owner setup details from everyone except the owner.
-- Run once in Supabase → SQL Editor (safe to re-run). schema.sql already contains the same change for new projects.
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
grant execute on function owner_setup_status() to anon, authenticated;
