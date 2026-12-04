# Desktop installer

The installer is a Tauri app with local HTML/CSS/JavaScript and a Rust installation engine. End users do not need Git, Node.js or Rust. Those tools are needed only to build or contribute.

## Preview downloads

Version `v0.3.0-preview.1` provides macOS DMGs for Apple Silicon and Intel, Linux x64 AppImage/DEB packages, and a Windows x64 NSIS setup executable. Downloads and SHA-256 files are attached to the [preview release](https://github.com/micheledeantoni/album-mode/releases/tag/v0.3.0-preview.1).

The Mac preview is **not Developer ID signed or notarized**. It is not yet a frictionless public installer: macOS may block it, requiring review in Privacy & Security. Do not disable Gatekeeper. For a production release, configure Developer ID signing and Apple notarization credentials. This cannot be replaced by an installer checkbox.

Linux preview targets native Spotify installations on Ubuntu 22.04+/Debian 12-class systems, with WebKitGTK 4.1 and a desktop session. AppImage may need FUSE; the DEB package declares runtime dependencies. Flatpak, Snap, Nix and Linux ARM are not supported by this installer preview. Spicetify 2.46.7 has no upstream Linux ARM release bundled here.

## Windows download route

Download the `windows-x64-setup.exe`, open it and launch the installed Album Mode Installer. It installs per-user, bundles the verified Windows `spicetify.exe` and helper files, and embeds Microsoft's WebView2 bootstrapper for systems that need the GUI runtime. Git, Node.js and PowerShell commands are not needed by users. The preview is not Authenticode-signed; Windows publisher/SmartScreen prompts are possible.

The supported Spotify edition is the native desktop client from Spotify's website. The Microsoft Store edition is detected and receives GUI guidance and a compatible download link; it is not silently removed/replaced. Windows ARM is not part of this first x64 setup release.

**Install & open Album Mode** also works as the later open/repair action. The apply step suppresses the CLI's automatic restart, verifies the app script, stylesheet and extension, then requests one restart. The installed extension carries a unique opening request; it waits for connected Spotify chrome, navigates to Album Mode, and marks the request consumed only after the actual album view mounts. Ordinary subsequent Spotify launches are not repeatedly redirected. This avoids relying on an OS URL arriving before Spotify is ready.

## What the app does

- Detects a configured Spotify desktop installation, existing Spicetify and its actual configuration root.
- If no Spicetify is found, provisions the bundled version in the installer's user-data directory, including its helper resources. Build-time downloads are pinned to 2.46.7 and checked against the archive SHA-256 from the official release.
- Checks for Spotify preferences; first-time users must open Spotify and sign in first.
- Copies Album Mode into `CustomApps/album-mode/00-runtime`, checks that Spicetify selects that exact directory, and copies its global navigation-button extension, preserving other app files and registrations.
- **Install / update** and **Repair** use the same guarded state machine. A stock Spotify receives `backup apply -n`; an already modified Spotify receives `apply -n` without clearing backups or issuing a global restore.
- Verifies that Spotify's applied app script, styles and launcher contain the newly bundled source before reporting success.
- **Remove** unregisters only Album Mode and its extension, then reapplies. Source files, Spicetify and backups remain so removal does not destroy other customizations.

Repair handles reapplying after supported Spotify updates, not every possible broken Spicetify state. An outdated preprocessing version on an already modified Spotify is reported instead of blindly clearing or replacing the user's backup. Network access is still needed for Spotify's queries and some Spicetify preprocessing; bundling binaries does not make setup fully offline.

## Permissions

On macOS, the guided help opens App Management. Allow **Album Mode Installer**, quit it, reopen it and retry. The app cannot grant itself access to Spotify.app.

On Linux, an optional explicit action requests administrator approval through `pkexec` to add a user-specific `rwX` ACL to one of the canonical native directories `/usr/share/spotify`, `/opt/spotify` or `/usr/lib/spotify`. It requires `acl` and polkit. It does not make the folder writable by everyone and does not run the whole installer as root. The ACL remains after removal and can be revoked by a system administrator. Custom package layouts get setup guidance instead of a broad filesystem change.

## Build

Prerequisites: Rust stable, Node.js 22.13+ or 24+, Python 3, and [Tauri's platform build dependencies](https://v2.tauri.app/start/prerequisites/).

```sh
npm ci
npm run check
npm test
npm ci --prefix installer
python scripts/prepare-installer.py darwin-arm64
cd installer
npm run tauri -- icon app-icon.svg --output src-tauri/icons
npm run tauri -- build --bundles dmg
```

Use `darwin-amd64` for an Intel Mac build or `linux-amd64` and `--bundles appimage,deb` on a Linux x64 build host. The prepare step bundles the four app/launcher files, verified Spicetify binary/helper resources, its MIT license and a provenance file. No Spotify binaries are distributed.

The `Build desktop installers` workflow runs on native Mac Apple Silicon, Mac Intel, Ubuntu 22.04 and Windows runners. It runs JavaScript checks, Rust engine tests, verifies resources and builds uploadable packages plus SHA-256 files. Packages are artifacts first; publication to a release is explicit. Uploaded artifacts are retained for 30 days; published release assets do not have that retention limit.

## Test scope

The Rust engine tests use temporary Spotify trees and a fake CLI runner. They cover first backup/apply, repair without global restore, missing resources, failed apply, stale applied files, unsupported packages and removal preserving other apps. JavaScript tests cover the global button and guided UI states. Native compilation proves package builds, not actual installed Spotify behavior. See [the manual smoke checklist](TESTING.md).

Official references: [Spicetify setup](https://spicetify.app/docs/getting-started), [Tauri distribution](https://v2.tauri.app/distribute/), [Apple app distribution checks](https://support.apple.com/en-us/102445).

## Windows package smoke test

The Windows workflow silently installs the produced NSIS executable into a temporary directory with spaces and runs the installed Rust application in `--diagnose` mode against a temporary Spotify/config fixture. Developer tools are removed from the child process PATH. The report must confirm the packaged resources, the bundled CLI and the expected fixture. This does not patch Spotify, log in or play audio; it does not establish real Spotify listening compatibility.
