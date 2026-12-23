'use client';

import { useState } from 'react';

interface Props {
  userId?: number;
  onRecovered: () => void;
}

export default function PaymentSessionRecovery({ userId, onRecovered }: Props) {
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');

  const checkSession = async () => {
    setChecking(true);
    setError('');
    try {
      const response = await fetch('/api/auth/me', { credentials: 'same-origin', cache: 'no-store' });
      if (!response.ok) {
        setError('Sign in in the new tab first, then check again.');
        return;
      }
      const data = await response.json();
      if (!userId || data.user?.id !== userId) {
        setError('Please sign in with the same account that opened this payment request.');
        return;
      }
      onRecovered();
    } catch {
      setError('Could not check your session. Please try again.');
    } finally {
      setChecking(false);
    }
  };

  return (
    <div role="alert" style={{ padding: '14px', marginBottom: '14px', border: '1px solid var(--border-primary)', borderRadius: '8px', background: 'var(--bg-secondary)', color: 'var(--text-primary)' }}>
      <strong>Sign in again to queue this payment</strong>
      <p style={{ margin: '8px 0', color: 'var(--text-secondary)' }}>
        Your session has expired or is unavailable. This request was not queued.
        Keep this form open to retain your entries, sign in with the same account in a new tab,
        then return here and check your sign-in before clicking Add to Payment Queue again.
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
        <a href="/login" target="_blank" rel="noopener noreferrer" className="btn btn-primary btn-sm">Sign in in new tab</a>
        <button type="button" className="btn btn-secondary btn-sm" onClick={checkSession} disabled={checking}>
          {checking ? 'Checking…' : 'Check sign-in'}
        </button>
      </div>
      {error && <p role="alert" style={{ margin: '8px 0 0' }}>{error}</p>}
    </div>
  );
}
