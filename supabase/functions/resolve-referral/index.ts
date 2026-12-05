import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';

const SUPABASE_URL         = Deno.env.get('SUPABASE_URL') ?? '';
const SUPABASE_ANON_KEY    = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const SUPABASE_SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, apikey, authorization',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

// Called once per account (from GameContext's refreshProfile, only when no
// web ?ref= was found) right after a user gets a real Supabase session — any
// platform, since this is the fallback path specifically for native signups
// that never touched the web ?ref= flow at all. Identifies the caller from
// their own session (never a client-supplied email), same pattern as
// verify-purchase, then claims the oldest unclaimed pending_referrals row
// for that email so a second device/session can't double-claim it.
serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405, headers: CORS });

  const authHeader = req.headers.get('Authorization') ?? '';
  const userResp = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: authHeader },
  });
  if (!userResp.ok) {
    return new Response(JSON.stringify({ error: 'unauthorized' }), {
      status: 401, headers: { ...CORS, 'Content-Type': 'application/json' },
    });
  }
  const user = await userResp.json();
  const email = user?.email?.toLowerCase();
  if (!email) {
    return new Response(JSON.stringify({ referral_code: null }), {
      status: 200, headers: { ...CORS, 'Content-Type': 'application/json' },
    });
  }

  const lookupRes = await fetch(
    `${SUPABASE_URL}/rest/v1/pending_referrals?email=eq.${encodeURIComponent(email)}&claimed_at=is.null&order=created_at.asc&limit=1&select=id,referral_code`,
    {
      headers: {
        apikey: SUPABASE_SERVICE_KEY,
        Authorization: `Bearer ${SUPABASE_SERVICE_KEY}`,
      },
    }
  ).catch(() => null);

  const rows = lookupRes?.ok ? await lookupRes.json() : [];
  const match = Array.isArray(rows) ? rows[0] : null;

  if (!match) {
    return new Response(JSON.stringify({ referral_code: null }), {
      status: 200, headers: { ...CORS, 'Content-Type': 'application/json' },
    });
  }

  await fetch(`${SUPABASE_URL}/rest/v1/pending_referrals?id=eq.${match.id}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_KEY}`,
      Prefer: 'return=minimal',
    },
    body: JSON.stringify({ claimed_at: new Date().toISOString() }),
  }).catch(() => {});

  return new Response(JSON.stringify({ referral_code: match.referral_code }), {
    status: 200, headers: { ...CORS, 'Content-Type': 'application/json' },
  });
});
