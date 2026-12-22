// Copies the LUMA TUNE launcher icons (resources/android/res) into the generated Capacitor Android project,
// and sets the app name / theme colours. Run after `npx cap add android` (part of npm run android:prepare).
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
const res = new URL('../android/app/src/main/res/', import.meta.url);
if (!existsSync(res)) { console.error('android/ not found: run "npx cap add android" first'); process.exit(1); }
cpSync(new URL('../resources/android/res/', import.meta.url), res, { recursive: true });
const strings = new URL('values/strings.xml', res);
if (existsSync(strings)) writeFileSync(strings, readFileSync(strings, 'utf8').replace(/<string name="app_name">[^<]*<\/string>/, '<string name="app_name">LUMA TUNE</string>').replace(/<string name="title_activity_main">[^<]*<\/string>/, '<string name="title_activity_main">LUMA TUNE</string>'));
console.log('Android launcher icons + app name applied');
// v4.1.1: deep link for Google sign-in. Google blocks OAuth inside WebViews, so the app opens the sign-in page in the system browser
// (Custom Tab) and Supabase redirects back to com.lumatune.app://auth-callback, which this intent-filter routes to MainActivity.
const manifest = new URL('../android/app/src/main/AndroidManifest.xml', import.meta.url);
if (existsSync(manifest)) { let m = readFileSync(manifest, 'utf8');
  if (!m.includes('android:host="auth-callback"')) { const filter = `
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="com.lumatune.app" android:host="auth-callback" />
            </intent-filter>
`; const i = m.indexOf('</activity>'); if (i < 0) { console.error('MainActivity not found in AndroidManifest.xml'); process.exit(1); } m = m.slice(0, i) + filter + '        ' + m.slice(i); writeFileSync(manifest, m); }
  if (!m.includes('android:launchMode')) writeFileSync(manifest, readFileSync(manifest, 'utf8').replace(/<activity\b/, '<activity android:launchMode="singleTask"'));
  console.log('Android auth deep link (com.lumatune.app://auth-callback) applied'); }
// v4.3: background playback. The MediaSession plugin runs a foreground service of type "mediaPlayback" while music plays, so the
// WebView keeps playing with the screen off / app in the background and Android shows the media notification + lock-screen controls.
// Android 14 (targetSdk 34) requires FOREGROUND_SERVICE_MEDIA_PLAYBACK for that service type; POST_NOTIFICATIONS covers Android 13+.
if (existsSync(manifest)) { let m = readFileSync(manifest, 'utf8'); const perms = ['android.permission.FOREGROUND_SERVICE', 'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK', 'android.permission.WAKE_LOCK', 'android.permission.POST_NOTIFICATIONS'];
  const add = perms.filter(p => !m.includes(`android:name="${p}"`)).map(p => `    <uses-permission android:name="${p}" />`).join('\n');
  if (add) { m = m.replace(/(<manifest\b[^>]*>)/, `$1\n${add}`); writeFileSync(manifest, m); }
  console.log('Android background-playback permissions applied'); }
