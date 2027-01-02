import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';

const SUPABASE_URL         = Deno.env.get('SUPABASE_URL') ?? '';
const SUPABASE_SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, apikey, authorization',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const PLATFORMS = new Set(['ios', 'android', 'desktop', 'other']);

function str(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t ? t.slice(0, 500) : null;
}

// Called fire-and-forget (fetch with keepalive, no await) from /download.html
// right as it redirects — must never be in the critical path of getting
// someone to the store, so any failure here is swallowed and just logged.
serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405, headers: CORS });

  const body = await req.json().catch(() => null);
  const platformRaw = typeof body?.platform === 'string' ? body.platform : 'other';
  const platform = PLATFORMS.has(platformRaw) ? platformRaw : 'other';

  const row = {
    platform,
    redirected: !!body?.redirected,
    in_app_browser: !!body?.in_app_browser,
    source: str(body?.source),
    ref: str(body?.ref),
    utm_source: str(body?.utm_source),
    utm_medium: str(body?.utm_medium),
    utm_campaign: str(body?.utm_campaign),
    utm_term: str(body?.utm_term),
    utm_content: str(body?.utm_content),
    referrer: str(body?.referrer),
    user_agent: str(body?.user_agent),
  };

  const res = await fetch(`${SUPABASE_URL}/rest/v1/download_events`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_KEY}`,
      Prefer: 'return=minimal',
    },
    body: JSON.stringify(row),
  });

  if (!res.ok) {
    console.error('log-download-visit insert failed', await res.text());
    return new Response(JSON.stringify({ error: 'log failed' }), {
      status: 502, headers: { ...CORS, 'Content-Type': 'application/json' },
    });
  }

  return new Response(JSON.stringify({ ok: true }), {
    status: 200, headers: { ...CORS, 'Content-Type': 'application/json' },
  });
});
