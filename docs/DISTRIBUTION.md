# Download-first distribution

This is the proposed next delivery milestone, not an installer that has already shipped. The current installer still needs Node.js and Spicetify. GitHub's source ZIP is not a double-click installer.

## User route

1. Download **Album Mode for Mac** or **Album Mode for Linux** from GitHub Releases.
2. Open the installer, which detects Spotify and explains what it will change.
3. Choose Install. The installer provisions a pinned compatible Spicetify CLI if missing, copies bundled Album Mode files, registers the app, creates/updates the backup as required, and applies.
4. If the OS requires permission, show the exact setting and offer Retry. Never report success after a failed apply.
5. Open Spotify and navigate to Album Mode. Offer Repair after Spotify updates and Remove to unregister Album Mode while preserving other customizations.

No Git, GitHub account, Node.js, terminal command or developer tooling should be required by the end user. A GitHub account is needed only to file an issue or propose a change.

## Recommended implementation

A small Tauri desktop installer, sharing the installation state machine across systems, with bundled application assets and pinned/checksummed Spicetify binaries for supported architectures. This keeps Node and Git as build-time tools. Start with a macOS DMG containing the installer app and a Linux AppImage; build packages in CI, attach versioned assets and checksums to a release. Add a download link to the README as soon as these assets actually exist.

The initial Linux support should target explicitly verified native Spotify packages; Flatpak, Snap and Nix require separate detection and installation adapters. Unsupported packages should receive clear instructions rather than permissive filesystem changes. On macOS detect both Intel and Apple Silicon and the installed Spotify bundle. Preserve existing Spicetify configuration and other apps, and avoid reapplying from an uncertain backup.

For normal macOS download/open behavior, distribution needs a Developer ID signing certificate and Apple notarization credentials. The app cannot silently grant itself App Management permissions. Do not disable Gatekeeper or tell users to run the entire installer as root. Linux permission prompts should be restricted to the required operation for a supported Spotify package.

## Contributor route

Keep the source repository and [contribution guide](../CONTRIBUTING.md) separate from the user download route. A feature request needs no Git knowledge. Developers can fork, run the mocked tests, apply locally and submit a PR. A developer mode in the listening UI is not required for contributing.

## Release acceptance checks

- Fresh supported Mac/Linux environments with Spotify installed but no Git, Node or Spicetify.
- Both supported CPU architectures; paths containing spaces; different user config roots.
- Existing Spicetify with another custom app; denied OS permission; offline download; interrupted apply; retry.
- Correct progress and error state, no success screen before verification, preservation of other customizations.
- Repair after Spotify update and removal. Separate actual playback/manual smoke tests from installer checks.

Official references: [Spicetify setup](https://spicetify.app/docs/getting-started), [Apple app distribution checks](https://support.apple.com/en-us/102445).
