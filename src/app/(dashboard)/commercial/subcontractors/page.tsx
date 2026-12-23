'use client';

import { useState } from 'react';
import { useDepartment } from '@/contexts/DepartmentContext';
import Link from 'next/link';

export default function CommercialSubcontractorsPage() {
  const { currentDepartment } = useDepartment();
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const showToast = (type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 3500);
  };

  const subs: any[] = [];

  return (
    <div style={{ maxWidth: '1280px', margin: '0 auto', paddingBottom: '40px' }}>
      <div className="page-header">
        <div className="page-header-row">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '24px' }}>🤝</span>
              <h2>Commercial Trade Subcontractors</h2>
              <span className="tag" style={{ background: 'rgba(139, 92, 246, 0.15)', color: '#a78bfa', border: '1px solid rgba(139, 92, 246, 0.3)' }}>
                {currentDepartment.short_name}
              </span>
            </div>
            <p style={{ marginTop: '4px' }}>
              Master subcontracts, division CSI codes, prevailing wage documentation, and surety bond compliance
            </p>
          </div>
          <button className="btn btn-primary" onClick={() => showToast('success', 'Subcontractor onboarding ready for Commercial division.')}>
            + Issue Subcontractor RFP
          </button>
        </div>
      </div>

      <div style={{
        background: 'rgba(139, 92, 246, 0.08)',
        border: '1px solid rgba(139, 92, 246, 0.25)',
        borderRadius: '10px',
        padding: '16px 20px',
        marginBottom: '24px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '12px'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <span style={{ fontSize: '28px' }}>📑</span>
          <div>
            <div style={{ fontWeight: 700, color: '#a78bfa', fontSize: '15px' }}>
              Commercial Division Trade Partner Network
            </div>
            <div style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
              Dedicated trade contracting for heavy commercial, multi-family, and industrial developments.
            </div>
          </div>
        </div>
        <Link href="/dashboard" className="btn btn-secondary btn-sm">
          ← Back to Commercial Overview
        </Link>
      </div>

      {subs.length === 0 ? (
        <div style={{
          background: 'var(--bg-secondary)',
          border: '1px dashed var(--border-secondary)',
          borderRadius: '12px',
          padding: '48px 24px',
          textAlign: 'center'
        }}>
          <span style={{ fontSize: '42px', display: 'block', marginBottom: '12px' }}>👷</span>
          <h3 style={{ margin: '0 0 8px 0', color: 'var(--text-primary)' }}>No Commercial Trade Partners Yet</h3>
          <p style={{ color: 'var(--text-muted)', maxWidth: '460px', margin: '0 auto 20px auto', fontSize: '14px' }}>
            There are currently no commercial trade contractors on file. You can issue invitations to bid or log master agreements here.
          </p>
          <button className="btn btn-primary" onClick={() => showToast('success', 'Trade Partner RFP ready.')}>
            + Issue Subcontractor RFP
          </button>
        </div>
      ) : null}

      {/* Toast Notification */}
      {toast && (
        <div className="toast-container">
          <div className={`toast toast-${toast.type}`}>
            {toast.type === 'success' ? '✅' : '❌'} {toast.message}
          </div>
        </div>
      )}
    </div>
  );
}
