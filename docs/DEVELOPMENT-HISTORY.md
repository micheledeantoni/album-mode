> Historical investigation notes. This file preserves earlier implementation descriptions and test protocols; it is not the current setup guide. For current structure use [Architecture](ARCHITECTURE.md), for installation use the [README](../README.md), and for compatibility use [Testing](TESTING.md). The unresolved real-playback boundary findings below still apply. Diagnostics now require `globalThis.__ALBUM_MODE_DEBUG__ = true` before reproducing a problem; set it to `false` afterwards. Exports can contain listening history: review them before sharing.

# Album Mode — intentional listening

A Spicetify Custom App. No backend, catalogue service, build step, or added dependencies.

## Implementation

`index.js` separates catalogue/recommendations (`AlbumModeCatalog`), playback (`createAlbumSession` and the route-independent runtime), and React components. The existing Spotify Home album discovery remains, capped at 18 albums. Completion offers at most three artist journey cards and six related albums. Selecting any card explicitly starts another session.

A session loads the entire ordered track list, snapshots native preferences, verifies autoplay/crossfade/Automix are off, and starts a finite context containing exactly those tracks. Explicit queue entries are preserved: a non-empty queue blocks startup. While listening, local queue insertion commands are prevented and an unexpected queue update stops the session. Shuffle/repeat are also saved and disabled. Pause, resume, and volume remain Spotify controls.

## Album boundary failures: investigation

Two real Spotify boundary tests have failed. **This issue is unresolved.**

The second excerpt shows pause execution at 15:11:33.748, pause confirmation at 15:11:33.862, settings restoration at 15:11:34.063–.068, and `interrupted` at 15:11:34.069. During these events the player reported track `spotify:track:786ymAh5BmHoIpvjyrvjXk` in context `spotify:album:7AJPV0L05IyIBid97AvwVD`.

