-- Event log for the /download smart link (social media launch campaign).
-- No analytics infrastructure existed before this — portal.html's
-- partner-level stats are still placeholder/mocked. Written only by the
-- log-download-visit edge function (service role, fire-and-forget from the
-- client so it never delays the redirect); locked down the same way
-- pending_referrals is.

create table public.download_events (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  platform text not null,          -- 'ios' | 'android' | 'desktop' | 'other'
  redirected boolean not null default false,
  in_app_browser boolean not null default false,
  source text,                     -- e.g. 'facebook', 'instagram', 'tiktok', 'pineridge'
  ref text,                        -- partner referral code, if present
  utm_source text,
  utm_medium text,
  utm_campaign text,
  utm_term text,
  utm_content text,
  referrer text,
  user_agent text
);

create index download_events_created_at_idx on public.download_events (created_at desc);

alter table public.download_events enable row level security;

revoke all on public.download_events from anon;
revoke all on public.download_events from authenticated;

grant select, insert on public.download_events to service_role;
