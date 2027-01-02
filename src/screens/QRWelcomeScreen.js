import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, Linking, Image, ActivityIndicator } from 'react-native';
import { colors, spacing, radius, shadow } from '../utils/theme';
import { captureQrLead } from '../utils/referral';

const APP_STORE_URL    = 'https://apps.apple.com/us/app/teewager/id6798003494';
const GOOGLE_PLAY_URL  = 'https://play.google.com/store/apps/details?id=io.teewager.app';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Shown instead of the normal sign-up/sign-in prompt when a partner course's
// QR code (?ref=) brings someone to the web app for the first time. Priority
// here is getting them to actually install the native app — the email step
// exists only so the referring course still gets credited once they sign up
// for real, since browser localStorage can't reach a fresh native install
// (see src/utils/referral.js and the resolve-referral/capture-qr-lead Edge
// Functions for the other half of this).
export default function QRWelcomeScreen({ referralCode, onContinueInBrowser }) {
  const [email, setEmail] = useState('');
  const [step, setStep] = useState('email'); // 'email' | 'download'
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  async function handleContinue() {
    const trimmed = email.trim();
    if (!EMAIL_RE.test(trimmed)) {
      setError('Enter a valid email to continue.');
      return;
    }
    setError('');
    setSubmitting(true);
    await captureQrLead(trimmed, referralCode);
    setSubmitting(false);
    setStep('download');
  }

  function skipEmail() {
    setStep('download');
  }

  return (
    <View style={styles.root}>
      <View style={styles.emojiLogoWrap}>
        <Image source={require('../../assets/icon.png')} style={styles.emojiLogo} resizeMode="cover" />
      </View>
      <Text style={styles.title}>Make every{'\n'}round count.</Text>
      <Text style={styles.body}>
        Track beans, run your Nassau, and settle up with your group — all hole by hole, right from your phone.
      </Text>

      {step === 'email' ? (
        <View style={styles.card}>
          <Text style={styles.cardLabel}>Enter your email before downloading</Text>
          <TextInput
            style={styles.input}
            value={email}
            onChangeText={t => { setEmail(t); if (error) setError(''); }}
            placeholder="you@email.com"
            placeholderTextColor={colors.textLight}
            autoCapitalize="none"
            keyboardType="email-address"
            autoComplete="email"
          />
          {!!error && <Text style={styles.errorText}>{error}</Text>}
          <Text style={styles.disclaimer}>We'll only use this to credit the course that referred you — we never sell or share your email.</Text>
          <TouchableOpacity style={styles.primaryBtn} onPress={handleContinue} disabled={submitting} activeOpacity={0.85}>
            {submitting
              ? <ActivityIndicator color={colors.white} />
              : <Text style={styles.primaryBtnText}>Continue →</Text>}
          </TouchableOpacity>
          <TouchableOpacity onPress={skipEmail} activeOpacity={0.7} style={styles.skipBtn}>
            <Text style={styles.skipText}>Skip for now</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View style={styles.card}>
          <Text style={styles.cardLabel}>You're all set — download TeeWager below</Text>
          <TouchableOpacity style={styles.storeBadge} onPress={() => Linking.openURL(APP_STORE_URL)} activeOpacity={0.85}>
            <Text style={styles.storeBadgeText}>📲 Download on the App Store</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.storeBadge} onPress={() => Linking.openURL(GOOGLE_PLAY_URL)} activeOpacity={0.85}>
            <Text style={styles.storeBadgeText}>📲 Get it on Google Play</Text>
          </TouchableOpacity>
        </View>
      )}

      <TouchableOpacity onPress={onContinueInBrowser} activeOpacity={0.7} style={styles.browserLink}>
        <Text style={styles.browserLinkText}>Continue in browser instead</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1, backgroundColor: colors.green, alignItems: 'center',
    justifyContent: 'center', padding: spacing.xl,
  },
  emojiLogoWrap: { width: 80, height: 80, borderRadius: 18, overflow: 'hidden', marginBottom: spacing.md },
  emojiLogo: { width: 80, height: 80 },
  title: { fontSize: 30, fontWeight: '900', color: colors.white, textAlign: 'center', lineHeight: 36, marginBottom: spacing.sm },
  body: { fontSize: 15, color: 'rgba(255,255,255,0.85)', textAlign: 'center', lineHeight: 22, marginBottom: spacing.lg, maxWidth: 360 },

  card: {
    width: '100%', maxWidth: 360, backgroundColor: colors.white,
    borderRadius: radius.lg, padding: spacing.lg, ...shadow.md,
  },
  cardLabel: { fontSize: 14, fontWeight: '700', color: colors.textDark, textAlign: 'center', marginBottom: spacing.md },

  input: {
    borderWidth: 1.5, borderColor: colors.border, borderRadius: radius.sm,
    paddingVertical: 12, paddingHorizontal: spacing.md, fontSize: 15,
    color: colors.textDark, marginBottom: spacing.xs,
  },
  errorText: { color: colors.red, fontSize: 12, marginBottom: spacing.xs },
  disclaimer: { fontSize: 11, color: colors.textLight, lineHeight: 15, marginBottom: spacing.md },

  primaryBtn: {
    backgroundColor: colors.green, borderRadius: radius.pill,
    paddingVertical: 14, alignItems: 'center',
  },
  primaryBtnText: { color: colors.white, fontSize: 16, fontWeight: '800' },

  skipBtn: { alignItems: 'center', paddingVertical: spacing.sm, marginTop: spacing.xs },
  skipText: { color: colors.textLight, fontSize: 13 },

  storeBadge: {
    backgroundColor: '#0b0b0b', borderRadius: radius.sm,
    paddingVertical: 14, alignItems: 'center', marginBottom: spacing.sm,
  },
  storeBadgeText: { color: colors.white, fontSize: 15, fontWeight: '700' },

  browserLink: { marginTop: spacing.lg, paddingVertical: spacing.sm },
  browserLinkText: { color: 'rgba(255,255,255,0.72)', fontSize: 13 },
});
