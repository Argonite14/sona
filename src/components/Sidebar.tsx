import {
  AudioLines,
  FileUp,
  FolderOpen,
  Heart,
  House,
  LibraryBig,
  Search,
  Settings,
  type LucideIcon,
} from 'lucide-react';
import { useRef } from 'react';
import { useLibrary } from '../context/LibraryContext';
import { useGlidingIndicator } from '../hooks/useGlidingIndicator';
import { CoverArt } from './CoverArt';
import type { MainTab, Route } from '../types';

interface SidebarProps {
  route: Route;
  onNavigate: (path: string) => void;
  onOpenMain: (tab: MainTab) => void;
  onOpenAlbum: (albumId: string) => void;
  onImportFiles: () => void;
  onImportFolder: () => void;
}

interface NavItem {
  tab: MainTab;
  label: string;
  icon: LucideIcon;
  path: string;
}

const NAV_ITEMS: NavItem[] = [
  { tab: 'home', label: 'Home', icon: House, path: '/home' },
  { tab: 'search', label: 'Search', icon: Search, path: '/search' },
  { tab: 'library', label: 'Library', icon: LibraryBig, path: '/library' },
  { tab: 'loved', label: 'Loved', icon: Heart, path: '/loved' },
  { tab: 'settings', label: 'Settings', icon: Settings, path: '/settings' },
];

export function Sidebar({
  route,
  onNavigate,
  onOpenMain,
  onOpenAlbum,
  onImportFiles,
  onImportFolder,
}: SidebarProps) {
  const { albums, tracks, favoriteSet, folderTracks } = useLibrary();
  // Only count loved songs that are actually in the library right now.
  const lovedCount = tracks.reduce((count, track) => (favoriteSet.has(track.id) ? count + 1 : count), 0);
  const activeTab: MainTab = route.name === 'album' ? 'library' : route.name;
  const base = import.meta.env.BASE_URL || '/';
  const navRef = useRef<HTMLElement>(null);
  const { gliderStyle, ready } = useGlidingIndicator(navRef, '.side-nav__item.is-active', activeTab);

  return (
    <aside className="sidebar" aria-label="Sona">
      <button type="button" className="brand" onClick={() => onOpenMain('home')} aria-label="Sona — go to Home">
        <img className="brand__mark" src={`${base}icons/icon-192.png`} alt="" width={40} height={40} />
        <span className="brand__word" aria-hidden="true">
          sona<span className="brand__dot">.</span>
        </span>
      </button>

      <nav ref={navRef} className={`side-nav ${ready ? 'is-ready' : ''}`} aria-label="Main navigation">
        <span className="side-nav__glider" aria-hidden="true" style={gliderStyle} />
        {NAV_ITEMS.map(({ tab, label, icon: Icon, path }) => {
          const active = activeTab === tab;
          return (
            <button
              key={tab}
              type="button"
              className={`side-nav__item ${active ? 'is-active' : ''}`}
              onClick={() => (route.name === tab ? onOpenMain(tab) : onNavigate(path))}
              aria-current={active ? 'page' : undefined}
            >
              <Icon size={19} strokeWidth={active ? 2.2 : 1.8} aria-hidden="true" />
              <span className="side-nav__label">{label}</span>
              {tab === 'loved' && lovedCount > 0 && (
                <span className="side-nav__badge" aria-label={`${lovedCount} loved songs`}>
                  {lovedCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="side-section">
        <p className="side-section__label">Add music</p>
        <button type="button" className="side-link" onClick={onImportFiles}>
          <span className="side-link__icon">
            <FileUp size={17} strokeWidth={1.9} aria-hidden="true" />
          </span>
          <span className="side-link__text">
            <strong>Import files</strong>
            <span>FLAC, WAV, MP3, M4A…</span>
          </span>
        </button>
        <button type="button" className="side-link" onClick={onImportFolder}>
          <span className="side-link__icon">
            <FolderOpen size={17} strokeWidth={1.9} aria-hidden="true" />
          </span>
          <span className="side-link__text">
            <strong>Import folder</strong>
            <span>Bring a whole album at once</span>
          </span>
        </button>
      </div>

      {albums.length > 0 && (
        <div className="side-section side-section--albums">
          <div className="side-section__row">
            <p className="side-section__label">Albums</p>
            <button type="button" className="side-section__all" onClick={() => onNavigate('/library')}>
              See all
            </button>
          </div>
          <div className="side-albums">
            {albums.slice(0, 3).map((album) => {
              const active = route.name === 'album' && route.albumId === album.id;
              return (
                <button
                  key={album.id}
                  type="button"
                  className={`side-album ${active ? 'is-active' : ''}`}
                  onClick={() => onOpenAlbum(album.id)}
                  aria-current={active ? 'page' : undefined}
                  title={`${album.title} — ${album.artist}`}
                >
                  <CoverArt src={album.cover} title={album.title} artist={album.artist} className="side-album__art" />
                  <span className="side-album__text">
                    <strong>{album.title}</strong>
                    <span>{album.artist}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="sidebar__foot">
        <div className="lossless-card">
          <span className="lossless-card__icon" aria-hidden="true">
            <AudioLines size={18} strokeWidth={1.9} />
          </span>
          <div>
            <strong>Lossless, local, yours.</strong>
            <p>FLAC files play straight from your device. Nothing is uploaded — ever.</p>
          </div>
        </div>
        <p className="sidebar__fineprint">
          {folderTracks.length > 0 ? 'Sona 1.0 · Local folder connected' : 'Sona 1.0 · Sample music included'}
        </p>
      </div>
    </aside>
  );
}
