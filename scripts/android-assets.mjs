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
