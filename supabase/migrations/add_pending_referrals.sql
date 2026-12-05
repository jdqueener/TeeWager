-- Browser localStorage (where a partner course's ?ref= code normally lives,
-- see src/utils/referral.js) has no way to reach a native app after someone
-- installs it fresh from the App/Play Store and signs up there — that's a
-- completely separate storage sandbox. This table bridges the gap: the
-- QR-welcome screen captures an email alongside the referral code before
-- the user leaves to download the app, and resolve-referral claims it once
-- they actually sign up (any platform), so the referring course still gets
-- credited. Only Edge Functions touch this table — capture-qr-lead writes
-- it (unauthenticated, web), resolve-referral reads/claims it (authenticated,
-- any platform) — so it's locked down the same way partners is.

create table public.pending_referrals (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  referral_code text not null,
  created_at timestamptz not null default now(),
  claimed_at timestamptz
);

create index pending_referrals_unclaimed_email_idx
  on public.pending_referrals (lower(email))
  where claimed_at is null;

alter table public.pending_referrals enable row level security;

revoke all on public.pending_referrals from anon;
revoke all on public.pending_referrals from authenticated;

grant select, insert, update, delete on public.pending_referrals to service_role;
