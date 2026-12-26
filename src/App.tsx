import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode,
} from 'react';
import { AlertTriangle, FileUp } from 'lucide-react';
import { ImportBanner } from './components/ImportBanner';
import { MiniPlayer } from './components/MiniPlayer';
import { MobileNav } from './components/MobileNav';
import { MobileTopbar } from './components/MobileTopbar';
import { NowPlayingPanel } from './components/NowPlaying';
import { NowPlayingSheet } from './components/NowPlayingSheet';
import { Sidebar } from './components/Sidebar';
import { LibraryProvider, useLibrary } from './context/LibraryContext';
import { PlayerProvider, usePlayer } from './context/PlayerContext';
import { ToastProvider } from './context/ToastContext';
import { TrackMenuProvider } from './context/TrackMenuContext';
import { collectFilesFromDataTransfer } from './lib/files';
import { AUDIO_INPUT_ACCEPT } from './lib/metadata';
import { useTheme } from './hooks/useTheme';
import type { MainTab, Route } from './types';
import { AlbumView } from './views/AlbumView';
import { HomeView } from './views/HomeView';
import { LibraryView } from './views/LibraryView';
import { LovedView } from './views/LovedView';
import { SearchView } from './views/SearchView';
import { SettingsView } from './views/SettingsView';

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Reads the current hash route, e.g. #/search?q=glass or #/album/album-abc123. */
function parseRoute(): Route {
  const raw = window.location.hash.replace(/^#/, '');
  const [rawPath = '', rawQuery = ''] = raw.split('?');
  const segments = rawPath.split('/').filter(Boolean).map(safeDecode);
  const first = (segments[0] ?? '').toLowerCase();

  if (first === 'album' && segments[1]) {
    return { name: 'album', albumId: segments[1] };
  }
  if (first === 'search') {
    const query = new URLSearchParams(rawQuery).get('q') ?? '';
    return { name: 'search', q: query };
  }
  if (first === 'library') return { name: 'library' };
  if (first === 'loved') return { name: 'loved' };
  if (first === 'settings') return { name: 'settings' };
  return { name: 'home' };
}

function hasDraggedFiles(event: DragEvent): boolean {
  const types = event.dataTransfer?.types;
  if (!types) return false;
  for (let i = 0; i < types.length; i += 1) {
    if (types[i] === 'Files') return true;
  }
  return false;
}

export default function App() {
  return (
    <ToastProvider>
      <LibraryProvider>
        <PlayerProvider>
          <AppShell />
        </PlayerProvider>
      </LibraryProvider>
    </ToastProvider>
  );
}

function AppShell() {
  const { addFiles, albums } = useLibrary();
  const player = usePlayer();
  const { togglePlay, seekBy, toggleMute, flacSupported } = player;
  const { theme, setTheme, resolved } = useTheme();

  const [route, setRoute] = useState<Route>(() => parseRoute());
  const [sheetOpen, setSheetOpen] = useState(false);
  const [dragActive, setDragActive] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const mainRef = useRef<HTMLElement | null>(null);

  // Keep the URL in sync and listen for back/forward navigation.
  useEffect(() => {
    const onHashChange = () => {
      setRoute(parseRoute());
      setSheetOpen(false);
    };
    window.addEventListener('hashchange', onHashChange);
    if (!window.location.hash) {
      window.history.replaceState(null, '', '#/home');
    }
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const navigate = useCallback((target: string) => {
    setSheetOpen(false);
    const normalized = target.startsWith('/') ? target : `/${target}`;
    if (window.location.hash === `#${normalized}`) {
      setRoute(parseRoute());
      mainRef.current?.scrollTo({ top: 0, behavior: 'auto' });
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
      return;
    }
    window.location.hash = normalized;
  }, []);

  const openAlbum = useCallback(
    (albumId: string) => {
      navigate(`/album/${encodeURIComponent(albumId)}`);
    },
    [navigate],
  );

  // Scroll back to the top whenever the view changes.
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0, behavior: 'auto' });
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [route]);

  // Reflect the current view in the browser tab title.
  useEffect(() => {
    let title = 'Sona — Music Player';
    if (route.name === 'album') {
      const album = albums.find((item) => item.id === route.albumId);
      title = album ? `${album.title} · ${album.artist} — Sona` : 'Album — Sona';
    } else if (route.name === 'search') {
      title = route.q ? `Search: ${route.q} — Sona` : 'Search — Sona';
    } else if (route.name === 'library') {
      title = 'Library — Sona';
    } else if (route.name === 'loved') {
      title = 'Loved — Sona';
    } else if (route.name === 'settings') {
      title = 'Settings — Sona';
    }
    document.title = title;
  }, [albums, route]);

  // Close the mobile sheet when the window grows into the desktop layout.
  useEffect(() => {
    const query = window.matchMedia('(min-width: 1200px)');
    const onChange = () => {
      if (query.matches) setSheetOpen(false);
    };
    onChange();
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  // Keyboard shortcuts: "/" search, Space play/pause, arrows seek, M mute.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      const typing =
        tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(target?.isContentEditable);
      if (typing) return;

      if (event.key === '/') {
        event.preventDefault();
        navigate('/search');
        window.setTimeout(() => {
          window.dispatchEvent(new CustomEvent('sona:focus-search'));
        }, 40);
        return;
      }

      // Let focused buttons, links, tabs and sliders handle their own keys.
      if (target?.closest('button, a, [role="slider"], [role="tab"], [role="menuitem"], [role="dialog"]')) {
        return;
      }

      if (event.key === ' ' || event.code === 'Space') {
        event.preventDefault();
        togglePlay();
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        seekBy(5);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        seekBy(-5);
      } else if (event.key === 'm' || event.key === 'M') {
        event.preventDefault();
        toggleMute();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [navigate, seekBy, toggleMute, togglePlay]);

  // Drag and drop files or folders from the desktop straight into the library.
  useEffect(() => {
    let depth = 0;

    const onDragEnter = (event: DragEvent) => {
      if (!hasDraggedFiles(event)) return;
      event.preventDefault();
      depth += 1;
      setDragActive(true);
    };
    const onDragOver = (event: DragEvent) => {
      if (!hasDraggedFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    };
    const onDragLeave = (event: DragEvent) => {
      if (!hasDraggedFiles(event)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragActive(false);
    };
    const onDrop = (event: DragEvent) => {
      if (!hasDraggedFiles(event)) return;
      event.preventDefault();
      depth = 0;
      setDragActive(false);
      const transfer = event.dataTransfer;
      if (!transfer) return;
      // Start collecting entries synchronously, while the DataTransfer is still live.
      const filesPromise = collectFilesFromDataTransfer(transfer);
      void filesPromise.then((files) => {
        if (files.length > 0) void addFiles(files);
      });
    };
    const onDragEnd = () => {
      depth = 0;
      setDragActive(false);
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    window.addEventListener('dragend', onDragEnd);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
      window.removeEventListener('dragend', onDragEnd);
    };
  }, [addFiles]);

  const handleFilesPicked = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    // Reset so picking the same file again still fires a change event.
    event.target.value = '';
    if (files.length > 0) void addFiles(files);
  };

  const activeTab: MainTab = route.name === 'album' ? 'library' : route.name;

  let view: ReactNode;
  if (route.name === 'home') {
    view = (
      <HomeView
        onNavigate={navigate}
        onOpenAlbum={openAlbum}
        onImportFiles={() => fileInputRef.current?.click()}
        onImportFolder={() => folderInputRef.current?.click()}
      />
    );
  } else if (route.name === 'search') {
    view = (
      <SearchView
        key={route.q ?? 'search'}
        initialQuery={route.q ?? ''}
        onOpenAlbum={openAlbum}
        onImportFiles={() => fileInputRef.current?.click()}
        onImportFolder={() => folderInputRef.current?.click()}
      />
    );
  } else if (route.name === 'library') {
    view = (
      <LibraryView
        onOpenAlbum={openAlbum}
        onImportFiles={() => fileInputRef.current?.click()}
        onImportFolder={() => folderInputRef.current?.click()}
      />
    );
  } else if (route.name === 'loved') {
    view = <LovedView onNavigate={navigate} onOpenAlbum={openAlbum} />;
  } else if (route.name === 'settings') {
    view = <SettingsView theme={theme} setTheme={setTheme} resolved={resolved} />;
  } else if (route.name === 'album') {
    view = <AlbumView key={route.albumId} albumId={route.albumId} onNavigate={navigate} />;
  }

  return (
    <TrackMenuProvider onNavigateAlbum={openAlbum}>
      <div className={`app-shell ${sheetOpen ? 'has-sheet' : ''}`}>
        <Sidebar
          route={route}
          onNavigate={navigate}
          onOpenMain={(tab) => navigate(`/${tab}`)}
          onOpenAlbum={openAlbum}
          onImportFiles={() => fileInputRef.current?.click()}
          onImportFolder={() => folderInputRef.current?.click()}
        />

        <main className="main-panel" id="main" ref={mainRef}>
          {route.name !== 'album' && (
            <MobileTopbar
              onHome={() => navigate('/home')}
              onImportFiles={() => fileInputRef.current?.click()}
              onImportFolder={() => folderInputRef.current?.click()}
            />
          )}

          {!flacSupported && (
            <div className="compat-banner" role="status">
              <AlertTriangle size={17} strokeWidth={2} aria-hidden="true" />
              <span>
                This browser can’t decode FLAC on its own. Try Chrome, Edge, Firefox or Safari to play
                lossless files.
              </span>
            </div>
          )}

          {view}
        </main>

        <NowPlayingPanel onOpenAlbum={openAlbum} />

        <MiniPlayer onOpen={() => setSheetOpen(true)} />

        <MobileNav activeTab={activeTab} onSelect={(tab) => navigate(`/${tab}`)} />

        {sheetOpen && <NowPlayingSheet onClose={() => setSheetOpen(false)} onOpenAlbum={openAlbum} />}

        <ImportBanner />

        {dragActive && (
          <div className="drop-overlay" role="status" aria-live="assertive">
            <div className="drop-overlay__card">
              <span className="drop-overlay__icon" aria-hidden="true">
                <FileUp size={30} strokeWidth={1.7} />
              </span>
              <strong>Drop to add to your library</strong>
              <p>Songs and whole folders are welcome. FLAC, WAV, MP3, M4A, OGG and more.</p>
            </div>
          </div>
        )}

        <input
          ref={fileInputRef}
          className="sr-only"
          type="file"
          accept={AUDIO_INPUT_ACCEPT}
          multiple
          tabIndex={-1}
          aria-hidden="true"
          onChange={handleFilesPicked}
        />
        <input
          ref={(node) => {
            folderInputRef.current = node;
            if (node) {
              node.setAttribute('webkitdirectory', '');
              node.setAttribute('directory', '');
            }
          }}
          className="sr-only"
          type="file"
          accept={AUDIO_INPUT_ACCEPT}
          multiple
          tabIndex={-1}
          aria-hidden="true"
          onChange={handleFilesPicked}
        />
      </div>
    </TrackMenuProvider>
  );
}
