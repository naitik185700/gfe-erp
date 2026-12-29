'use client';

import { FormEvent, useState } from 'react';
import { Eye, EyeOff, Lock, Mail, ShieldCheck } from 'lucide-react';
import { BRAND } from '@gfe/shared';
import { apiFetch, CurrentUser, setTokens } from '@/lib/api';

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const cleanEmail = email.trim().toLowerCase();
      const data = await apiFetch<{
        accessToken: string;
        refreshToken: string;
        user: CurrentUser;
      }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: cleanEmail, password: password.trim() }),
      });
      setTokens(data.accessToken, data.refreshToken);
      localStorage.setItem('gfe_user', JSON.stringify(data.user));
      window.location.href = '/dashboard';
    } catch (err) {
      setError((err as Error).message || 'Unable to sign in');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-gfe-navy via-gfe-slate to-[#081528] p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl overflow-hidden border border-white/10">
        <div className="bg-gfe-navy px-8 py-7 text-center border-b border-gfe-gold/30">
          <div className="mx-auto mb-4 flex h-20 w-20 items-center justify-center rounded-xl bg-white p-2 shadow-lg">
            <img
              src={BRAND.logoPath}
              alt="Guardian Financial Experts Logo"
              className="h-full w-full object-contain"
            />
          </div>
          <h1 className="text-xl font-bold tracking-tight text-white">
            {BRAND.name}
          </h1>
          <p className="mt-1 text-xs font-medium uppercase tracking-widest text-gfe-gold">
            Enterprise ERP · HRMS · Payroll
          </p>
        </div>

        <form onSubmit={handleSubmit} className="p-8 space-y-5">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 mb-1.5">
              Official Email
            </label>
            <div className="relative">
              <Mail className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="email"
                inputMode="email"
                autoComplete="email"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@guardianfinancialexperts.com"
                className="gfe-input pl-9"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 mb-1.5">
              Password
            </label>
            <div className="relative">
              <Lock className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="gfe-input pl-9 pr-10"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}

          <button type="submit" disabled={loading} className="gfe-btn-primary w-full py-2.5">
            <ShieldCheck className="h-4 w-4" />
            {loading ? 'Authenticating...' : 'Sign In Securely'}
          </button>

          <p className="text-center text-[11px] text-slate-500">
            Protected by dynamic RBAC, rotating refresh tokens & immutable audit logging.
          </p>
        </form>
      </div>
    </div>
  );
}
