// Builds yt-shelves.json at deploy time from the OFFICIAL YouTube Data API v3 (search + videos + mostPopular chart).
// Why: every listener shares one API key with a daily quota (10,000 units; a search costs 100). Building the Home/genre shelves
// once per day here means opening Home costs listeners 0 units. Only video IDs, titles, channel names and durations are stored;
// playback always happens in the official YouTube IFrame Player. Never fails the deploy: on any problem it writes what it has.
// Env: YT_API_KEY (repo variable), YT_REFERER (the key is referrer-restricted), FORCE=1 to ignore the live copy.
import { writeFileSync, readFileSync } from 'node:fs';
import { GENRES, ytLite, PAGES_ORIGIN } from '../js/online.js';
const KEY = process.env.YT_API_KEY || '', REF = process.env.YT_REFERER || PAGES_ORIGIN, OUT = process.argv[2] || 'yt-shelves.json';
const MAX_AGE_H = +process.env.MAX_AGE_H || 20, CHARTS = ['PH', 'US', 'KR', 'GB'];
globalThis.LUMA_CONFIG = { YT_API_KEY: KEY };
const f = (u, o = {}) => fetch(u, { ...o, headers: { ...(o.headers || {}), Referer: REF } });
const { ytSearch, ytChart } = await import('../js/online.js');
const save = o => { writeFileSync(OUT, JSON.stringify(o)); console.log(`wrote ${OUT}: ${Object.keys(o.charts || {}).length} charts, ${Object.keys(o.genres || {}).length} genres, built ${new Date(o.built || 0).toISOString()}`); };
let live = null;
try { const j = JSON.parse(readFileSync(OUT, 'utf8')); if (j && j.built) live = j; } catch { }
try { const r = await fetch(PAGES_ORIGIN + 'yt-shelves.json', { cache: 'no-store' }); if (r.ok) { const j = await r.json(); if (!live || (j.built || 0) > (live.built || 0)) live = j; } } catch { }
const fresh = live && live.built && Date.now() - live.built < MAX_AGE_H * 3600e3 && Object.keys(live.genres || {}).length >= GENRES.length - 2;
if (!KEY) { console.log('No YT_API_KEY: YouTube shelves disabled'); save(live || { built: 0, charts: {}, genres: {} }); process.exit(0); }
if (fresh && !process.env.FORCE) { console.log('Live yt-shelves.json is fresh; reusing it (saves quota)'); save(live); process.exit(0); }
const out = { built: Date.now(), charts: {}, genres: {} }; let units = 0, fails = 0;
for (const rg of CHARTS) { try { out.charts[rg] = (await ytChart(rg, 40, f)).map(ytLite); units += 1; } catch (e) { fails++; console.log('chart', rg, e.message); if (e.quota) break; } }
for (const g of GENRES) { const shelves = [];
  for (const [title, q, o = {}] of g.yt) { try { const l = await ytSearch(q, 40, f, { ...o, shelf: true }); units += 101; if (l.length) shelves.push({ title, tracks: l.slice(0, 25).map(ytLite) }); } catch (e) { fails++; console.log('search', q, e.message); if (e.quota) break; } }
  if (shelves.length) out.genres[g.id] = shelves; else if (live?.genres?.[g.id]) out.genres[g.id] = live.genres[g.id]; }
for (const rg of CHARTS) if (!out.charts[rg]?.length && live?.charts?.[rg]) out.charts[rg] = live.charts[rg];
console.log(`~${units} quota units used, ${fails} failures`);
if (!Object.keys(out.genres).length && live) save(live); else save(out);
