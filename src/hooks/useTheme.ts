import { useCallback, useEffect, useRef, useState } from 'react';

export type Theme = 'light' | 'dark' | 'system';

const STORAGE_KEY = 'sona:theme';
const SYSTEM_QUERY = '(prefers-color-scheme: dark)';

/**
 * Reads the persisted theme (default 'system'), resolves it against the OS
 * preference, and applies a `data-theme="light" | data-theme="dark"` attribute
 * to `<html>` so the CSS variables switch accordingly.
 */
export function useTheme(): { theme: Theme; setTheme: (theme: Theme) => void; resolved: 'light' | 'dark' } {
  const [theme, setTheme] = useState<Theme>('system');
  const [resolved, setResolved] = useState<'light' | 'dark'>('light');
  const mediaRef = useRef<MediaQueryList | null>(null);

  useEffect(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored === 'light' || stored === 'dark' || stored === 'system') {
        setTheme(stored);
      }
    } catch {
      // localStorage unavailable; keep default.
    }
  }, []);

  useEffect(() => {
    const media = window.matchMedia(SYSTEM_QUERY);
    mediaRef.current = media;

    const resolve = () => {
      const effective = theme === 'system' ? media.matches ? 'dark' : 'light' : theme;
      setResolved(effective);
      try {
        document.documentElement.setAttribute('data-theme', effective);
        document.documentElement.style.colorScheme = effective;
      } catch {
        // SSR / non-DOM environments.
      }
    };

    resolve();
    media.addEventListener('change', resolve);
    return () => media.removeEventListener('change', resolve);
  }, [theme]);

  const setThemeValue = useCallback((next: Theme) => {
    setTheme(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore quota/private-mode errors.
    }
  }, []);

  return { theme, setTheme: setThemeValue, resolved };
}
