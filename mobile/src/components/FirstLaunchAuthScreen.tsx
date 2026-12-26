import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '../theme';
import { MobileGoogleButton } from './MobileGoogleButton';
import { saveAppSettings, setSetting } from '../database/settingsRepo';
import {
  mobileSubscriptionApi,
  getOrCreateMobileDeviceId,
  setSecureItem,
  SECURE_KEY_ACCESS_TOKEN,
  SECURE_KEY_REFRESH_TOKEN,
  SECURE_KEY_PUBLIC_KEY,
  SETTING_KEY_CUSTOMER_INFO,
  SETTING_KEY_ACTIVE_SHOP_ID,
  SETTING_KEY_ENTITLEMENT,
} from '../services/subscriptionApi';

export const SETTING_KEY_FIRST_AUTH_DONE = 'first_launch_auth_done';

interface Props {
  blockedMessage?: string | null;
  onComplete: (shopNameFromAccount?: string) => void;
}

export function FirstLaunchAuthScreen({ blockedMessage, onComplete }: Props) {
  const { colors, isDark } = useTheme();
  const [mode, setMode] = useState<'login' | 'register'>('register');
  const [name, setName] = useState('');
  const [shopName, setShopName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [step, setStep] = useState<'auth' | 'otp'>('auth');
  const [otp, setOtp] = useState('');
  const [otpInfo, setOtpInfo] = useState('');
  const [pendingShopName, setPendingShopName] = useState<string | undefined>(undefined);

  const syncInitialShopAndLicense = async (fallbackShopName?: string): Promise<string | undefined> => {
    let resolvedShopName = fallbackShopName;
    try {
      const [shopsRes, keyRes] = await Promise.all([
        mobileSubscriptionApi.getShops().catch(() => ({ shops: [] })),
        mobileSubscriptionApi.getPublicKey().catch(() => ({ publicKeyPem: '' })),
      ]);

      if (keyRes.publicKeyPem) {
        await setSecureItem(SECURE_KEY_PUBLIC_KEY, keyRes.publicKeyPem);
      }

      const firstShop = shopsRes.shops?.[0]?.shop;
      if (firstShop?._id) {
        await setSetting(SETTING_KEY_ACTIVE_SHOP_ID, firstShop._id);
        if (firstShop.name) {
          resolvedShopName = firstShop.name;
        }
        const entRes = await mobileSubscriptionApi.getShopEntitlement(firstShop._id).catch(() => null);
        if (entRes?.entitlement) {
          await setSetting(SETTING_KEY_ENTITLEMENT, JSON.stringify(entRes.entitlement));
        }
        if (entRes?.publicKeyPem) {
          await setSecureItem(SECURE_KEY_PUBLIC_KEY, entRes.publicKeyPem);
        }
      }
    } catch {
      // Non-fatal: customer can continue seamlessly
    }

    if (resolvedShopName && resolvedShopName.trim()) {
      await saveAppSettings({ shopName: resolvedShopName.trim() });
    }
    return resolvedShopName;
  };

  const handleSubmit = async () => {
    setErrorMsg(null);

    if (!email.trim() || !password) {
      setErrorMsg('Please enter your email and password.');
      return;
    }
    if (mode === 'register') {
      if (!name.trim() || !shopName.trim()) {
        setErrorMsg('Please enter your full name and stall/shop name.');
        return;
      }
      if (password.length < 8) {
        setErrorMsg('Password must be at least 8 characters.');
        return;
      }
    }

    setLoading(true);
    try {
      const deviceId = await getOrCreateMobileDeviceId();
      const data =
        mode === 'login'
          ? await mobileSubscriptionApi.login({
              email: email.trim(),
              password,
              deviceIdentifier: deviceId,
            })
          : await mobileSubscriptionApi.register({
              name: name.trim(),
              email: email.trim(),
              password,
              phone: phone.trim(),
              shopName: shopName.trim(),
            });

      await Promise.all([
        setSecureItem(SECURE_KEY_ACCESS_TOKEN, data.tokens.accessToken),
        setSecureItem(SECURE_KEY_REFRESH_TOKEN, data.tokens.refreshToken),
        setSetting(SETTING_KEY_CUSTOMER_INFO, JSON.stringify(data.user)),
        setSetting(SETTING_KEY_FIRST_AUTH_DONE, 'true'),
      ]);

      const resolvedShop = await syncInitialShopAndLicense(
        mode === 'register' ? shopName.trim() : undefined
      );

      if (mode === 'register' && data.user?.verificationStatus !== 'verified') {
        setPendingShopName(resolvedShop);
        try {
          const otpRes = await mobileSubscriptionApi.requestOtp();
          setOtpInfo(otpRes.message || 'Verification code sent to your email.');
        } catch {
          setOtpInfo('Account created! Enter the 6-digit OTP or verify later in Subscription.');
        }
        setStep('otp');
        return;
      }

      onComplete(resolvedShop);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to connect to authentication server.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSuccess = async (data: any) => {
    setErrorMsg(null);
    setLoading(true);
    try {
      await Promise.all([
        setSecureItem(SECURE_KEY_ACCESS_TOKEN, data.tokens.accessToken),
        setSecureItem(SECURE_KEY_REFRESH_TOKEN, data.tokens.refreshToken),
        setSetting(SETTING_KEY_CUSTOMER_INFO, JSON.stringify(data.user)),
        setSetting(SETTING_KEY_FIRST_AUTH_DONE, 'true'),
      ]);
      const resolvedShop = await syncInitialShopAndLicense(
        data.initialShop?.shop?.name || shopName.trim() || undefined
      );
      onComplete(resolvedShop);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Google Sign-In failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async () => {
    setErrorMsg(null);
    if (!/^\d{6}$/.test(otp.trim())) {
      setErrorMsg('Enter the 6-digit verification code sent to your email.');
      return;
    }
    setLoading(true);
    try {
      await mobileSubscriptionApi.confirmOtp(otp.trim());
      const me = await mobileSubscriptionApi.getMe().catch(() => null);
      if (me?.user) {
        await setSetting(SETTING_KEY_CUSTOMER_INFO, JSON.stringify(me.user));
      }
      onComplete(pendingShopName);
    } catch (err: any) {
      setErrorMsg(err?.message || 'OTP verification failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleResendOtp = async () => {
    setErrorMsg(null);
    setLoading(true);
    try {
      const res = await mobileSubscriptionApi.requestOtp();
      setOtpInfo(res.message || 'Verification code sent to your email.');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not resend OTP.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.header}>
            <View
              style={[
                styles.logoBox,
                {
                  backgroundColor: isDark ? '#431407' : '#fff7ed',
                  borderColor: colors.primary,
                },
              ]}
            >
              <Text style={styles.logoEmoji}>🐓</Text>
            </View>
            <Text style={[styles.title, { color: colors.text }]}>Chicken Stall Manager</Text>
            <Text style={[styles.subtitle, { color: colors.textMuted }]}>
              {step === 'otp'
                ? 'Verify your email to secure your shop account'
                : 'Sign in or create your shop owner account to get started'}
            </Text>
          </View>

          <View
            style={[
              styles.card,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            {step === 'auth' ? (
              <>
                <View style={[styles.tabSwitch, { backgroundColor: colors.cardElevated }]}>
                  <TouchableOpacity
                    style={[
                      styles.tabBtn,
                      mode === 'register' && { backgroundColor: colors.primary },
                    ]}
                    onPress={() => {
                      setMode('register');
                      setErrorMsg(null);
                    }}
                  >
                    <Text
                      style={[
                        styles.tabBtnText,
                        { color: mode === 'register' ? '#ffffff' : colors.textMuted },
                      ]}
                    >
                      Create Shop
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.tabBtn,
                      mode === 'login' && { backgroundColor: colors.primary },
                    ]}
                    onPress={() => {
                      setMode('login');
                      setErrorMsg(null);
                    }}
                  >
                    <Text
                      style={[
                        styles.tabBtnText,
                        { color: mode === 'login' ? '#ffffff' : colors.textMuted },
                      ]}
                    >
                      Sign In
                    </Text>
                  </TouchableOpacity>
                </View>

                {blockedMessage ? (
                  <View
                    style={[
                      styles.errorBox,
                      { backgroundColor: colors.dangerBg, borderColor: colors.danger },
                    ]}
                  >
                    <Text style={[styles.errorText, { color: colors.dangerLight }]}>
                      {blockedMessage}
                    </Text>
                  </View>
                ) : null}

                {errorMsg ? (
                  <View
                    style={[
                      styles.errorBox,
                      { backgroundColor: colors.dangerBg, borderColor: colors.danger },
                    ]}
                  >
                    <Text style={[styles.errorText, { color: colors.dangerLight }]}>
                      {errorMsg}
                    </Text>
                  </View>
                ) : null}

                {mode === 'register' && (
                  <>
                    <TextInput
                      style={[
                        styles.input,
                        {
                          backgroundColor: colors.inputBg,
                          borderColor: colors.inputBorder,
                          color: colors.text,
                        },
                      ]}
                      placeholder="Owner Full Name *"
                      placeholderTextColor={colors.textSubtle}
                      value={name}
                      onChangeText={setName}
                    />
                    <TextInput
                      style={[
                        styles.input,
                        {
                          backgroundColor: colors.inputBg,
                          borderColor: colors.inputBorder,
                          color: colors.text,
                        },
                      ]}
                      placeholder="Chicken Stall / Shop Name *"
                      placeholderTextColor={colors.textSubtle}
                      value={shopName}
                      onChangeText={setShopName}
                    />
                    <TextInput
                      style={[
                        styles.input,
                        {
                          backgroundColor: colors.inputBg,
                          borderColor: colors.inputBorder,
                          color: colors.text,
                        },
                      ]}
                      placeholder="Mobile Number (optional)"
                      placeholderTextColor={colors.textSubtle}
                      value={phone}
                      onChangeText={setPhone}
                      keyboardType="phone-pad"
                    />
                  </>
                )}

                <TextInput
                  style={[
                    styles.input,
                    {
                      backgroundColor: colors.inputBg,
                      borderColor: colors.inputBorder,
                      color: colors.text,
                    },
                  ]}
                  placeholder="Email Address *"
                  placeholderTextColor={colors.textSubtle}
                  value={email}
                  onChangeText={setEmail}
                  autoCapitalize="none"
                  keyboardType="email-address"
                />

                <TextInput
                  style={[
                    styles.input,
                    {
                      backgroundColor: colors.inputBg,
                      borderColor: colors.inputBorder,
                      color: colors.text,
                    },
                  ]}
                  placeholder={mode === 'register' ? 'Password (min 8 chars) *' : 'Password *'}
                  placeholderTextColor={colors.textSubtle}
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry
                />

                <TouchableOpacity
                  style={[styles.primaryBtn, { backgroundColor: colors.primary }]}
                  onPress={handleSubmit}
                  disabled={loading}
                  activeOpacity={0.85}
                >
                  {loading ? (
                    <ActivityIndicator size="small" color="#ffffff" />
                  ) : (
                    <>
                      <Text style={styles.primaryBtnText}>
                        {mode === 'login' ? 'Sign In & Open App' : 'Create Account & Continue'}
                      </Text>
                      <MaterialCommunityIcons name="arrow-right" size={18} color="#ffffff" />
                    </>
                  )}
                </TouchableOpacity>

                <MobileGoogleButton
                  shopName={shopName}
                  onSuccess={handleGoogleSuccess}
                  onError={(msg) => setErrorMsg(msg)}
                  disabled={loading}
                />
              </>
            ) : (
              <>
                <View style={styles.otpHeader}>
                  <MaterialCommunityIcons name="check-circle" size={18} color={colors.success} />
                  <Text style={[styles.otpTitle, { color: colors.success }]}>
                    Account created for {email}
                  </Text>
                </View>

                {otpInfo ? (
                  <Text
                    style={[
                      styles.otpInfo,
                      {
                        color: colors.textMuted,
                        backgroundColor: colors.cardElevated,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    {otpInfo}
                  </Text>
                ) : null}

                {blockedMessage ? (
                  <View
                    style={[
                      styles.errorBox,
                      { backgroundColor: colors.dangerBg, borderColor: colors.danger },
                    ]}
                  >
                    <Text style={[styles.errorText, { color: colors.dangerLight }]}>
                      {blockedMessage}
                    </Text>
                  </View>
                ) : null}

                {errorMsg ? (
                  <View
                    style={[
                      styles.errorBox,
                      { backgroundColor: colors.dangerBg, borderColor: colors.danger },
                    ]}
                  >
                    <Text style={[styles.errorText, { color: colors.dangerLight }]}>
                      {errorMsg}
                    </Text>
                  </View>
                ) : null}

                <TextInput
                  style={[
                    styles.input,
                    styles.otpInput,
                    {
                      backgroundColor: colors.inputBg,
                      borderColor: colors.inputBorder,
                      color: colors.text,
                    },
                  ]}
                  placeholder="6-Digit Email OTP"
                  placeholderTextColor={colors.textSubtle}
                  value={otp}
                  onChangeText={(t) => setOtp(t.replace(/\D/g, '').slice(0, 6))}
                  keyboardType="number-pad"
                  maxLength={6}
                />

                <TouchableOpacity
                  style={[styles.primaryBtn, { backgroundColor: colors.success }]}
                  onPress={handleVerifyOtp}
                  disabled={loading}
                  activeOpacity={0.85}
                >
                  {loading ? (
                    <ActivityIndicator size="small" color="#ffffff" />
                  ) : (
                    <Text style={styles.primaryBtnText}>Verify Email & Enter App</Text>
                  )}
                </TouchableOpacity>

                <View style={styles.otpFooterRow}>
                  <TouchableOpacity onPress={handleResendOtp} disabled={loading}>
                    <Text style={[styles.linkText, { color: colors.primary }]}>Resend OTP</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => onComplete(pendingShopName)}>
                    <Text style={[styles.linkText, { color: colors.textMuted }]}>Verify Later →</Text>
                  </TouchableOpacity>
                </View>
              </>
            )}

            {step === 'auth' && (
              <View style={[styles.footerWrap, { borderTopColor: colors.border }]}>
                <View style={styles.privacyRow}>
                  <MaterialCommunityIcons name="shield-check" size={14} color={colors.success} />
                  <Text style={[styles.privacyText, { color: colors.textSubtle }]}>
                    Sign in once to start. Sales, expenses &amp; stock work offline on this phone.
                  </Text>
                </View>
              </View>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 20,
    gap: 18,
  },
  header: {
    alignItems: 'center',
    gap: 6,
  },
  logoBox: {
    width: 64,
    height: 64,
    borderRadius: 18,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  logoEmoji: { fontSize: 34 },
  title: { fontSize: 22, fontWeight: '900', textAlign: 'center' },
  subtitle: { fontSize: 12, textAlign: 'center', paddingHorizontal: 16 },
  card: {
    borderWidth: 1,
    borderRadius: 18,
    padding: 18,
    gap: 12,
  },
  tabSwitch: {
    flexDirection: 'row',
    borderRadius: 12,
    padding: 4,
    gap: 6,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 9,
    alignItems: 'center',
  },
  tabBtnText: { fontSize: 12, fontWeight: '800' },
  errorBox: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
  },
  errorText: { fontSize: 12, fontWeight: '600' },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 13,
  },
  otpInput: {
    textAlign: 'center',
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: 6,
  },
  primaryBtn: {
    borderRadius: 12,
    paddingVertical: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 2,
  },
  primaryBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '800',
  },
  otpHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  otpTitle: { fontSize: 13, fontWeight: '800' },
  otpInfo: {
    fontSize: 11,
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
  },
  otpFooterRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: 4,
  },
  linkText: { fontSize: 12, fontWeight: '700' },
  footerWrap: {
    borderTopWidth: 1,
    paddingTop: 12,
    gap: 10,
  },
  skipBtn: {
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 10,
    alignItems: 'center',
  },
  skipBtnText: { fontSize: 12, fontWeight: '700' },
  privacyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  privacyText: { fontSize: 10, textAlign: 'center', flexShrink: 1 },
});

