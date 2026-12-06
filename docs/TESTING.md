# Testing and compatibility

## Automated environments

The `Cross-platform checks` GitHub Actions workflow runs the same suite on `macos-latest`, `ubuntu-latest` and `windows-latest`, each with Node.js 22 and 24. These are native hosted OS runners with artificial Spicetify/Spotify dependencies, not three running Spotify clients.

Installation tests create fresh temporary directories containing spaces. They check the copied runtime assets byte for byte, custom config roots, macOS/Linux/Windows path rules, repeat installations, preservation of other apps, dry runs, missing assets and registration/apply failures. The fake Spicetify runner records CLI arguments and deliberately injects errors. It does not validate the real CLI's permissions, native UI or Spotify packaging.

Player tests run in isolated JavaScript VM contexts with fake GraphQL catalogues, settings, queues, events and clocks. They exercise sequence order, boundaries, failures, explicit queue preservation, preference restoration and diagnostics. Listening-view tests mount real React components in jsdom and exercise click-to-focus, track visibility, completion, search persistence, stale search responses, startup failures, pending exit and effect cleanup. Separate small tests inspect album-card element trees and activate immersion against a simulated Spotify shell. They do not measure real layout, renderer timing, network permissions, audio output or accessibility in the installed app.

Local command:

```sh
npm ci
npm run check
npm test
```

The lockfile pins development packages. No Docker daemon is needed. `npm run check` verifies that the generated app matches `src/`, runs ESLint against the complete deployed script and tooling, and checks source/CSS formatting. After source edits run `npm run format` then `npm run build`.

## Real-client evidence

The owner has confirmed artist search, album selection and the listening interface on macOS, and has downloaded/installed/used the Windows release successfully. This is limited owner testing, not an exhaustive compatibility certification. Linux real-client playback is not verified.

The published Mac Apple Silicon 0.3.0 DMG has additionally been checksum-checked, mounted read-only, copied to a temporary install location and launched through macOS Launch Services in diagnostic mode. Its bundled CLI ran with Git/Node excluded from PATH; the app handled valid, missing-preferences and missing-Spotify fixtures. On the owner's Mac the app selected the already installed Spicetify, which is explicitly recorded. The automated Mac smoke checks require the bundled CLI on fresh hosted Mac runners. See [the dated validation record](VALIDATION-2026-12-04.md).

**Album-end containment remains unresolved in real playback.** Earlier natural-end tests failed. Mocked passes cannot demonstrate no audible spillover. Settings prevention and reactive pause guards are containment measures, not a guarantee of an atomic stop. Native definitions and the fallback persisted query hashes are version dependent.

## Manual smoke test for each OS

1. Record OS, Spotify and Spicetify versions and output device. Complete Spicetify setup for the actual Spotify package.
2. Install into the active config root, apply, and check Album Mode opens from native navigation. Verify Exit restores native controls.
3. Search for an artist, choose a result, and check only albums appear, ordered by release date with known years. Check a reissue and an album with missing date metadata.
4. Scroll down, select an album, and check the focused screen starts at its top immediately. Check its tracks and currently playing song title against Spotify.
5. Check same-artist and similar-album suggestions load independently. Selecting either starts that album explicitly from its first track. Check narrow-window layout.
6. Check play/pause and volume. Use Back to albums and Now listening to move between discovery and the listening screen: playback must continue without restarting, paused playback must stay paused, and each view must retain its scroll position and discovery search. Let a track change while browsing, then return and confirm the current track is correct. Start a different album and check Now listening follows that album. After completion, View album must reopen the finished album without playing it. Confirm native autoplay/crossfade/Automix/shuffle/repeat settings stay protected while browsing and return to their prior values on Exit Album Mode.
7. Complete the separate natural-end protocol in DEVELOPMENT-HISTORY.md. Let the final track play naturally; capture diagnostics before exiting. Any audible following-track fragment is a failure even if it is quickly paused. Do not equate seeking near the end with natural-end verification.
8. Check updating, reapplying after a Spotify update, and removal. Repeat Connect/remote-device tests separately; local playback does not establish remote support.

Report failures with versions, installation type, the visible error and reproducible steps. Never include tokens, cookies or account secrets in a public issue.

## Installer preview validation

The desktop-installer workflow additionally compiles native Mac Apple Silicon, Mac Intel, Linux x64 and Windows x64 packages. The Rust core uses temporary source/config/Spotify directories and an injected CLI runner, never the tester's real Spotify. The guided UI tests exercise inspection, disabled controls during work, progress, failure recovery and explicit removal confirmation. The global extension tests check idempotent registration and routing without playback commands.

Before calling the installer generally supported, manually test downloaded packages on clean supported computers without Git/Node/Spicetify. Include Mac downloaded-app checks and App Management, Linux native-folder access with polkit/ACLs, denied permissions, missing preferences, offline preprocessing, existing customizations, stale backups and repair after an update. First preview binaries are not a production signing/notarization or Spotify compatibility certification.

## Repeatable Mac package check

After preparing/building and collecting the DMG:

```sh
python scripts/smoke-macos.py darwin-arm64
```

Use `darwin-amd64` on Intel. To test an already published package, pass `--package /absolute/path/to/package.dmg`. On a local Mac which already has Spicetify, `--allow-existing-cli` records that the app reused the installed CLI; it must not be used by clean-environment CI. The script runs the shipped CLI separately in both cases. It uses Launch Services, matching normal `.app` launching, rather than invoking `Contents/MacOS` directly. No real Spotify patch, playback, login or removal is performed.

This check does not exercise browser quarantine/Gatekeeper approval, App Management permission grants, or a full install/remove cycle against the owner's Spotify. These remain explicit manual checks.

## Further afield basis picker

Check the initial recent/suggested-album fallback, Change groups, artwork, artist labels and the selected check. Select another basis while playing and paused: only Further afield should refresh, with no start/pause/seek or queue/settings changes. Return from the listening screen and artist search; the basis must remain selected. Test slow overlapping responses, failed loads and Retry, no choices, duplicate choices and a late-arriving default after a manual selection. Check Escape closes only the picker, outside clicks dismiss it, focus returns to Change after choosing, and the popup fits above/below the row and scrolls on short/narrow windows.