[Spotify identifies that track as Goodbye To A World](https://open.spotify.com/track/786ymAh5BmHoIpvjyrvjXk); [the selected album's Spotify embed lists it as track 12, the final track on Worlds](https://open.spotify.com/embed/album/7AJPV0L05IyIBid97AvwVD). This is catalogue evidence, not proof of what `getAlbum` returned to this controller in that session. The excerpt therefore does not identify the later leaked track or prove it had started before pause. The next export must establish that.

`interrupted` is assigned by `finish(false, reason)`; a successful pause does not choose that classification. Given this code, possibilities are an unacknowledged first track/startup timeout, sequence mismatch while the recognized index was not final, queue detection/failure, mode/setting correction, unavailable final-track timing, or a manual stop retry. The missing `boundary detection.reason`, loaded sequence, recognized index, and `finalDetected` distinguish these. A state can report the real final URI while the session's last recognized index is earlier: the order guard tests a jump before updating the index or running final detection. That case has a regression reproducer; it has **not** been established as the runtime cause.

Seeking inside an already acknowledged final track changes progress, not the logical sequence index, in local tests. It can affect the duration/end-reset heuristics. Jumping straight to the final track, rapidly skipping multiple tracks between observed states, missing initial track acknowledgement, or a playback-ID change while seeking can instead take a different classification path. These cases must not be conflated with a natural end. The export records the resolved/recognized indices and previous/current playback IDs rather than assuming a seek is harmless.

The trace also exposed a concrete lifecycle defect: after one pause acknowledgement the controller removed its guards and restored preferences before publishing completion/interruption. Re-enabling autoplay/repeat can permit later continuation; there is no evidence here that the settings setters themselves issued a resume. A one-time paused-state check cannot establish continued silence. The React completion view also previously released the controller on any playing state, which could mistake an unsolicited resume for permission.

The controller now uses the album's actual finite sequence, position-tagged track UIDs, and playback IDs. Any unexpected track, wraparound, or context-state change triggers pause, including another album by the same artist. A native `action: play` command explicitly releases the session; a context-state update alone never does. The final-track Next command is intercepted before Spotify advances. The duration timer and 250 ms monitor remain fallback mechanisms, alongside song/playpause/progress and native queue events.

Native autoplay is disabled **before** play, verified by readback, and also suppressed in the session's playback-context metadata. Crossfade and Automix are disabled and verified before play. Setting subscriptions stop a session if any protected preference becomes unsafe. Missing settings/queue/native APIs, failed reads/writes, or failed verification block startup; there is no reactive-only fallback. Failed preparation restores snapshots without starting or pausing existing playback. A play attempt that fails is paused before settings are restored.

After a confirmed stop the controller now keeps settings off and keeps event guards in place in both completed and interrupted states. It removes the fallback poll/deadline rather than adding another timer. An unsolicited playing update is paused again; this is a containment mechanism, not proof that no audio leaked. Only an explicit native play command, an explicit resume after stopping, Leave/Back to albums, or failed preparation releases the settings. A new Album Mode selection retains protection with the original snapshot. Release removes listeners/subscriptions and restores preferences; simply showing the completion view does neither. A failed pause keeps prevention in place and shows an error; it never publishes completion. Failed setting restoration retains the snapshot and can be retried with **Leave Album Mode**. Starts wait for pending restoration. Navigating away from the custom app keeps the active guard running.

## Native API evidence

Inspected the installed Spotify bundles on 2026-12-01:

- `xpui-modules.js`, `sK`/`oG`: `getSettingsAPI().autoPlay.getValue/setValue/subValue`, backed by product-state key `autoplay`. The desktop settings page uses the same setting object. This is separate from the read-only capability preference `app.player.autoplay`.
- `sn`: `SettingsAPI.playback.audioCrossfade` and `.autoMix`, each exposing `getValue/setValue/subValue`. Crossfade may use backend settings or preference `audio.crossfade_v2`; the high-level object selects the appropriate implementation. Automix uses `audio.automix`. Crossfade duration is left untouched, so restoring the enable flag preserves the original duration.
- `xpui-routes-artist.js`: native discography context supplies `metadata: {"disable-autoplay": "true"}`. `Ix` in `xpui-modules.js` serializes context metadata and explicit `pages[].items` via `IU`/`Iw`. `IF` supports `skipTo`, `seekTo`, `shuffle`, `repeat`, and `alwaysPlaySomething`.
- Native `PlayerAPI.getQueue()` exposes `{current, queued, nextUp}`. `getEvents()` emits cancelable `action` and `queue_action` events plus `queue_update`. `emitPlaySync` emits `action: "play"` for a native play command; it is not the same thing as an autoplay context-state transition. Local `add`, `insert`, and `reorder` queue commands can be canceled before dispatch. No queue clear/rebuild is performed.
- Native end-of-track sleep timer was re-examined: `PlayerAPI.setSleepTimer(7)` maps to `{endOfTrack: true}` (`0` clears it); `getState().sleepTimer` and `getCapabilities().canUseSleepTimer` expose state/support. In the installed `Ag.handleEndOfTrackSleepTimer`, the client waits for the monitored URI to change, then `sleepTimerEnd()` clears the timer and sends pause. The RPC might have additional engine behavior, but the inspected client fallback does not establish an atomic stop before next-track audio. It is not enabled by this revision and no new end timer was added. Spotify publicly describes [an end-of-track sleep timer](https://newsroom.spotify.com/2022-08-02/how-to-make-spotifys-sleep-timer-part-of-any-bedtime-routine/); that is not a guarantee for this desktop/private API.
- No verified atomic end-of-queue/stop-after-album method was found in the exposed native PlayerAPI. Supplying explicit context pages establishes the requested sequence, not that Spotify honored it: queue `current`, `nextUp`, and track `provider` must be checked at runtime. Spotify carries context URI separately from current track identity/provider, so an unchanged album context does not prove the playing item belongs to that album.

Spotify documents that [crossfade overlaps tracks and Automix changes transitions](https://support.spotify.com/nz/article/tracks-transitions/), and that these controls have Spotify Connect limitations. These private APIs are version-dependent; finding them in source establishes the call shape, not their audible runtime correctness.

## Verification status and remaining limitations

**Both reported runtime tests failed. This diagnostic/lifecycle revision has not passed a real Spotify natural-end test. Mocked regressions are not evidence of audible silence.**

Native settings readback and context metadata are preventive mechanisms, but whether Spotify honors them through the final boundary must be verified on the target client. The reactive fallback can still be late if native prevention fails. Spotify Connect/remote clients, other extensions, another device adding a track just as it starts, and renderer throttling remain unverified. A detected remote queue update pauses the session; it cannot retroactively prevent already-rendered audio. Any leaked audio is a failure, even if a subsequent pause succeeds.

Existing explicit queues block startup instead of being deleted or restored lossily. Local queue additions are rejected while listening. Leave Album Mode to edit the queue. An explicit native play command releases the session; commands from other extensions may be indistinguishable from deliberate user selection. Remote context changes without such a command are stopped rather than assumed deliberate. Use Leave Album Mode before switching playback on a remote device.

The finite context retains its `disable-autoplay` metadata until Spotify receives another explicit playback selection; restoring global settings does not replace the paused context or start music. The final track may stay selected and paused. Preference restoration works while this controller is alive; forcibly quitting/reloading/crashing Spotify mid-session can leave the temporary native settings off. There is no crash-recovery journal yet: check the three settings manually after such an interruption. This does not constitute a proven zero-spillover guarantee.

## Temporary diagnostics

Logs default on with prefix `[AlbumMode]`. Records are copied immediately (not mutable DevTools references) and contain current and recognized/final track URIs, resolved/recognized indices, provider and album identity, wrapper/native state, progress/duration, buffering/paused state, playback IDs, queued and next-up items, boundary reasons, and setting changes. Native `update` and `seek` events are observed without a new timer. A bounded 400-record buffer supports export; it is temporary evidence, not an external database. A long run may discard early startup records, so use Preserve log too. No tokens or account identifiers are exported.

After applying/reloading this revision and starting a session, these console commands are available:

```js
// Check exactly which track sequence this session loaded and its last recognized index.
JSON.parse(globalThis.__albumModeDebug.export()).session

// Mark a natural-end test, or mark immediately before a separate seek test.
globalThis.__albumModeDebug.mark("natural end; no seeking")

// After the boundary, wait 30 seconds without choosing anything, then copy evidence.
copy(globalThis.__albumModeDebug.export())
```

`copy` is the DevTools clipboard helper. If unavailable, run `console.log(globalThis.__albumModeDebug.export())` and save the text. Capture **before** choosing Back/Leave or starting another session; otherwise the session's original loaded sequence may be cleared/replaced. The export must say `revision: "boundary-investigation-3"`. Old applied copies will not have this helper.

Disable temporary collection/logging with `globalThis.__ALBUM_MODE_DEBUG__ = false`. The helper is read-only except for adding diagnostic markers; it does not play, pause, seek, change preferences, or arm a sleep timer.

## GraphQL evidence

Inspected the installed Spotify client on 2026-12-01, rather than inventing query parameters or response paths:

- `/Applications/Spotify.app/Contents/Resources/Apps/xpui/xpui-modules.js`: `getAlbum` uses `{uri, locale, offset, limit}`; `data.albumUnion.tracksV2.items[].track`, `tracksV2.totalCount`. The native album adapter uses `artists.items`, `coverArt.sources`, and `date`. Pagination is bounded; incomplete/unavailable tracks fail before playback changes.
- `xpui-routes-artist.js`: `queryArtistDiscographyAlbums` uses `{uri, offset, limit, order}`. Native artist code reads `data.artistUnion.discography.albums.items`; the native release-group adapter reads `group.releases.items[0]`. The artist page also reads `albums.totalCount`.
- `xpui-modules.js`: the order enum includes `DateAsc = "DATE_ASC"`. Discography pages are fetched sequentially, up to 1,000 release groups. If incomplete, the section reports unavailability instead of asserting chronological neighbours.
- `xpui-modules.js`: `similarAlbumsBasedOnThisTrack` reads `data.seoRecommendedTrackAlbum.items[].data`. This app uses the user-validated `{uri, limit}` parameters, with the first album track as a modular seed. Results retain native order after filtering.

Definitions can be lazy-loaded by Spotify. If a definition is absent, its section reports unavailability; no persisted query hashes are hardcoded. Opening an artist's discography in Spotify may load the artist query. APIs/response changes and rate limits fail gracefully without automatic retries.

Artist journey selects a non-special edition within each Spotify release group when available, filters known singles/EPs/compilations, uses date fields, and omits unknown adjacency. Title markers identify remastered/deluxe/anniversary/expanded/live editions heuristically; the catalogue does not guarantee original-release dates or complete edition classification. Albums with indistinguishable titles/dates can remain ambiguous. Latest is omitted if already used as next or current. Related albums require explicit album type and known artists, excluding all artists credited on the current album.

Player reference: [Spicetify Player API](https://spicetify.app/docs/development/api-wrapper/methods/player). The installed wrapper discards setter/pause promises, so the controller uses the same underlying `Player.origin` methods when available to await command completion.

## Local checks

```sh
node --check index.js
node --test tests/album-mode.test.cjs
git diff --check
```

Tests use an isolated mocked player and GraphQL responses. They do not prove Spotify event timing, actual silence, GraphQL server compatibility, or audible track order.

## Short manual boundary verification

Apply/reload this Custom App using your existing Spicetify workflow. Record Spotify/Spicetify versions and output device; keep the developer console open with Preserve log and filter `[AlbumMode]`.

1. On the local desktop player, enable autoplay, crossfade (with a nonzero duration), and Automix. Note shuffle/repeat too. With an empty explicit queue, start a short album. Confirm logs show all three settings protected **before** native playback preparation, and inspect Spotify settings to confirm they are off.
2. After starting, run the session-inspection and marker commands above. On Worlds, check that the loaded last track is `spotify:track:786ymAh5BmHoIpvjyrvjXk` and that final-track detection occurs when it is reached. Let the album end naturally. Confirm the full final track, silence immediately afterward, paused Spotify, the correct completion view, and no new song for at least 30 seconds. Save final-track/boundary/pause logs. Any audible next-track fragment fails, even if it is by the same artist or quickly paused. Seeking near the end is supplementary, not a substitute for this test.
3. In a separate run, mark `"seek test; final track already acknowledged"` before seeking within the final track; inspect `finalDetected`/index first. Keep this export separate from the natural-end run. Also test a one-track album, pause/resume/seek backward, and minimizing Spotify near the boundary. Confirm a mid-track pause does not complete the album. Check a multi-disc album and repeated track URI if available.
4. Add an explicit queue entry before starting: startup must refuse and preserve it. Clear it manually, start a session, then try local Add to queue: it must be prevented. If another device can add remotely, verify the session stops on the queue update and check for leaked audio.
5. After completion, confirm settings stay off until an explicit choice; do not press anything during the 30-second silence observation. Export the trace. Then choose Leave/Back to albums and confirm original autoplay/crossfade/Automix and shuffle/repeat are restored. Confirm ordinary Spotify playback from a fresh native selection behaves normally. During a session, deliberately select another album in Spotify and confirm an explicit play-command log releases the session. Test Connect separately; do not infer support from the local test.
6. If startup reports an unavailable/failed native API, verify no new album starts and original settings remain. If stopping/restoration fails, retain logs and use Stop playback / Leave Album Mode to retry. Check preferences manually after any forced reload or crash.

This issue remains **runtime verification pending** until the natural-end tests pass with no spillover. No unrelated recommendation or design work is included in this boundary revision.

## Immersive interface

This UI revision does not modify the catalogue, boundary controller, runtime, or diagnostics. Explicit Exit uses the existing session exit method; route unmount only cleans up the presentation, preserving the existing route-independent session behavior. If Exit is chosen during an album start, the shell is restored immediately and the existing exit method runs when that pending start settles. No new playback restrictions are added. Boundary runtime verification remains postponed.

The native Spotify interface was inspected through its accessibility tree/screenshot: global navigation/search, left library, right queue panel, and bottom player were present around the app. Reading the detached DevTools DOM through the available UI bridge was unsuccessful. The installed `xpui-snapshot.css` establishes the layout's named grid areas, but its generated class names are not used in the implementation.

Instead, activation inspects the **live DOM** starting from the app's own mount element. It locates the actual `main-view` grid item and checks its parent is a grid. It marks sibling items only when their computed grid area matches the installed layout's `global-nav`, `left-sidebar`, `right-sidebar`, `now-playing-bar`, or `top-banner`. Navigation and bottom-bar matches are required before anything is hidden. An unfamiliar shell falls back to the normal visible Spotify interface. No guessed native selectors, native DOM deletion, persistent sidebar setting changes, or full-screen API calls are used.

A body-level React portal supplies the full-window app. `body.album-mode-immersive` scopes native hiding to those inspected elements. Cleanup restores their previous inert/class state and removes the portal, Escape listener, and body class. Native pane sizes and preferences are untouched. A 40 px top strip reserves space for the actual macOS window controls and provides a drag region. Exit is outside the scrolling content and restores the shell before attempting navigation, so a failed route change does not trap the listener. Escape provides the same exit.

The minimal player displays native/current album metadata, or the selected album when matching session data is available. Track number/count are shown only against the known album sequence. Album progress requires every track's duration, a matching current item/context, valid position/duration, and no buffering; it is omitted otherwise. Progress is read-only. Play/pause and volume forward explicit listener actions to the existing native player APIs. UI polling/listeners are removed on unmount. No shuffle, repeat, skip, queue, autoplay, or seek controls are shown.

### Manual interface verification

Run `node --test tests/*.test.cjs`, `node --check index.js`, and `git diff --check`. Apply/reload through your normal Spicetify workflow, then:

1. Open Album Mode. Verify both sidebars, library/playlist/podcast navigation, native search/navigation, and native bottom bar disappear. Verify covers, titles, artists and the existing finite discovery sections remain, with the minimal bar pinned below their own scroll area.
2. In a normal macOS window, test close/minimize/zoom controls and dragging from the top strip. Check native full-screen and restored window modes without changing Spotify's full-screen preference through the app.
3. Resize to a narrow window and scroll to the final recommendation. Exit, play/pause, and volume must remain reachable by mouse and keyboard. Tab focus must not enter hidden Spotify controls. Verify visible focus rings.
4. Check current album artwork/title/artist, track number/count during an existing session, and play/pause/volume. Confirm album progress is hidden when durations are missing, buffering, or current playback does not match the session. Do not treat a UI progress value as boundary verification.
5. Click Exit Album Mode, then reopen. Repeat using Escape, route navigation/unmount, and Exit during a pending start. Verify Spotify returns with the previous sidebar/queue visibility and panel sizes; the body class/portal are gone. Repeat several times to check for duplicate handlers. If History navigation is unavailable, Exit must still reveal native controls.
6. In DevTools, verify immersive mode has `document.body.classList.contains('album-mode-immersive') === true` and marked native regions have the expected computed grid areas. After Exit/unmount it must be false, with no `.album-mode-portal` or newly retained `.album-mode-native-chrome` markers. On an unsupported layout, native Spotify must remain visible and a fallback message appears.

The UI additions pass local lifecycle/progress checks. The new applied layout, macOS traffic lights/dragging, and actual player controls still require the manual Spotify verification above; inspecting the old interface is not verification of the new layout. No album-end runtime success is claimed.

## Home and artist search — 2026-12-04

The home now has three finite shelves (up to six albums each):

- **Recently listened**: unique full-length albums from Spotify's last 50 played tracks, in most-recent-track order. This does not claim whole-album completion.
- **Albums you might like**: albums from the existing Spotify Home query, excluding those shown in recent history.
- **A little further afield**: the existing related-album query seeded by the first track of the most recent album (or first Home album if history is unavailable), excluding the seed's artists and albums already shown. The seed is identified in the description. This is adjacent discovery, not a novelty or unfamiliarity guarantee.

Search waits 350 ms after typing at least two characters and requests up to eight artists. Choosing an artist replaces the shelves with their full-length albums, paginated in batches of 50 (bounded to 1,000 releases). Editing the search cancels stale UI results; Back to home clears the selection. Singles and compilations are filtered out. No playback begins until an album is explicitly selected. Home stays mounted across session completion to preserve search and avoid refetching.

New data access uses `Spicetify.CosmosAsync.get` with Spotify Web API paths `/search?type=artist`, `/artists/{id}/albums?include_groups=album`, and `/me/player/recently-played`. Results are normalized into the existing album-card shape. Access depends on the desktop session's API permissions; unavailable/forbidden/rate-limited sources show a section-level message and do not manufacture fallback history. Other shelves remain usable. No API credentials, backend, or dependencies were added.

Validation: `node --check index.js`, `node --test tests/*.test.cjs`, `git diff --check`. New catalogue tests cover history order and filtering, search escaping, artist pagination and missing/denied history. Real-client access, layout and search interaction still need a Spotify smoke test after applying. The playback boundary controller is unchanged and its previously documented natural-end verification remains outstanding.

## Song titles, native artist search and visual revision — 2026-12-04

The playback bar now prefers the current track's catalogue name or native title metadata instead of the album name. Active and completed sessions display the ordered track list with durations and an event-driven current-track highlight. Track rows do not issue skip commands.

Artist search and discography no longer use the public Web API. They use native GraphQL `searchArtists` (`searchTerm`, `offset`, `limit`; response `searchV2.artists.items[].data`) and `queryArtistDiscographyAlbums` (release groups). The response adapter and query signatures were inspected in the installed Spotify 1.3.12.2781 search/artist bundles. Native definitions take precedence; version-specific fallback definitions allow searching before Spotify lazy-loads its search/artist routes. Unlike the earlier revision, this deliberately includes persisted hashes obtained from those installed bundles. They may need updating after a Spotify update. API errors remain visible; no automatic retries. History still uses the Web API and may be unavailable independently.

Presentation uses a warm dark background, a larger serif introduction, numbered shelves, framed album covers and a distinct listening panel. No generated image assets or additional dependencies. Syntax, whitespace and 44 mocked regressions pass; actual search server compatibility and visual rendering still require the installed-client smoke test.

## Dedicated listening view — 2026-12-04

Selecting any album immediately replaces the visible discovery home with a focused listening layout, including during catalogue preparation. Changing albums resets the app scroll position and focuses the album heading. The home remains mounted and hidden to retain artist-search state. Failed preparation removes the pending selection and displays the error with the existing session or home.

The main column contains cover, album identity, session controls and the ordered track list. A compact sidebar is available during listening and after completion: up to three other albums from the first credited artist's native discography, and up to three related albums from the existing related-album query. Selecting a sidebar item explicitly starts another album. No automatic transitions were added. Back to albums uses the existing session exit (stops playback and restores preferences). At narrow widths the sidebar moves below the tracks.

Validation: syntax, diff whitespace and 47 mocked tests, including immediate pending view, active/completed layout and failure/home visibility. These checks do not verify actual Spotify rendering. Apply via `spicetify apply` from an authorized terminal; `refresh -a` previously reported success without updating the installed route in this environment.
