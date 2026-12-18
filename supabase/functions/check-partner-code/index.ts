import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';

const SUPABASE_URL         = Deno.env.get('SUPABASE_URL') ?? '';
const SUPABASE_SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
// Trimmed defensively — a pasted secret value in the dashboard can carry an
// invisible trailing newline/space that would otherwise never match.
const PARTNER_MASTER_CODE  = (Deno.env.get('PARTNER_MASTER_CODE') ?? '').trim();

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, apikey, authorization',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

// Gates the landing page's partner section. Deliberately returns only a
// bare boolean — never which partner matched, never anything about the
// master code — so this is safe to call from an unauthenticated visitor's
// browser with no risk of leaking CRM data.
serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405, headers: CORS });

  const body = await req.json().catch(() => null);
  const code = String(body?.code ?? '').trim();

  if (!code) {
    return new Response(JSON.stringify({ valid: false }), {
      status: 200, headers: { ...CORS, 'Content-Type': 'application/json' },
    });
  }

  if (PARTNER_MASTER_CODE && code === PARTNER_MASTER_CODE) {
    return new Response(JSON.stringify({ valid: true }), {
      status: 200, headers: { ...CORS, 'Content-Type': 'application/json' },
    });
  }

  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/partners?referral_code=eq.${encodeURIComponent(code)}&select=id`,
    {
      headers: {
        'apikey': SUPABASE_SERVICE_KEY,
        'Authorization': `Bearer ${SUPABASE_SERVICE_KEY}`,
      },
    }
  ).catch(() => null);

  let valid = false;
  if (res?.ok) {
    const rows = await res.json();
    valid = Array.isArray(rows) && rows.length > 0;
  }

  return new Response(JSON.stringify({ valid }), {
    status: 200, headers: { ...CORS, 'Content-Type': 'application/json' },
  });
});
