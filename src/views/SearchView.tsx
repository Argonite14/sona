import { useEffect, useMemo, useRef, useState } from 'react';
import {
  FileUp,
  FolderOpen,
  Music2,
  Play,
  Search,
  SearchX,
  X,
} from 'lucide-react';
import { AlbumCard } from '../components/AlbumCard';
import { CoverArt } from '../components/CoverArt';
import { EmptyState, SectionHeader } from '../components/EmptyState';
import { TrackRow } from '../components/TrackRow';
import { useLibrary } from '../context/LibraryContext';
import { usePlayer } from '../context/PlayerContext';
import { normalizeText, pluralize } from '../lib/format';
import type { Artist } from '../types';

interface SearchViewProps {
  initialQuery?: string;
  onOpenAlbum: (albumId: string) => void;
  onImportFiles: () => void;
  onImportFolder: () => void;
}

type SearchFilter = 'all' | 'songs' | 'albums' | 'artists';

function matchesAll(haystack: string, tokens: string[]): boolean {
  const normalized = normalizeText(haystack);
  return tokens.every((token) => normalized.includes(token));
}

export function SearchView({
  initialQuery = '',
  onOpenAlbum,
  onImportFiles,
  onImportFolder,
}: SearchViewProps) {
  const { tracks, albums, artists } = useLibrary();
  const player = usePlayer();
  const [query, setQuery] = useState(initialQuery);
  const [filter, setFilter] = useState<SearchFilter>('all');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setQuery(initialQuery);
    setFilter('all');
  }, [initialQuery]);

  useEffect(() => {
    const focusSearch = () => {
      inputRef.current?.focus({ preventScroll: true });
      inputRef.current?.select();
    };
    window.addEventListener('sona:focus-search', focusSearch);
    return () => window.removeEventListener('sona:focus-search', focusSearch);
  }, []);

  const tokens = useMemo(() => normalizeText(query).split(/\s+/).filter(Boolean), [query]);
  const hasQuery = tokens.length > 0;

  const songResults = useMemo(() => {
    if (!hasQuery) return [];
    return tracks.filter((track) =>
      matchesAll(`${track.title} ${track.artist} ${track.albumArtist} ${track.album} ${track.genre ?? ''}`, tokens),
    );
  }, [hasQuery, tokens, tracks]);

  const albumResults = useMemo(() => {
    if (!hasQuery) return [];
    return albums.filter((album) =>
      matchesAll(`${album.title} ${album.artist} ${album.genre ?? ''} ${album.year ?? ''}`, tokens),
    );
  }, [albums, hasQuery, tokens]);

  const artistResults = useMemo(() => {
    if (!hasQuery) return [];
    return artists.filter((artist) => matchesAll(artist.name, tokens));
  }, [artists, hasQuery, tokens]);

  const totalResults = songResults.length + albumResults.length + artistResults.length;
  const songQueueIds = songResults.map((track) => track.id);

  const clearSearch = () => {
    setQuery('');
    setFilter('all');
    inputRef.current?.focus();
  };

  const chooseArtist = (artist: Artist) => {
    setQuery(artist.name);
    setFilter('songs');
  };

  const playArtist = (artist: Artist) => {
    player.playCollection(
      artist.tracks.map((track) => track.id),
      { shuffle: false },
    );
  };

  const filters: { key: SearchFilter; label: string; count: number }[] = [
    { key: 'all', label: 'All', count: totalResults },
    { key: 'songs', label: 'Songs', count: songResults.length },
    { key: 'albums', label: 'Albums', count: albumResults.length },
    { key: 'artists', label: 'Artists', count: artistResults.length },
  ];

  const showSongs = hasQuery && (filter === 'all' || filter === 'songs') && songResults.length > 0;
  const showAlbums = hasQuery && (filter === 'all' || filter === 'albums') && albumResults.length > 0;
  const showArtists = hasQuery && (filter === 'all' || filter === 'artists') && artistResults.length > 0;
  const allSongsShown = filter === 'songs' || songResults.length <= 5;
  const allAlbumsShown = filter === 'albums' || albumResults.length <= 4;
  const allArtistsShown = filter === 'artists' || artistResults.length <= 4;

  return (
    <div className="view search-view">
      <header className="page-head">
        <p className="eyebrow">Search</p>
        <h1 className="page-title">Find your sound</h1>
        <p className="page-sub">Songs, albums and artists from your own library.</p>
      </header>

      <div className={`search-box ${hasQuery ? 'has-query' : ''}`} role="search">
        <Search size={20} strokeWidth={1.9} className="search-box__icon" aria-hidden="true" />
        <input
          ref={inputRef}
          type="search"
          className="search-box__input"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setFilter('all');
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              clearSearch();
            }
          }}
          placeholder="Search songs, albums, artists…"
          aria-label="Search your library"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
        />
        {query && (
          <button type="button" className="search-box__clear" onClick={clearSearch} aria-label="Clear search">
            <X size={17} strokeWidth={2} aria-hidden="true" />
          </button>
        )}
      </div>

      {tracks.length === 0 ? (
        <EmptyState
          icon={<Music2 size={30} strokeWidth={1.6} />}
          title="Nothing to search yet"
          text="Import a few songs or a folder and they will show up here, ready to find."
        >
          <button type="button" className="btn btn--primary" onClick={onImportFiles}>
            <FileUp size={16} strokeWidth={1.9} aria-hidden="true" />
            Import files
          </button>
          <button type="button" className="btn btn--soft" onClick={onImportFolder}>
            <FolderOpen size={16} strokeWidth={1.9} aria-hidden="true" />
            Import folder
          </button>
        </EmptyState>
      ) : (
        <>
          {hasQuery && (
            <div className="filter-row" role="tablist" aria-label="Filter search results">
              {filters.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={filter === item.key}
                  className={`filter-chip ${filter === item.key ? 'is-active' : ''}`}
                  onClick={() => setFilter(item.key)}
                >
                  {item.label}
                  <span className="filter-chip__count">{item.count}</span>
                </button>
              ))}
            </div>
          )}

          {hasQuery && totalResults === 0 && (
            <EmptyState
              icon={<SearchX size={30} strokeWidth={1.6} />}
              title={`No matches for “${query.trim()}”`}
              text="Try a different spelling, an artist name, or just part of the album title."
              compact
            >
              <button type="button" className="btn btn--soft" onClick={clearSearch}>
                Clear search
              </button>
            </EmptyState>
          )}

          {hasQuery && totalResults > 0 && (
            <>
              {showSongs && (
                <section className="search-section" aria-labelledby="search-songs">
                  <SectionHeader
                    title="Songs"
                    subtitle={pluralize(songResults.length, 'match', 'matches')}
                    actionLabel={!allSongsShown ? `Show all ${songResults.length}` : undefined}
                    onAction={!allSongsShown ? () => setFilter('songs') : undefined}
                  />
                  <h2 id="search-songs" className="sr-only">
                    Songs
                  </h2>
                  <div className="track-list">
                    {songResults.slice(0, allSongsShown ? songResults.length : 5).map((track, index) => (
                      <TrackRow
                        key={track.id}
                        track={track}
                        queueIds={songQueueIds}
                        index={index}
                        variant="list"
                        showAlbum
                        onOpenAlbum={onOpenAlbum}
                      />
                    ))}
                  </div>
                </section>
              )}

              {showAlbums && (
                <section className="search-section" aria-labelledby="search-albums">
                  <SectionHeader
                    title="Albums"
                    subtitle={pluralize(albumResults.length, 'album')}
                    actionLabel={!allAlbumsShown ? `Show all ${albumResults.length}` : undefined}
                    onAction={!allAlbumsShown ? () => setFilter('albums') : undefined}
                  />
                  <h2 id="search-albums" className="sr-only">
                    Albums
                  </h2>
                  <div className="album-grid">
                    {albumResults.slice(0, allAlbumsShown ? albumResults.length : 4).map((album) => (
                      <AlbumCard key={album.id} album={album} onOpen={onOpenAlbum} />
                    ))}
                  </div>
                </section>
              )}

              {showArtists && (
                <section className="search-section" aria-labelledby="search-artists">
                  <SectionHeader
                    title="Artists"
                    subtitle={pluralize(artistResults.length, 'artist')}
                    actionLabel={!allArtistsShown ? `Show all ${artistResults.length}` : undefined}
                    onAction={!allArtistsShown ? () => setFilter('artists') : undefined}
                  />
                  <h2 id="search-artists" className="sr-only">
                    Artists
                  </h2>
                  <div className="artist-grid">
                    {artistResults.slice(0, allArtistsShown ? artistResults.length : 4).map((artist) => (
                      <ArtistCard key={artist.name} artist={artist} onChoose={chooseArtist} onPlay={playArtist} />
                    ))}
                  </div>
                </section>
              )}

              {filter !== 'all' && totalResults > 0 && (
                <section className="search-section" aria-labelledby="search-empty-filter">
                  <h2 id="search-empty-filter" className="sr-only">
                    Other results
                  </h2>
                  {((filter === 'songs' && albumResults.length + artistResults.length > 0) ||
                    (filter === 'albums' && songResults.length + artistResults.length > 0) ||
                    (filter === 'artists' && songResults.length + albumResults.length > 0)) && (
                    <p className="filter-hint">
                      Looking for something else?{' '}
                      <button type="button" className="text-btn text-btn--inline" onClick={() => setFilter('all')}>
                        Show all results
                      </button>
                    </p>
                  )}
                  {totalResults > 0 && !showSongs && !showAlbums && !showArtists && (
                    <p className="filter-hint">No {filter} match “{query.trim()}”.</p>
                  )}
                </section>
              )}
            </>
          )}

          {!hasQuery && (
            <>
              {artists.length > 0 && (
                <div className="search-suggest" aria-label="Artist suggestions">
                  <span className="search-suggest__label">Try an artist</span>
                  <div className="search-suggest__chips">
                    {artists.slice(0, 6).map((artist) => (
                      <button
                        key={artist.name}
                        type="button"
                        className="suggest-chip"
                        onClick={() => {
                          setQuery(artist.name);
                          setFilter('songs');
                        }}
                      >
                        {artist.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <section className="search-section" aria-labelledby="search-browse-albums">
                <SectionHeader title="Browse albums" subtitle="Every record in your library, in one place." />
                <h2 id="search-browse-albums" className="sr-only">
                  Browse albums
                </h2>
                <div className="album-grid">
                  {albums.map((album) => (
                    <AlbumCard key={album.id} album={album} onOpen={onOpenAlbum} />
                  ))}
                </div>
              </section>

              {artists.length > 0 && (
                <section className="search-section" aria-labelledby="search-browse-artists">
                  <SectionHeader title="Artists" subtitle="Tap one to see their songs." />
                  <h2 id="search-browse-artists" className="sr-only">
                    Artists
                  </h2>
                  <div className="artist-grid artist-grid--wide">
                    {artists.map((artist) => (
                      <ArtistCard key={artist.name} artist={artist} onChoose={chooseArtist} onPlay={playArtist} />
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}

function ArtistCard({
  artist,
  onChoose,
  onPlay,
}: {
  artist: Artist;
  onChoose: (artist: Artist) => void;
  onPlay: (artist: Artist) => void;
}) {
  return (
    <article className="artist-card">
      <button
        type="button"
        className="artist-card__main"
        onClick={() => onChoose(artist)}
        aria-label={`Show songs by ${artist.name}`}
      >
        <CoverArt src={artist.cover} title={artist.name} artist="Artist" className="artist-card__art" />
        <span className="artist-card__text">
          <strong>{artist.name}</strong>
          <span>
            {pluralize(artist.trackCount, 'song')} · {pluralize(artist.albumCount, 'album')}
          </span>
        </span>
      </button>
      <button
        type="button"
        className="artist-card__play"
        onClick={() => onPlay(artist)}
        aria-label={`Play songs by ${artist.name}`}
        title="Play artist"
      >
        <Play size={15} strokeWidth={1.9} fill="currentColor" aria-hidden="true" />
      </button>
    </article>
  );
}
