# LUMA TUNE v4.1 — PLAY. DISCOVER. FEEL.

## What's new in 4.1.0
| Area | 4.1 |
|---|---|
| Design | Liquid glass (frosted blur + saturation, specular gradient edges, artwork-coloured animated background), header with ⋯ menu, floating pill navigation (Home / Search / Library), floating mini player with progress ring, dynamic colour from artwork |
| Home | Mood chips (your own tags, genre tags, or on-device tempo/energy analysis), Quick picks carousel, Speed dial, Recently added, Forgotten favorites |
| Search | Library search (title / artist / album / lyrics), Explore → Mood & Genres cards, Suggestions → recent searches |
| Library | Liked songs, Offline, Cached, Local files (folders), My top 50, Most played (Play all / shuffle), Recently played, Playlists / Artists / Albums / Folders |
| Player | Now Playing screen, Apple-style lyrics view, queue sheet (lock, shuffle/repeat/infinite autoplay, Continue Playing filters, drag, swipe to remove), song sheet (volume, radio, add to playlist, speed dial, copy link, share, AOD mode, mood, details) |
| Settings | Profile card, Essentials (Appearance, Playback, Lyrics, Listening Stats), Canvas, Content, Notification & media controls, Behavior (pause/clear history, incognito), Integration (ListenBrainz), Internet, **Performance mode**, Storage, Backup and restore (validated), Developer options, Updates, About |
| Performance mode | Battery saver / Balanced / High quality presets + individual toggles (glass, blur strength, reduce animations, animated background, visualizer up to 120 fps where supported by the display, artwork cache quality, audio latency hint, unload pitch worklet, lazy lists > 200 songs, background analysis). Applied as classes on `<html>` |
| Playback | Crossfade 0–12 s (two decks), gapless preload, speed, pitch, per-song loudness normalisation, skip silence, sleep timer, resume, auto-next, default shuffle/repeat, bass boost, EQ |
| Android app | Capacitor shell with status bar colour and hardware Back (closes AOD/menu/dialog/sheet/player first, then goes Home, then exits); LUMA TUNE launcher icons (`resources/android`) |

Not offered (honest): Last.fm (needs a secret that cannot be kept safe in a web app), Discord status (needs a desktop app), "Music Together" (needs a server), streaming from YouTube Music / Spotify (no official API).

### Android release signing (4.1)
CI (`Build Android APK`) produces a debug APK and an **unsigned** release APK. Sign the release locally with your own keystore — never commit it:
`apksigner sign --ks luma-release.jks --ks-key-alias luma --ks-pass file:keystore-password.txt --key-pass file:keystore-password.txt --out LUMA-TUNE.apk app-release-unsigned.apk`. Every later update must be signed with the same key.


Free music player for **Web (PWA)** and **Android** (Capacitor). No subscriptions, no ads. It works fully offline with **no setup at all** (Local Mode). Accounts, cloud sync and the Master Admin Dashboard are optional and run on Supabase.

## What's new in V4
| Area | V4 |
|---|---|
| Design | Premium Black Liquid Glass, violet accent by default, dark / AMOLED / light / system, glass blur + transparency, wallpapers, player artwork styles (rounded, square, circle, spinning vinyl), artwork glow background |
| Player | Full-screen player + mini player, **drag-and-drop queue** (mouse/touch) plus ↑/↓ buttons, volume + mute, recently played, history with play time and skips, **session restore after reload** (queue, song, position), Media Session lock-screen controls (play/pause/next/prev/seek ±10 s) |
| Reliability | Corrupted / mislabelled files are rejected at import (magic-byte check + decode check); a file that fails at playback is marked “damaged” and skipped; offline banner; storage-full message; audio graph resumes after output-device changes |
| Storage | Storage manager: usage, persistent-storage request, sort by size/name/date, multi-select delete, remove damaged files, **offline playlists** (status, size, delete their files). Imported files are clearly labelled; there are **no provider downloads** |
| Lyrics | Automatic LRCLIB lookup for tracks without lyrics, global or per-song sync offsets with 1 ms adjustment, **word-by-word** highlighting from Enhanced LRC (`<mm:ss.xx>` word tags — only shown as word-synced when those tags exist), auto-scroll, **full-screen lyrics**, display options (size, alignment, auto-scroll, word highlight), **manual correction** (shift all timestamps ±0.1/0.5 s, **tap-to-sync** tool), LRC import/export |
| Audio Studio | **True independent pitch shift** (−12…+12 semitones, speed unchanged) — a phase vocoder with peak phase-locking in an AudioWorklet (`js/pitch-worklet.js`), battery-saver mode; stereo balance; audio output picker (Chrome 110+); everything from V3 |
| Assistant & voice | New commands: pause, mute, play playlist, show favorites, organize library (smart playlists + duplicate/damaged report), “what is playing”, help, full-screen lyrics; English + Filipino phrases; clear microphone explanation before first use; button alternatives for every voice command |
| Languages | English + Filipino (navigation, player, studio, library, settings, common messages) |
| Accessibility | Skip link, ARIA labels/pressed/current states, live announcements, focus-trapped dialogs, keyboard shortcuts, larger text, reduce motion, high contrast; WCAG AA colour contrast on primary buttons |
| Stats | Minutes (all / 7 days), day streak, active days, plays by hour and weekday, top songs / artists / albums, quick-skip count |
| Cloud (Supabase) | Conflict-safe sync (per-key last-writer-wins + tombstones + optimistic concurrency), visible sync status, retry with back-off; device registry + new-device sign-in alerts; in-app notifications; reports; shared / collaborative playlists; TOTP two-factor; owner MFA enforcement option |
| Admin | **Master Admin Dashboard with 21 sections** (see below), owner setup status screen, password re-authentication for sensitive owner actions |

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
**Actions → Build Android APK → Run workflow** → download the `luma-tune-debug-apk` artifact (Capacitor 6, JDK 17, Android SDK 34; versionName 4.0.0 / versionCode 40000).
Locally: `npm install && npm run android:prepare && cd android && ./gradlew assembleDebug`.

