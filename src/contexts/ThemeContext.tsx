'use client';

import { createContext, useContext, useState, useEffect, ReactNode, useCallback } from 'react';

export type Theme = 'dark' | 'light';

interface ThemeContextType {
  theme: Theme;
  toggleTheme: () => void;
  setTheme: (theme: Theme) => void;
}

const THEME_STORAGE_KEY = 'winbdo_theme';

const ThemeContext = createContext<ThemeContextType>({
  theme: 'dark',
  toggleTheme: () => {},
  setTheme: () => {},
});

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>('dark');
  const [mounted, setMounted] = useState(false);

  // Sync theme with DOM and localStorage
  const applyTheme = useCallback((nextTheme: Theme) => {
    setThemeState(nextTheme);

    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', nextTheme);
      if (nextTheme === 'light') {
        document.documentElement.classList.add('theme-light');
      } else {
        document.documentElement.classList.remove('theme-light');
      }

      // Update mobile browser status bar theme color
      const metaThemeColor = document.querySelector('meta[name="theme-color"]');
      if (metaThemeColor) {
        metaThemeColor.setAttribute('content', nextTheme === 'light' ? '#f8fafc' : '#0a0e1a');
      }
    }

    try {
      localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
    } catch {
      // In private browsing or restricted iframe
    }
  }, []);

  // Initialize theme on mount
  useEffect(() => {
    try {
      const stored = localStorage.getItem(THEME_STORAGE_KEY) as Theme | null;
      const htmlTheme = document.documentElement.getAttribute('data-theme') as Theme | null;
      const initial = stored === 'light' || htmlTheme === 'light' ? 'light' : 'dark';
      applyTheme(initial);
    } catch {
      applyTheme('dark');
    }
    setMounted(true);
  }, [applyTheme]);

  // Listen for storage events so theme stays synchronized across tabs
  useEffect(() => {
    function handleStorageChange(event: StorageEvent) {
      if (event.key === THEME_STORAGE_KEY && event.newValue) {
        const next = event.newValue === 'light' ? 'light' : 'dark';
        applyTheme(next);
      }
    }

    window.addEventListener('storage', handleStorageChange);
    return () => window.removeEventListener('storage', handleStorageChange);
  }, [applyTheme]);

  const toggleTheme = useCallback(() => {
    applyTheme(theme === 'dark' ? 'light' : 'dark');
  }, [theme, applyTheme]);

  const setTheme = useCallback((newTheme: Theme) => {
    applyTheme(newTheme);
  }, [applyTheme]);

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
}
