import { ArrowUpRight } from 'lucide-react';
import type { ReactNode } from 'react';

interface MixCardProps {
  tone: 'ink' | 'fog' | 'paper';
  icon: ReactNode;
  title: string;
  subtitle: string;
  meta: string;
  onClick: () => void;
  disabled?: boolean;
}

/** Decorative, actionable shortcut card used in the "Made for you" row on Home. */
export function MixCard({ tone, icon, title, subtitle, meta, onClick, disabled = false }: MixCardProps) {
  return (
    <button
      type="button"
      className={`mix-card mix-card--${tone}`}
      onClick={onClick}
      disabled={disabled}
      aria-label={`${title} — ${subtitle}`}
    >
      <span className="mix-card__decor" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      <span className="mix-card__top">
        <span className="mix-card__icon">{icon}</span>
        <span className="mix-card__arrow">
          <ArrowUpRight size={17} strokeWidth={2} aria-hidden="true" />
        </span>
      </span>
      <span className="mix-card__copy">
        <strong>{title}</strong>
        <span>{subtitle}</span>
      </span>
      <span className="mix-card__meta">{meta}</span>
    </button>
  );
}
