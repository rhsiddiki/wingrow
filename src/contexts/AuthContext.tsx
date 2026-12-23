'use client';

import { createContext, useContext, useState, useEffect, ReactNode, useCallback } from 'react';

type User = {
  id: number;
  name: string;
  email: string;
  role: 'SUPER_ADMIN' | 'HOD' | 'MANAGER' | 'BDO_MANAGER' | 'BDO' | 'CRO' | 'ACCOUNTS' | 'OFFICER';
  department?: string;
};

type AuthContextType = {
  user: User | null;
  loading: boolean;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
};

const AuthContext = createContext<AuthContextType>({ user: null, loading: true, logout: async () => {}, refresh: async () => {} });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchUser = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/me');
      if (res.ok) {
        const data = await res.json();
        setUser(data.user);
      } else {
        setUser(null);
      }
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchUser();
  }, [fetchUser]);

  const logout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    setUser(null);
    window.location.href = '/login';
  };

  return (
    <AuthContext.Provider value={{ user, loading, logout, refresh: fetchUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}

export function isAdmin(role?: string) {
  return role === 'SUPER_ADMIN' || role === 'HOD' || role === 'MANAGER' || role === 'BDO_MANAGER';
}

export function isHod(role?: string) {
  return role === 'SUPER_ADMIN' || role === 'HOD';
}

export function isSuperAdmin(role?: string) {
  return role === 'SUPER_ADMIN';
}
