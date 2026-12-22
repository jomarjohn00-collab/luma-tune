#!/usr/bin/env python3
"""LUMA TUNE V4 — database security tests against a REAL PostgreSQL server.

Runs supabase/schema.sql (twice, plus a V3->V4 upgrade run) on top of tests/sql/supabase_stub.sql, then exercises Row Level
Security and every owner/admin RPC as the Supabase roles `anon` and `authenticated` (JWT claims set exactly the way PostgREST does).

Usage:  PGHOST=/tmp PGPORT=54329 PGUSER=postgres python3 tests/sql/run_sql_tests.py
Needs:  pip install "psycopg[binary]"  and a Postgres 14+ superuser connection (creates/drops database `luma_sqltest`).
This is NOT a test against a live Supabase project (GoTrue, PostgREST and Storage are not running here).
"""
import json, os, sys, uuid, pathlib
import psycopg

ROOT = pathlib.Path(__file__).resolve().parents[2]
DB = os.environ.get('LUMA_TEST_DB', 'luma_sqltest')
V3 = os.environ.get('LUMA_V3_SCHEMA', str(ROOT / 'tests/sql/v3_schema.sql'))  # V3 schema for the upgrade test
res = []

def check(name, cond, extra=''):
    res.append((name, bool(cond))); print(('PASS ' if cond else 'FAIL ') + name, ('' if cond else extra))

def admin_conn(db='postgres'):
    return psycopg.connect(dbname=db, autocommit=True)

def run_file(conn, path):
    conn.execute(pathlib.Path(path).read_text())

class Err:
    def __init__(self, e): self.e = e
    def __repr__(self): return f'Err({self.e})'
    def __bool__(self): return False

def is_err(x, needle=''):
    return isinstance(x, Err) and needle.lower() in str(x.e).lower()

def setup(v3_first=False):
    a = admin_conn(); a.execute(f'drop database if exists {DB} with (force)'); a.execute(f'create database {DB}'); a.close()
    c = admin_conn(DB); run_file(c, ROOT / 'tests/sql/supabase_stub.sql')
    if v3_first and V3:
        run_file(c, V3)
        c.execute("insert into auth.users(id,email,email_confirmed_at) values ('00000000-0000-0000-0000-0000000000aa','jomarjohn00@gmail.com',now())")
    run_file(c, ROOT / 'supabase/schema.sql'); run_file(c, ROOT / 'supabase/schema.sql')
    return c

def as_role(c, uid, sql, params=None, aal='aal1', fetch=True, role=None):
    role = role or ('authenticated' if uid else 'anon')
    claims = {'role': role, 'aal': aal}
    if uid: claims['sub'] = str(uid)
    try:
        with c.transaction():
            with c.cursor() as cur:
                cur.execute(f'set local role {role}')
                cur.execute("select set_config('request.jwt.claims', %s, true)", (json.dumps(claims),))
                cur.execute(sql, params)
                out = cur.fetchall() if (fetch and cur.description) else cur.rowcount
        return out
    except Exception as e:
        return Err(e)

def one(x):
    return x[0][0] if isinstance(x, list) and x and x[0] else x

