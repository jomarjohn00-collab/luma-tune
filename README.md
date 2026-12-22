# LUMA TUNE v4.6 — PLAY. DISCOVER. FEEL.

Free music player and music downloader for **Web (PWA)** and **Android** (Capacitor 6 + a small native layer). No subscriptions, no ads. Works offline with **no setup** (Local Mode); accounts, cloud sync and the Master Admin Dashboard are optional (Supabase).

## What's new in 4.6.0 (2026-12-22)
| Area | 4.6 |
|---|---|
| YouTube removed | The YouTube integration is gone completely: provider, embedded IFrame player, player cards, background-pause rules, download warnings, "find a free MP3" flow, YouTube settings, region charts, deploy-time shelves (`yt-shelves.json`, `scripts/yt-shelves.mjs`), the `YT_API_KEY` variable and every YouTube string, style and test. Songs saved by older versions from that source stay in your library (likes, playlists, history) but are marked unavailable; playing one opens **Other versions** instead of crashing. |
| Luma Music Hub | New main source (`js/hub.js`) with a modular provider interface (`search`, `streamUrl`, `canDownload`, `downloadUrl`, `metadata`). Providers: **Audius** (official API, discovery host `api.audius.co`, `/stream` for playback, `/download` only for tracks the artist made downloadable), **Internet Archive** (advancedsearch + metadata API; Creative Commons / public-domain items only; access-restricted, stream-only, dark items and private files skipped; real MP3 files only), **MusicBrainz** (album metadata, identifying User-Agent, ~1 request/s with 503 back-off) + **Cover Art Archive** (artwork). Metadata-only sources never get a play or download button; download URLs are never invented. |
| Smart search | One query, every provider in parallel: songs, artists, albums, playlists, recordings and genres. Songs are de-duplicated across providers (bare title + main artist + version tags + duration within 4 s); each result shows its provider badge (A / IA / MB) and a **+N** chip to choose the source you prefer. A failing provider never hides the others. Preferred source is a setting. |
| Albums | MusicBrainz album page: artwork, artist, release date, track list with durations, Play album, Shuffle album, Download (only tracks with a downloadable source), Add to library. Every track is matched on its own on Audius / Internet Archive (strict match: same title, artist, length within 7 s, no remix/cover/live), so one unavailable track never blocks the album. |
| Other versions | When a song can't be downloaded, LUMA TUNE searches the other providers, compares title, artist, album and duration, flags **remix / cover / live / acoustic / instrumental / sped-up** versions and lets you pick. Optional **Auto-match downloads** setting downloads only an exact, downloadable match. If nothing authorized exists, a clear message says so. |
| Downloads | Single, multiple, album, playlist and collection downloads; parallel; pause / resume (HTTP Range) / retry / cancel and Pause all / Resume all / Retry failed / Cancel all; real progress, speed and time left; circular progress; verification (complete length, not a text/HTML/JSON page, real audio signature) before a file counts; failures are always shown with the real reason; the queue is kept in IndexedDB and restored on launch; no download-count limit. Downloads page: **Downloaded** (songs, albums, artists, playlists, files, storage) and **In progress** (Active / Queued / Paused / Failed). |
| Android native layer | `native/android/` (Java, copied into the generated project by `scripts/android-native.mjs`): a local Capacitor plugin **LumaNative** + a **WorkManager** download worker with a foreground *dataSync* notification, so downloads keep going when the app is minimised, the phone is locked or the screen is off, survive the app being closed, wait for the network and retry with back-off (files go to the app's private storage and play through Capacitor's file URL). While a song streams, a partial wake lock + Wi-Fi lock keep the stream alive with the screen off. Manifest gets `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_DATA_SYNC`, `FOREGROUND_SERVICE_MEDIA_PLAYBACK`, `POST_NOTIFICATIONS`, `WAKE_LOCK`. Media notification, lock-screen and Bluetooth controls keep using the existing `@jofr/capacitor-media-session` foreground media service. |
| Lyrics | LRCLIB is fetched on every song change and cached on the song; a result whose artist clearly differs or whose length is >20 s off is rejected; the lyrics view is tied to the playing song's id, so the previous song's lyrics are never shown; manual refresh ("Find online"). |
| Fixes | Phone (down to 320 px) and tablet layouts: no horizontal overflow (tested at 320 / 412 / 1024 px), long titles/buttons wrap, two-column song lists and wider content on tablets; library search no longer crashes on songs without an album; retired settings are cleaned up on upgrade. |

