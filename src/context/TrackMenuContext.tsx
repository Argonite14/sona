import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import {
  Disc3,
  HardDrive,
  Heart,
  HeartOff,
  ListEnd,
  ListPlus,
  Trash2,
} from 'lucide-react';
import { clamp } from '../lib/format';
import { useLibrary } from './LibraryContext';
import { usePlayer } from './PlayerContext';
import { useToast } from './ToastContext';

interface MenuState {
  trackId: string;
  rect: { top: number; bottom: number; left: number; right: number };
}

interface TrackMenuContextValue {
  openTrackMenu: (trackId: string, anchor: HTMLElement) => void;
  closeTrackMenu: () => void;
}

const TrackMenuContext = createContext<TrackMenuContextValue | null>(null);

const MENU_WIDTH = 238;

export function TrackMenuProvider({
  children,
  onNavigateAlbum,
}: {
  children: ReactNode;
  onNavigateAlbum: (albumId: string) => void;
}) {
  const [menu, setMenu] = useState<MenuState | null>(null);

  const closeTrackMenu = useCallback(() => setMenu(null), []);

  const openTrackMenu = useCallback((trackId: string, anchor: HTMLElement) => {
    const rect = anchor.getBoundingClientRect();
    setMenu((prev) =>
      prev && prev.trackId === trackId
        ? null
        : { trackId, rect: { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right } },
    );
  }, []);

  const value = useMemo(() => ({ openTrackMenu, closeTrackMenu }), [closeTrackMenu, openTrackMenu]);

  return (
    <TrackMenuContext.Provider value={value}>
      {children}
      <TrackMenuLayer menu={menu} onClose={closeTrackMenu} onNavigateAlbum={onNavigateAlbum} />
    </TrackMenuContext.Provider>
  );
}

export function useTrackMenu(): TrackMenuContextValue {
  const context = useContext(TrackMenuContext);
  if (!context) throw new Error('useTrackMenu must be used inside TrackMenuProvider');
  return context;
}

function TrackMenuLayer({
  menu,
  onClose,
  onNavigateAlbum,
}: {
  menu: MenuState | null;
  onClose: () => void;
  onNavigateAlbum: (albumId: string) => void;
}) {
  const { tracksById, favoriteSet, toggleFavorite, removeTrack, albumIdByTrack, folderName } = useLibrary();
  const { playNext, addToQueue } = usePlayer();
  const { showToast } = useToast();
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setConfirmingRemove(false);
  }, [menu?.trackId]);

  useEffect(() => {
    if (!menu) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && menuRef.current?.contains(target)) return;
      onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    const onResize = () => onClose();
    const onScroll = (event: Event) => {
      const target = event.target as Node | null;
      if (target && menuRef.current?.contains(target)) return;
      onClose();
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [menu, onClose]);

  const track = menu ? tracksById.get(menu.trackId) : undefined;
  if (!menu || !track) return null;

  const isLoved = favoriteSet.has(track.id);
  const isFolder = track.source === 'folder';
  const albumId = albumIdByTrack.get(track.id);
  const estimatedHeight = confirmingRemove ? 164 : isFolder ? 272 : 280;
  const left = clamp(menu.rect.right - MENU_WIDTH, 12, Math.max(12, window.innerWidth - MENU_WIDTH - 12));
  let top = menu.rect.bottom + 8;
  if (top + estimatedHeight > window.innerHeight - 12) {
    top = Math.max(12, menu.rect.top - estimatedHeight - 8);
  }

  const run = (action: () => void) => {
    action();
    onClose();
  };

  return createPortal(
    <div
      ref={menuRef}
      className="track-menu"
      role="menu"
      aria-label={`Options for ${track.title}`}
      style={{ left, top, width: MENU_WIDTH }}
    >
      {confirmingRemove ? (
        <div className="track-menu__confirm">
          <p className="track-menu__confirm-title">
            {track.source === 'demo' ? 'Hide sample track?' : 'Remove from library?'}
          </p>
          <p className="track-menu__confirm-text">
            {track.source === 'demo'
              ? 'You can bring sample tracks back from your Library at any time.'
              : 'This deletes the saved copy from this browser. You can import the file again anytime.'}
          </p>
          <div className="track-menu__confirm-actions">
            <button type="button" className="btn btn--soft btn--small" onClick={() => setConfirmingRemove(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn--danger btn--small"
              onClick={() => run(() => void removeTrack(track.id))}
            >
              {track.source === 'demo' ? 'Hide' : 'Remove'}
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="track-menu__head">
            <span className="track-menu__title">{track.title}</span>
            <span className="track-menu__sub">{track.artist}</span>
          </div>
          <button
            type="button"
            role="menuitem"
            className="track-menu__item"
            onClick={() =>
              run(() => {
                playNext([track.id]);
              })
            }
          >
            <ListPlus size={17} aria-hidden="true" />
            Play next
          </button>
          <button
            type="button"
            role="menuitem"
            className="track-menu__item"
            onClick={() =>
              run(() => {
                addToQueue([track.id]);
              })
            }
          >
            <ListEnd size={17} aria-hidden="true" />
            Add to queue
          </button>
          <button
            type="button"
            role="menuitem"
            className="track-menu__item"
            onClick={() =>
              run(() => {
                toggleFavorite(track.id);
                showToast(isLoved ? `Removed “${track.title}” from Loved.` : `Added “${track.title}” to Loved.`, 'success');
              })
            }
          >
            {isLoved ? <HeartOff size={17} aria-hidden="true" /> : <Heart size={17} aria-hidden="true" />}
            {isLoved ? 'Remove from Loved' : 'Love this song'}
          </button>
          {albumId && (
            <button
              type="button"
              role="menuitem"
              className="track-menu__item"
              onClick={() => run(() => onNavigateAlbum(albumId))}
            >
              <Disc3 size={17} aria-hidden="true" />
              Go to album
            </button>
          )}
          <div className="track-menu__sep" role="separator" />
          {isFolder ? (
            <p className="track-menu__source">
              <HardDrive size={15} strokeWidth={1.9} aria-hidden="true" />
              <span>
                Streamed from {folderName ? `“${folderName}”` : 'your local folder'} on this PC
              </span>
            </p>
          ) : (
            <button
              type="button"
              role="menuitem"
              className="track-menu__item track-menu__item--danger"
              onClick={() => setConfirmingRemove(true)}
            >
              <Trash2 size={17} aria-hidden="true" />
              {track.source === 'demo' ? 'Hide sample track' : 'Remove from library'}
            </button>
          )}
        </>
      )}
    </div>,
    document.body,
  );
}
