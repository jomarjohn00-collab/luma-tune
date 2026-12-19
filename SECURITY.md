# LUMA TUNE V4 — Security model

## Principles
- **The database is the security boundary.** Roles live in `profiles.role`. Every privileged action is a `SECURITY DEFINER` RPC that checks the caller first (`owner_ok()`, `has_perm()`), or an RLS-protected table. The frontend only hides UI it knows you can't use.
- **Never trust frontend role values.** A trigger (`guard_profiles`) refuses any change to `role`, `suspended`, `email` or `id` made directly by the `anon`/`authenticated` API roles, whatever request is crafted.
- **Only the public anon key** is in the frontend (`config.js`, generated at deploy time from public Actions *Variables*). The deploy job refuses a `service_role` key. AI keys exist only as Edge Function secrets. Android signing keys only as GitHub *Secrets*.

## Owner provisioning (server-side)
- `app_config.owner_email` (no client access) = `jomarjohn00@gmail.com`.
- Trigger `handle_user()` on `auth.users` promotes an account to `owner` **only** when its `email_confirmed_at` is set by Supabase Auth, its email equals the configured owner email, and **no owner exists**. A unique index allows only one owner.
- `claim_ownership()` lets that same verified account claim the role if its profile existed before the email was configured — same checks, server-side.
- `owner_setup_status()` returns booleans and a masked email for the setup screen; no secrets.

## Owner protection
- The owner cannot be demoted, suspended or deleted (including via cascade from `auth.users`) — the trigger blocks it even in the SQL editor — except through `transfer_ownership()` (owner-only, target must be a verified active account).
- `delete_my_account()` refuses for the owner.
- Optional **require owner MFA** (`app_settings.require_owner_mfa`): owner-only functions then require an `aal2` session (TOTP verified). It can only be switched on from an `aal2` session, so the owner cannot lock themselves out without a factor.
- **Re-authentication**: sensitive owner actions in the UI ask for the password again (`signInWithPassword`, cached 5 min). This is defence-in-depth against an unattended session; the server checks remain the enforcement.

## Roles & permissions
Owner (all permissions, not delegable) · system_admin · music_admin · community_admin · support_admin · moderator · analytics_viewer. Permissions are configurable per role by the owner only (`set_role_permission`). Only the owner can grant/revoke roles, approve/reject admin applications (not their own), suspend administrators, view/restore backups and revoke other users' devices. Default role permissions are seeded once, so re-running the schema never re-grants removed permissions.

## Data protection
- `user_data`, `notifications`, `devices`, `security_events`: users see only their own rows. Suspended users cannot write cloud data.
- Cloud sync uses `push_user_data()` (security invoker, RLS applies) with optimistic concurrency; conflicts are merged client-side per key.
- Shared playlists: private unless public or shared; editors can edit, viewers read; owner-id changes refused; stale edits rejected by version check.

## Input validation & rate limiting
- CHECK constraints on lengths, enums, https-only links, semantic versions; `save_setting()` validates every setting by type (hex colour, version, theme, language, URL, email, bool, int) against `setting_defs`.
- Rate limits in the database (`rate_check`): admin applications 3/day, reports 10/hour, notifications sent 30/hour, new devices 20/day, auth events and client errors 30/hour. AI function: per-user per-minute limit (per instance).
- All user text is HTML-escaped before rendering (`esc()`); no `innerHTML` of raw user data.

## Audit & security events
- `audit_log`: actor, action, target, detail, result (`ok`/`denied`) for every sensitive RPC, including denied attempts.
- `security_events`: first login, **new-device login (also notifies the user in-app)**, suspension/restore, device revoke/restore, MFA enrol/remove, sign-out-everywhere, failed/successful re-authentication.

## Tested (tests/sql/run_sql_tests.py — 122/122 on PostgreSQL 17 with a stand-in auth schema)
Ordinary users cannot become owner, grant themselves roles, read or change others' private data, read `app_config`, use any owner/admin RPC, change settings or flags directly, approve their own application, file pre-approved applications or pre-resolved reports, or create notifications for others. The owner can perform every owner operation. Not yet tested against a live Supabase project.

## Known gaps
- No push notifications for security alerts (in-app only).
- Device revocation takes effect when the device next opens the app (use “Sign out everywhere” for immediate effect).
- AI rate limiting is per Edge-Function instance.
- Supabase Auth's own protections (password strength, CAPTCHA, leaked-password check, sign-up toggle) should be configured in the Supabase dashboard; the in-app “Allow new registrations” flag hides sign-up but **Supabase → Authentication → Allow new users** is the server-side switch.

## Ownership transfer
Preferred: Master Admin → Administrators → Transfer ownership. SQL editor (emergency, as project admin):
```sql
begin;
select set_config('luma.owner_change', 'on', true);
update profiles set role = 'system_admin' where role = 'owner';
update profiles set role = 'owner' where email = 'new-owner@example.com';
update app_config set value = 'new-owner@example.com' where key = 'owner_email';
commit;
```

## Reporting a vulnerability
Email the support address configured in General Settings. Please do not open a public issue for security problems.
