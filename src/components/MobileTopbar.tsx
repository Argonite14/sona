import { FileUp, FolderOpen } from 'lucide-react';

interface MobileTopbarProps {
  onHome: () => void;
  onImportFiles: () => void;
  onImportFolder: () => void;
}

/** Compact brand bar shown above the mobile views (hidden on desktop). */
export function MobileTopbar({ onHome, onImportFiles, onImportFolder }: MobileTopbarProps) {
  const base = import.meta.env.BASE_URL || '/';

  return (
    <header className="mobile-topbar">
      <button type="button" className="brand brand--compact" onClick={onHome} aria-label="Sona — go to Home">
        <img className="brand__mark" src={`${base}icons/icon-192.png`} alt="" width={34} height={34} />
        <span className="brand__word" aria-hidden="true">
          sona<span className="brand__dot">.</span>
        </span>
      </button>
      <div className="mobile-topbar__actions">
        <button type="button" className="mobile-topbar__add" onClick={onImportFiles} aria-label="Import music files">
          <FileUp size={16} strokeWidth={2} aria-hidden="true" />
          <span>Import</span>
        </button>
        <button type="button" className="icon-btn mobile-topbar__folder" onClick={onImportFolder} aria-label="Import a folder" title="Import folder">
          <FolderOpen size={19} strokeWidth={1.9} aria-hidden="true" />
        </button>
      </div>
    </header>
  );
}
