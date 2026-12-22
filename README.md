# LUMA TUNE v4.5 — PLAY. DISCOVER. FEEL.

## What's new in 4.5.0
| Area | 4.5 |
|---|---|
| Downloads page | Two tabs, **Downloaded** and **In progress**. Downloaded: songs · total MB, sort (recently downloaded, A–Z, artist, album, size, duration), group by Songs / Albums / Artists / Playlists, search. In progress: progress ring, Pause all / Resume all / Retry failed / Cancel all, per-song progress, speed, time left and the **real error reason** (HTTP 403/404/429/5xx, no internet, storage full, not audio). |
| Download manager | Persistent queue (survives restarts), 1–4 downloads at once, pause/resume, automatic retry with back-off (up to 3 tries) for recoverable errors, Wi-Fi-only option, duplicate detection, a song is only marked downloaded after its size and audio signature check. **No download limit by default.** “Download all” on playlists and song lists queues every downloadable song and reports the ones that can't be downloaded. |
| Lyrics | Apple-Music-style: the current line is bright and fills **word by word**, past lines dim, upcoming lines soft. Line-synced lyrics (LRCLIB) get estimated word timing; real word timing (Better Lyrics / Enhanced LRC) is used as is. Sync now runs on a smooth clock, so lyrics stay on time with YouTube's coarse player time too. |
| YouTube | Still no downloads or audio extraction (YouTube's terms). “Find a free MP3” searches Audius and Internet Archive for a version you can keep. |

## What's new in 4.4.0
| Area | 4.4 |
|---|---|
| Downloads | **Internet Archive** is a second download source: only items whose uploader set a Creative Commons or public-domain licence (netlabels / open audio). Best MP3 per track (320 › VBR › 256 › 192 › 128), cover art from the release, plays in the background and offline like Audius. Toggle in Settings › Content. Downloads can be **cancelled** (tap the %) and a failed download offers **Retry**. |
| Layout | Song rows can no longer overflow their column — fixes the overlapping titles in Quick picks. Compact YouTube card (the official player must stay visible, so it is kept at the 200×200 minimum with a short note). |
| Owner setup | Removed from Profile; it lives in the Admin dashboard. `owner_setup_status()` now returns only `owner_exists` to anyone who is not the owner (server-side). Existing projects: run `supabase/migrations/v4.4.0_owner_setup_private.sql` once in the Supabase SQL editor. |
| Low-end phones | First run on a phone with ≤3 GB RAM or ≤4 CPU cores starts in **Battery saver** (no blur, fewer animations, smaller artwork); off-screen sections are skipped while scrolling. |

## What's new in 4.3.0
| Area | 4.3 |
|---|---|
| Look | **Black Liquid Glass** default: pure `#000`, charcoal translucent glass, thin silver edges, silver accent. Accent / glass / blur / theme stay customizable; a purple theme someone picked on purpose is kept. New logo + app icons. |
| Player | Square **album artwork is the hero everywhere** (player, mini player, lock screen). YouTube 16:9 thumbnails are centre-cropped to the square cover. |
| YouTube rules | The official IFrame player must stay visible (≥200×200) while a YouTube song plays, so it sits in a small card under the controls (or at the end of the page when Now Playing is closed) — never as the hero and never floating over content. YouTube songs cannot play in the background or be downloaded; they pause in the background and **resume automatically** when you return. When an exact free Audius version exists, the app offers it (and can switch to it in the background). No stream extraction. |
| Background play | Android media notification + lock-screen controls via `@jofr/capacitor-media-session` (foreground `mediaPlayback` service). Audius, downloaded and imported songs keep playing with the screen off. |
| Offline | Audius downloads are stored in IndexedDB **with a square artwork copy**, play with no network, and show in Library → Offline and the Downloads tab. |
| Lyrics | Automatic: **Better Lyrics API** (word-synced, Android app only — it sends no CORS headers) → **LRCLIB** (line-synced; retries with the bare title for covers/versions). Smooth line-by-line highlighting. |
| Library / nav | ArchiveTune-style Library home (Liked songs, Offline, Cached, Most played, Top 50). 5 tabs: Home, Search, Library, Downloads, Profile. New **Artist page** (YouTube channel via the official Data API, or Audius profile). |
| Resume | Reopening the app continues the last song at the same second (Settings → Player → Resume last song on open). |
| Fixes | YouTube video floating over Library/Admin, song menu overflowing the screen, empty volume bar, toast covering controls, "Working" maintenance pill, admin tabs cut off, duplicated "Now Playing" label, unreachable Library home. |


## What's new in 4.2.0
| Area | 4.2 |
|---|---|
| Main source | **YouTube Music first**, through the official YouTube Data API v3 and the official IFrame Player only (no Innertube, scraping, Invidious, Piped, ytdl or NewPipe). Home: Quick picks, Trending in your region, Christmas hits (Oct–Jan), and one shelf per genre. YouTube songs play in a visible player (Now Playing artwork area, or a 200×200 floating card); no downloads, no background play, no EQ/pitch on YouTube songs (YouTube rules). |
| Quota | `scripts/yt-shelves.mjs` builds `yt-shelves.json` at deploy time and once a day (Pages workflow `schedule`), reusing a copy younger than 20 h, so opening Home costs listeners **0 quota units**. Live search (100 units) runs on Enter and is cached on the device for 24 h. A `quotaExceeded` answer pauses YouTube calls until midnight Pacific (4 PM Manila) with a friendly message; Audius results keep working. |
| Genres & moods | 14 chips on Home and Explore: Pop, R&B/Soul, Rock, Hip-Hop, Electronic, Lo-Fi, Acoustic, OPM, Christmas, Chill, Workout, Party, Sad, Focus. Each opens a page: YouTube shelves first, then Audius full songs with Download buttons. |
| Downloads | Audius songs (secondary source) can be downloaded for offline play when signed in: big Download button in the song sheet, download icons on rows, Download all on genre pages, optional auto-download on like. YouTube rows show a disabled download icon and the sheet explains why (with “Look for it on Audius”). |
| Design | Liquid glass refresh in the ArchiveTune / Metrolist layout: frosted cards with a specular top edge tinted by the artwork, rounded settings rows with circular icons and pill switches, Top result card in search, minutes-dial sleep timer sheet. Performance mode still removes every blur. |
| Settings | Appearance · Player and audio (persistent queue, permanent shuffle, auto-skip on error, crossfade, gapless, normalization, skip silence, speed, bass/EQ, pause at volume 0, auto-download on like, seek step, sleep timer finish-song / fade-out) · Lyrics (auto lyrics, tap a line to jump, auto-scroll, blur lines, word-by-word, size, alignment, global offset, clear lyrics cache) · Content, language & region (trending region, sources, offline-only) · Storage & downloads · Privacy · Integration (ListenBrainz) · Performance · Backup · Updates · About · Admin (owner/admins). Options that cannot work here (Discord, Spotify import, Last.fm without a secret, USB DAC, audio offload, romanization) are left out instead of showing dead toggles. |
| Library | Liked · Playlists · Downloads · History · Most played (+ Local files when you imported some). |
| Accounts | Anyone can create an account and is signed in immediately (email auto-confirm on). Signing up again with a registered email returns a generic message and no session. Google sign-in shows a note while the Google consent screen is in testing. |

Setup for YouTube: repository variable `YT_API_KEY` (a browser key restricted to the YouTube Data API v3 and the referrers `https://<user>.github.io/*` and `https://localhost/*` — the Android app’s WebView origin). Empty = YouTube hidden, Audius-only.


## Earlier: 4.1.0
| Area | 4.1 |
|---|---|
| Design | Liquid glass (frosted blur + saturation, specular gradient edges, artwork-coloured animated background), header with ⋯ menu, floating pill navigation (Home / Search / Library), floating mini player with progress ring, dynamic colour from artwork |
| Home | Mood chips (your own tags, genre tags, or on-device tempo/energy analysis), Quick picks carousel, Speed dial, Recently added, Forgotten favorites |
| Search | Library search (title / artist / album / lyrics), Explore → Mood & Genres cards, Suggestions → recent searches |
| Library | Liked songs, Offline, Cached, Local files (folders), My top 50, Most played (Play all / shuffle), Recently played, Playlists / Artists / Albums / Folders |
| Player | Now Playing screen, Apple-style lyrics view, queue sheet (lock, shuffle/repeat/infinite autoplay, Continue Playing filters, drag, swipe to remove), song sheet (volume, radio, add to playlist, speed dial, copy link, share, AOD mode, mood, details) |
| Settings | Profile card, Essentials (Appearance, Playback, Lyrics, Listening Stats), Canvas, Content, Notification & media controls, Behavior (pause/clear history, incognito), Integration (ListenBrainz), Internet, **Performance mode**, Storage, Backup and restore (validated), Developer options, Updates, About |
| Performance mode | Battery saver / Balanced / High quality presets + individual toggles (glass, blur strength, reduce animations, animated background, visualizer fps, artwork cache quality, audio latency hint, unload pitch worklet, lazy lists > 200 songs, background analysis). Applied as classes on `<html>` |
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
| Lyrics | **Word-by-word** highlighting from Enhanced LRC (`<mm:ss.xx>` word tags — only shown as word-synced when those tags exist), auto-scroll, **full-screen lyrics**, display options (size, alignment, auto-scroll, word highlight), **manual correction** (shift all timestamps ±0.1/0.5 s, **tap-to-sync** tool), LRC import/export, LRCLIB lookup |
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

### Test results for 4.2.0 (Linux sandbox, Chromium headless, PostgreSQL 17)
* Unit: **53/53 passed** (`node --test`) — incl. 14 genre/mood chips, mostPopular chart mapping, quota handling (403 quotaExceeded pauses calls until midnight Pacific), deploy-time shelves round-trip, compilation filter, search request parameters, and a check that no unofficial YouTube source is referenced.
* Database security: **127/127 passed**.
* Browser end-to-end: **197/197 passed** with mocked Audius / YouTube Data API / IFrame API / LRCLIB — YouTube-first Home with 0 search calls, genre pages, search on Enter + 24 h cache, Top result, YouTube playback in a visible ≥200×200 player, YouTube→Audius hand-over (YouTube player hides and stops), Audius download + offline play, sleep timer sheet, region setting, quota message.
* Real YouTube playback could not be observed from the sandbox: the official player loads but YouTube refuses video data to datacenter IPs. Test on a phone.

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
| YouTube Music | Official Data API v3 + official IFrame Player only (visible player). No downloads, no background or locked-screen play, no EQ/pitch on YouTube songs (YouTube Terms). Daily API quota is shared by all listeners; shelves are cached at deploy time, searches for 24 h on the device. Spotify removed. |
| Shared listening sessions | Not implemented (needs Supabase Realtime presence). Collaborative playlists share track metadata; audio stays on each device. |
| Languages | English + Filipino; admin screens are English. |
| iOS | PWA works in Safari with iOS limits (background audio, storage eviction). No iOS build. |
