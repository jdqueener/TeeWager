import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';

const SUPABASE_URL         = Deno.env.get('SUPABASE_URL') ?? '';
const SUPABASE_SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, apikey, authorization',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Called from the web QR-welcome screen (unauthenticated — the whole point
// is to capture this before the user ever creates an account) when someone
// scans a partner course's QR code and submits their email before tapping
// through to the App/Play Store. See add_pending_referrals.sql for why.
serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405, headers: CORS });

  const body = await req.json().catch(() => null);
  const email = String(body?.email ?? '').trim().toLowerCase();
  const referralCode = String(body?.referral_code ?? '').trim();

  if (!EMAIL_RE.test(email)) {
    return new Response(JSON.stringify({ error: 'invalid email' }), {
      status: 400, headers: { ...CORS, 'Content-Type': 'application/json' },
    });
  }
  if (!referralCode) {
    return new Response(JSON.stringify({ error: 'missing referral_code' }), {
      status: 400, headers: { ...CORS, 'Content-Type': 'application/json' },
    });
  }

  const res = await fetch(`${SUPABASE_URL}/rest/v1/pending_referrals`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_KEY}`,
      Prefer: 'return=minimal',
    },
    body: JSON.stringify({ email, referral_code: referralCode }),
  });

  if (!res.ok) {
    const err = await res.text();
    console.error('capture-qr-lead insert failed', err);
    return new Response(JSON.stringify({ error: 'capture failed' }), {
      status: 502, headers: { ...CORS, 'Content-Type': 'application/json' },
    });
  }

  return new Response(JSON.stringify({ ok: true }), {
    status: 200, headers: { ...CORS, 'Content-Type': 'application/json' },
  });
});
