# Testing and compatibility

## Automated environments

The `Cross-platform checks` GitHub Actions workflow runs the same suite on `macos-latest`, `ubuntu-latest` and `windows-latest`, each with Node.js 22 and 24. These are native hosted OS runners with artificial Spicetify/Spotify dependencies, not three running Spotify clients.

Installation tests create fresh temporary directories containing spaces. They check the copied runtime assets byte for byte, custom config roots, macOS/Linux/Windows path rules, repeat installations, preservation of other apps, dry runs, missing assets and registration/apply failures. The fake Spicetify runner records CLI arguments and deliberately injects errors. It does not validate the real CLI's permissions, native UI or Spotify packaging.

Player tests run in isolated JavaScript VM contexts with fake GraphQL catalogues, settings, queues, events and clocks. They exercise sequence order, boundaries, failures, explicit queue preservation, preference restoration and diagnostics. UI tests inspect element trees and layout activation with simulated DOM surfaces. They do not measure real layout, renderer timing, network permissions, audio output or accessibility in the installed app.

Local command:

```sh
npm run check
npm test
```

No extra packages or Docker daemon are needed.

## Real-client evidence

The owner has confirmed working artist search, album selection and the listening interface on macOS using Spotify 1.3.12.2781 and Spicetify 2.46.7. This is a limited manual observation, not an exhaustive compatibility certification. Linux and Windows real-client playback have not been verified. New year labels and chronological navigation need the next manual smoke check.

**Album-end containment remains unresolved in real playback.** Earlier natural-end tests failed. Mocked passes cannot demonstrate no audible spillover. Settings prevention and reactive pause guards are containment measures, not a guarantee of an atomic stop. Native definitions and the fallback persisted query hashes are version dependent.

## Manual smoke test for each OS

1. Record OS, Spotify and Spicetify versions and output device. Complete Spicetify setup for the actual Spotify package.
2. Install into the active config root, apply, and check Album Mode opens from native navigation. Verify Exit restores native controls.
3. Search for an artist, choose a result, and check only albums appear, ordered by release date with known years. Check a reissue and an album with missing date metadata.
4. Scroll down, select an album, and check the focused screen starts at its top immediately. Check its tracks and currently playing song title against Spotify.
5. Check same-artist and similar-album suggestions load independently. Selecting either starts that album explicitly from its first track. Check narrow-window layout.
6. Check play/pause, volume and Back to albums. Confirm native autoplay/crossfade/Automix/shuffle/repeat settings return to their prior values on explicit exit.
7. Complete the separate natural-end protocol in DEVELOPMENT-HISTORY.md. Let the final track play naturally; capture diagnostics before exiting. Any audible following-track fragment is a failure even if it is quickly paused. Do not equate seeking near the end with natural-end verification.
8. Check updating, reapplying after a Spotify update, and removal. Repeat Connect/remote-device tests separately; local playback does not establish remote support.

Report failures with versions, installation type, the visible error and reproducible steps. Never include tokens, cookies or account secrets in a public issue.

## Installer preview validation

The desktop-installer workflow additionally compiles native Mac Apple Silicon, Mac Intel and Linux x64 packages. The Rust core uses temporary source/config/Spotify directories and an injected CLI runner, never the tester's real Spotify. The guided UI tests exercise inspection, disabled controls during work, progress, failure recovery and explicit removal confirmation. The global extension tests check idempotent registration and routing without playback commands.

Before calling the installer generally supported, manually test downloaded packages on clean supported computers without Git/Node/Spicetify. Include Mac downloaded-app checks and App Management, Linux native-folder access with polkit/ACLs, denied permissions, missing preferences, offline preprocessing, existing customizations, stale backups and repair after an update. First preview binaries are not a production signing/notarization or Spotify compatibility certification.
