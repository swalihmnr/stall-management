import React, { useState } from 'react';
import { Lock, Store, Mail, User, Phone, Loader2, ArrowRight, ShieldCheck, CheckCircle2 } from 'lucide-react';
import { GoogleSignInButton } from './GoogleSignInButton';
import {
  subscriptionApi,
  getOrCreateWebDeviceId,
  LS_ACCESS_TOKEN_KEY,
  LS_REFRESH_TOKEN_KEY,
  LS_CUSTOMER_INFO_KEY,
  LS_ACTIVE_SHOP_KEY,
  LS_ENTITLEMENT_KEY,
  LS_PUBLIC_KEY,
} from '../services/subscriptionApi';

export const LS_FIRST_AUTH_DONE_KEY = 'chicken_stall_first_auth_done';

interface Props {
  theme: 'dark' | 'light';
  blockedMessage?: string | null;
  onComplete: (shopNameFromAccount?: string) => void;
}

export function FirstLaunchAuth({ theme, blockedMessage, onComplete }: Props) {
  const [mode, setMode] = useState<'login' | 'register'>('register');
  const [name, setName] = useState('');
  const [shopName, setShopName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Optional immediate OTP step after registration
  const [step, setStep] = useState<'auth' | 'otp'>('auth');
  const [otp, setOtp] = useState('');
  const [otpInfo, setOtpInfo] = useState('');
  const [pendingShopName, setPendingShopName] = useState<string | undefined>(undefined);

  const syncInitialShopAndLicense = async (fallbackShopName?: string): Promise<string | undefined> => {
    let resolvedShopName = fallbackShopName;
    try {
      const [shopsRes, keyRes] = await Promise.all([
        subscriptionApi.getShops().catch(() => ({ shops: [] })),
        subscriptionApi.getPublicKey().catch(() => ({ publicKeyPem: '' })),
      ]);

      if (keyRes.publicKeyPem) {
        localStorage.setItem(LS_PUBLIC_KEY, keyRes.publicKeyPem);
      }

      const firstShop = shopsRes.shops?.[0]?.shop;
      if (firstShop?._id) {
        localStorage.setItem(LS_ACTIVE_SHOP_KEY, firstShop._id);
        if (firstShop.name) resolvedShopName = firstShop.name;
        const entRes = await subscriptionApi.getShopEntitlement(firstShop._id).catch(() => null);
        if (entRes?.entitlement) {
          localStorage.setItem(LS_ENTITLEMENT_KEY, JSON.stringify(entRes.entitlement));
        }
        if (entRes?.publicKeyPem) {
          localStorage.setItem(LS_PUBLIC_KEY, entRes.publicKeyPem);
        }
      }
    } catch {
      // Non-fatal: customer can still use app immediately
    }
    return resolvedShopName;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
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
      const data =
        mode === 'login'
          ? await subscriptionApi.login({
              email: email.trim(),
              password,
              deviceIdentifier: getOrCreateWebDeviceId(),
            })
          : await subscriptionApi.register({
              name: name.trim(),
              email: email.trim(),
              password,
              phone: phone.trim(),
              shopName: shopName.trim(),
            });

      localStorage.setItem(LS_ACCESS_TOKEN_KEY, data.tokens.accessToken);
      localStorage.setItem(LS_REFRESH_TOKEN_KEY, data.tokens.refreshToken);
      localStorage.setItem(LS_CUSTOMER_INFO_KEY, JSON.stringify(data.user));
      localStorage.setItem(LS_FIRST_AUTH_DONE_KEY, '1');

      const resolvedShop = await syncInitialShopAndLicense(
        mode === 'register' ? shopName.trim() : undefined
      );

      if (mode === 'register' && data.user?.verificationStatus !== 'verified') {
        setPendingShopName(resolvedShop);
        // Attempt to send OTP immediately so the customer has it in their inbox
        try {
          const otpRes = await subscriptionApi.requestOtp();
          setOtpInfo(otpRes.message || 'Verification code sent to your email.');
        } catch {
          setOtpInfo('Account created! You can verify your email with a 6-digit OTP now or later in Subscription.');
        }
        setStep('otp');
        return;
      }

      onComplete(resolvedShop);
    } catch (err: any) {
      const raw = err?.message || 'Unable to connect to authentication server.';
      setErrorMsg(raw);
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSuccess = async (data: any) => {
    setErrorMsg(null);
    setLoading(true);
    try {
      localStorage.setItem(LS_ACCESS_TOKEN_KEY, data.tokens.accessToken);
      localStorage.setItem(LS_REFRESH_TOKEN_KEY, data.tokens.refreshToken);
      localStorage.setItem(LS_CUSTOMER_INFO_KEY, JSON.stringify(data.user));
      localStorage.setItem(LS_FIRST_AUTH_DONE_KEY, '1');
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

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!/^\d{6}$/.test(otp.trim())) {
      setErrorMsg('Enter the 6-digit verification code sent to your email.');
      return;
    }
    setLoading(true);
    try {
      await subscriptionApi.confirmOtp(otp.trim());
      const me = await subscriptionApi.getMe().catch(() => null);
      if (me?.user) {
        localStorage.setItem(LS_CUSTOMER_INFO_KEY, JSON.stringify(me.user));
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
      const res = await subscriptionApi.requestOtp();
      setOtpInfo(res.message || 'Verification code sent to your email.');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not resend OTP right now.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className={`min-h-screen ${
        theme === 'dark' ? 'dark bg-slate-950 text-slate-100' : 'light bg-slate-50 text-slate-900'
      } flex flex-col justify-center items-center px-4 py-8 safe-pt safe-pb`}
    >
      <div className="w-full max-w-md space-y-5">
        {/* Brand Header */}
        <div className="text-center space-y-2">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-orange-100 dark:bg-orange-500/20 border border-orange-300 dark:border-orange-500/40 text-4xl shadow-sm">
            🐓
          </div>
          <h1 className="text-2xl font-black tracking-tight text-slate-900 dark:text-slate-100">
            Chicken Stall Manager
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {step === 'otp'
              ? 'Verify your email to secure your shop license'
              : 'Sign in or create your shop owner account to get started'}
          </p>
        </div>

        {/* Auth Card */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xl space-y-4">
          {step === 'auth' ? (
            <>
              <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setErrorMsg(null);
                  }}
                  className={`py-2 rounded-lg text-xs font-bold transition ${
                    mode === 'register'
                      ? 'bg-orange-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Create Shop Account
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setErrorMsg(null);
                  }}
                  className={`py-2 rounded-lg text-xs font-bold transition ${
                    mode === 'login'
                      ? 'bg-orange-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Sign In
                </button>
              </div>

              {blockedMessage && (
                <div className="p-3 rounded-xl bg-red-600/15 border border-red-500/40 text-xs text-red-600 dark:text-red-300 font-semibold">
                  {blockedMessage}
                </div>
              )}

              {errorMsg && (
                <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 font-medium">
                  {errorMsg}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-3 text-xs">
                {mode === 'register' && (
                  <>
                    <div className="relative">
                      <User size={15} className="absolute left-3 top-3 text-slate-400" />
                      <input
                        type="text"
                        placeholder="Owner Full Name *"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        className="input pl-9 text-xs"
                        required
                      />
                    </div>
                    <div className="relative">
                      <Store size={15} className="absolute left-3 top-3 text-slate-400" />
                      <input
                        type="text"
                        placeholder="Chicken Stall / Shop Name *"
                        value={shopName}
                        onChange={(e) => setShopName(e.target.value)}
                        className="input pl-9 text-xs"
                        required
                      />
                    </div>
                    <div className="relative">
                      <Phone size={15} className="absolute left-3 top-3 text-slate-400" />
                      <input
                        type="tel"
                        placeholder="Mobile Number (optional)"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        className="input pl-9 text-xs"
                      />
                    </div>
                  </>
                )}

                <div className="relative">
                  <Mail size={15} className="absolute left-3 top-3 text-slate-400" />
                  <input
                    type="email"
                    placeholder="Email Address *"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="input pl-9 text-xs"
                    required
                  />
                </div>

                <div className="relative">
                  <Lock size={15} className="absolute left-3 top-3 text-slate-400" />
                  <input
                    type="password"
                    placeholder={mode === 'register' ? 'Password (min 8 chars) *' : 'Password *'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="input pl-9 text-xs"
                    required
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3 bg-orange-600 hover:bg-orange-500 text-white rounded-xl font-bold text-xs flex items-center justify-center gap-2 shadow-sm active:scale-[0.99] transition"
                >
                  {loading ? (
                    <>
                      <Loader2 size={15} className="animate-spin" />
                      <span>Please wait...</span>
                    </>
                  ) : (
                    <>
                      <span>{mode === 'login' ? 'Sign In & Open App' : 'Create Account & Continue'}</span>
                      <ArrowRight size={15} />
                    </>
                  )}
                </button>
              </form>

              <GoogleSignInButton
                shopName={shopName}
                onSuccess={handleGoogleSuccess}
                onError={(msg) => setErrorMsg(msg)}
                disabled={loading}
              />
            </>
          ) : (
            <form onSubmit={handleVerifyOtp} className="space-y-3 text-xs">
              <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 font-bold">
                <CheckCircle2 size={16} />
                <span>Account created for {email}</span>
              </div>
              {otpInfo && (
                <p className="text-[11px] text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700">
                  {otpInfo}
                </p>
              )}
              {blockedMessage && (
                <div className="p-3 rounded-xl bg-red-600/15 border border-red-500/40 text-xs text-red-600 dark:text-red-300 font-semibold">
                  {blockedMessage}
                </div>
              )}

              {errorMsg && (
                <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
                  {errorMsg}
                </div>
              )}
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                placeholder="Enter 6-digit Email OTP"
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                className="input text-center font-mono text-base tracking-widest"
              />
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl font-bold flex items-center justify-center gap-2"
              >
                {loading && <Loader2 size={14} className="animate-spin" />}
                <span>Verify Email & Enter App</span>
              </button>
              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={handleResendOtp}
                  disabled={loading}
                  className="text-[11px] font-bold text-orange-600 dark:text-orange-400 hover:underline"
                >
                  Resend OTP
                </button>
                <button
                  type="button"
                  onClick={() => onComplete(pendingShopName)}
                  className="text-[11px] text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                >
                  Verify Later →
                </button>
              </div>
            </form>
          )}

          {step === 'auth' && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
              <p className="text-[10px] text-center text-slate-400 flex items-center justify-center gap-1">
                <ShieldCheck size={12} className="text-emerald-500" />
                <span>Sign in once to start. Sales, expenses &amp; stock work offline locally.</span>
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

