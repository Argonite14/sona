import { Heart, House, LibraryBig, Search, type LucideIcon } from 'lucide-react';
import type { MainTab } from '../types';

interface MobileNavProps {
  activeTab: MainTab;
  onSelect: (tab: MainTab) => void;
}

const TABS: { tab: MainTab; label: string; icon: LucideIcon }[] = [
  { tab: 'home', label: 'Home', icon: House },
  { tab: 'search', label: 'Search', icon: Search },
  { tab: 'library', label: 'Library', icon: LibraryBig },
  { tab: 'loved', label: 'Loved', icon: Heart },
];

/** Mobile tab bar. The active tab gets the dark rounded icon tile from the reference. */
export function MobileNav({ activeTab, onSelect }: MobileNavProps) {
  return (
    <nav className="mobile-nav" aria-label="Main navigation">
      <div className="mobile-nav__inner">
        {TABS.map(({ tab, label, icon: Icon }) => {
          const active = activeTab === tab;
          return (
            <button
              key={tab}
              type="button"
              className={`mobile-nav__item ${active ? 'is-active' : ''}`}
              onClick={() => onSelect(tab)}
              aria-current={active ? 'page' : undefined}
            >
              <span className="mobile-nav__icon">
                <Icon size={20} strokeWidth={active ? 2.2 : 1.8} aria-hidden="true" />
              </span>
              <span className="mobile-nav__label">{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
