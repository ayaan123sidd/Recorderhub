'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { AppButton } from '@/components/ui/AppButton';
import { AppInput } from '@/components/ui/AppInput';

export default function SetPasswordPage() {
  const [invitation, setInvitation] = useState<{ id: string; token: string } | null>(null);
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [completed, setCompleted] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.slice(1));
    const id = params.get('id');
    const token = params.get('token');
    if (id && token) {
      setInvitation({ id, token });
    } else {
      setError('Open the password setup link in your welcome email.');
    }
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!invitation || submitting) return;
    const newPassword = password.trim();
    if (newPassword.length < 6) {
      setError('Use at least 6 characters.');
      return;
    }
    if (newPassword !== confirmation.trim()) {
      setError('Passwords do not match.');
      return;
    }

    setError('');
    setSubmitting(true);
    try {
      const response = await fetch('/api/v1/auth/set-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...invitation, newPassword }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.message || 'Could not set your password.');
        return;
      }
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
      setInvitation(null);
      setPassword('');
      setConfirmation('');
      setCompleted(true);
    } catch {
      setError('Could not set your password. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center px-4 py-10">
      <section className="w-full max-w-sm rounded-2xl border border-line bg-surface p-6 shadow-sm sm:p-8" aria-labelledby="setup-title">
        <div className="text-sm font-semibold text-ink-muted">RecordHub</div>
        <h1 id="setup-title" className="mt-2 text-2xl font-bold">{completed ? 'Password set' : 'Set your password'}</h1>
        {completed && <p className="mt-3 text-sm text-ink-muted">You can now log in with your new password.</p>}
        {invitation && (
          <form className="mt-5 space-y-4" onSubmit={handleSubmit}>
            <div className="space-y-1.5">
              <label className="text-sm font-medium" htmlFor="setup-password">New password</label>
              <AppInput id="setup-password" type="password" autoComplete="new-password" minLength={6} maxLength={72}
                value={password} onChange={(event) => setPassword(event.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium" htmlFor="setup-confirm-password">Confirm password</label>
              <AppInput id="setup-confirm-password" type="password" autoComplete="new-password" minLength={6} maxLength={72}
                value={confirmation} onChange={(event) => setConfirmation(event.target.value)} required />
            </div>
            <AppButton variant="primary" type="submit" className="w-full" disabled={submitting}>
              {submitting ? 'Saving…' : 'Set password'}
            </AppButton>
          </form>
        )}
        {error && <p role="alert" className="mt-4 text-sm text-status-errorText">{error}</p>}
        <Link href="/" className="mt-5 inline-block text-sm font-semibold text-accent hover:underline">Go to login</Link>
      </section>
    </main>
  );
}
