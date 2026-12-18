import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import bcrypt from 'npm:bcryptjs@2.4.3';

const SUPABASE_URL      = Deno.env.get('SUPABASE_URL') ?? '';
const SUPABASE_SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, apikey, authorization',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });

  if (req.method !== 'POST') {
    return new Response('method not allowed', { status: 405, headers: CORS });
  }

  const body = await req.json().catch(() => null);
  if (!body?.email || !body?.password) {
    return new Response(JSON.stringify({ error: 'email and password required' }), {
      status: 400, headers: { ...CORS, 'Content-Type': 'application/json' },
    });
  }

  const { email, password } = body;

  // Look up partner using service role key — password never appears in a URL
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/partners?email=eq.${encodeURIComponent(email.toLowerCase())}&select=*`,
    {
      headers: {
        'apikey': SUPABASE_SERVICE_KEY,
        'Authorization': `Bearer ${SUPABASE_SERVICE_KEY}`,
      },
    }
  );

  if (!res.ok) {
    return new Response(JSON.stringify({ error: 'lookup failed' }), {
      status: 502, headers: { ...CORS, 'Content-Type': 'application/json' },
    });
  }

  const rows = await res.json();
  const partner = Array.isArray(rows) && rows[0];

  if (!partner) {
    return new Response(JSON.stringify({ error: 'invalid credentials' }), {
      status: 401, headers: { ...CORS, 'Content-Type': 'application/json' },
    });
  }

  const stored = partner.portal_password ?? '';
  const isHashed = stored.startsWith('$2a$') || stored.startsWith('$2b$') || stored.startsWith('$2y$');
  let valid = false;

  if (isHashed) {
    valid = bcrypt.compareSync(password, stored);
  } else {
    // Legacy plaintext row (pre-dating password hashing). Verify directly,
    // then transparently upgrade it to a bcrypt hash so it's never compared
    // in plaintext again.
    valid = stored === password;
    if (valid) {
      const upgraded = bcrypt.hashSync(password, 10);
      await fetch(`${SUPABASE_URL}/rest/v1/partners?id=eq.${partner.id}`, {
        method: 'PATCH',
        headers: {
          'apikey': SUPABASE_SERVICE_KEY,
          'Authorization': `Bearer ${SUPABASE_SERVICE_KEY}`,
          'Content-Type': 'application/json',
          'Prefer': 'return=minimal',
        },
        body: JSON.stringify({ portal_password: upgraded }),
      }).catch((e) => console.error('password upgrade failed', e));
    }
  }

  if (!valid) {
    return new Response(JSON.stringify({ error: 'invalid credentials' }), {
      status: 401, headers: { ...CORS, 'Content-Type': 'application/json' },
    });
  }

  // Correct credentials alone aren't enough — a code-less landing-page
  // signup (partner-signup) creates a row with status 'needs_review' and a
  // working password, same as any other partner. Only 'active' (set by
  // admin's CRM review, or instantly for a signup that completed an
  // already-vetted referral-code lead) gets real portal access; every
  // other status is a legitimate account that just isn't live yet.
  if (partner.status !== 'active') {
    const reason = partner.status === 'inactive' ? 'inactive' : 'pending_review';
    return new Response(JSON.stringify({ error: reason }), {
      status: 403, headers: { ...CORS, 'Content-Type': 'application/json' },
    });
  }

  // referral_count/conversion_count/total_earned/*_subscribers on the
  // partners row are static — nothing keeps them in sync with actual
  // signups or purchases. Live-compute all of it here (the same way the
  // admin CRM already does via profilesForCode) so a partner logging in
  // sees current numbers instead of a stale snapshot.
  let referral_count = partner.referral_count ?? 0;
  let conversion_count = partner.conversion_count ?? 0;
  let monthly_subscribers = partner.monthly_subscribers ?? 0;
  let annual_subscribers = partner.annual_subscribers ?? 0;
  let lifetime_subscribers = partner.lifetime_subscribers ?? 0;
  let total_earned = partner.total_earned ?? 0;
  if (partner.referral_code) {
    const profilesRes = await fetch(
      `${SUPABASE_URL}/rest/v1/profiles?select=is_pro,plan&referred_by=eq.${encodeURIComponent(partner.referral_code)}`,
      {
        headers: {
          'apikey': SUPABASE_SERVICE_KEY,
          'Authorization': `Bearer ${SUPABASE_SERVICE_KEY}`,
        },
      }
    ).catch(() => null);
    if (profilesRes?.ok) {
      const referredProfiles = await profilesRes.json();
      referral_count = referredProfiles.length;
      const pros = referredProfiles.filter((p: { is_pro: boolean }) => p.is_pro);
      conversion_count = pros.length;
      monthly_subscribers  = pros.filter((p: { plan: string }) => p.plan === 'monthly').length;
      annual_subscribers   = pros.filter((p: { plan: string }) => p.plan === 'annual').length;
      lifetime_subscribers = pros.filter((p: { plan: string }) => p.plan === 'lifetime').length;
      // A live snapshot of current active subscribers' contribution, not a
      // real paid-vs-owed ledger — there's no invoice/payment history
      // tracked anywhere yet to compute true all-time earnings.
      // True 15% of the gross subscription price (rounded to the cent),
      // matching what's advertised to partners — not 15% of net-of-fees.
      total_earned = monthly_subscribers * 0.75 + annual_subscribers * 7.49 + lifetime_subscribers * 12.00;
    }
  }

  // Strip the password before returning to the client
  const { portal_password: _pw, ...safePartner } = partner;
  return new Response(JSON.stringify({
    ...safePartner,
    referral_count, conversion_count,
    monthly_subscribers, annual_subscribers, lifetime_subscribers,
    total_earned,
  }), {
    status: 200,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
});
