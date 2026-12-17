import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';

const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY') ?? '';
const NOTIFY_EMAIL   = 'partners@teewager.io';
const FROM_EMAIL     = 'TeeWager <noreply@teewager.io>';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, apikey, authorization',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

// Pure notification relay — never writes to the partners table itself.
// A human reviews the email and adds the lead via admin.html's own
// "Add Partner" flow (which already generates a referral_code), then
// sends that code back to the requester.
serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405, headers: CORS });

  const body = await req.json().catch(() => null);
  if (!body) {
    return new Response(JSON.stringify({ error: 'invalid request body' }), {
      status: 400, headers: { ...CORS, 'Content-Type': 'application/json' },
    });
  }

  const courseName  = String(body.course_name  ?? '').trim();
  const contactName = String(body.contact_name ?? '').trim();
  const email       = String(body.email        ?? '').trim();
  const phone       = String(body.phone        ?? '').trim();

  if (!courseName || !contactName || !email) {
    return new Response(JSON.stringify({ error: 'missing required field' }), {
      status: 400, headers: { ...CORS, 'Content-Type': 'application/json' },
    });
  }

  const html = `
<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:560px;margin:0 auto;color:#3D3D3D">
  <div style="background:#1A4A2E;padding:24px 32px;border-radius:12px 12px 0 0">
    <p style="margin:0;font-size:20px;font-weight:700;color:#fff">⛳ Partner code requested</p>
  </div>
  <div style="background:#fff;border:1px solid #EDE0C0;border-top:none;padding:24px 32px;border-radius:0 0 12px 12px">
    <table style="width:100%;border-collapse:collapse;font-size:14px">
      <tr><td style="padding:8px 0;color:#666;width:40%">Course</td><td style="padding:8px 0;font-weight:600">${courseName}</td></tr>
      <tr><td style="padding:8px 0;color:#666">Contact</td><td style="padding:8px 0">${contactName}</td></tr>
      <tr><td style="padding:8px 0;color:#666">Email</td><td style="padding:8px 0"><a href="mailto:${email}" style="color:#1A4A2E">${email}</a></td></tr>
      ${phone ? `<tr><td style="padding:8px 0;color:#666">Phone</td><td style="padding:8px 0">${phone}</td></tr>` : ''}
    </table>
    <p style="margin-top:20px;font-size:13px;color:#666">Add them to the CRM, then send their partner code back to ${email}.</p>
    <div style="margin-top:12px">
      <a href="https://www.teewager.io/admin" style="display:inline-block;background:#1A4A2E;color:#fff;padding:11px 22px;border-radius:8px;font-weight:700;font-size:14px;text-decoration:none">Open admin dashboard →</a>
    </div>
  </div>
</div>`;

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: FROM_EMAIL,
      to: [NOTIFY_EMAIL],
      subject: `Partner code requested — ${courseName}`,
      html,
    }),
  }).catch((e) => {
    console.error('Resend request failed', e);
    return null;
  });

  if (!res || !res.ok) {
    const err = res ? await res.text() : 'network error';
    console.error('request-partner-code send failed', err);
    return new Response(JSON.stringify({ error: 'send failed' }), {
      status: 502, headers: { ...CORS, 'Content-Type': 'application/json' },
    });
  }

  return new Response(JSON.stringify({ ok: true }), {
    status: 200, headers: { ...CORS, 'Content-Type': 'application/json' },
  });
});
