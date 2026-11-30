'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Shield, AlertCircle, CheckCircle2, X, Mail, KeyRound, Lock, BarChart3, Zap, PhoneCall } from 'lucide-react';
import LoginForm from '@/components/ui/login-form';
import { AppCard } from '@/components/ui/AppCard';
import { AppInput } from '@/components/ui/AppInput';
import { AppButton } from '@/components/ui/AppButton';

export default function LoginPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Forgot Password Modal State
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotStep, setForgotStep] = useState<'email' | 'reset'>('email');
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotOtp, setForgotOtp] = useState('');
  const [forgotNewPassword, setForgotNewPassword] = useState('');
  const [forgotConfirmPassword, setForgotConfirmPassword] = useState('');
  const [forgotLoading, setForgotLoading] = useState(false);
  const [forgotError, setForgotError] = useState<string | null>(null);
  const [forgotInfo, setForgotInfo] = useState<string | null>(null);

  // If already logged in, redirect straight to dashboard
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const email = localStorage.getItem('userEmail');
      const role = localStorage.getItem('userRole');
      const hasCookie = document.cookie.includes('recordhub_session=');
      if (email && role && hasCookie) {
        router.replace('/dashboard');
      }
    }
  }, [router]);

  const handleLogin = async ({ email, pass }: { email: string; pass: string }) => {
    setLoading(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const res = await fetch('/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          password: pass.trim(),
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setErrorMessage(data.message || 'Invalid username/password');
        setLoading(false);
        return;
      }

      const user = data.user || {};
      const userRole = user.role || 'COUNSELOR';
      const userEmail = user.email || email.trim();
      const token = data.accessToken;
      if (!token) {
        setErrorMessage('Authentication response missing session token.');
        setLoading(false);
        return;
      }

      if (typeof window !== 'undefined') {
        localStorage.setItem('userRole', userRole);
        localStorage.setItem('userEmail', userEmail);
        localStorage.setItem('access_token', token);
        document.cookie = `recordhub_session=${token}; path=/; max-age=2592000; SameSite=Lax`;
      }

      try {
        const { startNewSessionId, trackClientActivity } = await import('@/lib/activity-tracker');
        const sid = startNewSessionId(userEmail);
        trackClientActivity({
          sessionId: sid,
          userEmail,
          userName: `${user.firstName || ''} ${user.lastName || ''}`.trim() || userEmail.split('@')[0],
          userRole,
          action: 'LOGIN',
          actionCategory: 'AUTH',
          description: `Logged into RecordHub Web Dashboard (${userRole})`,
          path: '/dashboard',
        });
      } catch {}

      setSuccessMessage('Signed in. Redirecting to dashboard...');

      setTimeout(() => {
        router.replace('/dashboard');
      }, 300);
    } catch (err: any) {
      console.error('Login request failed:', err);
      setErrorMessage('Network error during authentication. Please try again.');
      setLoading(false);
    }
  };

  const handleSendResetCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotLoading(true);
    setForgotError(null);
    setForgotInfo(null);
    try {
      const res = await fetch('/api/v1/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: forgotEmail.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setForgotError(data.message || 'Could not send reset code.');
      } else {
        setForgotInfo(data.message || 'Verification code sent to your email.');
        setForgotStep('reset');
      }
    } catch {
      setForgotError('Network error while sending reset code.');
    } finally {
      setForgotLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotError(null);
    setForgotInfo(null);
    if (forgotNewPassword.length < 6) {
      setForgotError('New password must be at least 6 characters.');
      return;
    }
    if (forgotNewPassword !== forgotConfirmPassword) {
      setForgotError('Passwords do not match.');
      return;
    }
    setForgotLoading(true);
    try {
      const res = await fetch('/api/v1/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: forgotEmail.trim(),
          otp: forgotOtp.trim(),
          newPassword: forgotNewPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setForgotError(data.message || 'Could not reset password.');
      } else {
        setForgotOpen(false);
        setForgotStep('email');
        setForgotOtp('');
        setForgotNewPassword('');
        setForgotConfirmPassword('');
        setSuccessMessage('Password reset. Sign in with your new password.');
      }
    } catch {
      setForgotError('Network error while resetting password.');
    } finally {
      setForgotLoading(false);
    }
  };

  return (
    <main className="min-h-screen w-full grid grid-cols-1 lg:grid-cols-12 bg-white">
      {/* Left Hero Panel (Full-Height Edge-to-Edge) */}
      <section className="lg:col-span-6 relative bg-gradient-to-br from-[#F8FAFF] via-[#EFF4FF] to-[#E0E8FF] p-8 sm:p-12 xl:px-16 xl:py-12 flex flex-col justify-between gap-8 overflow-hidden min-h-[560px]">
          {/* Layered Smooth Background Waves */}
          <svg
            viewBox="0 0 600 680"
            className="pointer-events-none absolute inset-0 w-full h-full object-cover"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="waveGrad1" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#E0E7FF" stopOpacity="0.85" />
                <stop offset="100%" stopColor="#C7D2FE" stopOpacity="0.45" />
              </linearGradient>
              <linearGradient id="waveGrad2" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#93C5FD" stopOpacity="0.45" />
                <stop offset="100%" stopColor="#818CF8" stopOpacity="0.55" />
              </linearGradient>
              <linearGradient id="waveGrad3" x1="0%" y1="100%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#A5B4FC" stopOpacity="0.5" />
                <stop offset="100%" stopColor="#60A5FA" stopOpacity="0.25" />
              </linearGradient>
            </defs>
            <path d="M260 -20 C360 120, 520 80, 620 220 L620 -20 Z" fill="url(#waveGrad1)" />
            <path d="M-20 470 C140 380, 260 440, 400 350 C490 290, 560 320, 620 380 L620 700 L-20 700 Z" fill="url(#waveGrad2)" />
            <path d="M-20 550 C120 490, 260 560, 440 500 C530 470, 580 510, 620 540 L620 700 L-20 700 Z" fill="url(#waveGrad3)" />
          </svg>

          <div className="relative z-10 w-full max-w-2xl mx-auto space-y-7 sm:space-y-8">
            {/* Brand Header: RecordHub Mark + Wordmark centered at top */}
            <div className="w-full flex justify-center">
              <div className="inline-flex items-center gap-4 sm:gap-5">
                <img
                  src="/logo.jpg"
                  alt="RecordHub Logo"
                  className="h-16 w-16 sm:h-20 sm:w-20 xl:h-24 xl:w-24 object-contain brightness-[1.03] contrast-[1.04] mix-blend-multiply shrink-0"
                />
                <div className="min-w-0 text-left">
                  <span className="block text-3xl sm:text-4xl xl:text-[46px] font-extrabold tracking-tight text-[#0B2D7E] leading-none">
                    RecordHub
                  </span>
                  <p className="text-sm sm:text-base xl:text-lg font-medium text-[#475569] mt-2">
                    Call Recording &bull; Analytics &bull; Productivity
                  </p>
                </div>
              </div>
            </div>

            {/* Hero Headline */}
            <div className="space-y-3.5">
              <h2 className="text-4xl sm:text-5xl xl:text-[56px] font-extrabold text-[#0F172A] tracking-tight leading-[1.08]">
                Track. Record.{' '}
                <span className="relative inline-block text-[#2563EB]">
                  Grow.
                  <svg
                    viewBox="0 0 120 12"
                    className="absolute -bottom-2 left-0 w-full h-3 text-[#2563EB]"
                    fill="none"
                    aria-hidden="true"
                  >
                    <path
                      d="M3 8 C35 2, 85 2, 117 7"
                      stroke="currentColor"
                      strokeWidth="4"
                      strokeLinecap="round"
                    />
                  </svg>
                </span>
              </h2>
              <p className="text-base sm:text-lg xl:text-xl text-[#475569] leading-relaxed max-w-xl">
                Secure, reliable and powerful call recording solution for your business.
              </p>
            </div>

            {/* Feature Highlights */}
            <div className="space-y-4 sm:space-y-5 pt-1">
              <div className="flex items-center gap-4">
                <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-white/95 border border-[#DBEAFE] text-[#2563EB] flex items-center justify-center shadow-xs shrink-0">
                  <Shield className="w-5 h-5 sm:w-6 sm:h-6" />
                </div>
                <div>
                  <p className="text-base sm:text-lg font-semibold text-[#0F172A]">Enterprise-Grade Security</p>
                  <p className="text-sm sm:text-[15px] text-[#64748B]">Your data is always safe</p>
                </div>
              </div>

              <div className="flex items-center gap-4">
                <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-white/95 border border-[#DBEAFE] text-[#2563EB] flex items-center justify-center shadow-xs shrink-0">
                  <BarChart3 className="w-5 h-5 sm:w-6 sm:h-6" />
                </div>
                <div>
                  <p className="text-base sm:text-lg font-semibold text-[#0F172A]">Powerful Analytics</p>
                  <p className="text-sm sm:text-[15px] text-[#64748B]">Turn calls into insights</p>
                </div>
              </div>

              <div className="flex items-center gap-4">
                <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-white/95 border border-[#DBEAFE] text-[#2563EB] flex items-center justify-center shadow-xs shrink-0">
                  <Zap className="w-5 h-5 sm:w-6 sm:h-6" />
                </div>
                <div>
                  <p className="text-base sm:text-lg font-semibold text-[#0F172A]">Boost Productivity</p>
                  <p className="text-sm sm:text-[15px] text-[#64748B]">Work smarter, not harder</p>
                </div>
              </div>
            </div>
          </div>

        {/* Bottom 3D Laptop + Plant Illustration */}
        <div className="relative z-10 hidden sm:flex justify-center items-end w-full">
          <img
            src="/login-laptop-v2.jpg"
            alt="RecordHub 3D Analytics Dashboard Preview"
            className="w-full max-w-[480px] xl:max-w-[540px] max-h-[32vh] h-auto object-contain rounded-2xl [mask-image:radial-gradient(ellipse_at_center,black_68%,transparent_100%)]"
          />
        </div>
      </section>

      {/* Right Sign-In Panel (Full-Height Edge-to-Edge) */}
      <section className="lg:col-span-6 relative p-6 sm:p-12 xl:p-16 flex flex-col justify-center bg-white overflow-hidden">
        {/* Subtle Top-Right Decorative Wave */}
        <svg
          viewBox="0 0 240 240"
          className="pointer-events-none absolute top-0 right-0 w-48 h-48 text-[#EFF4FF]"
          fill="currentColor"
          aria-hidden="true"
        >
          <path d="M60 0 C90 90, 170 130, 240 160 L240 0 Z" />
        </svg>

        <div className="relative z-10 w-full max-w-md mx-auto">
          <LoginForm
            onLogin={handleLogin}
            onForgotPassword={() => {
              setForgotOpen(true);
              setForgotStep('email');
              setForgotError(null);
              setForgotInfo(null);
            }}
            onZohoLogin={() => {
              setErrorMessage('Zoho SSO is not configured for this workspace yet. Please sign in with your work email and password.');
            }}
            isLoading={loading}
            alertSlot={
              <>
                {errorMessage && (
                  <div className="bg-status-errorBg border border-status-errorBorder text-status-errorText p-3.5 rounded-xl text-xs flex items-start gap-2.5">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div className="flex-1 font-medium leading-relaxed">{errorMessage}</div>
                  </div>
                )}
                {successMessage && (
                  <div className="bg-status-successBg border border-status-successBorder text-status-successText p-3.5 rounded-xl text-xs flex items-center gap-2.5">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <div className="flex-1 font-medium">{successMessage}</div>
                  </div>
                )}
              </>
            }
          />
        </div>
      </section>

      {/* Forgot Password Modal */}
      {forgotOpen && (
        <div className="fixed inset-0 z-50 bg-ink/30 flex items-center justify-center p-4 transition-opacity duration-150">
          <AppCard className="w-full max-w-md p-6 sm:p-7 relative shadow-lg">
            <button
              type="button"
              onClick={() => setForgotOpen(false)}
              aria-label="Close"
              className="absolute top-4 right-4 text-ink-subtle hover:text-ink p-1 rounded-control cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <h2 className="text-lg font-semibold text-ink">
              {forgotStep === 'email' ? 'Reset password' : 'Enter verification code'}
            </h2>
            <p className="text-xs text-ink-muted mt-1 mb-5">
              {forgotStep === 'email'
                ? 'Enter your account email to receive a 6-digit reset code.'
                : `Enter the 6-digit code sent to ${forgotEmail} and choose a new password.`}
            </p>

            {forgotError && (
              <div className="mb-4 bg-status-errorBg border border-status-errorBorder text-status-errorText p-3 rounded-control text-xs font-medium">
                {forgotError}
              </div>
            )}
            {forgotInfo && (
              <div className="mb-4 bg-status-successBg border border-status-successBorder text-status-successText p-3 rounded-control text-xs font-medium">
                {forgotInfo}
              </div>
            )}

            {forgotStep === 'email' ? (
              <form onSubmit={handleSendResetCode} className="space-y-4">
                <AppInput
                  type="email"
                  value={forgotEmail}
                  onChange={(e) => setForgotEmail(e.target.value)}
                  placeholder="name@academically.com"
                  icon={<Mail className="w-4 h-4" />}
                  required
                />
                <AppButton
                  type="submit"
                  variant="primary"
                  size="lg"
                  disabled={forgotLoading}
                  className="w-full"
                >
                  {forgotLoading ? 'Sending code...' : 'Send reset code'}
                </AppButton>
              </form>
            ) : (
              <form onSubmit={handleResetPassword} className="space-y-3.5">
                <AppInput
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={forgotOtp}
                  onChange={(e) => setForgotOtp(e.target.value)}
                  placeholder="6-digit code"
                  icon={<KeyRound className="w-4 h-4" />}
                  className="tracking-widest"
                  required
                />
                <AppInput
                  type="password"
                  value={forgotNewPassword}
                  onChange={(e) => setForgotNewPassword(e.target.value)}
                  placeholder="New password (min 6 chars)"
                  icon={<Lock className="w-4 h-4" />}
                  required
                />
                <AppInput
                  type="password"
                  value={forgotConfirmPassword}
                  onChange={(e) => setForgotConfirmPassword(e.target.value)}
                  placeholder="Confirm new password"
                  icon={<Lock className="w-4 h-4" />}
                  required
                />
                <div className="flex gap-2.5 pt-1">
                  <AppButton
                    type="button"
                    variant="secondary"
                    size="lg"
                    onClick={() => setForgotStep('email')}
                    className="w-1/3"
                  >
                    Back
                  </AppButton>
                  <AppButton
                    type="submit"
                    variant="primary"
                    size="lg"
                    disabled={forgotLoading}
                    className="w-2/3"
                  >
                    {forgotLoading ? 'Resetting...' : 'Reset password'}
                  </AppButton>
                </div>
              </form>
            )}
          </AppCard>
        </div>
      )}
    </main>
  );
}