Earlier releases (4.0–4.5: Black Liquid Glass design, pitch shifter, word-by-word lyrics, cloud sync, Master Admin Dashboard, Downloads page, Internet Archive) are described in the git history.

## 1. Deploy to GitHub Pages (Local Mode — works immediately)
1. Create a GitHub repository and upload **everything in this folder, including the hidden `.github/` folder**. Push to `main`.
2. Repository → **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. **Actions → “Deploy web to GitHub Pages”** runs: unit tests and database security tests must pass, then it deploys and smoke-tests the URL. Browser end-to-end tests run alongside for information (they never block a deploy).
4. Open `https://<user>.github.io/<repo>/`. All paths are relative, the service worker scope is the sub-path and the manifest uses `start_url: "./"`, so the sub-path works (tested).
5. Android Chrome: menu → **Install app**. Desktop Chrome/Edge: install icon in the address bar.

Without Supabase variables the site deploys in **Local Mode**: library, playback, studio, lyrics, assistant, stats, backups — all on-device.

## 2. Accounts, sync and the Master Admin Dashboard (Supabase, free tier)
1. **Create a Supabase project** at supabase.com.
2. **Verify the owner email.** `supabase/schema.sql` sets `owner_email = jomarjohn00@gmail.com`. Make sure you control that inbox. If you use another address, change the line `insert into app_config values ('owner_email', …)` **before** anyone signs up (or later: `update app_config set value='you@example.com' where key='owner_email';` while no owner exists).
3. **Run `supabase/schema.sql`** in the SQL editor. It is idempotent (safe to re-run) and upgrades a V3 database in place.
4. **Authentication → URL configuration**: Site URL = your Pages URL (`https://<user>.github.io/<repo>/`); add the same URL to **Redirect URLs**. Keep **Confirm email** ON (owner provisioning requires a verified email).
5. **Google sign-in (optional)**: create an OAuth client in Google Cloud (Web application; authorised redirect URI `https://<project-ref>.supabase.co/auth/v1/callback`), then paste its Client ID/Secret into Supabase → Authentication → Providers → Google.
6. **Two-factor (optional)**: Supabase → Authentication → Multi-Factor → enable **TOTP**.
7. Repository → **Settings → Secrets and variables → Actions → Variables** (not Secrets — these two values are public by design): add `SUPABASE_URL`.
8. …and `SUPABASE_ANON_KEY` (the **anon public** key). The deploy job refuses a `service_role` key.
9. **Re-run the deploy workflow** (Actions → Deploy → Run workflow).
10. **Sign up in the app with the owner email** and click the verification link Supabase sends.
11. **Sign in → Settings → Owner setup status** shows four green checks (email configured, registered, verified, role assigned) and **Master Admin** appears in the menu.

The database — not the app — promotes the owner: a trigger on `auth.users` makes the account owner only when its email is verified, equals `app_config.owner_email`, and no owner exists yet. Nobody can claim ownership from the browser.

