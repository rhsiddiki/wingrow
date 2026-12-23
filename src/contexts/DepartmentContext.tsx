'use client';

import { createContext, useContext, useState, useEffect, ReactNode, useCallback } from 'react';
import { useAuth } from './AuthContext';

export type DepartmentCode = 'PRESERVATION' | 'RESIDENTIAL_DEVELOPMENT' | 'COMMERCIAL' | 'IT_SYSTEMS';

export type DepartmentInfo = {
  id: number;
  code: string;
  name: string;
  short_name: string;
  description: string | null;
  icon: string;
  color: string;
  active: number;
  hod_name?: string | null;
  hod_email?: string | null;
  user_count?: number;
  wo_count?: number;
};

const DEFAULT_DEPARTMENTS: DepartmentInfo[] = [
  {
    id: 1,
    code: 'PRESERVATION',
    name: 'Preservation',
    short_name: 'Preservation',
    description: 'Property preservation, field work orders, inspections, PPW & repairs',
    icon: '🏚️',
    color: '#3b82f6',
    active: 1,
    hod_name: 'Simon Boliver',
    hod_email: 'simon@winbridgebd.com',
  },
  {
    id: 2,
    code: 'RESIDENTIAL_DEVELOPMENT',
    name: 'Residential Development (RD)',
    short_name: 'Residential Dev (RD)',
    description: 'Residential construction, remodeling, developments & housing builds',
    icon: '🏡',
    color: '#10b981',
    active: 1,
    hod_name: 'Rafael Rodrigueze',
    hod_email: 'rafael@winbridgebd.com',
  },
  {
    id: 3,
    code: 'COMMERCIAL',
    name: 'Commercial',
    short_name: 'Commercial',
    description: 'Commercial contracting, tenant improvements & commercial property builds',
    icon: '🏢',
    color: '#8b5cf6',
    active: 1,
    hod_name: 'Don Smith',
    hod_email: 'don@winbridgebd.com',
  },
  {
    id: 4,
    code: 'IT_SYSTEMS',
    name: 'IT & Systems',
    short_name: 'IT & Systems',
    description: 'IT operations, systems administration, internal automations & tech infrastructure',
    icon: '💻',
    color: '#06b6d4',
    active: 1,
    hod_name: 'Anik Siddiki',
    hod_email: 'anik@winbridgebd.com',
  },
];

type DepartmentContextType = {
  activeDepartment: string;
  currentDepartment: DepartmentInfo;
  departments: DepartmentInfo[];
  setDepartment: (code: string) => void;
  isPreservation: boolean;
  isResidentialDev: boolean;
  isCommercial: boolean;
  isItSystems: boolean;
  loading: boolean;
  refreshDepartments: () => Promise<void>;
};

const DepartmentContext = createContext<DepartmentContextType>({
  activeDepartment: 'PRESERVATION',
  currentDepartment: DEFAULT_DEPARTMENTS[0],
  departments: DEFAULT_DEPARTMENTS,
  setDepartment: () => {},
  isPreservation: true,
  isResidentialDev: false,
  isCommercial: false,
  isItSystems: false,
  loading: false,
  refreshDepartments: async () => {},
});

export function DepartmentProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [departments, setDepartments] = useState<DepartmentInfo[]>(DEFAULT_DEPARTMENTS);
  const [activeDepartment, setActiveDepartmentState] = useState<string>('PRESERVATION');
  const [loading, setLoading] = useState(true);

  // Fetch departments from API
  const fetchDepartments = useCallback(async () => {
    try {
      const res = await fetch('/api/departments');
      if (res.ok) {
        const data = await res.json();
        if (data.departments && data.departments.length > 0) {
          setDepartments(data.departments);
        }
      }
    } catch (e) {
      console.warn('Failed to fetch departments from API:', e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchDepartments();
  }, [fetchDepartments]);

  // Initialize active department: Strictly locked to user.department for non-Super-Admins
  useEffect(() => {
    if (!user) return;

    if (user.role !== 'SUPER_ADMIN') {
      const lockedDept = user.department || 'PRESERVATION';
      setActiveDepartmentState(lockedDept);
      if (typeof window !== 'undefined') {
        localStorage.setItem('winops_department', lockedDept);
        localStorage.setItem('winbdo_department', lockedDept);
        document.cookie = `winops_department=${lockedDept}; path=/; max-age=31536000`;
        document.cookie = `winbdo_department=${lockedDept}; path=/; max-age=31536000`;
      }
      return;
    }

    // Only SUPER_ADMIN can load saved department from localStorage or switch
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('winops_department') || localStorage.getItem('winbdo_department');
      if (saved && ['PRESERVATION', 'RESIDENTIAL_DEVELOPMENT', 'COMMERCIAL', 'IT_SYSTEMS'].includes(saved)) {
        setActiveDepartmentState(saved);
        return;
      }
    }
  }, [user]);

  const setDepartment = (code: string) => {
    // Only Super Admin can switch departments
    if (user && user.role !== 'SUPER_ADMIN') {
      console.warn('Department switching is restricted to Super Admin accounts.');
      return;
    }

    const cleanCode = code.toUpperCase();
    setActiveDepartmentState(cleanCode);
    if (typeof window !== 'undefined') {
      localStorage.setItem('winops_department', cleanCode);
      localStorage.setItem('winbdo_department', cleanCode);
      document.cookie = `winops_department=${cleanCode}; path=/; max-age=31536000`;
      document.cookie = `winbdo_department=${cleanCode}; path=/; max-age=31536000`;
    }
  };

  const currentDepartment = departments.find(d => d.code === activeDepartment) || DEFAULT_DEPARTMENTS[0];

  return (
    <DepartmentContext.Provider
      value={{
        activeDepartment,
        currentDepartment,
        departments,
        setDepartment,
        isPreservation: activeDepartment === 'PRESERVATION',
        isResidentialDev: activeDepartment === 'RESIDENTIAL_DEVELOPMENT',
        isCommercial: activeDepartment === 'COMMERCIAL',
        isItSystems: activeDepartment === 'IT_SYSTEMS',
        loading,
        refreshDepartments: fetchDepartments,
      }}
    >
      {children}
    </DepartmentContext.Provider>
  );
}

export function useDepartment() {
  return useContext(DepartmentContext);
}
