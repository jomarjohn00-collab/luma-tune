// Supabase client (optional). Without config the app runs fully in Local Mode.
// SECURITY: only the PUBLIC anon key is ever used here. Every privileged action is an RPC or an RLS-protected table that
// re-checks the caller in the database (see supabase/schema.sql). Hiding a button in the UI is never the security boundary.
const C = window.LUMA_CONFIG || {};
// Test-only seam: tests/e2e.py injects window.LUMA_TEST_CLOUD (an object of fake cloud methods) before the app loads, to render
// the admin dashboard without a live Supabase project. Production builds never set it, and it grants nothing server-side.
const TEST = window.LUMA_TEST_CLOUD || null;
export const cloudEnabled = !!TEST || !!(C.SUPABASE_URL && C.SUPABASE_ANON_KEY && /^https:\/\//.test(C.SUPABASE_URL));
let sb = null;
export async function initCloud() {
  if (TEST) return TEST; if (!cloudEnabled) return null; if (sb) return sb;
  const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm');
  // The Android app (Capacitor WebView) uses PKCE: Google sign-in runs in the system browser and returns a ?code= via the
  // com.lumatune.app://auth-callback deep link, which the app exchanges for a session (the verifier stays in the app's storage).
  sb = createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: !isNative(), flowType: isNative() ? 'pkce' : 'implicit' } }); return sb;
}
const need = () => { if (!sb) throw new Error('Cloud is not configured'); return sb; };
const ok = ({ data, error }) => { if (error) { const e = new Error(error.message); e.code = error.code || error.error_code || ''; e.status = error.status || 0; throw e; } return data; };
export const isNative = () => !!window.Capacitor?.isNativePlatform?.();
export const PAGES_URL = 'https://jomarjohn00-collab.github.io/luma-tune/';
export const NATIVE_CALLBACK = 'com.lumatune.app://auth-callback';
// Email links (confirm / reset / magic) must open a real web page: in the APK location.origin is https://localhost, which a phone's
// browser cannot open, so the app sends them to the public Pages URL instead.
const redirect = () => isNative() ? (C.PUBLIC_URL || PAGES_URL) : location.origin + location.pathname; // works from a GitHub Pages sub-path
let provCache = null;
const ROLES = ['system_admin', 'music_admin', 'community_admin', 'support_admin', 'moderator', 'analytics_viewer'];
const real = {
  // ---- auth ----
  session: async () => (await need().auth.getSession()).data.session,
  onAuth: cb => need().auth.onAuthStateChange((e, s) => cb(s, e)),
  signUp: (email, password) => need().auth.signUp({ email, password, options: { emailRedirectTo: redirect() } }).then(ok),
  signIn: (email, password) => need().auth.signInWithPassword({ email, password }).then(ok),
  reauth: (email, password) => need().auth.signInWithPassword({ email, password }).then(ok), // re-verifies the password for sensitive owner actions
  magic: email => need().auth.signInWithOtp({ email, options: { emailRedirectTo: redirect() } }).then(ok),
  // Which sign-in providers the project has switched on (public endpoint). Used to avoid sending users to Supabase's raw JSON error.
  providers: async () => { if (provCache && Date.now() - provCache.t < 60000) return provCache.v; const r = await fetch(C.SUPABASE_URL + '/auth/v1/settings', { headers: { apikey: C.SUPABASE_ANON_KEY } }); if (!r.ok) throw new Error('Could not reach the sign-in server'); const j = await r.json(); provCache = { t: Date.now(), v: j.external || {} }; return provCache.v; },
  google: async () => {
    if (!isNative()) return ok(await need().auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname } }));
    // Google blocks OAuth in WebViews (disallowed_useragent): open the system browser / Custom Tab and come back via the deep link.
    const d = ok(await need().auth.signInWithOAuth({ provider: 'google', options: { redirectTo: NATIVE_CALLBACK, skipBrowserRedirect: true } }));
    const P = window.Capacitor?.Plugins; if (P?.Browser?.open) await P.Browser.open({ url: d.url, presentationStyle: 'popover' }); else if (P?.App?.openUrl) await P.App.openUrl({ url: d.url }); else window.open(d.url, '_system'); return d;
  },
  exchangeCode: async code => ok(await need().auth.exchangeCodeForSession(code)),
  setSessionTokens: async (access_token, refresh_token) => ok(await need().auth.setSession({ access_token, refresh_token })),
  resend: (email, type = 'signup') => need().auth.resend({ type, email, options: { emailRedirectTo: redirect() } }).then(ok),
  forgot: email => need().auth.resetPasswordForEmail(email, { redirectTo: redirect() }).then(ok),
  setPassword: p => need().auth.updateUser({ password: p }).then(ok),
  signOut: (all = false) => need().auth.signOut({ scope: all ? 'global' : 'local' }).then(ok),
  // ---- two-factor (Supabase Auth MFA, TOTP) ----
  mfaFactors: async () => ok(await need().auth.mfa.listFactors()),
  mfaEnroll: async () => ok(await need().auth.mfa.enroll({ factorType: 'totp', friendlyName: 'LUMA TUNE ' + new Date().toISOString().slice(0, 10) })),
  mfaVerify: async (factorId, code) => { const ch = ok(await need().auth.mfa.challenge({ factorId })); return ok(await need().auth.mfa.verify({ factorId, challengeId: ch.id, code })); },
  mfaUnenroll: async factorId => ok(await need().auth.mfa.unenroll({ factorId })),
  aal: async () => ok(await need().auth.mfa.getAuthenticatorAssuranceLevel()),
  // ---- profile & sync ----
  profile: async id => ok(await need().from('profiles').select('*').eq('id', id).maybeSingle()),
  saveProfile: (id, p) => need().from('profiles').update({ display_name: p.display_name, avatar_url: p.avatar_url, language: p.language }).eq('id', id).then(ok),
  pull: async id => ok(await need().from('user_data').select('data,updated_at').eq('user_id', id).maybeSingle()),
  pushSafe: (data, base) => need().rpc('push_user_data', { p_data: data, p_base: base || null }).then(ok),
  // ---- public content ----
  announcements: async () => ok(await need().from('announcements').select('*').order('pinned', { ascending: false }).order('publish_at', { ascending: false }).limit(30)),
  flags: async () => ok(await need().from('feature_flags').select('*').order('key')),
  settings: async () => Object.fromEntries(ok(await need().from('app_settings').select('key,value')).map(x => [x.key, x.value])),
  curated: async () => ok(await need().from('curated_tracks').select('*').order('sort').order('created_at', { ascending: false }).limit(100)),
  releases: async () => ok(await need().from('releases').select('*').order('published_at', { ascending: false }).limit(50)),
  setupStatus: async () => ok(await need().rpc('owner_setup_status')),
  claimOwnership: async () => ok(await need().rpc('claim_ownership')),
  // ---- notifications, devices, security ----
  notifications: async () => ok(await need().from('notifications').select('*').order('created_at', { ascending: false }).limit(50)),
  markRead: ids => need().rpc('mark_notifications_read', { ids: ids || null }).then(ok),
  recordDevice: d => need().rpc('record_device', { p_device: d.id, p_label: d.label, p_platform: d.platform, p_ua: d.ua }).then(ok),
  myDevices: async uid => ok(await need().from('devices').select('*').eq('user_id', uid).order('last_seen', { ascending: false })),
  devicesAll: async () => ok(await need().from('devices').select('*, profiles:user_id(email)').order('last_seen', { ascending: false }).limit(200)),
  revokeDevice: (user, device, on = true) => need().rpc('revoke_device', { p_user: user, p_device: device, p_revoked: on }).then(ok),
  reportAuthEvent: (kind, detail) => need().rpc('report_auth_event', { kind, detail: detail || null }).then(ok),
  logError: (msg, ctx) => need().rpc('log_client_error', { msg: String(msg).slice(0, 500), ctx: ctx || null }).then(ok),
  securityEvents: async () => ok(await need().from('security_events').select('*').order('at', { ascending: false }).limit(100)),
  // ---- reports ----
  report: (target_type, target_id, reason) => need().from('reports').insert({ target_type, target_id, reason }).then(ok),
  reports: async () => ok(await need().from('reports').select('*').order('created_at', { ascending: false }).limit(100)),
  handleReport: (id, status, note) => need().rpc('handle_report', { rid: id, new_status: status, note: note || null }).then(ok),
  // ---- admin applications & roles ----
  apply: (uid, message) => need().from('admin_applications').insert({ user_id: uid, message, status: 'pending' }).then(ok),
  myApps: async uid => ok(await need().from('admin_applications').select('*').eq('user_id', uid).order('created_at', { ascending: false })),
  apps: async () => ok(await need().from('admin_applications').select('*, profiles:user_id(email,display_name)').order('created_at', { ascending: false })),
  review: (id, approve, grant_role = 'support_admin', note = null) => need().rpc('review_application', { app_id: id, approve, grant_role, note }).then(ok),
  perms: async () => ok(await need().rpc('my_permissions')),
  permissionsCatalog: async () => ok(await need().from('permissions').select('*').order('key')),
  rolePerms: async () => { const r = ok(await need().from('role_permissions').select('*')); const o = {}; ROLES.forEach(x => o[x] = []); r.forEach(x => (o[x.role] ||= []).push(x.permission)); return o; },
  setRolePerm: (r, p, on) => need().rpc('set_role_permission', { r, p, on_: on }).then(ok),
  users: async (q = '') => ok(await need().rpc('admin_search_users', { q, lim: 200 })),
  setRole: (t, r) => need().rpc('set_role', { target: t, new_role: r }).then(ok),
  suspend: (t, f, reason) => need().rpc('set_suspended', { target: t, flag: f, reason: reason || null }).then(ok),
  transferOwnership: t => need().rpc('transfer_ownership', { new_owner: t }).then(ok),
  // ---- content & configuration ----
  saveSetting: (k, v) => need().rpc('save_setting', { k, v: String(v ?? '') }).then(ok),
  setFlag: (key, enabled) => need().rpc('set_flag', { k: key, on_: enabled }).then(ok),
  saveAnn: a => (a.id ? need().from('announcements').update(a).eq('id', a.id) : need().from('announcements').insert(a)).then(ok),
  delAnn: id => need().from('announcements').delete().eq('id', id).then(ok),
  saveCurated: t => (t.id ? need().from('curated_tracks').update(t).eq('id', t.id) : need().from('curated_tracks').insert(t)).then(ok),
  delCurated: id => need().from('curated_tracks').delete().eq('id', id).then(ok),
  publishRelease: (ver, notes, chan = 'stable') => need().rpc('publish_release', { ver, notes, chan, make_current: true }).then(ok),
  sendNotification: (target, title, body) => need().rpc('send_notification', { target: target || null, t: title, b: body }).then(ok),
  uploadLogo: async file => { const path = `logo-${Date.now()}.${(file.name.split('.').pop() || 'png').toLowerCase().replace(/[^a-z]/g, '')}`; ok(await need().storage.from('branding').upload(path, file, { upsert: false, contentType: file.type })); return need().storage.from('branding').getPublicUrl(path).data.publicUrl; },
  audit: async () => ok(await need().from('audit_log').select('*').order('at', { ascending: false }).limit(100)),
  clientErrors: async () => ok(await need().from('client_errors').select('*').order('at', { ascending: false }).limit(50)),
  overview: async () => ok(await need().rpc('admin_overview')),
  systemStatus: async () => ok(await need().rpc('system_status')),
  exportBackup: async () => ok(await need().rpc('export_backup')),
  restoreBackup: async b => ok(await need().rpc('restore_backup', { b })),
  // ---- shared / collaborative playlists ----
  sharedPlaylists: async () => ok(await need().from('shared_playlists').select('*').order('updated_at', { ascending: false }).limit(100)),
  createShared: p => need().from('shared_playlists').insert({ name: p.name, description: p.description || null, is_public: !!p.is_public, items: p.items || [] }).select().single().then(ok),
  updateShared: p => need().from('shared_playlists').update({ name: p.name, items: p.items, is_public: p.is_public, version: p.version }).eq('id', p.id).select().single().then(ok),
  deleteShared: id => need().from('shared_playlists').delete().eq('id', id).then(ok),
  sharePlaylist: (pl, email, role = 'editor') => need().rpc('share_playlist', { pl, member_email: email, member_role: role }).then(ok),
  deleteAccount: () => need().rpc('delete_my_account').then(ok),
  ai: async (prompt, library) => { const r = await need().functions.invoke(C.AI_FUNCTION || 'ai-assistant', { body: { prompt, library } }); if (r.error) throw new Error(r.error.message); return r.data; }
};
export const cloud = TEST ? { ...real, ...TEST } : real;
export const ADMIN_ROLES = ROLES;
