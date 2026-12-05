import { Platform } from 'react-native';
import { supabase } from './supabase';

const KEY = 'teewager_ref';

// Call on app load — captures ?ref= from URL and persists it
export function captureReferral() {
  if (Platform.OS !== 'web') return;
  try {
    if (!window.location) return;
    const ref = new URLSearchParams(window.location.search).get('ref');
    if (ref) localStorage.setItem(KEY, ref);
  } catch {}
}

// Returns the stored referral code (or null)
export function getReferral() {
  if (Platform.OS !== 'web') return null;
  try { return localStorage.getItem(KEY) || null; } catch { return null; }
}

// Clear after it's been attached to a signed-up user
export function clearReferral() {
  if (Platform.OS !== 'web') return;
  try { localStorage.removeItem(KEY); } catch {}
}

// QRWelcomeScreen calls this (web only, unauthenticated) right before
// sending someone to download the native app — bridges the referral code to
// whatever email they sign up with later, since browser localStorage can't
// reach a freshly-installed app (see resolve-referral, the other half of
// this). Never throws — a failed capture shouldn't block the download CTA,
// which matters more than attribution for any one scan.
export async function captureQrLead(email, referralCode) {
  try {
    const { error } = await supabase.functions.invoke('capture-qr-lead', {
      body: { email, referral_code: referralCode },
    });
    return !error;
  } catch {
    return false;
  }
}
