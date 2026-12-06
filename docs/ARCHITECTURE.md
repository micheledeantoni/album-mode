# Architecture

Album Mode is a Spicetify custom app and a separate global navigation extension. Spotify supplies React and the native player/catalogue APIs. There is no backend, embedded React bundle or runtime npm dependency.

## Source map

| Source | Responsibility |
| --- | --- |
| `src/library.js` | Native saved-album checks, writes and per-album library subscriptions |
| `src/ui/save-album-button.js` | Saved-state feedback, pending operations, errors and refresh lifecycle |
| `src/catalog.js` | Spotify queries, complete album loading, artist search, release dates and recommendation filtering |
| `src/playback/settings.js` | Snapshot, protect, verify and restore native listening preferences |
| `src/playback/session.js` | Finite album playback, queue/order guards, boundary detection and optional diagnostics |
| `src/playback/runtime.js` | Route-independent controller and UI subscriptions |
| `src/ui/immersion.js` | Inspect the native shell, mount immersive view and restore focus/visibility on exit |
| `src/ui/player.js` | Track list, current song, controls and measured album progress |
| `src/ui/album-card.js` | Shared album cover, title, artist and year |
| `src/ui/recommendations.js` | Same-artist and related albums alongside a listening session |
| `src/ui/home.js` | Discovery shelves, debounced artist search and discography |
| `src/ui/album-view.js` | Album details and listening presentation, with an explicit playback action |
| `src/ui/app.js` | Independent Home/details/listening navigation, read-only catalogue loading, pending startup and immersive lifecycle |
| `src/entry.js` | Spicetify `render()` entry point |
| `album-mode-launcher.js` | Global record button and installer-requested route handoff |
| `style.css` | Shared presentation, Crates layout and responsive listening screen |

## Build and host contract

`npm run build` concatenates script fragments in the explicit order in `scripts/build.cjs`. They share the lexical scope of Spicetify's custom-app wrapper; they are not browser ES modules. React components use `createElement` because the host does not transpile JSX. Keep the controller independent of route mounts so navigation cannot remove playback guards.

The generated root `index.js` is committed. This preserves the existing three-file app payload (`index.js`, `style.css`, `manifest.json`) and separate launcher across the Node installer, Rust installer, package verification and manual installation. Downloading/installing never requires a build tool. Development dependencies stay outside the deployed `00-runtime` folder.

After an edit: `npm run format`, `npm run build`, `npm run check`, `npm test`. The checks reject a stale generated file. ESLint checks the assembled app so references between fragments and unused declarations are checked in their actual shared scope; formatting checks the editable sources. Commit both source and output.

For local Spotify testing, run `node scripts/install.cjs` to copy the payload to `00-runtime`, verify `spicetify path -a album-mode`, then apply from a process allowed to modify Spotify. A launcher button alone does not establish that the app route loaded.

Opening details calls the catalogue with `forPlayback: false`. Music already playing is preserved; when Spotify is paused or idle, the opened album starts automatically after loading. Unavailable tracks remain visible, while playback still uses the default strict complete-track-list validation. The inspected album and the active session are separate; late detail responses after navigation cannot replace playback.

## Playback boundaries

The catalogue must deliver every playable track before startup changes preferences or playback. The session snapshots settings, verifies protected modes, preserves explicit queue entries, and observes native state/events. UI components subscribe to the runtime; they do not choose a next album automatically. Exiting restores settings; restoration failures remain visible and retryable. There is no crash-recovery journal.

Real natural-end containment is still unresolved. The consolidation preserves the controller's decisions and does not claim that simulated player tests establish audible silence. See [test scope](TESTING.md) and [boundary investigation](DEVELOPMENT-HISTORY.md).

Diagnostics are off by default. In Spotify DevTools, set `globalThis.__ALBUM_MODE_DEBUG__ = true`, reproduce, then use `globalThis.__albumModeDebug` for the existing bounded export/marker helpers. Set the flag to `false` afterwards. Review exported track identifiers and history before sharing.

Opening an album records whether Spotify is idle or paused. Once details load, automatic playback rechecks that state and starts only a complete playable album. Navigation cancels the pending automatic start. Reopening the current paused session resumes native playback at its existing position.

## Installer boundaries

`scripts/install.cjs` supports source users with an existing Spicetify installation. `installer/core` is the Rust engine for the download-first GUI; `installer/ui` handles inspection, progress and explicit user actions. Build scripts bundle a checksum-pinned Spicetify distribution. Both paths register the isolated runtime, verify app resolution and preserve other customizations. Package builds and clean-environment diagnostics are separate evidence from real Spotify playback tests.
