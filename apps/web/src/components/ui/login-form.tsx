'use client';

import React, { useState } from 'react';
import { cn } from '@/lib/utils';
import { Mail, Lock, Eye, EyeOff, ArrowRight, ShieldCheck } from 'lucide-react';

interface LoginFormProps {
  className?: string;
  onLogin?: (credentials: { email: string; pass: string }) => void;
  onForgotPassword?: () => void;
  onZohoLogin?: () => void;
  isLoading?: boolean;
  alertSlot?: React.ReactNode;
}

export default function LoginForm({
  className,
  onLogin,
  onForgotPassword,
  onZohoLogin,
  isLoading,
  alertSlot,
}: LoginFormProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (onLogin) {
      onLogin({ email, pass: password });
    }
  };

  return (
    <div className={cn('w-full flex flex-col', className)}>
      <div className="mb-5">
        <h1 className="text-2xl sm:text-3xl font-bold text-[#0F172A] tracking-tight">
          Welcome Back!
        </h1>
        <p className="text-sm text-[#64748B] mt-1.5">
          Sign in to your RecordHub account
        </p>
        <div className="w-8 h-1 rounded-full bg-[#2563EB] mt-3" />
      </div>

      {alertSlot && <div className="mb-4">{alertSlot}</div>}

      <form onSubmit={handleSubmit} className="w-full flex flex-col space-y-4">
        <div>
          <label htmlFor="login-email" className="flex items-center gap-1.5 text-xs font-semibold text-[#1E293B] mb-1.5">
            <Mail className="w-3.5 h-3.5 text-[#475569]" />
            <span>Email Address</span>
          </label>
          <input
            id="login-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Enter your email address"
            required
            className="w-full px-4 py-2.5 text-sm bg-white border border-[#E2E8F0] rounded-full text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20 focus:border-[#2563EB] transition-all"
          />
        </div>

        <div>
          <label htmlFor="login-password" className="flex items-center gap-1.5 text-xs font-semibold text-[#1E293B] mb-1.5">
            <Lock className="w-3.5 h-3.5 text-[#475569]" />
            <span>Password</span>
          </label>
          <div className="relative">
            <input
              id="login-password"
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              required
              className="w-full pl-4 pr-11 py-2.5 text-sm bg-white border border-[#E2E8F0] rounded-full text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20 focus:border-[#2563EB] transition-all"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#0F172A] p-1 cursor-pointer"
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between pt-0.5">
          <label htmlFor="checkbox" className="flex items-center gap-2 text-xs text-[#475569] cursor-pointer select-none">
            <input
              className="h-4 w-4 rounded border-[#CBD5E1] text-[#2563EB] focus:ring-[#2563EB]/30 accent-[#2563EB] cursor-pointer"
              type="checkbox"
              id="checkbox"
              checked={rememberMe}
              onChange={(e) => setRememberMe(e.target.checked)}
            />
            <span>Remember me</span>
          </label>

          {onForgotPassword && (
            <button
              type="button"
              onClick={onForgotPassword}
              className="text-xs font-medium text-[#2563EB] hover:text-[#1D4ED8] hover:underline cursor-pointer"
            >
              Forgot password?
            </button>
          )}
        </div>

        <button
          type="submit"
          disabled={isLoading}
          className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-5 rounded-full bg-gradient-to-r from-[#2563EB] to-[#1D4ED8] hover:from-[#1D4ED8] hover:to-[#1E40AF] text-white text-sm font-semibold shadow-sm transition-all disabled:opacity-60 cursor-pointer"
        >
          <ArrowRight className="w-4 h-4" />
          <span>{isLoading ? 'Signing in...' : 'Sign In'}</span>
        </button>

        <div className="relative flex items-center py-1">
          <div className="flex-grow border-t border-[#E2E8F0]" />
          <span className="shrink-0 mx-3 text-[11px] font-medium text-[#94A3B8] uppercase tracking-wider">OR</span>
          <div className="flex-grow border-t border-[#E2E8F0]" />
        </div>

        <button
          type="button"
          onClick={onZohoLogin}
          className="w-full inline-flex items-center justify-center gap-2.5 py-2.5 px-5 rounded-full bg-white border border-[#93C5FD] hover:bg-[#F8FAFF] text-[#0F172A] text-sm font-medium transition-colors cursor-pointer"
        >
          <svg viewBox="0 0 96 28" className="h-5 w-auto shrink-0" aria-hidden="true">
            <rect x="2" y="4" width="20" height="20" rx="4" fill="#E42527" />
            <rect x="25" y="2" width="20" height="20" rx="4" fill="#089949" />
            <rect x="48" y="5" width="20" height="20" rx="4" fill="#226DB4" />
            <rect x="71" y="2" width="20" height="20" rx="4" fill="#F9B21D" />
            <text x="12" y="18" textAnchor="middle" fill="#FFF" fontSize="11" fontWeight="700" fontFamily="sans-serif">Z</text>
            <text x="35" y="16" textAnchor="middle" fill="#FFF" fontSize="11" fontWeight="700" fontFamily="sans-serif">O</text>
            <text x="58" y="19" textAnchor="middle" fill="#FFF" fontSize="11" fontWeight="700" fontFamily="sans-serif">H</text>
            <text x="81" y="16" textAnchor="middle" fill="#FFF" fontSize="11" fontWeight="700" fontFamily="sans-serif">O</text>
          </svg>
          <span>Continue with Zoho</span>
        </button>

        <div className="mt-2 p-3.5 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] flex items-center gap-3">
          <div className="w-8 h-8 rounded-full bg-[#EFF6FF] border border-[#DBEAFE] text-[#2563EB] flex items-center justify-center shrink-0">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <p className="text-[11.5px] text-[#64748B] leading-relaxed">
            Your calls are recorded in compliance with our{' '}
            <span className="text-[#2563EB] font-medium">privacy policy</span> and{' '}
            <span className="text-[#2563EB] font-medium">terms of service</span>.
          </p>
        </div>
      </form>
    </div>
  );
}
