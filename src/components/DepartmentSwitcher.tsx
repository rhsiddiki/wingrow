'use client';

import { useState, useRef, useEffect } from 'react';
import { useDepartment } from '@/contexts/DepartmentContext';
import { useAuth } from '@/contexts/AuthContext';

interface DepartmentSwitcherProps {
  compact?: boolean;
}

export default function DepartmentSwitcher({ compact = false }: DepartmentSwitcherProps) {
  const { user } = useAuth();
  const { currentDepartment, departments, setDepartment } = useDepartment();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const isSuperAdmin = user?.role === 'SUPER_ADMIN';

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // For non-Super-Admins (HOD, Managers, Employees): Department is locked to their assigned division
  if (!isSuperAdmin) {
    return (
      <div
        style={{
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          padding: compact ? '6px 10px' : '8px 12px',
          background: `${currentDepartment.color}15`,
          border: `1px solid ${currentDepartment.color}35`,
          borderRadius: '8px',
          color: 'var(--text-primary)',
          fontSize: compact ? '12px' : '13px',
        }}
        title={`Your account is dedicated to the ${currentDepartment.name} Department`}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
          <span style={{ fontSize: compact ? '14px' : '16px', lineHeight: 1 }}>{currentDepartment.icon}</span>
          <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
            <span style={{
              fontWeight: 700,
              color: 'var(--text-primary)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              lineHeight: 1.2
            }}>
              {currentDepartment.short_name || currentDepartment.name}
            </span>
            {!compact && (
              <span style={{ fontSize: '10px', color: 'var(--text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                Your Department
              </span>
            )}
          </div>
        </div>

        <span style={{
          fontSize: '10px',
          padding: '2px 6px',
          borderRadius: '10px',
          background: 'rgba(0, 0, 0, 0.25)',
          color: currentDepartment.color,
          fontWeight: 700,
          whiteSpace: 'nowrap',
          border: `1px solid ${currentDepartment.color}30`
        }}>
          🔒 Assigned
        </span>
      </div>
    );
  }

  return (
    <div ref={containerRef} style={{ position: 'relative', width: '100%' }}>
      {/* Switcher Trigger Button */}
      <button
        type="button"
        onClick={() => setOpen(!open)}
        style={{
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          padding: compact ? '6px 10px' : '8px 12px',
          background: 'var(--bg-tertiary)',
          border: '1px solid var(--border-secondary)',
          borderRadius: '8px',
          color: 'var(--text-primary)',
          cursor: 'pointer',
          transition: 'all 0.15s ease',
          fontSize: compact ? '12px' : '13px',
          textAlign: 'left',
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.background = 'var(--bg-card-hover)';
          e.currentTarget.style.borderColor = 'var(--border-primary)';
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.background = 'var(--bg-tertiary)';
          e.currentTarget.style.borderColor = 'var(--border-secondary)';
        }}
        title="Click to switch Department"
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
          <span style={{ fontSize: compact ? '14px' : '16px', lineHeight: 1 }}>{currentDepartment.icon}</span>
          <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
            <span style={{
              fontWeight: 600,
              color: 'var(--text-primary)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              lineHeight: 1.2
            }}>
              {currentDepartment.short_name || currentDepartment.name}
            </span>
            {!compact && (
              <span style={{ fontSize: '10px', color: 'var(--text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                Active Department
              </span>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span style={{
            width: '7px',
            height: '7px',
            borderRadius: '50%',
            background: currentDepartment.color || '#3b82f6',
            boxShadow: `0 0 6px ${currentDepartment.color || '#3b82f6'}`
          }}></span>
          <span style={{ fontSize: '10px', color: 'var(--text-tertiary)', opacity: 0.7 }}>
            {open ? '▲' : '▼'}
          </span>
        </div>
      </button>

      {/* Dropdown Menu */}
      {open && (
        <div style={{
          position: 'absolute',
          top: 'calc(100% + 6px)',
          left: 0,
          right: 0,
          background: 'var(--bg-card)',
          border: '1px solid var(--border-primary)',
          borderRadius: '10px',
          boxShadow: 'var(--shadow-lg)',
          zIndex: 1000,
          overflow: 'hidden',
          padding: '6px',
        }}>
          <div style={{
            padding: '6px 8px 4px 8px',
            fontSize: '10px',
            textTransform: 'uppercase',
            color: 'var(--text-tertiary)',
            fontWeight: 700,
            letterSpacing: '0.6px',
            borderBottom: '1px solid var(--border-secondary)',
            marginBottom: '4px'
          }}>
            Departments ({departments.length})
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
            {departments.map((dept) => {
              const isActive = dept.code === currentDepartment.code;
              return (
                <button
                  key={dept.code}
                  type="button"
                  onClick={() => {
                    setDepartment(dept.code);
                    setOpen(false);
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    width: '100%',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    border: 'none',
                    background: isActive ? 'var(--accent-primary-light)' : 'transparent',
                    cursor: 'pointer',
                    textAlign: 'left',
                    transition: 'all 0.12s ease',
                  }}
                  onMouseEnter={(e) => {
                    if (!isActive) e.currentTarget.style.background = 'var(--bg-tertiary)';
                  }}
                  onMouseLeave={(e) => {
                    if (!isActive) e.currentTarget.style.background = 'transparent';
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                    <div style={{
                      width: '28px',
                      height: '28px',
                      borderRadius: '6px',
                      background: `${dept.color || '#3b82f6'}20`,
                      border: `1px solid ${dept.color || '#3b82f6'}40`,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '15px'
                    }}>
                      {dept.icon}
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                      <span style={{
                        fontSize: '12px',
                        fontWeight: isActive ? 700 : 500,
                        color: 'var(--text-primary)',
                        lineHeight: 1.2
                      }}>
                        {dept.name}
                      </span>
                      <span style={{
                        fontSize: '10px',
                        color: 'var(--text-tertiary)',
                        lineHeight: 1.2,
                        marginTop: '2px',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis'
                      }}>
                        {dept.short_name}
                      </span>
                    </div>
                  </div>

                  {isActive && (
                    <span style={{
                      fontSize: '11px',
                      color: '#4ade80',
                      fontWeight: 700,
                      marginLeft: '6px'
                    }}>
                      ✓
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
