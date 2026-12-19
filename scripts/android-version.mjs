// Stamps package.json "version" into the generated Capacitor Android project (versionName 4.0.0 -> versionCode 40000).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
const v = JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version; const [a, b, c] = v.split(/[.-]/).map(Number);
const code = a * 10000 + b * 100 + c; const f = new URL('../android/app/build.gradle', import.meta.url);
if (!existsSync(f)) { console.error('android/ not found: run "npx cap add android" first'); process.exit(1); }
const s = readFileSync(f, 'utf8').replace(/versionCode\s+\d+/, `versionCode ${code}`).replace(/versionName\s+"[^"]*"/, `versionName "${v}"`);
writeFileSync(f, s); console.log(`Android versionName ${v}, versionCode ${code}`);
