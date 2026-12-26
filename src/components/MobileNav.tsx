import { useRef } from 'react';
import { Heart, House, LibraryBig, Search, Settings, type LucideIcon } from 'lucide-react';
import { useGlidingIndicator } from '../hooks/useGlidingIndicator';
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
  { tab: 'settings', label: 'Settings', icon: Settings },
];

/** Mobile tab bar. The active tab gets the dark rounded icon tile from the reference. */
export function MobileNav({ activeTab, onSelect }: MobileNavProps) {
  const innerRef = useRef<HTMLDivElement>(null);
  const { gliderStyle, ready } = useGlidingIndicator(
    innerRef,
    '.mobile-nav__item.is-active .mobile-nav__icon',
    activeTab,
  );

  return (
    <nav className={`mobile-nav ${ready ? 'is-ready' : ''}`} aria-label="Main navigation">
      <div ref={innerRef} className="mobile-nav__inner">
        <span className="mobile-nav__glider" aria-hidden="true" style={gliderStyle} />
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
