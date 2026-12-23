'use client';

import { useState, useEffect } from 'react';
import { useTheme } from '@/contexts/ThemeContext';

interface ThemeToggleProps {
  variant?: 'pill' | 'compact' | 'icon';
  showLabel?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

export default function ThemeToggle({
  variant = 'pill',
  showLabel = true,
  className = '',
  style = {},
}: ThemeToggleProps) {
  const { theme, toggleTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Avoid hydration mismatch by rendering neutral placeholder until mounted
  if (!mounted) {
    if (variant === 'compact' || variant === 'icon') {
      return (
        <button
          type="button"
          className={`theme-toggle-icon-btn ${className}`}
          style={{ opacity: 0.6, cursor: 'default', ...style }}
          aria-label="Toggle theme"
          disabled
        >
          <span style={{ fontSize: '14px' }}>🌙</span>
        </button>
      );
    }

    return (
      <div
        className={`theme-toggle-pill ${className}`}
        style={{ opacity: 0.6, ...style }}
        aria-hidden="true"
      >
        <span className="theme-toggle-pill-btn active">
          <span>🌙</span>
          {showLabel && <span>Dark</span>}
        </span>
        <span className="theme-toggle-pill-btn">
          <span>☀️</span>
          {showLabel && <span>Light</span>}
        </span>
      </div>
    );
  }

  if (variant === 'compact' || variant === 'icon') {
    const isDark = theme === 'dark';
    return (
      <button
        type="button"
        onClick={toggleTheme}
        className={`theme-toggle-icon-btn ${className}`}
        style={style}
        title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
        aria-label={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
      >
        <span
          style={{
            fontSize: '15px',
            lineHeight: 1,
            transition: 'transform 0.25s ease',
            display: 'inline-block',
            transform: isDark ? 'rotate(0deg)' : 'rotate(45deg)',
          }}
        >
          {isDark ? '☀️' : '🌙'}
        </span>
      </button>
    );
  }

  // Pill variant with both options
  return (
    <div
      className={`theme-toggle-pill ${className}`}
      style={style}
      role="radiogroup"
      aria-label="Color theme selector"
    >
      <button
        type="button"
        role="radio"
        aria-checked={theme === 'dark'}
        onClick={() => setTheme('dark')}
        className={`theme-toggle-pill-btn ${theme === 'dark' ? 'active' : ''}`}
        title="Switch to Dark Mode"
      >
        <span style={{ fontSize: '13px' }}>🌙</span>
        {showLabel && <span>Dark</span>}
      </button>

      <button
        type="button"
        role="radio"
        aria-checked={theme === 'light'}
        onClick={() => setTheme('light')}
        className={`theme-toggle-pill-btn ${theme === 'light' ? 'active' : ''}`}
        title="Switch to Light Mode"
      >
        <span style={{ fontSize: '13px' }}>☀️</span>
        {showLabel && <span>Light</span>}
      </button>
    </div>
  );
}
