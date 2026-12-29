# Sona — a calm, lossless music player

Sona is an installable, offline-capable music player for the browser and your phone. It plays
FLAC natively, lets you import your own files and folders, and keeps everything on your device —
nothing is uploaded anywhere.

The interface pairs a soft pale-gray canvas with rounded white panels, charcoal accents, large
monochrome album art and a waveform scrubber. On desktop it is a three-panel workspace with a
persistent Now Playing rail; on phones and tablets it becomes a touch-first app with a black
mini-player, a four-tab bottom bar and a full-height Now Playing sheet.

**Try it live:** [argonite14.github.io/sona](https://argonite14.github.io/sona/) — the hosted
version includes the seven bundled lossless demo tracks, synced lyrics and importing your own
FLAC files. The PC-folder streaming bridge is only available when you run Sona locally (see
[Deployment](#deployment)).

## Highlights

- **FLAC first.** Bundled 16-bit / 44.1 kHz lossless demo tracks plus full support for your own
  FLAC files (Vorbis comments, embedded artwork, sample rate and bit depth are read and shown).
- **Import any way you like.** File picker, whole-folder picker, or drag and drop files/folders
  onto the window. FLAC, WAV, MP3, M4A/M4B, AAC, OGG/Opus and AIFF are accepted; tags come from
  `music-metadata` with a filename-based fallback for untagged files.
- **Plays straight from a PC folder.** When Sona is running locally (`npm run dev` or
  `npm run preview`), it automatically picks up `E:\music\Hi-lossless` (configurable) and streams
  every song from disk — all 329 FLACs, 16- and 24-bit, up to 192 kHz — with nothing copied into
  the browser. See [Your music on this PC](#your-music-on-this-pc-local-folder).
- **A real playback engine.** Queue with play-next / add-to-queue, shuffle, repeat off / all / one,
  waveform seeking, 5-second skips, volume and mute, resume-where-you-left-off persistence, and
  background / lock-screen playback with Media Session controls (see
  [Phones](#phones-swipe-actions-background-playback-and-lock-screen)).
- **Swipe gestures on phones.** Swipe a song row right to add it to the queue, or left to play it
  next, with a springy action reveal and a ••• menu fallback for non-touch input.
- **Synced lyrics that glide like Apple Music.** Open the lyrics view from the Now Playing rail or
  the mobile sheet: the current line stays bold and centred while the column eases smoothly from
  line to line. Tap a lyric to seek there, or scroll to browse. See
  [Synced lyrics](#synced-lyrics).
- **Light and dark themes.** Sona follows your system appearance by default and includes a
  dedicated Settings tab to choose Light, Dark, or System. Your choice is saved and remembered.
- **Loved songs.** Tap the heart anywhere to collect songs in a dedicated Loved view.
- **Search and library management.** Live search with type filters, library tabs for Albums,
  Songs and Artists, sorting, artist filtering, sample-track hiding/restoring, and dedupe on
  re-import.
- **Responsive PWA.** Installable with an app manifest, generated icons and shortcuts. The app
  shell, artwork, fonts and demo audio are precached; imported music lives in IndexedDB.
- **Thoughtful details.** Deterministic generated cover art for files without artwork, animated
  equalizer on the playing row, toasts, reduced-motion support and a FLAC capability notice for
  browsers that cannot decode it.

## Running locally

Requires Node.js 20+ (tested on Windows with `npm.cmd`).

```powershell
npm install
npm run dev        # http://localhost:5173
```

Production build and local preview:

```powershell
npm run build      # type-check + Vite production build into dist/
npm run preview    # http://localhost:4173
```

`npm run typecheck` runs TypeScript on its own.

The service worker is only registered in a production build (`npm run build` + `npm run preview`
or any static host). It needs `localhost` or HTTPS.

## Installing as an app

Open the production build in a Chromium-based browser or Safari and use the browser’s install
button in the address bar (or “Add to Home Screen” on iOS/iPadOS). The installed app opens
standalone and keeps working offline for the bundled sample library; imported tracks are stored
in the browser profile’s IndexedDB.

## Phones: swipe actions, background playback and lock screen

### Swipe actions on songs

In the mobile layout every song row — in Library, Home, Search, Loved and album track lists —
responds to horizontal swipes:

- **Swipe right** to **Add to queue** (the row slides to reveal the blue “Add to queue” panel).
- **Swipe left** to **Play next** (the row slides to reveal the red “Play next” panel).

Drag about 72 px (just over a fifth of a phone-width row) and release to run the action; release
earlier and the row springs back. The action panel fills in and the icon pops as you cross the
threshold, with a short vibration tick on devices that support it. Vertical drags still scroll the
page (rows use `touch-action: pan-y`), a tap still plays the song, a drag never also triggers the
play button, and mouse drags on desktop are ignored. Both actions remain in the ••• menu as the
keyboard / screen-reader fallback.

The gesture logic lives in `src/components/TrackRow.tsx` (pointer events with the `SWIPE_COMMIT`
and `SWIPE_MAX` thresholds) and is styled with the `--swipe-*` tokens in `src/styles.css`, so it
follows the light and dark themes.

### Locked-screen and background playback

Playback keeps running when the phone is locked or the app goes to the background:

- The `<audio>` element is attached to the document instead of living detached in memory, and on
  browsers with the AudioSession API (iOS / Safari 17+) Sona requests the `playback` session type,
  so music continues with the screen off and with the ring/silent switch set to silent.
- Media Session metadata, playback state, position and handlers (`play`, `pause`,
  `previoustrack`, `nexttrack`, `seekbackward`, `seekforward`, `seekto`, `stop`) keep the lock
  screen and notification controls in sync with the app.
- When a song ends while the phone is locked, Sona starts the next track straight on the audio
  element instead of waiting for a React re-render, so gaps between songs stay short even when the
  background page is throttled.
- Pauses and resumes initiated by the system (phone calls, audio-focus changes, headphone unplugs,
  OS media keys) flow back into the app state and Media Session, so the UI never claims to be
  playing while the element is paused.
- **Self-healing playback.** If the phone pauses the audio element on its own while Sona still
  intends to play (for example an Android audio-focus interruption, a notification or a silent
  background freeze mid-song), Sona notices and asks the element to play again — first after
  0.6 s, then with a short backoff (1.5, 3, 6, 12, 20 s). A light watchdog also checks every
  2.5 s for a track that was paused or reached its end without the event being delivered, and
  resumes or advances it. Explicit pauses from the app, the lock screen or headset buttons are
  never overridden, and returning to the app retries immediately. If you want it to stay paused,
  pause it after reopening.

What to expect on real phones:

- For lock-screen controls and the most reliable background playback, use the hosted HTTPS site
  (`https://argonite14.github.io/sona/`) or install it to the home screen, and import your music
  into the app. Media Session and service workers need a secure context, so the plain-HTTP LAN
  address from `npm run preview` does not get lock-screen controls.
- Mobile operating systems cannot be forced to keep a background app alive forever: aggressive
  battery optimisation on some Android skins may still stop a backgrounded browser unless Sona is
  exempted / allowed unrestricted battery. Streaming from the PC folder bridge also needs the PC
  to stay on and reachable — imported tracks stored in IndexedDB keep playing offline.
- The current track, queue and position are saved continuously (including when the app is hidden),
  so if the OS does stop the app, reopening Sona resumes where you left off.

## Native Android and iOS apps (Capacitor)

The same React UI also ships as native Android and iOS apps through
[Capacitor 9](https://capacitorjs.com/). The browser PWA is unchanged and remains the default
`npm run build` output. In the native shells, playback is handed to a real platform audio engine
instead of the WebView `<audio>` element:

- **Android:** Media3 / ExoPlayer inside a `MediaSessionService`
  (`native-audio/android/.../SonaPlaybackService.kt`), with a Media3 media notification and
  lock-screen controls. The service keeps playing when the app is backgrounded, the WebView is
  suspended or the activity is destroyed.
- **iOS:** `AVPlayer` with the `playback` audio session, `UIBackgroundModes: audio`, Now Playing
  info and `MPRemoteCommandCenter` remote controls
  (`native-audio/ios/.../SonaAudioPlugin.swift`).
- **Queue ownership stays in JS.** The React player (`src/context/PlayerContext.tsx`) remains the
  source of truth for queue order, shuffle and repeat and mirrors the queue to the native engine
  (`syncQueue`). The native engine auto-advances, handles next/previous from the lock screen and
  reports track / state changes back, so music keeps playing through the queue while the WebView
  is frozen.
- **Track sources.** Bundled demo FLACs are played from the app bundle. Imported tracks live in
  IndexedDB as before and are copied on demand (in base64 chunks through
  `@capacitor/filesystem`) into the app cache directory; the current track and the next 12
  upcoming tracks are prepared, artwork included, so the native player can continue when the app
  is suspended. Deleting a track removes its cached files. Tracks streamed from the PC folder
  bridge are passed to the native player directly over HTTP.
- **Integrity checks.** If the native engine reports a playback error for an imported track, Sona
  re-copies the file and retries before showing an error. When the app returns to the foreground
  it re-reads the native state, so the UI catches up with anything that happened while it was
  suspended.

### Building and running

Prerequisites: Node.js 20+; for Android, Android Studio (or the Android SDK with platform 37 and
JDK 21, which Capacitor 9 uses); for iOS, a Mac with Xcode (deployment target iOS 16).

```powershell
npm install
npm run native:sync:android   # build the web app, then cap sync android
npm run native:android        # same, then gradlew assembleDebug on Windows
npx cap open android          # or open the android/ folder in Android Studio
```

The debug APK is written to `android/app/build/outputs/apk/debug/app-debug.apk`. On macOS:

```bash
npm run native:sync:ios       # build the web app, then cap sync ios
npx cap open ios              # build and run from Xcode on a device / simulator
```

`npx cap sync ios` creates the `ios/App/CapApp-SPM/symlinks/capacitor-ios` link that Swift Package
Manager needs, so run it on macOS (it cannot create symlinks on Windows). The generated
`ios/App/App/capacitor.config.json` and the plugin list are refreshed by that command.

### Native notes and limitations

- This repository's Android debug build has been compiled locally (Gradle 9.8.2 / AGP 9.4.1 /
  compileSdk 37), and the web/PWA side is regression-tested in a mobile browser. The apps have
  **not** been run on a physical device or emulator here, and the iOS Swift plugin has **not** been
  compiled in this workspace (it needs Xcode on macOS). Treat iOS as needing a build pass on a Mac.
- On Android 13+ the app asks for notification permission on first launch so the media playback
  notification is visible; lock-screen controls themselves come from the Media Session.
- Cleartext HTTP is enabled on both platforms (`android:usesCleartextTraffic` in the Android
  manifest, `NSAllowsArbitraryLoads` / `NSAllowsLocalNetworking` in `Info.plist`) so the native
  player can stream from the plain-HTTP local folder bridge on your network.
- Imported tracks are copied to the app's cache in addition to IndexedDB, roughly doubling their
  storage use while queued. The OS may evict cache files when storage runs low; Sona re-copies a
  missing file on demand and retries once.
- Native builds do not register the service worker (the shell loads bundled assets directly); the
  browser PWA continues to use it.

## Your music on this PC (local folder)

On this machine Sona ships connected to **`E:\music\Hi-lossless`**. Start Sona locally with
`npm run preview` (or `npm run dev`) and the whole folder appears alongside the samples —
currently 329 FLAC songs (16-bit and 24-bit, 44.1–192 kHz, about 12 GB) with their real tags,
album art and quality details.

How it works:

- A small Vite server plugin (`scripts/local-library-plugin.ts`) lists the folder at
  `/api/local-library`, extracts embedded metadata and cover art, and streams audio with HTTP
  Range support so seeking works instantly. Your files are never uploaded or copied — the audio
  element plays them straight from `E:\music\Hi-lossless`.
- Metadata, cover art and embedded lyrics are cached in `scripts/.cache/sona-local-library`
  (gitignored), so the first scan takes roughly 25 seconds if the cache is cold and under a second
  afterwards. New or changed files are picked up automatically on the next page load / server
  start. Removing a file from the folder removes it from Sona.
- These songs show **“Local folder”** as their source. They stay on your drive, so the track menu
  shows where they come from instead of a Remove option. They can still be loved, queued,
  searched, shuffled and played like anything else. Importing the same physical file into the
  browser skips it, because Sona already sees it on disk.
- **On your phone or tablet on the same Wi-Fi**, open the `Network:` address printed by
  `npm run preview` (for example `http://192.168.1.8:4173/`). Sona on the phone will stream the
  songs from this PC while the preview server is running. Both devices need to be on the same
  network, and Windows Firewall may ask to allow Node.js the first time. Because the preview
  server listens on all interfaces, anyone on that network could open Sona and stream the folder
  while it runs — set `SONA_LOCAL_MUSIC=off` if you would rather not expose it on a shared
  network.

Change or disable the folder (PowerShell):

```powershell
$env:SONA_LOCAL_MUSIC = 'D:\Music\Lossless'   # another folder (searched recursively)
$env:SONA_LOCAL_MUSIC = 'off'                 # disable the local folder bridge
npm run preview
```

The local folder bridge only exists while Sona is served by `npm run dev` / `npm run preview` on
this PC. A static deployment elsewhere has no access to your drive, so it falls back to the
bundled sample library plus whatever you import into the browser.

## Synced lyrics

Open the lyrics view with the microphone button in the Now Playing rail on desktop, or in the
header of the Now Playing sheet on mobile. It swaps the artwork (and, on desktop, the queue) for
a lyric column while keeping the waveform and transport controls in place. Close it with the same
button; on desktop the queue button also returns to Now Playing.

How it behaves:

- **Follows the song smoothly.** Every line is timed against playback. The active line turns dark
  and bold, neighbouring lines fade with distance, and the column glides (`requestAnimationFrame`
  easing centred around 42% down the panel) whenever the song moves to the next line.
- **Tap any timed line to seek** straight to that moment. Tapping a line also resumes following.
- **Scroll to browse.** Wheel or touch scrolling pauses auto-follow and shows a
  “Back to current line” pill. It resumes on its own after about 6.5 seconds while the song is
  playing, or immediately when you tap the pill. Resizing the window or rotating the phone
  re-centres without pausing.
- **Every state is handled.** Loading shows a lyric skeleton, songs with no words show a friendly
  message with a retry button if LRCLIB was unreachable, instrumental tracks are labelled, and
  unsynced lyrics display as plain text.
- Lyrics are fetched lazily the first time the panel opens for a track, kept in memory for the
  session, and the panel never shows the previous song's words while the next song loads.
  Reduced-motion preferences replace the glide with instant jumps.

Where lyrics come from, in order:

1. **Sample songs.** The seven bundled tracks include original synced `.lrc` lyrics written for
   Sona (`src/data/lyrics/`).
2. **A `.lrc` file beside the song.** For the PC folder, `Song.lrc` (or `Song.LRC`) next to
   `Song.flac` always wins.
3. **Lyrics embedded in the file.** Synced lyric tags are converted to timed lines; plain embedded
   lyrics show as unsynced text. Imported files keep their embedded lyrics in IndexedDB alongside
   the audio.
4. **LRCLIB lookup.** Everything else is looked up on [LRCLIB](https://lrclib.net) by title,
   artist, album and duration. Edition suffixes such as “(Remastered 2011)” are stripped for
   searching, and candidates are scored by title/artist similarity, duration closeness and whether
   they are line-synced. A candidate must share the artist (not just the title), so a different
   song with the same name is never substituted.

How the LRCLIB lookup stays reliable (shared by the PC bridge and the browser in
`src/lib/lrclib.ts`):

- **One request at a time.** LRCLIB throttles bursts with HTTP 429, so every request goes through
  a serial queue with a short gap. Exact `/get` lookups are tried first, which keeps most songs
  to a single request; search fallbacks only run when needed.
- **Throttling is never mistaken for “no lyrics”.** 429s, server errors and dropped connections
  are retried with backoff and then reported as “out of reach” (with **Try again**), never cached
  as “not found”.
- **Where results are cached.** The PC bridge caches hits and real misses in
  `scripts/.cache/sona-lyrics` (gitignored). When the browser talks to LRCLIB directly, answers
  are kept in `localStorage` (`sona:lyrics`) for the same reason. Offline results are never
  cached.

About 37 of the 329 FLACs in `E:\music\Hi-lossless` already carry synced lyrics in their tags, so
those play back with no network at all. On `npm run dev` / `npm run preview` the PC bridge handles
lookups; on a static host (including GitHub Pages) the browser falls back to querying LRCLIB
directly, so imported songs and demo-adjacent tracks still get lyrics there too. Only the PC-only
extras — folder sidecar `.lrc` files and folder lyrics embedded in files — need the bridge.

## Importing and storage

- **Demo library.** Three fictional albums and seven original tracks ship in `public/demo` as
  real FLAC files with embedded covers and tags. They are served as static assets and cached by
  the service worker.
- **Your files.** Imported audio and its cover art are stored in IndexedDB database
  `sona-library`, object store `tracks`. Re-importing the exact same file (matched by name and
  size against your imported tracks or the connected PC folder) is skipped with a toast.
  Songs streamed from the PC folder are *not* stored in IndexedDB — no browser storage is used
  for them.
- **When storage is full.** If the browser refuses to persist a file, Sona still adds it for the
  current session and tells you it could not be saved for next time. Data stays on-device.
- **Preferences** are kept in `localStorage`: `sona:favorites`, `sona:hidden-demos`,
  `sona:recent`, `sona:player` (queue, current track, position, volume, shuffle/repeat) and
  `sona:theme` (light / dark / system).
- Imported songs are merged into albums by album artist, album title and year. Sample tracks
  can be hidden from menus and restored from the Library notice.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| `/` | Jump to Search and focus the field |
| `Space` | Play / pause |
| `←` / `→` | Seek back / forward 5 seconds |
| `M` | Mute / unmute |

Shortcuts are ignored while typing or when a button, link, slider, tab, menu or dialog has focus,
so they never fight the focused control.

## Appearance

Sona follows your operating system’s appearance by default (light or dark). Open the Settings tab
in the sidebar or bottom navigation to choose:

- **System** — follows your OS light/dark setting (default).
- **Light** — always light.
- **Dark** — always dark.

Each option shows a miniature preview of the app, and the active choice is marked with a check.
Your choice is saved in `localStorage` (`sona:theme`) and remembered across sessions.

How it works:

- Both themes are driven by the same semantic design tokens in `src/styles.css`. Components never
  hardcode palette colours, so light and dark stay consistent; artwork-led surfaces (hero, Loved
  banner, lossless card, mini-player, toasts, lyrics over artwork) intentionally keep a dark
  treatment in both themes.
- A tiny inline script in `index.html` applies the resolved theme before first paint, so the boot
  splash and page never flash the wrong background. It also keeps the browser `theme-color` meta
  and `color-scheme` in sync.
- With **System** selected, Sona reacts live when the OS switches appearance. Changes made in one
  tab are picked up by other open tabs.
- Theme logic lives in `src/lib/theme.ts` (storage, resolution, DOM application) and is exposed to
  React through `useTheme()` in `src/hooks/useTheme.ts`.

## Routes

Hash-based routing works on any static host without rewrite rules:

- `#/home` — hero, albums, mixes
- `#/search?q=…` — search
- `#/library` — albums / songs / artists
- `#/loved` — loved songs
- `#/settings` — appearance and preferences
- `#/album/:id` — album detail

Unknown hashes fall back to Home; unknown album ids show an “Album not found” state.

## Project layout

```
public/
  demo/            seven original FLAC files
  icons/           PWA icons, favicons, apple-touch-icon
scripts/           reproducible asset generators
  local-library-plugin.ts   Vite dev/preview bridge that streams the PC music folder
  lyrics-service.ts         embedded-lyrics extraction + LRCLIB lookup and cache
src/
  assets/covers/   procedural album artwork (PNG + SVG sources)
  components/      player UI: rail, sheet, lyrics panel, mini-player, rows, menus, toasts…
  context/         Library, Player, Toast and TrackMenu providers
  data/            bundled demo album definitions, track durations, demo lyrics (.lrc)
  hooks/           useLyrics (lazy lyrics loader, session cache, retry), useTheme,
                   useGlidingIndicator (animated active-tab glider)
  lib/             IndexedDB, metadata parsing, file traversal, storage, waveform,
                   LRC parser/timing, LRCLIB client, folder-library client, theme helpers,
                   nativeAudio.ts (native queue mirror + cache materialisation)
  views/           Home, Search, Library, Loved, Album, Settings (appearance)
  App.tsx          shell, hash router, drag/drop, shortcuts, imports
  styles.css       semantic design tokens (light + dark) and all responsive layout
index.html         pre-paint theme bootstrap, meta tags, static boot splash
vite.config.ts     Vite + PWA manifest and Workbox configuration
capacitor.config.ts  Capacitor app id, web dir and native platform settings
native-audio/      local Capacitor plugin: Media3/ExoPlayer service (Android),
                   AVPlayer engine (iOS), Swift Package manifest
android/           generated Capacitor Android project (Gradle)
ios/               generated Capacitor iOS project (Xcode / Swift Package Manager)
```

## Deployment

The build output in `dist/` is a fully static site. A default `npm run build` targets the domain
root (`/`), ready for Netlify, Vercel, Cloudflare Pages, nginx, Azure Static Web Apps and similar
hosts. Hash-based routes need no rewrite rules.

### GitHub Pages

The live site at **https://argonite14.github.io/sona/** is deployed automatically by
[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) on every push to `main` (or
manually from the Actions tab). The workflow installs dependencies with `npm ci`, builds with

```powershell
$env:GITHUB_PAGES_BASE='/sona/'; npm run build
```

and publishes `dist/` through GitHub Pages’ artifact deployment. `GITHUB_PAGES_BASE` tells Vite
(and therefore the manifest `start_url` / `scope` / `id`, icons, shortcuts and service-worker
`base`) that the app lives under `/sona/`. To host the repo under a different Pages path, change
the value in the workflow (or fork with another repository name). In the repository settings,
Pages must be set to deploy from **GitHub Actions** — the workflow does the rest.

Because Pages only serves static files, `/sona/api/local-library` is absent there: the hosted app
behaves like any other static deployment, using the bundled samples plus files you import in the
browser. Built-in lyrics cover the demo tracks, embedded tags cover imported files that carry
them, and everything else is looked up on LRCLIB straight from the browser. Reading the PC music
folder (with its `.lrc` sidecars) over the local bridge still requires `npm run dev` or
`npm run preview`.

### Other static hosts

Use `npm run build` for the domain root. For a subpath, set `GITHUB_PAGES_BASE=/your-subpath/`
while building — the manifest, service worker and Workbox precache follow Vite’s `base`.

`vite preview` and `npm run dev` listen on all interfaces, which makes it easy to open the app
from a phone on the same network (and lets the phone stream the PC folder while the server is
running). Note that phone browsers treat plain-HTTP LAN origins as insecure, so service-worker
installation and PWA install prompts require HTTPS or a tunnel. On a static deployment the local
folder API is simply absent, and Sona uses the bundled samples plus browser imports.

## Scripts and credits

- `npm run generate:demo` — `scripts/generate_demo_audio.py` synthesises the seven sample songs
  from scratch with `numpy`/`scipy` (piano, pads, bells, brushed percussion, reverb), writes
  WAV and encodes FLAC with `ffmpeg`, embedding Vorbis tags and artwork. Requires Python with
  numpy + scipy and `ffmpeg` on `PATH`.
- `npm run generate:covers` — `scripts/generate_covers.mjs` draws the three album covers as
  procedural SVGs with noise/grain filters and rasterises them through the locally installed
  Microsoft Edge via `playwright-core`.
- `npm run generate:icons` — `scripts/generate_icons.py` renders the app icons and favicons with
  Pillow.
- `npm run native:sync:android`, `npm run native:sync:ios` — build the web app and copy it plus
  the local `native-audio` plugin into the native projects.
- `npm run native:android` — sync and build a debug APK (`gradlew.bat assembleDebug`).

All artwork, icons, demo songs, their names and their lyrics are original and generated for this
project; no third-party music or cover art is included. Synced lyrics for your own songs come
from the files themselves (embedded tags or `.lrc` sidecars) or from the community database
[LRCLIB](https://lrclib.net), which is credited in the lyrics panel whenever it is used.

Open-source dependencies: React, Vite, Lucide icons (ISC), `music-metadata` (MIT),
`@fontsource-variable/manrope` bundling the Manrope typeface (SIL Open Font License),
`vite-plugin-pwa` / Workbox (MIT), Capacitor (MIT), AndroidX Media3 (Apache 2.0). Playwright Core
and Pillow are used only by the generator scripts.
