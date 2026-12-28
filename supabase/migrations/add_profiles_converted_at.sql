-- is_pro/plan only ever held current state, with no record of when a
-- profile first went Pro — so conversion couldn't be tracked over time,
-- only as a point-in-time snapshot. Written once, by the same three
-- functions that grant Pro (stripe-webhook, verify-purchase,
-- revenuecat-webhook), and never overwritten on renewal.

alter table public.profiles add column converted_at timestamptz;
