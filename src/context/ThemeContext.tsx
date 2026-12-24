import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

export type ThemeMode = 'light' | 'dark';
export type ReadingTheme = 'default' | 'sepia' | 'rose' | 'dark';

const STORAGE_KEY = 'slp_theme';
const READING_THEME_STORAGE_KEY = 'slp_reading_theme_v1';

interface ThemeContextValue {
  theme: ThemeMode;
  readingTheme: ReadingTheme;
  isDark: boolean;
  setTheme: (theme: ThemeMode) => void;
  setReadingTheme: (readingTheme: ReadingTheme) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function resolveInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === 'dark' || stored === 'light') return stored;
  } catch {
    // Ignore storage read errors
  }
  if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'light';
}

function resolveInitialReadingTheme(): ReadingTheme {
  if (typeof window === 'undefined') return 'default';
  try {
    const stored = window.localStorage.getItem(READING_THEME_STORAGE_KEY);
    if (stored === 'default' || stored === 'sepia' || stored === 'rose' || stored === 'dark') {
      return stored;
    }
  } catch {
    // Ignore storage read errors
  }
  return 'default';
}

function applyThemeToDocument(theme: ThemeMode, readingTheme: ReadingTheme): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const effectiveDark = readingTheme === 'dark' || (readingTheme === 'default' && theme === 'dark');

  root.dataset.theme = effectiveDark ? 'dark' : 'light';
  if (readingTheme === 'default') {
    delete root.dataset.readingTheme;
  } else {
    root.dataset.readingTheme = readingTheme;
  }

  root.classList.toggle('dark', effectiveDark);
  root.style.colorScheme = effectiveDark ? 'dark' : 'light';

  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = 'theme-color';
    document.head.appendChild(meta);
  }
  meta.content =
    effectiveDark
      ? '#161312'
      : readingTheme === 'sepia'
      ? '#F4EAD8'
      : readingTheme === 'rose'
      ? '#F7EBEE'
      : '#FFFDFC';
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>(resolveInitialTheme);
  const [readingTheme, setReadingThemeState] = useState<ReadingTheme>(resolveInitialReadingTheme);

  const effectiveIsDark =
    readingTheme === 'dark' || (readingTheme === 'default' && theme === 'dark');

  useEffect(() => {
    applyThemeToDocument(theme, readingTheme);
  }, [theme, readingTheme]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (e: MediaQueryListEvent) => {
      try {
        const stored = window.localStorage.getItem(STORAGE_KEY);
        if (stored === 'dark' || stored === 'light') return;
      } catch {
        // Ignore storage error
      }
      setThemeState(e.matches ? 'dark' : 'light');
    };
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  const setTheme = useCallback((next: ThemeMode) => {
    setThemeState(next);
    setReadingThemeState('default');
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
      window.localStorage.removeItem(READING_THEME_STORAGE_KEY);
    } catch {
      // Ignore storage write errors
    }
  }, []);

  const setReadingTheme = useCallback((next: ReadingTheme) => {
    setReadingThemeState(next);
    try {
      if (next === 'default') {
        window.localStorage.removeItem(READING_THEME_STORAGE_KEY);
      } else {
        window.localStorage.setItem(READING_THEME_STORAGE_KEY, next);
      }
    } catch {
      // Ignore storage write errors
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setReadingThemeState((prevReading) => {
      const currentlyDark =
        prevReading === 'dark' || (prevReading === 'default' && theme === 'dark');
      const next: ThemeMode = currentlyDark ? 'light' : 'dark';
      setThemeState(next);
      try {
        window.localStorage.setItem(STORAGE_KEY, next);
        window.localStorage.removeItem(READING_THEME_STORAGE_KEY);
      } catch {
        // Ignore storage write errors
      }
      return 'default';
    });
  }, [theme]);

  const value = useMemo(
    () => ({
      theme,
      readingTheme,
      isDark: effectiveIsDark,
      setTheme,
      setReadingTheme,
      toggleTheme,
    }),
    [theme, readingTheme, effectiveIsDark, setTheme, setReadingTheme, toggleTheme]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}