def main():
    # ---------- schema validity / idempotency ----------
    try:
        c = setup(); check('schema.sql runs on a fresh database, twice (idempotent)', True)
    except Exception as e:
        check('schema.sql runs on a fresh database, twice (idempotent)', False, e); return finish()
    if V3:
        c.close()
        try:
            c3 = setup(v3_first=True)
            role = c3.execute("select role from profiles where id='00000000-0000-0000-0000-0000000000aa'").fetchone()[0]
            check('V3 -> V4 upgrade runs (V3 schema then V4 twice) and keeps the V3 owner', role == 'owner', role); c3.close()
        except Exception as e:
            check('V3 -> V4 upgrade runs (V3 schema then V4 twice) and keeps the V3 owner', False, e)
        c = setup()

    q = lambda sql, p=None: c.execute(sql, p).fetchall()
    OWNER, ALICE, BOB, MAL = (uuid.uuid4() for _ in range(4))
    # ---------- owner provisioning ----------
    c.execute("insert into auth.users(id,email) values (%s,'jomarjohn00@gmail.com')", (OWNER,))
    check('unverified owner email is NOT promoted', one(q('select role from profiles where id=%s', (OWNER,))) == 'user')
    st = one(as_role(c, None, 'select owner_setup_status()'))
    check('owner_setup_status (anon): configured+registered, not verified, no role', st and st['email_configured'] and st['registered'] and not st['verified'] and not st['role_assigned'], st)
    check('owner_setup_status masks the email', st and '*' in st['owner_email_masked'] and 'jomarjohn00' not in st['owner_email_masked'], st)
    GI = lambda uid, em, ver=True: c.execute("insert into auth.identities(user_id,provider,provider_id,identity_data) values (%s,'google',%s,%s)", (uid, str(uuid.uuid4()), json.dumps({'email': em, 'email_verified': ver})))
    c.execute('update auth.users set email_confirmed_at=now() where id=%s', (OWNER,))
    check('auto-confirmed owner email (no Google) is NOT promoted', one(q('select role from profiles where id=%s', (OWNER,))) == 'user')
    check('claim_ownership() refused without a verified Google identity', one(as_role(c, OWNER, 'select claim_ownership()')) is False)
    GI(OWNER, 'jomarjohn00@gmail.com', False)
    check('unverified Google identity does NOT promote', one(q('select role from profiles where id=%s', (OWNER,))) == 'user')
    GI(OWNER, 'someone.else@gmail.com', True)
    check('Google identity for a different email does NOT promote', one(q('select role from profiles where id=%s', (OWNER,))) == 'user')
    c.execute("update auth.users set encrypted_password='attacker-hash' where id=%s", (OWNER,)); c.execute("insert into auth.sessions(user_id, created_at) values (%s, now() - interval '1 hour')", (OWNER,))
    GI(OWNER, 'jomarjohn00@gmail.com', True)
    check('owner promotion signs out earlier sessions and clears the e-mail password (pre-account-takeover guard)', one(q('select count(*) from auth.sessions where user_id=%s', (OWNER,))) == 0 and one(q('select encrypted_password from auth.users where id=%s', (OWNER,))) == '')
    check('verified Google identity for the owner email IS promoted to owner (identity trigger)', one(q('select role from profiles where id=%s', (OWNER,))) == 'owner')
    st = one(as_role(c, OWNER, 'select owner_setup_status()'))
    check('owner_setup_status: verified + role assigned', st and st['verified'] and st['role_assigned'] and st['you_are_owner'], st)
    st = one(as_role(c, None, 'select owner_setup_status()'))
    check('v4.4: once an owner exists, anon gets no setup details', st == {'owner_exists': True, 'you_are_owner': False}, st)
    for uid, em in ((ALICE, 'alice@example.com'), (BOB, 'bob@example.com'), (MAL, 'mallory@example.com')):
        c.execute('insert into auth.users(id,email,email_confirmed_at) values (%s,%s,now())', (uid, em))
    # second account with the owner email after owner exists -> not promoted, even with a verified Google identity
    c.execute("update app_config set value='mallory@example.com' where key='owner_email'")
    GI(MAL, 'mallory@example.com', True)
    check('another Google-verified account matching owner_email is NOT promoted while an owner exists', one(q('select role from profiles where id=%s', (MAL,))) == 'user')
    check('claim_ownership() refused while an owner exists', one(as_role(c, MAL, 'select claim_ownership()')) is False)
    c.execute("update app_config set value='jomarjohn00@gmail.com' where key='owner_email'")
    check('only one owner exists', one(q("select count(*) from profiles where role='owner'")) == 1)

    # ---------- ordinary user cannot become owner / admin ----------
    r = as_role(c, ALICE, "update profiles set role='owner' where id=%s", (ALICE,))
    check('user cannot set own role to owner (direct UPDATE)', is_err(r, 'cannot change role'), r)
    r = as_role(c, ALICE, "update profiles set role='system_admin' where id=%s", (ALICE,))
    check('user cannot grant self an admin role (direct UPDATE)', is_err(r, 'cannot change role'), r)
    r = as_role(c, ALICE, "update profiles set suspended=false, role='owner'")
    check('user cannot mass-update roles', is_err(r), r)
    r = as_role(c, ALICE, "select set_role(%s,'system_admin')", (ALICE,))
    check('user cannot call set_role RPC', is_err(r, 'owner only'), r)
    r = as_role(c, ALICE, "insert into role_permissions values ('user','users.view')")
    check('user cannot insert role_permissions', is_err(r), r)
    r = as_role(c, ALICE, "select set_role_permission('support_admin','users.suspend',true)")
    check('user cannot change role permissions', is_err(r, 'owner only'), r)
    r = as_role(c, ALICE, "insert into profiles(id,email,role) values (gen_random_uuid(),'x@x.com','owner')")
    check('user cannot insert an owner profile', is_err(r), r)
    r = as_role(c, ALICE, "update app_config set value='alice@example.com' where key='owner_email'")
    check('user cannot change app_config.owner_email (0 rows)', r == 0, r)
    check('user cannot read app_config', as_role(c, ALICE, 'select * from app_config') == [])
    check('claim_ownership() refused for a non-owner email', one(as_role(c, ALICE, 'select claim_ownership()')) is False)
    r = as_role(c, ALICE, "update profiles set display_name='Alice A' where id=%s", (ALICE,))
    check('user CAN edit own display name', r == 1, r)
    check('user sees only own profile', len(as_role(c, ALICE, 'select id from profiles')) == 1)

    # ---------- private data ----------
    as_role(c, BOB, "insert into user_data(user_id,data) values (%s,'{\"secret\":1}')", (BOB,))
    check("user cannot read other users' user_data", as_role(c, ALICE, 'select * from user_data where user_id=%s', (BOB,)) == [])
    r = as_role(c, ALICE, "update user_data set data='{}' where user_id=%s", (BOB,))
    check("user cannot change other users' user_data (0 rows)", r == 0, r)
    r = as_role(c, ALICE, "insert into user_data(user_id,data) values (%s,'{}') on conflict (user_id) do update set data='{}'", (BOB,))
    check("user cannot upsert other users' user_data", is_err(r), r)
    check("bob's data intact", one(q('select data from user_data where user_id=%s', (BOB,))) == {'secret': 1})
    r = as_role(c, ALICE, "select push_user_data('{\"v\":4}'::jsonb, null)")
    t1 = one(r)['updated_at'] if isinstance(r, list) else None
    check('push_user_data writes own data', isinstance(r, list) and one(r)['conflict'] is False, r)
    r = as_role(c, ALICE, "select push_user_data('{\"v\":4,\"x\":2}'::jsonb, '2000-01-01')")
    check('push_user_data detects a sync conflict (stale base timestamp)', isinstance(r, list) and one(r)['conflict'] is True and one(r)['data'] == {'v': 4}, r)
    r = as_role(c, ALICE, "select push_user_data('{\"v\":4,\"x\":3}'::jsonb, %s::timestamptz)", (t1,))
    check('push_user_data accepts a current base timestamp', isinstance(r, list) and one(r)['conflict'] is False, r)
    check('user cannot read audit_log', as_role(c, ALICE, 'select * from audit_log') == [])
    check('user cannot read security events of others', as_role(c, ALICE, 'select * from security_events where user_id<>%s', (ALICE,)) == [])

    # ---------- owner-only settings ----------
    for name, sql in [('save_setting', "select save_setting('app_name','Hacked')"), ('set_flag', "select set_flag('maintenance_mode',true)"),
                      ('export_backup', 'select export_backup()'), ('restore_backup', "select restore_backup('{\"format\":\"luma-tune-admin-backup\"}')"),
                      ('system_status', 'select system_status()'), ('admin_overview', 'select admin_overview()'), ('admin_search_users', "select * from admin_search_users('')"),
                      ('send_notification', "select send_notification(null,'hi','x')"), ('transfer_ownership', f"select transfer_ownership('{ALICE}')"),
                      ('publish_release', "select publish_release('9.9.9','x')")]:
        r = as_role(c, ALICE, sql); check(f'user cannot access owner/admin RPC {name}', is_err(r), r)
    r = as_role(c, ALICE, "update feature_flags set enabled=false where key='ai_assistant'")
    check('user cannot update feature_flags directly (0 rows)', r == 0, r)
    r = as_role(c, ALICE, "update app_settings set value='Hacked' where key='app_name'")
    check('user cannot update app_settings directly (0 rows)', r == 0, r)
    check('app name unchanged', one(q("select value from app_settings where key='app_name'")) == 'LUMA TUNE')
    r = as_role(c, None, "select set_role(%s,'system_admin')", (ALICE,))
    check('anon cannot execute set_role (permission denied)', is_err(r, 'permission denied'), r)
    check('anon cannot read profiles', as_role(c, None, 'select * from profiles') == [])
    check('anon can read published announcements/flags/settings (public content)', isinstance(as_role(c, None, 'select * from announcements'), list) and len(as_role(c, None, 'select * from feature_flags')) > 5)

    # ---------- admin applications ----------
    r = as_role(c, ALICE, "insert into admin_applications(user_id,message,status) values (%s,'I want to help moderate please','approved')", (ALICE,))
    check('user cannot submit a pre-approved application', is_err(r), r)
    r = as_role(c, ALICE, "insert into admin_applications(user_id,message) values (%s,'I want to help moderate please')", (BOB,))
    check('user cannot apply on behalf of someone else', is_err(r), r)
    r = as_role(c, ALICE, "insert into admin_applications(user_id,message) values (%s,'short')", (ALICE,))
    check('application input validation (min length)', is_err(r), r)
    r = as_role(c, ALICE, "insert into admin_applications(user_id,message) values (%s,'I want to help moderate please') returning id", (ALICE,))
    app_id = one(r); check('user can apply to become admin', isinstance(r, list), r)
    n = one(q("select count(*) from notifications where user_id=%s and kind='admin_application'", (OWNER,)))
    check('owner receives an in-app notification for the application', n == 1, n)
    r = as_role(c, ALICE, "select review_application(%s,true,'system_admin')", (app_id,))
    check('user cannot approve own application', is_err(r, 'owner only'), r)
    r = as_role(c, ALICE, "update admin_applications set status='approved' where id=%s", (app_id,))
    check('user cannot update application status directly (0 rows)', r == 0, r)
    check('alice still a user', one(q('select role from profiles where id=%s', (ALICE,))) == 'user')
    r = as_role(c, OWNER, "select review_application(%s,true,'owner')", (app_id,))
    check('owner cannot grant the owner role through applications', is_err(r, 'invalid role'), r)
    r = as_role(c, OWNER, "select review_application(%s,true,'support_admin','Welcome')", (app_id,))
    check('owner approves application', isinstance(r, list), r)
    check('server assigned the approved role', one(q('select role from profiles where id=%s', (ALICE,))) == 'support_admin')
    check('decision saved in audit log', one(q("select count(*) from audit_log where action='approve_admin' and target=%s", (str(ALICE),))) == 1)
    check('applicant notified of the decision', one(q("select count(*) from notifications where user_id=%s and kind='admin_application'", (ALICE,))) == 1)
    r = as_role(c, BOB, "insert into admin_applications(user_id,message) values (%s,'Please make me an admin, thanks')", (BOB,))
    r2 = as_role(c, BOB, "insert into admin_applications(user_id,message) values (%s,'Second pending application here')", (BOB,))
    check('second pending application rejected (one pending per user)', not is_err(r) and is_err(r2), (r, r2))

    # ---------- delegated admin (support_admin) ----------
    check('support_admin can view users', len(as_role(c, ALICE, 'select id from profiles')) >= 4)
    r = as_role(c, ALICE, "select set_role(%s,'moderator')", (BOB,))
    check('support_admin cannot change roles', is_err(r, 'owner only'), r)
    r = as_role(c, ALICE, "select set_suspended(%s,true,'x')", (BOB,))
    check('support_admin without users.suspend cannot suspend', is_err(r, 'not allowed'), r)
    r = as_role(c, ALICE, "select save_setting('app_name','X')")
    check('support_admin cannot change branding', is_err(r, 'not allowed'), r)

    # ---------- reports + rate limiting ----------
    ids = []
    for i in range(10):
        r = as_role(c, BOB, "insert into reports(target_type,target_id,reason) values ('app','x','Something is wrong number " + str(i) + "') returning id"); ids.append(one(r))
    r = as_role(c, BOB, "insert into reports(target_type,reason) values ('app','eleventh report in an hour')")
    check('reports are rate limited (11th within an hour rejected)', is_err(r, 'rate limit'), r)
    check('reporter sees own reports only', len(as_role(c, BOB, 'select id from reports')) == 10 and as_role(c, MAL, 'select id from reports') == [])
    r = as_role(c, BOB, "select handle_report(%s,'resolved','x')", (ids[0],))
    check('user cannot handle reports', is_err(r, 'not allowed'), r)
    r = as_role(c, ALICE, "select handle_report(%s,'resolved','Fixed')", (ids[0],))
    check('support_admin (reports.manage) can handle a report', isinstance(r, list), r)
    r = as_role(c, BOB, "insert into reports(target_type,reason,status) values ('app','pre-resolved report','resolved')")
    check('user cannot file a pre-resolved report', is_err(r), r)

    # ---------- owner powers ----------
    ok = lambda sql, p=None, aal='aal1': as_role(c, OWNER, sql, p, aal=aal)
    check('owner: save_setting app_name', isinstance(ok("select save_setting('app_name','LUMA TUNE')"), list))
    r = ok("select save_setting('default_accent','purple')"); check('owner: invalid accent rejected (validation)', is_err(r, 'hex'), r)
    r = ok("select save_setting('app_version','v4')"); check('owner: invalid version rejected (validation)', is_err(r, 'version'), r)
    r = ok("select save_setting('logo_url','http://insecure.example/logo.png')"); check('owner: non-https logo rejected', is_err(r, 'https'), r)
    check('owner: set_flag', isinstance(ok("select set_flag('maintenance_mode',true)"), list) and one(q("select enabled from feature_flags where key='maintenance_mode'")) is True)
    ok("select set_flag('maintenance_mode',false)")
    check('owner: set_role', isinstance(ok("select set_role(%s,'music_admin')", (MAL,)), list) and one(q('select role from profiles where id=%s', (MAL,))) == 'music_admin')
    check('owner: set_role_permission', isinstance(ok("select set_role_permission('music_admin','logs.view',true)"), list))
    check('music_admin now has logs.view', 'logs.view' in [x[0] for x in as_role(c, MAL, 'select * from my_permissions()')])
    check('owner: set_suspended on user', isinstance(ok("select set_suspended(%s,true,'spam')", (BOB,)), list))
    r = as_role(c, BOB, "insert into user_data(user_id,data) values (%s,'{}') on conflict (user_id) do update set data='{}'", (BOB,))
    check('suspended user cannot write cloud data', is_err(r), r)
    ok("select set_suspended(%s,false)", (BOB,))
    check('owner: admin_overview', isinstance(ok('select admin_overview()'), list) and one(ok('select admin_overview()'))['total_users'] == 4)
    check('owner: system_status', isinstance(ok('select system_status()'), list) and one(ok('select system_status()'))['rls_enabled_all'] is True)
    check('owner: admin_search_users', len(ok("select id from admin_search_users('alice')")) == 1)
    bk = ok('select export_backup()'); check('owner: export_backup', isinstance(bk, list) and one(bk)['format'] == 'luma-tune-admin-backup')
    r = ok('select restore_backup(%s::jsonb)', (json.dumps(one(bk)),)); check('owner: restore_backup', isinstance(r, list) and one(r)['restored'] > 0, r)
    check('owner: publish_release sets app_version', isinstance(ok("select publish_release('4.0.1','Fixes')"), list) and one(q("select value from app_settings where key='app_version'")) == '4.0.1')
    check('owner: send_notification to all', one(ok("select send_notification(null,'Hello','Welcome to V4')")) == 4)
    check('owner: announcements insert', isinstance(ok("insert into announcements(title,body) values ('Hi','There') returning id"), list))
    check('owner: curated music insert', isinstance(ok("insert into curated_tracks(title,artist,link_url) values ('Song','Artist','https://music.youtube.com/') returning id"), list))
    r = ok("insert into curated_tracks(title,link_url) values ('Bad','javascript:alert(1)')"); check('curated link must be https (validation)', is_err(r), r)
    check('owner: reads audit log', len(ok('select id from audit_log')) > 5)

    # ---------- devices & security ----------
    r = as_role(c, BOB, "select record_device('device-bob-0001','Chrome on Android','android','UA')")
    check('record_device first device', isinstance(r, list) and one(r)['new_device'] is True, r)
    as_role(c, BOB, "select record_device('device-bob-0002','Firefox on Linux','web','UA')")
    check('new-device sign-in creates a security alert notification', one(q("select count(*) from notifications where user_id=%s and kind='security'", (BOB,))) == 1)
    check('owner sees security events', len(ok('select id from security_events')) >= 2)
    check('user cannot see other users devices', as_role(c, ALICE, 'select * from devices where user_id=%s', (BOB,)) == [] or 'devices.view' in [x[0] for x in as_role(c, ALICE, 'select * from my_permissions()')])
    r = as_role(c, MAL, "select revoke_device(%s,'device-bob-0001')", (BOB,)); check("user cannot revoke another user's device", is_err(r, 'not allowed'), r)
    check('owner can revoke a device', isinstance(ok("select revoke_device(%s,'device-bob-0001')", (BOB,)), list))
    r = as_role(c, BOB, "select record_device('device-bob-0001','Chrome on Android','android','UA')")
    check('revoked device is reported back to the client', isinstance(r, list) and one(r)['revoked'] is True, r)
    r = as_role(c, ALICE, "insert into notifications(user_id,title) values (%s,'fake')", (BOB,)); check('user cannot create notifications for others', is_err(r), r)

    # ---------- owner protection ----------
    r = ok("select set_role(%s,'user')", (OWNER,)); check('owner cannot demote self via set_role', is_err(r), r)
    try:
        c.execute("update profiles set role='user' where id=%s", (OWNER,)); check('owner protected from demotion even in SQL editor', False)
    except Exception as e: check('owner protected from demotion even in SQL editor', 'protected' in str(e), e)
    try:
        c.execute('delete from auth.users where id=%s', (OWNER,)); check('owner protected from deletion (auth.users cascade blocked)', False)
    except Exception as e: check('owner protected from deletion (auth.users cascade blocked)', 'protected' in str(e), e)
    r = ok('select delete_my_account()'); check('owner cannot self-delete', is_err(r, 'owner cannot'), r)
    r = as_role(c, ALICE, "select set_suspended(%s,true)", (OWNER,)); check('admin cannot suspend the owner', is_err(r), r)
    check('owner still owner', one(q('select role from profiles where id=%s', (OWNER,))) == 'owner')

    # ---------- owner MFA requirement ----------
    r = ok("select save_setting('require_owner_mfa','true')"); check('requiring owner MFA needs an AAL2 session', is_err(r, 'two-factor'), r)
    check('owner (aal2) enables require_owner_mfa', isinstance(ok("select save_setting('require_owner_mfa','true')", aal='aal2'), list))
    r = ok("select save_setting('app_name','LUMA TUNE')"); check('with MFA required, AAL1 owner session is denied', is_err(r, 'not allowed'), r)
    check('with MFA required, AAL2 owner session works', isinstance(ok("select save_setting('app_name','LUMA TUNE')", aal='aal2'), list))
    ok("select save_setting('require_owner_mfa','false')", aal='aal2')

    # ---------- shared / collaborative playlists ----------
    CAROL = uuid.uuid4(); c.execute("insert into auth.users(id,email,email_confirmed_at) values (%s,'carol@example.com',now())", (CAROL,)); MAL = CAROL  # plain user (no playlists.manage)
    pl = one(as_role(c, BOB, "insert into shared_playlists(name,items) values ('Road trip','[]') returning id"))
    check('private shared playlist hidden from others', as_role(c, MAL, 'select id from shared_playlists where id=%s', (pl,)) == [])
    r = as_role(c, MAL, "select share_playlist(%s,'carol@example.com')", (pl,)); check('non-owner cannot share a playlist', is_err(r, 'only the playlist owner'), r)
    check('owner of playlist shares as viewer', isinstance(as_role(c, BOB, "select share_playlist(%s,'carol@example.com','viewer')", (pl,)), list))
    check('viewer can read', len(as_role(c, MAL, 'select id from shared_playlists where id=%s', (pl,))) == 1)
    r = as_role(c, MAL, "update shared_playlists set name='hijack' where id=%s", (pl,)); check('viewer cannot edit (0 rows)', r == 0, r)
    as_role(c, BOB, "select share_playlist(%s,'carol@example.com','editor')", (pl,))
    r = as_role(c, MAL, "update shared_playlists set items='[{\"title\":\"x\"}]', version=1 where id=%s", (pl,)); check('editor can edit', r == 1, r)
    r = as_role(c, BOB, "update shared_playlists set name='stale', version=1 where id=%s", (pl,)); check('stale edit rejected (version conflict)', is_err(r, 'version conflict'), r)
    r = as_role(c, MAL, "update shared_playlists set owner_id=%s, version=2 where id=%s", (MAL, pl)); check('editor cannot take ownership', is_err(r), r)
    r = as_role(c, MAL, 'delete from shared_playlists where id=%s', (pl,)); check('editor cannot delete (0 rows)', r == 0, r)

    # ---------- ownership transfer ----------
    check('owner can transfer ownership to a verified account', isinstance(ok('select transfer_ownership(%s)', (ALICE,)), list) and one(q('select role from profiles where id=%s', (ALICE,))) == 'owner')
    check('previous owner becomes system_admin', one(q('select role from profiles where id=%s', (OWNER,))) == 'system_admin')
    as_role(c, ALICE, 'select transfer_ownership(%s)', (OWNER,))
    check('ownership transferred back', one(q('select role from profiles where id=%s', (OWNER,))) == 'owner' and one(q("select value from app_config where key='owner_email'")) == 'jomarjohn00@gmail.com')
    # emergency transfer procedure documented in SECURITY.md (SQL editor, as project admin)
    try:
        with c.transaction():
            c.execute("select set_config('luma.owner_change','on',true)"); c.execute("update profiles set role='system_admin' where role='owner'")
            c.execute("update profiles set role='owner' where email='bob@example.com'"); c.execute("update app_config set value='bob@example.com' where key='owner_email'")
        check('SECURITY.md emergency ownership transfer works from the SQL editor', one(q('select role from profiles where id=%s', (BOB,))) == 'owner')
    except Exception as e: check('SECURITY.md emergency ownership transfer works from the SQL editor', False, e)
    c.close(); finish()

def finish():
    p = sum(ok for _, ok in res); print(f'\n{p}/{len(res)} SQL security tests passed'); sys.exit(0 if p == len(res) else 1)

if __name__ == '__main__':
    main()