### Master Admin Dashboard (21 sections)
Overview (users, active 7 d, new 30 d, pending applications, active admins, open reports, synced plays, version, security events, errors, system status, recent events) · Users (search, suspend/restore with reason, role change) · Administrators (staff list, revoke, role ↔ permission matrix, ownership transfer) · Admin Applications (approve with role / reject with note; owner gets an in-app notification for each application) · Announcements · Music Management (curated links shown on Home) · Playlists (moderate shared playlists) · AI Assistant (on/off, model override, extra instructions, rate, live test) · Feature Flags · Branding & Appearance (name, tagline, accent, default theme, welcome/onboarding text, **logo upload to Supabase Storage bucket `branding`**) · Notifications (send in-app) · Reports · Security Center (security & login events, denied actions, require-owner-MFA) · Device Management (all devices, revoke) · Cloud & Database (size, Postgres version, schema version, RLS check, rows per table) · Backups (export / restore configuration JSON) · Maintenance Mode · App Versions · Release Notes · Audit Logs (+ client errors) · General Settings (+ owner setup status).
Sensitive owner actions (approve/reject, roles, permissions, suspend, device revoke, backup export/restore, ownership transfer, MFA requirement) ask for the password again (valid 5 minutes).

### Optional AI chat
```bash
npm i -g supabase && supabase login && supabase link --project-ref <ref>
supabase secrets set AI_PROVIDER_URL=https://api.openai.com/v1/chat/completions AI_API_KEY=sk-... AI_MODEL=gpt-4o-mini
supabase functions deploy ai-assistant
```
Any OpenAI-compatible chat-completions endpoint works. Cost: pay-per-use with your provider (small models are a fraction of a cent per request). Without it, the local assistant handles all built-in commands.

## 3. Android APK
**Actions → Build Android APK → Run workflow** → download the `luma-tune-debug-apk` artifact. A pushed tag `v*` also attaches `LUMA-TUNE-v<major.minor>.apk` to the GitHub release.

What the workflow does (Capacitor 6, JDK 17, Android SDK 34): `npm install` → unit tests → `npm run build:web` → `npx cap add android` / `npx cap sync android` → `node scripts/android-version.mjs` (versionName 4.6.0 / versionCode 40600) → `node scripts/android-assets.mjs` (icons, app name, auth deep link, media permissions) → `node scripts/android-native.mjs` (LumaNative plugin, WorkManager dependency `androidx.work:work-runtime:2.9.1`, data-sync foreground service) → `./gradlew assembleDebug assembleRelease`.

Locally: `npm install && npm run android:prepare && cd android && ./gradlew clean assembleDebug` (needs JDK 17 + Android SDK 34).

**Background behaviour on real phones:** music and downloads continue with the screen off on stock Android. Some manufacturers (Xiaomi, Oppo/Realme, Vivo, Huawei, Samsung "deep sleeping apps", Infinix/Tecno) stop background apps aggressively — set LUMA TUNE to *Unrestricted* in Settings › Apps › LUMA TUNE › Battery. Allow notifications (Android 13+) to see the download and media notifications.

