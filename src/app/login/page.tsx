'use client';

import { useState, FormEvent, useEffect } from 'react';
import ThemeToggle from '@/components/ThemeToggle';

type PortalType = 'PRESERVATION' | 'RESIDENTIAL_DEVELOPMENT' | 'COMMERCIAL' | 'IT_SYSTEMS';

export default function LoginPage() {
  const [selectedPortal, setSelectedPortal] = useState<PortalType>('PRESERVATION');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const p = new URLSearchParams(window.location.search).get('dept');
      if (p === 'RD' || p === 'RESIDENTIAL_DEVELOPMENT') setSelectedPortal('RESIDENTIAL_DEVELOPMENT');
      else if (p === 'COMMERCIAL' || p === 'COM') setSelectedPortal('COMMERCIAL');
      else if (p === 'IT' || p === 'IT_SYSTEMS') setSelectedPortal('IT_SYSTEMS');
    }
  }, []);

  const portals: Record<PortalType, {
    label: string;
    shortLabel: string;
    icon: string;
    color: string;
    bgAccent: string;
    title: string;
    subtitle: string;
  }> = {
    PRESERVATION: {
      label: 'Preservation',
      shortLabel: 'Preservation',
      icon: '🏚️',
      color: '#3b82f6',
      bgAccent: 'rgba(59, 130, 246, 0.12)',
      title: 'Preservation Department Portal',
      subtitle: 'Property Preservation, PPW, Inspections & Field Work Orders',
    },
    RESIDENTIAL_DEVELOPMENT: {
      label: 'Residential Dev (RD)',
      shortLabel: 'Residential (RD)',
      icon: '🏡',
      color: '#10b981',
      bgAccent: 'rgba(16, 185, 129, 0.12)',
      title: 'Residential Development (RD) Portal',
      subtitle: 'Construction Milestones, Municipal Permits & Contractor Crews',
    },
    COMMERCIAL: {
      label: 'Commercial',
      shortLabel: 'Commercial',
      icon: '🏢',
      color: '#8b5cf6',
      bgAccent: 'rgba(139, 92, 246, 0.12)',
      title: 'Commercial Division Portal',
      subtitle: 'Commercial Contracting, Tenant Buildouts & Trade Subcontractors',
    },
    IT_SYSTEMS: {
      label: 'IT & Systems',
      shortLabel: 'IT & Systems',
      icon: '💻',
      color: '#06b6d4',
      bgAccent: 'rgba(6, 182, 212, 0.12)',
      title: 'IT & Systems Operations Portal',
      subtitle: 'Systems Administration, Infrastructure & Internal Automations',
    },
  };

  const current = portals[selectedPortal];

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    const cleanEmail = email.trim();
    const cleanPassword = password.trim();

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cleanEmail,
          password: cleanPassword,
          department: selectedPortal,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Login failed. Check your email, password, and selected department.');
        return;
      }

      if (typeof window !== 'undefined' && data.activeDepartment) {
        localStorage.setItem('winops_department', data.activeDepartment);
        localStorage.setItem('winbdo_department', data.activeDepartment);
      }

      window.location.href = '/dashboard';
    } catch {
      setError('Network error occurred. Please check your connection.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-page">
      {/* Top-Right Theme Toggle */}
      <div style={{ position: 'absolute', top: '16px', right: '16px', zIndex: 10 }}>
        <ThemeToggle variant="pill" showLabel={true} />
      </div>

      <div className="login-card" style={{ maxWidth: '480px', borderColor: `${current.color}40`, transition: 'all 0.25s ease' }}>
        {/* Department Portal Tabs */}
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(4, 1fr)',
          gap: '6px',
          background: 'var(--bg-tertiary)',
          padding: '4px',
          borderRadius: '10px',
          marginBottom: '20px',
          border: '1px solid var(--border-secondary)'
        }}>
          {(['PRESERVATION', 'RESIDENTIAL_DEVELOPMENT', 'COMMERCIAL', 'IT_SYSTEMS'] as PortalType[]).map((pKey) => {
            const p = portals[pKey];
            const isSelected = selectedPortal === pKey;
            return (
              <button
                key={pKey}
                type="button"
                onClick={() => {
                  setSelectedPortal(pKey);
                  setError('');
                }}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '9px 6px',
                  borderRadius: '6px',
                  border: isSelected ? `1px solid ${p.color}80` : '1px solid transparent',
                  background: isSelected ? `${p.color}25` : 'transparent',
                  color: isSelected ? 'var(--text-primary)' : 'var(--text-tertiary)',
                  cursor: 'pointer',
                  fontSize: '12px',
                  fontWeight: isSelected ? 700 : 500,
                  transition: 'all 0.15s ease'
                }}
                title={`Switch to ${p.label} Login Portal`}
              >
                <span style={{ fontSize: '18px' }}>{p.icon}</span>
                <span style={{ lineHeight: 1.1, textAlign: 'center', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%' }}>
                  {p.shortLabel}
                </span>
              </button>
            );
          })}
        </div>

        {/* Portal Branding Header */}
        <div style={{ textAlign: 'center', marginBottom: '18px' }}>
          <div style={{
            width: '46px',
            height: '46px',
            borderRadius: '12px',
            background: current.bgAccent,
            border: `1px solid ${current.color}60`,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '24px',
            marginBottom: '10px',
            boxShadow: `0 0 20px ${current.color}30`
          }}>
            {current.icon}
          </div>
          <h2 style={{ fontSize: '20px', fontWeight: 800, margin: '0 0 4px 0', color: 'var(--text-primary)' }}>
            {current.title}
          </h2>
          <p style={{ margin: 0, fontSize: '12px', color: 'var(--text-tertiary)' }}>
            {current.subtitle}
          </p>
        </div>

        {error && (
          <div className="login-error" style={{ marginBottom: '16px', lineHeight: 1.4 }}>
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label className="form-label">Email Address</label>
            <input
              type="email"
              className="form-input"
              placeholder="Enter your email address"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoFocus
            />
          </div>

          <div className="form-group">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
              <label className="form-label" style={{ margin: 0 }}>Password</label>
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--text-muted)',
                  fontSize: '11px',
                  cursor: 'pointer',
                  padding: 0,
                }}
              >
                {showPassword ? '🙈 Hide' : '👁️ Show'}
              </button>
            </div>
            <div style={{ position: 'relative' }}>
              <input
                type={showPassword ? 'text' : 'password'}
                className="form-input"
                placeholder="Enter your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
          </div>

          <button
            type="submit"
            className="btn btn-primary"
            disabled={loading}
            style={{
              width: '100%',
              marginTop: '8px',
              background: current.color,
              borderColor: current.color,
              boxShadow: `0 4px 14px ${current.color}40`,
            }}
          >
            {loading ? 'Authenticating...' : `Sign In to ${current.shortLabel}`}
          </button>
        </form>
      </div>
    </div>
  );
}
