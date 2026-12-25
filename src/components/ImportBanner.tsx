import { LoaderCircle } from 'lucide-react';
import { useLibrary } from '../context/LibraryContext';

/** Floating progress indicator shown while files are being read and saved. */
export function ImportBanner() {
  const { importing, importProgress } = useLibrary();
  if (!importing || !importProgress) return null;

  const { current, total, label } = importProgress;
  const percent = total > 0 ? Math.min(100, Math.round((current / total) * 100)) : 0;

  return (
    <div className="import-banner" role="status" aria-live="polite">
      <span className="import-banner__icon" aria-hidden="true">
        <LoaderCircle size={18} strokeWidth={2.1} className="spin" />
      </span>
      <div className="import-banner__body">
        <div className="import-banner__row">
          <strong>Adding to your library</strong>
          <span className="import-banner__count">
            {current} / {total}
          </span>
        </div>
        <p className="import-banner__label" title={label}>
          {label}
        </p>
        <div
          className="import-banner__track"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          aria-label="Import progress"
        >
          <span style={{ width: `${percent}%` }} />
        </div>
      </div>
    </div>
  );
}
