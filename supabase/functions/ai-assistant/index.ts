// LUMA TUNE — optional cloud AI chat (Supabase Edge Function, Deno).
// Secrets live ONLY in function secrets:  supabase secrets set AI_API_KEY=... AI_PROVIDER_URL=... AI_MODEL=...
// Non-secret tuning (model override, extra instructions, per-user rate) is read from public.app_settings, which the owner edits in
// Master Admin → AI Assistant. If this function is not deployed or has no key, the app's local assistant keeps working.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const hits = new Map<string, number[]>(); // per-instance limiter (edge instances are short-lived; see README for a DB-backed limiter)
const ACTIONS = new Set(['play', 'make-playlist', 'search', 'recommend']);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const key = Deno.env.get('AI_API_KEY'), url = Deno.env.get('AI_PROVIDER_URL');
  if (!key || !url) return json({ error: 'AI provider is not configured on the server' }, 503);
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
  const { data: { user } } = await sb.auth.getUser(); if (!user) return json({ error: 'Sign in required' }, 401);
  const [{ data: prof }, { data: flag }, { data: settings }] = await Promise.all([
    sb.from('profiles').select('suspended').eq('id', user.id).maybeSingle(),
    sb.from('feature_flags').select('enabled').eq('key', 'ai_assistant').maybeSingle(),
    sb.from('app_settings').select('key,value').in('key', ['ai_model', 'ai_system_prompt', 'ai_rate_per_min'])]);
  if (prof?.suspended) return json({ error: 'Account suspended' }, 403);
  if (flag && flag.enabled === false) return json({ error: 'The AI assistant is turned off by the administrator' }, 503);
  const cfg = Object.fromEntries((settings ?? []).map((x: { key: string; value: string }) => [x.key, x.value]));
  const limit = Math.min(120, Math.max(1, parseInt(cfg.ai_rate_per_min || '10', 10) || 10));
  const now = Date.now(), h = (hits.get(user.id) ?? []).filter(t => now - t < 60000); if (h.length >= limit) return json({ error: `Rate limit: ${limit} requests/min` }, 429); h.push(now); hits.set(user.id, h);
  let body: { prompt?: unknown; library?: unknown }; try { body = await req.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }
  const prompt = body.prompt; if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 500) return json({ error: 'Invalid prompt' }, 400);
  const library = Array.isArray(body.library) ? body.library.slice(0, 200).map((t: Record<string, unknown>) => ({ title: String(t?.title ?? '').slice(0, 120), artist: String(t?.artist ?? '').slice(0, 120), album: String(t?.album ?? '').slice(0, 120) })) : [];
  const sys = 'You are LUMA, the music assistant inside the LUMA TUNE app. Reply ONLY with JSON: {"reply":string,"action":null|{"type":"play"|"make-playlist"|"search"|"recommend","query":string}}. Only suggest songs from the provided library. Never claim to stream or download from services LUMA TUNE does not support.'
    + (cfg.ai_system_prompt ? '\nOwner instructions: ' + String(cfg.ai_system_prompt).slice(0, 2000) : '');
  let r: Response;
  try {
    r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` }, body: JSON.stringify({ model: cfg.ai_model || Deno.env.get('AI_MODEL'), response_format: { type: 'json_object' }, max_tokens: 400, messages: [{ role: 'system', content: sys }, { role: 'user', content: `Library: ${JSON.stringify(library)}\nRequest: ${prompt}` }] }), signal: AbortSignal.timeout(20000) });
  } catch { return json({ error: 'AI provider unreachable' }, 502); }
  if (!r.ok) return json({ error: 'AI provider error' }, 502);
  const j = await r.json(); let out: { reply?: unknown; action?: { type?: unknown; query?: unknown } | null };
  try { out = JSON.parse(j.choices[0].message.content); } catch { out = { reply: j.choices?.[0]?.message?.content ?? '', action: null }; }
  const action = out.action && ACTIONS.has(String(out.action.type)) ? { type: String(out.action.type), query: String(out.action.query ?? '').slice(0, 200) } : null;
  return json({ reply: String(out.reply ?? '').slice(0, 2000), action });
});
