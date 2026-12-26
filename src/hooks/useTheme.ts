import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import type { ResolvedTheme, Theme } from '../types';
import {
  applyTheme,
  getStoredTheme,
  getSystemTheme,
  isTheme,
  resolveTheme,
  storeTheme,
  SYSTEM_THEME_QUERY,
  THEME_STORAGE_KEY,
} from '../lib/theme';

export interface ThemeState {
  /** The saved preference: light, dark or system. */
  theme: Theme;
  /** The appearance currently on screen after resolving 'system'. */
  resolved: ResolvedTheme;
  setTheme: (theme: Theme) => void;
}

/**
 * Theme preference + OS appearance in one place. The very first paint is
 * handled by the inline script in index.html; this hook takes over on mount,
 * follows live OS changes and keeps tabs in sync through localStorage.
 */
export function useTheme(): ThemeState {
  const [theme, setThemeState] = useState<Theme>(() => getStoredTheme());
  const [system, setSystem] = useState<ResolvedTheme>(() => getSystemTheme());
  const resolved = resolveTheme(theme, system);

  // Follow the OS setting live while Sona is open.
  useEffect(() => {
    const media = window.matchMedia(SYSTEM_THEME_QUERY);
    const onChange = (event: MediaQueryListEvent) => setSystem(event.matches ? 'dark' : 'light');
    setSystem(media.matches ? 'dark' : 'light');
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  // Mirror changes saved in another tab or window.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== THEME_STORAGE_KEY) return;
      setThemeState(isTheme(event.newValue) ? event.newValue : 'system');
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // Apply before paint so switching feels instant and never flashes the old theme.
  useLayoutEffect(() => {
    applyTheme(resolved);
  }, [resolved]);

  const setTheme = useCallback((next: Theme) => {
    setThemeState(next);
    storeTheme(next);
  }, []);

  return { theme, setTheme, resolved };
}