**Signed Play Store release:** create a keystore once (`keytool -genkeypair -v -keystore release.jks -alias luma -keyalg RSA -keysize 2048 -validity 10000`), keep it safe, then add repository **Secrets** `ANDROID_KEYSTORE_BASE64` (`base64 -w0 release.jks`), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`. The workflow then also builds a signed **AAB** (upload to Play) and APK. A Google Play developer account (one-time USD 25) and a privacy policy URL (`PRIVACY.md`) are required. Enrol in Play App Signing.

## 4. Run the tests yourself
```bash
python3 -m http.server 8000                       # app at http://localhost:8000
node --test tests/unit.test.mjs                   # 23 unit tests (incl. numerical pitch-shift tests)
pip install "psycopg[binary]"; PGHOST=... PGUSER=postgres python3 tests/sql/run_sql_tests.py   # 122 DB security tests on a real PostgreSQL
pip install playwright && python3 -m playwright install --with-deps chromium
bash tests/make_media.sh tests/media && npm i --no-save axe-core && python3 tests/e2e.py        # 93 browser checks
```

### Test results for this build (run in a Linux sandbox, Chromium headless, PostgreSQL 17)
* Unit: **23/23 passed** (`node --test`).
* Database security: **122/122 passed** — schema runs twice (idempotent) and as a V3→V4 upgrade; ordinary users cannot become owner, grant themselves roles, read/change others' private data, access owner settings/RPCs or approve their own application; delegated admins are limited to their permissions; the owner can perform every owner operation (incl. the documented emergency transfer); owner protected from demotion/deletion; rate limits; MFA enforcement; collaborative playlist permissions and version conflicts.
* Browser end-to-end: **93/93 passed** — all 27 V3 checks plus V4 (word-sync lyrics, tap-to-sync, queue drag-and-drop, pitch shift measured in the browser's AudioWorklet, damaged-file skip, session restore, offline reload via service worker, GitHub-Pages sub-path, Filipino UI, axe-core accessibility scan, and the 21-section dashboard against a fake cloud).
* Android: debug APK **built** (`app-debug.apk`, 4.0.0) with Capacitor 6 / Gradle 8.2.1 / JDK 17 / SDK 34. **Not installed or run on a device or emulator.**

## 5. Known limitations (honest)
| Item | Status |
|---|---|
| Live Supabase project | The SQL was tested on real PostgreSQL with a stand-in `auth` schema, and the dashboard against a fake cloud — **not against a live Supabase project** (GoTrue, PostgREST, Storage, Google OAuth, MFA, Edge Function). Follow section 2 and test once. |
| Vocal-only / Instrumental | Real-time centre-channel technique — **approximate**, labelled as such. True AI stem separation needs a server model, e.g. **Demucs** (MIT licence) on a GPU worker (Replicate/Modal/RunPod ≈ USD 0.01–0.05 per song, or a self-hosted GPU). Not included. |
| Pitch shift | Real phase vocoder (pure JS AudioWorklet, no WASM build step). ≈40 ms latency while active; transients can soften at large shifts; not available on browsers without AudioWorklet. |
| Word-by-word lyrics | Only from lyrics that contain word timestamps (Enhanced LRC, or made with your own editing). LRCLIB provides line-level timing only. |
| Native Android background service | **Not implemented.** The APK is a Capacitor WebView: audio usually continues briefly in the background, but there is no foreground media service, notification controls or audio-focus handling. Needs a native plugin (e.g. a custom Media3/ExoPlayer foreground-service plugin) and real-device testing. |
| Push notifications | Not implemented (in-app notifications only). Needs Firebase Cloud Messaging / Web Push VAPID keys plus a sender (Edge Function). FCM is free. |
| Two-factor | TOTP enrol / verify / remove and owner-MFA enforcement implemented with the Supabase client and SQL (`aal2` check tested in SQL); the client flow is **untested against live Supabase**. |
| Re-authentication | Uses password sign-in. Google-only accounts must set a password (Forgot password) to perform owner actions. |
| Device revoke | Revoked devices are signed out the next time they open the app; immediate global sign-out = “Sign out everywhere”. |
| AI rate limit | Per Edge-Function instance (in memory). Database rate limits protect applications, reports, notifications, devices and error logs. |
| YouTube Music | Link-out + official embed only. A shortcut opens the official YouTube Music page for offline downloads; LUMA TUNE does not fetch or store provider audio (no public download API; no DRM bypass). Spotify removed. |
| Shared listening sessions | Not implemented (needs Supabase Realtime presence). Collaborative playlists share track metadata; audio stays on each device. |
| Languages | English + Filipino; admin screens are English. |
| iOS | PWA works in Safari with iOS limits (background audio, storage eviction). No iOS build. |
