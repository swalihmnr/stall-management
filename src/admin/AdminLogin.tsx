import { useState } from 'react';
import { adminApi, setAdminToken } from './api';
import { Shield, Lock, Mail, ArrowRight, AlertCircle, RefreshCw } from 'lucide-react';
import { SaaSAdminUser } from '../../shared/src/types';

interface Props {
  onSuccess: (admin: SaaSAdminUser) => void;
  onBackToApp: () => void;
}

export function AdminLogin({ onSuccess, onBackToApp }: Props) {
  const [email, setEmail] = useState('admin@chickenstall.com');
  const [password, setPassword] = useState('Admin@ChickenStall2026!');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) {
      setError('Please provide email and password');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.login(email, password);
      setAdminToken(res.token, res.refreshToken);
      onSuccess(res.admin);
    } catch (err: any) {
      setError(err.message || 'Login failed. Please verify administrator credentials.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-slate-900 text-slate-100 selection:bg-orange-500 selection:text-white">
      <div className="w-full max-w-md space-y-6">
        {/* Brand Header */}
        <div className="text-center space-y-2">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-orange-500/10 border border-orange-500/30 text-orange-500 shadow-xl shadow-orange-500/10">
            <Shield size={28} />
          </div>
          <h1 className="text-2xl font-black tracking-tight text-white">
            SaaS Admin Dashboard
          </h1>
          <p className="text-xs text-slate-400">
            Chicken Stall Commercial Management Platform
          </p>
        </div>

        {/* Login Card */}
        <div className="bg-slate-800/80 backdrop-blur-xl border border-slate-700/60 rounded-2xl p-6 shadow-2xl space-y-5">
          {error && (
            <div className="bg-red-500/10 border border-red-500/30 text-red-400 p-3 rounded-xl text-xs flex items-center gap-2">
              <AlertCircle size={16} className="shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                Admin Email
              </label>
              <div className="relative">
                <Mail size={16} className="absolute left-3.5 top-3.5 text-slate-500" />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@chickenstall.com"
                  className="w-full pl-10 pr-4 py-2.5 bg-slate-900/80 border border-slate-700 rounded-xl text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-orange-500 transition"
                  required
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock size={16} className="absolute left-3.5 top-3.5 text-slate-500" />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full pl-10 pr-4 py-2.5 bg-slate-900/80 border border-slate-700 rounded-xl text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-orange-500 transition"
                  required
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-orange-600 hover:bg-orange-500 active:scale-95 disabled:opacity-50 text-white font-bold py-3 rounded-xl transition flex items-center justify-center gap-2 shadow-lg shadow-orange-600/20 text-sm mt-2"
            >
              {loading ? (
                <>
                  <RefreshCw size={16} className="animate-spin" />
                  <span>Authenticating...</span>
                </>
              ) : (
                <>
                  <span>Sign In to Admin Portal</span>
                  <ArrowRight size={16} />
                </>
              )}
            </button>
          </form>

          {/* Seed demo credentials hint */}
          <div className="bg-slate-900/60 p-3 rounded-xl border border-slate-700/40 text-[11px] text-slate-400 space-y-1">
            <p className="font-bold text-slate-300">Default Super Admin Credentials:</p>
            <p>Email: <code className="text-orange-400">admin@chickenstall.com</code></p>
            <p>Password: <code className="text-orange-400">Admin@ChickenStall2026!</code></p>
          </div>
        </div>

        {/* Back to Customer Stall Button */}
        <div className="text-center">
          <button
            onClick={onBackToApp}
            className="text-xs text-slate-400 hover:text-slate-200 transition"
          >
            ← Return to Chicken Stall POS Application
          </button>
        </div>
      </div>
    </div>
  );
}

