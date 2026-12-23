'use client';

import PlanningBoard from '@/components/PlanningBoard';
import { useDepartment } from '@/contexts/DepartmentContext';

export default function PlanningPage() {
  const { currentDepartment } = useDepartment();

  return (
    <div className="page-container" style={{ padding: '24px 32px' }}>
      {/* Page Header */}
      <div style={{ marginBottom: '20px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: 'var(--text-tertiary)', marginBottom: '4px' }}>
          <span>{currentDepartment?.name || 'Department'}</span>
          <span>/</span>
          <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>Planning & Tasks</span>
        </div>
        <h1 style={{ fontSize: '24px', fontWeight: 800, margin: 0, color: 'var(--text-primary)' }}>
          {currentDepartment?.name || 'Department'} Planning
        </h1>
      </div>

      {/* Reusable Multi-View Planning Board */}
      <PlanningBoard />
    </div>
  );
}
