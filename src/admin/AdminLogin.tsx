import React, { useState, useEffect } from 'react';
import { adminApi } from './api';
import { Mail, KeyRound, ShieldCheck, AlertCircle, ArrowLeft, Clock, RefreshCw } from 'lucide-react';
import { SaaSAdminUser } from '../../shared/src/types';

interface Props {
  onLoginSuccess: (admin: SaaSAdminUser) => void;
  onExitAdmin: () => void;
}

export function AdminLogin({ onLoginSuccess, onExitAdmin }: Props) {
  const [step, setStep] = useState<'email' | 'otp'>('email');
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [devOtpHint, setDevOtpHint] = useState<string | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const t = setTimeout(() => setCooldownSeconds((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(t);
  }, [cooldownSeconds]);

  const handleRequestOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError(null);
    setInfoMsg(null);
    setDevOtpHint(null);
    setLoading(true);
    try {
      const res = await adminApi.requestVerificationOtp(email.trim());
      setInfoMsg(res.message);
      if (res.devOtp) {
        setDevOtpHint(res.devOtp);
      }
      if (res.resendAfter) {
        const diff = Math.max(0, Math.ceil((new Date(res.resendAfter).getTime() - Date.now()) / 1000));
        setCooldownSeconds(diff);
      } else {
        setCooldownSeconds(60);
      }
      setStep('otp');
    } catch (err: any) {
      setError(err.message || 'Unable to send verification code. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await adminApi.verifyEmailOtp(email.trim(), otp.trim());
      onLoginSuccess(res.user);
    } catch (err: any) {
      setError(err.message || 'Invalid or expired verification code.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl p-6 sm:p-8 space-y-6">
        <div className="text-center space-y-2">
          <div className="w-14 h-14 bg-orange-600/20 text-orange-400 border border-orange-500/30 rounded-2xl flex items-center justify-center mx-auto">
            <ShieldCheck size={30} />
          </div>
          <h1 className="text-2xl font-black text-white tracking-tight">SaaS Admin Portal</h1>
          <p className="text-xs text-slate-400">
            Email-verified one-time authentication &bull; HttpOnly session protection
          </p>
        </div>

        {error && (
          <div className="bg-red-500/10 border border-red-500/30 rounded-xl p-3 flex items-start gap-2.5 text-red-400 text-xs">
            <AlertCircle size={16} className="shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {infoMsg && (
          <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-3 text-emerald-300 text-xs space-y-1">
            <p>{infoMsg}</p>
            {devOtpHint && (
              <p className="font-mono text-[11px] bg-slate-950/80 px-2 py-1 rounded border border-emerald-500/20 inline-block">
                Local Dev OTP: <strong>{devOtpHint}</strong>
              </p>
            )}
          </div>
        )}

        {step === 'email' ? (
          <form onSubmit={handleRequestOtp} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-300 block">
                Authorized Administrator Email
              </label>
              <div className="relative">
                <Mail size={16} className="absolute left-3.5 top-3.5 text-slate-500" />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@chickenstall.com"
                  className="w-full pl-10 pr-4 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:border-orange-500 focus:ring-1 focus:ring-orange-500 transition"
                  required
                  autoFocus
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 bg-orange-600 hover:bg-orange-500 active:scale-[0.98] text-white font-bold rounded-xl shadow-lg shadow-orange-600/20 transition flex items-center justify-center gap-2 text-sm disabled:opacity-50"
            >
              {loading ? (
                <span>Sending One-Time Code...</span>
              ) : (
                <>
                  <Mail size={16} />
                  <span>Send Email Verification Code</span>
                </>
              )}
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            <div className="flex items-center justify-between bg-slate-800/70 px-3 py-2 rounded-xl border border-slate-700 text-xs">
              <span className="text-slate-300 truncate">{email}</span>
              <button
                type="button"
                onClick={() => {
                  setStep('email');
                  setOtp('');
                  setError(null);
                }}
                className="text-orange-400 hover:text-orange-300 font-bold shrink-0 ml-2"
              >
                Change
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-300 block">
                6-Digit Verification Code
              </label>
              <div className="relative">
                <KeyRound size={16} className="absolute left-3.5 top-3.5 text-slate-500" />
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="\d{6}"
                  maxLength={6}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="w-full pl-10 pr-4 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-base font-mono tracking-[0.3em] text-white placeholder-slate-500 focus:outline-none focus:border-orange-500 focus:ring-1 focus:ring-orange-500 transition"
                  required
                  autoFocus
                />
              </div>
              <p className="text-[11px] text-slate-400 flex items-center gap-1">
                <Clock size={12} /> Code expires in 10 minutes &bull; Single-use
              </p>
            </div>

            <button
              type="submit"
              disabled={loading || otp.length !== 6}
              className="w-full py-3 bg-orange-600 hover:bg-orange-500 active:scale-[0.98] text-white font-bold rounded-xl shadow-lg shadow-orange-600/20 transition flex items-center justify-center gap-2 text-sm disabled:opacity-50"
            >
              {loading ? (
                <span>Verifying Session...</span>
              ) : (
                <>
                  <ShieldCheck size={17} />
                  <span>Verify &amp; Enter Dashboard</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => handleRequestOtp()}
              disabled={loading || cooldownSeconds > 0}
              className="w-full py-2 text-xs font-semibold text-slate-300 hover:text-white disabled:text-slate-500 flex items-center justify-center gap-1.5 transition"
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
              <span>
                {cooldownSeconds > 0
                  ? `Resend code available in ${cooldownSeconds}s`
                  : 'Resend Verification Code'}
              </span>
            </button>
          </form>
        )}

        <div className="pt-4 border-t border-slate-800 text-center">
          <button
            onClick={onExitAdmin}
            className="text-xs text-slate-400 hover:text-slate-200 inline-flex items-center gap-1.5 transition"
          >
            <ArrowLeft size={14} />
            <span>Return to Customer Stall App</span>
          </button>
        </div>
      </div>
    </div>
  );
}
