// Copies the LUMA TUNE launcher icons (resources/android/res) into the generated Capacitor Android project,
// and sets the app name / theme colours. Run after `npx cap add android` (part of npm run android:prepare).
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
const res = new URL('../android/app/src/main/res/', import.meta.url);
if (!existsSync(res)) { console.error('android/ not found: run "npx cap add android" first'); process.exit(1); }
cpSync(new URL('../resources/android/res/', import.meta.url), res, { recursive: true });
const strings = new URL('values/strings.xml', res);
if (existsSync(strings)) writeFileSync(strings, readFileSync(strings, 'utf8').replace(/<string name="app_name">[^<]*<\/string>/, '<string name="app_name">LUMA TUNE</string>').replace(/<string name="title_activity_main">[^<]*<\/string>/, '<string name="title_activity_main">LUMA TUNE</string>'));
console.log('Android launcher icons + app name applied');
