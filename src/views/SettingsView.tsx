import { Moon, Sun } from 'lucide-react';
import { type Theme } from '../types';

interface SettingsViewProps {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  resolved: 'light' | 'dark';
}

export function SettingsView({ theme, setTheme, resolved }: SettingsViewProps) {
  const labelFor = (value: Theme) => {
    if (value === 'system') return resolved === 'dark' ? 'System (dark)' : 'System (light)';
    return value.charAt(0).toUpperCase() + value.slice(1);
  };

  const iconFor = (value: Theme) => {
    if (value === 'system') return <Moon size={18} strokeWidth={2} />;
    return value === 'dark' ? <Moon size={18} strokeWidth={2} /> : <Sun size={18} strokeWidth={2} />;
  };

  return (
    <div className="view settings-view">
      <header className="page-head page-head--actions">
        <div>
          <p className="eyebrow">Settings</p>
          <h1 className="page-title">Appearance</h1>
          <p className="page-sub">Choose how Sona looks. The default follows your system.</p>
        </div>
      </header>

      <section className="settings-section" aria-label="Theme">
        <p className="settings-section__label">Theme</p>
        <div className="theme-options">
          {(['light', 'dark', 'system'] as Theme[]).map((value) => {
            const active = theme === value;
            return (
              <button
                key={value}
                type="button"
                className={`theme-option ${active ? 'is-active' : ''}`}
                onClick={() => setTheme(value)}
                aria-pressed={active}
              >
                <span className="theme-option__icon" aria-hidden="true">
                  {iconFor(value)}
                </span>
                <span className="theme-option__label">{labelFor(value)}</span>
                {active && (
                  <span className="theme-option__check" aria-hidden="true">
                    <Moon size={16} strokeWidth={2} fill="currentColor" />
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <p className="settings-section__hint">
          Sona remembers your choice. Pick “System” to follow your operating system’s appearance
          (currently {resolved === 'dark' ? 'dark' : 'light'} mode).
        </p>
      </section>
    </div>
  );
}
