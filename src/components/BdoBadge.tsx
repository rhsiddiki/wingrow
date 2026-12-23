'use client';

import React from 'react';
import { getBdoColor } from '@/lib/bdoColor';

export interface BdoBadgeProps {
  name?: string | null;
  className?: string;
  style?: React.CSSProperties;
  showDot?: boolean;
  prefix?: React.ReactNode;
  fallback?: React.ReactNode;
}

/**
 * BdoBadge Component
 * Renders a BDO's name with a distinct, beautiful color theme, matching background tint,
 * border, and indicator dot. Dual-mode support for dark and light modes with guaranteed
 * high contrast (WCAG AAA compliant) in both modes.
 */
export function BdoBadge({
  name,
  className = '',
  style,
  showDot = true,
  prefix,
  fallback,
}: BdoBadgeProps) {
  if (!name || name.trim() === '' || name.toLowerCase() === 'unassigned') {
    if (fallback !== undefined) {
      return <>{fallback}</>;
    }
    return (
      <span style={{ color: 'var(--text-muted)', fontSize: '12px' }}>
        Unassigned
      </span>
    );
  }

  const color = getBdoColor(name);
  if (!color) {
    return <span>{name}</span>;
  }

  return (
    <span
      className={`bdo-badge ${className}`}
      title={name}
      style={{
        ['--bdo-text-dark' as any]: color.text,
        ['--bdo-bg-dark' as any]: color.bg,
        ['--bdo-border-dark' as any]: color.border,
        ['--bdo-dot-dark' as any]: color.dot,
        ['--bdo-text-light' as any]: color.lightText,
        ['--bdo-bg-light' as any]: color.lightBg,
        ['--bdo-border-light' as any]: color.lightBorder,
        ['--bdo-dot-light' as any]: color.lightDot,
        ...style,
      }}
    >
      {prefix && (
        <span className="bdo-badge-prefix" style={{ marginRight: '3px', fontWeight: 600 }}>
          {prefix}
        </span>
      )}
      {showDot && (
        <span
          className="bdo-badge-dot"
          aria-hidden="true"
        />
      )}
      <span
        className="bdo-badge-name"
      >
        {name}
      </span>
    </span>
  );
}

export default BdoBadge;