**Signed Play Store release:** create a keystore once (`keytool -genkeypair -v -keystore release.jks -alias luma -keyalg RSA -keysize 2048 -validity 10000`), keep it safe, then add repository **Secrets** `ANDROID_KEYSTORE_BASE64` (`base64 -w0 release.jks`), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`. The workflow then also builds a signed **AAB** (upload to Play) and APK. A Google Play developer account (one-time USD 25) and a privacy policy URL (`PRIVACY.md`) are required. Enrol in Play App Signing.


### Android release signing (4.1)
CI (`Build Android APK`) produces a debug APK and an **unsigned** release APK. Sign the release locally with your own keystore — never commit it:
`apksigner sign --ks luma-release.jks --ks-key-alias luma --ks-pass file:keystore-password.txt --key-pass file:keystore-password.txt --out LUMA-TUNE.apk app-release-unsigned.apk`. Every later update must be signed with the same key.


## 4. Run the tests yourself
```bash
npm test                                           # unit tests (node --test, offline)
npm run test:live                                  # LIVE checks against Audius, Internet Archive, MusicBrainz, Cover Art Archive, LRCLIB
pip install "psycopg[binary]"; PGHOST=... PGUSER=postgres python3 tests/sql/run_sql_tests.py   # DB security tests on a real PostgreSQL
pip install playwright && python3 -m playwright install --with-deps chromium
bash tests/make_media.sh tests/media && npm i --no-save axe-core && python3 tests/e2e.py        # browser end-to-end checks (network mocked)
```

### Test results for 4.6.0 (Linux sandbox, Node 22, Chromium headless)
* Unit: **56/56 passed** (`npm test`) — incl. YouTube-removal guard over every shipped file, Audius download rules, Internet Archive rights filter, version detection, strict matching, cross-provider dedupe, provider interface (metadata-only = no downloads), MusicBrainz throttling + User-Agent + 503 retry, album parsing and per-track resolution, smart search with a failing provider, alternative matching, LRCLIB artist/duration matching, native-layer wiring.
* Live APIs: **18/18 passed** (`npm run test:live`, real network): Audius discovery/search/stream/download (real FLAC served for an artist-enabled download), Internet Archive search/collections/metadata/MP3, MusicBrainz search + album tracklist, Cover Art Archive image, LRCLIB lyrics (and no lyrics for an unknown song), smart search, alternative matching.
* Database security: **128/128 passed** on PostgreSQL 17.
* Browser end-to-end: **208/208 passed** (Playwright + Chromium, providers mocked): Home / genre pages from Audius + Internet Archive, smart search with badges, dedupe and source chooser, download button only where allowed, verified download + offline playback, Other versions with exact/remix flags, failed download shown with its reason, Downloads page groups and stats, MusicBrainz album page with per-track matching, Play album, Add to library, lyrics per song (never the previous song's), legacy-source song handled, no YouTube in the DOM, no horizontal overflow at 320 / 412 / 1024 px.
* Gradle: built in GitHub Actions (see the release); not run in the sandbox. Background playback / screen-off downloads were not observed on a physical phone.

## 5. Known limitations (honest)
| Item | Status |
|---|---|
| Playback engine | Playback stays in the WebView's Web Audio engine (so EQ, pitch shifter, crossfade and normalization keep working). It is **not** a Media3/ExoPlayer rewrite. Background/screen-off playback relies on the `@jofr/capacitor-media-session` foreground media service plus LUMA TUNE's wake/Wi-Fi locks; audio focus is handled by the WebView. |
| Background on real devices | Native download worker and playback locks are compiled in CI but were **not run on a physical phone** from the sandbox. Aggressive OEM battery managers can still stop the app (see section 3). |
| Audius downloads | Only tracks whose artist enabled downloads (most Audius tracks are stream-only). Audius serves the artist's original file, which may be FLAC/WAV (large) rather than MP3. Songs saved for offline by 4.5 that are stream-only keep playing offline; new ones are offered only when the artist allows it. |
| Internet Archive | Only Creative Commons / public-domain netlabel and open-audio items; search is slower than Audius (one metadata call per item). |
| MusicBrainz | Metadata only; ~1 request/s, so album pages take a moment. A web page cannot set a custom User-Agent; the Android app (native HTTP) and the tests send `LumaTune/4.6.0 ( https://github.com/jomarjohn00-collab/luma-tune )`. Albums play only the tracks found on Audius / Internet Archive. |
| Live Supabase project | SQL tested on real PostgreSQL with a stand-in `auth` schema and the dashboard against a fake cloud — **not against a live Supabase project**. |
| Vocal-only / Instrumental | Real-time centre-channel technique — approximate, labelled as such. |
| Word-by-word lyrics | Real word timing only from Enhanced LRC / Better Lyrics; LRCLIB line-synced lyrics get estimated word timing. |
| Push notifications, shared listening | Not implemented. |
| Languages | English + Filipino; admin screens are English. |
| iOS | PWA only (Safari limits background audio and storage). |
