import { Check, HardDrive, Monitor, Moon, Palette, Sun, SunMoon } from 'lucide-react';
import type { ResolvedTheme, Theme } from '../types';

interface SettingsViewProps {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  resolved: ResolvedTheme;
}

const THEME_CHOICES: { value: Theme; label: string; description: string; icon: typeof Sun }[] = [
  { value: 'light', label: 'Light', description: 'Bright and airy', icon: Sun },
  { value: 'dark', label: 'Dark', description: 'Calm in low light', icon: Moon },
  { value: 'system', label: 'System', description: 'Matches your device', icon: Monitor },
];

export function SettingsView({ theme, setTheme, resolved }: SettingsViewProps) {
  const ResolvedIcon = resolved === 'dark' ? Moon : Sun;

  return (
    <div className="view settings-view">
      <header className="page-head">
        <p className="eyebrow">Settings</p>
        <h1 className="page-title">Appearance</h1>
        <p className="page-sub">
          Choose how Sona looks on this device. It follows your system by default.
        </p>
      </header>

      <section className="settings-panel" aria-labelledby="settings-theme-title">
        <div className="settings-panel__head">
          <span className="settings-panel__icon" aria-hidden="true">
            <Palette size={20} strokeWidth={1.9} />
          </span>
          <div className="settings-panel__copy">
            <h2 id="settings-theme-title" className="settings-panel__title">
              Theme
            </h2>
            <p className="settings-panel__text">
              Let Sona match your device, or pick a look that stays put.
            </p>
          </div>
          <span className="settings-panel__status" aria-live="polite">
            <ResolvedIcon size={13} strokeWidth={2.2} aria-hidden="true" />
            {resolved === 'dark' ? 'Dark right now' : 'Light right now'}
          </span>
        </div>

        <div className="theme-options" role="group" aria-label="Theme">
          {THEME_CHOICES.map(({ value, label, description, icon: Icon }) => {
            const active = theme === value;
            return (
              <button
                key={value}
                type="button"
                className={`theme-option theme-option--${value} ${active ? 'is-active' : ''}`}
                onClick={() => setTheme(value)}
                aria-pressed={active}
              >
                <span className={`theme-preview theme-preview--${value}`} aria-hidden="true">
                  <span className="theme-preview__window">
                    <span className="theme-preview__art" />
                    <span className="theme-preview__lines">
                      <i />
                      <i />
                    </span>
                  </span>
                </span>
                <span className="theme-option__meta">
                  <span className="theme-option__icon" aria-hidden="true">
                    <Icon size={16} strokeWidth={2} />
                  </span>
                  <span className="theme-option__text">
                    <span className="theme-option__label">{label}</span>
                    <span className="theme-option__desc">{description}</span>
                  </span>
                  <span className="theme-option__check" aria-hidden="true">
                    <Check size={13} strokeWidth={3} />
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <div className="settings-notes">
        <article className="settings-note">
          <span className="settings-note__icon" aria-hidden="true">
            <SunMoon size={18} strokeWidth={1.9} />
          </span>
          <div>
            <h3 className="settings-note__title">System follows along</h3>
            <p className="settings-note__text">
              With System selected, Sona switches the moment your device moves between light and
              dark.
            </p>
          </div>
        </article>
        <article className="settings-note">
          <span className="settings-note__icon" aria-hidden="true">
            <HardDrive size={18} strokeWidth={1.9} />
          </span>
          <div>
            <h3 className="settings-note__title">Remembered on this device</h3>
            <p className="settings-note__text">
              Your choice is stored in this browser only, so Sona opens exactly how you left it.
            </p>
          </div>
        </article>
      </div>
    </div>
  );
}
