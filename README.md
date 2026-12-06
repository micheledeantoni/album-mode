# Album Mode

An album-first listening space for Spotify desktop, built as a Spicetify Custom App.

Find an artist, choose a record, and settle into its track list. The listening screen keeps the cover, song titles and release year in focus, with a small sidebar for the artist's previous/next releases and similar albums.

## What it does

- A home with recently listened albums, personal suggestions and adjacent discoveries.
- Artist search with full-length albums in release order, including their years.
- Album details and tracks without interrupting music; automatic playback when Spotify is idle, with an explicit Play album button while music is playing.
- Save or remove albums from Your Library directly from album details and the listening screen.
- Ordered tracks, current-song highlighting, play/pause, volume and album progress.
- Up to three same-artist albums and three similar albums, selected explicitly.

No backend, app build step or API keys are needed to run Album Mode. The desktop installer bundles its runtime; the manual source installer and tests use Node.js. Spotify runs the custom app itself.

**Status: experimental.** The owner has used the macOS app and downloaded, installed and used the Windows setup. The published Mac Apple Silicon package has also passed isolated native launch/diagnostic checks. Automated installation and mocked player tests run on macOS, Linux and Windows. These tests do not establish real Spotify playback compatibility on every system. In particular, stopping exactly at the end of an album is still an unresolved runtime issue; do not rely on a guaranteed silent boundary. See [testing and limitations](docs/TESTING.md).

## Download: no Git or Node required

Download the [desktop installer preview](https://github.com/micheledeantoni/album-mode/releases/tag/v0.3.0-preview.1), open it, then choose **Install & open Album Mode**. The installer prepares the app and launches Spotify; the album view opens after Spotify finishes loading. It includes Album Mode and Spicetify. Spotify desktop must already be installed and you must have opened it and signed in.

| Your computer | Download |
| --- | --- |
| Mac with Apple Silicon | [Mac Apple Silicon DMG](https://github.com/micheledeantoni/album-mode/releases/download/v0.3.0-preview.1/Album-Mode-0.3.0-preview-darwin-arm64.dmg) |
| Mac with Intel | [Mac Intel DMG](https://github.com/micheledeantoni/album-mode/releases/download/v0.3.0-preview.1/Album-Mode-0.3.0-preview-darwin-amd64.dmg) |
| Windows 10/11 x64 | [Download Windows setup (.exe)](https://github.com/micheledeantoni/album-mode/releases/download/v0.3.0-preview.1/Album-Mode-0.3.0-preview-windows-x64-setup.exe) |
| Linux x64 | [AppImage](https://github.com/micheledeantoni/album-mode/releases/download/v0.3.0-preview.1/Album-Mode-0.3.0-preview-linux-amd64.AppImage) · [Debian/Ubuntu package](https://github.com/micheledeantoni/album-mode/releases/download/v0.3.0-preview.1/Album-Mode-0.3.0-preview-linux-amd64.deb) |

**Mac preview: not notarized.** macOS may block it; review the app in Privacy & Security. App Management permission is separately required to modify Spotify. Production signing needs Apple Developer credentials. Linux preview supports native Spotify packages on the documented system baseline; Flatpak, Snap, Nix and Linux ARM need separate adapters. See [installer behavior, permissions and platform limits](docs/DISTRIBUTION.md).

The installer also offers **Repair** and **Remove**. It preserves other Spicetify customizations. Package checksums are attached to the release. The Windows setup installs for the current user, bundles Spicetify, and provisions WebView2 when needed. It is an unsigned preview and Windows may show a publisher/SmartScreen warning. No GitHub account, Git, Node.js or PowerShell commands are required for the download route.

The **Crates** interface uses three side-by-side record bins, one lead sleeve per category, charcoal backgrounds and lime accents. On small windows the bins stack vertically; selecting an album opens its details, preserving any music already playing.

### Try it as a new Windows user

1. Install the Spotify desktop client from Spotify's website, open it and sign in. The Microsoft Store edition is not supported by this installer preview; the GUI provides a compatible-download link when it detects that edition.
2. Download **Windows setup (.exe)** from the table above and open it. Follow the setup wizard and launch Album Mode Installer from its finish page or Start menu shortcut.
3. Click **Install & open Album Mode**. It finds Spotify, installs the bundled customization, verifies the files and starts Spotify. It waits for Spotify's own navigation before opening the album view; it does not start music automatically.
4. On subsequent use, the same shortcut and **Open Album Mode** action can reapply/repair and open the mode. No source ZIP, Git clone or terminal command is needed.

The setup includes the WebView2 bootstrapper; first-time WebView2 setup and Spicetify preprocessing still need internet. It does not install Spotify for you or silently replace a Microsoft Store installation.

## Contribute

[Suggest an improvement](https://github.com/micheledeantoni/album-mode/issues/new?template=feature_request.yml) without using Git, or follow the [contribution guide](CONTRIBUTING.md) to submit code and pull requests.

## Manual installation / developer route

## Requirements

1. Spotify **desktop**, installed and opened at least once. This does not run in Spotify Web, on mobile, or on its own.
2. [Spicetify](https://spicetify.app/docs/getting-started), installed and configured for your Spotify installation. Run `spicetify -c` to check that the CLI is available.
3. [Node.js 22 or newer](https://nodejs.org/) and [Git](https://git-scm.com/downloads) for the commands below. You can also download the repository ZIP from GitHub and run the installer in its extracted folder without Git.

For platform-specific Spotify paths and write permissions, follow the [Spicetify installation guide](https://spicetify.app/docs/getting-started). Linux distribution packages, Flatpak and Nix have different setup requirements; Album Mode does not change those permissions for you.

## Install on macOS

In Terminal:

```sh
git clone https://github.com/micheledeantoni/album-mode.git
cd album-mode
node scripts/install.cjs
spicetify backup apply
```

If macOS reports `operation not permitted` inside Spotify.app, open **System Settings → Privacy & Security → App Management**, enable the terminal app you are using, then quit and reopen that terminal and retry `spicetify backup apply`.

## Install on Linux

In your terminal, after completing the Spicetify setup for your Spotify package:

```sh
git clone https://github.com/micheledeantoni/album-mode.git
cd album-mode
node scripts/install.cjs
spicetify backup apply
```

Run the installer as your normal user. If Spotify's system files are not writable, resolve that using the instructions for your package in the Spicetify guide; running this installer as root would target the wrong user configuration.

## Install on Windows

In a regular PowerShell terminal, with Node.js, Git and Spicetify on your PATH:

```powershell
git clone https://github.com/micheledeantoni/album-mode.git
cd album-mode
node scripts/install.cjs
spicetify backup apply
```

The installer is JavaScript and needs no PowerShell execution-policy changes. For Spotify installation variants and access-denied errors, use the Windows section of the Spicetify guide.

## Open Album Mode

After Spotify restarts, click the **record icon in the top bar** (tooltip: **Open Album Mode**) or select **Album Mode** in navigation. The button is installed as a global extension, so it remains available in normal Spotify mode. Spotify may still open its normal home first; installing the app does not replace Spotify's startup route.

If needed, after Spotify has fully loaded:

```sh
# macOS
open "spotify:app:album-mode"
```

```sh
# Linux desktop with xdg-utils
xdg-open "spotify:app:album-mode"
```

```powershell
# Windows PowerShell
Start-Process "spotify:app:album-mode"
```

Choose an artist and select an album to inspect its details and track list. If Spotify is paused or idle, the album starts automatically after its details load. If music is already playing, it continues until you choose **Play album**. Opening the currently paused Album Mode album resumes it from its existing position; opening it while playing offers **Go to listening** without restarting it. **Back to albums** lets you browse without ending the listening session or changing playback. Use **Now listening · [album title]** on Home to return to the current album without restarting it, including while paused. After the album ends, this button becomes **View album**. Exit Album Mode returns to Spotify and restores the native settings changed for the session. The standard circular **+** library control saves the displayed album. A green check shows it is saved; clicking it removes the album from Your Library. The control checks Spotify's saved state and does not change playback. Pause and volume remain available in the bottom bar.

## Where the installer writes

The installer asks `spicetify -c` for the actual configuration file location. It installs `index.js`, `style.css` and `manifest.json` into the isolated `CustomApps/album-mode/00-runtime` directory, plus `album-mode-launcher.js` into `Extensions`, then registers the app and launcher with Spicetify. It preserves unrelated files and other custom apps. Typical paths are:

| System | App folder |
| --- | --- |
| macOS / Linux | `~/.config/spicetify/CustomApps/album-mode` |
| Windows | `%APPDATA%\spicetify\CustomApps\album-mode` |

Custom configuration roots are supported. These locations follow the [Spicetify Custom Apps conventions](https://spicetify.app/docs/customization/custom-apps).

Preview the destination without writing files or changing configuration:

```sh
node scripts/install.cjs --dry-run
```

To copy, register and apply in one step after your initial Spicetify backup:

```sh
node scripts/install.cjs --apply
```

Applying restarts Spotify. If applying fails, installed files stay in place so you can resolve the error and retry `spicetify apply`.

## Update

From the cloned repository:

```sh
git pull --ff-only
node scripts/install.cjs
spicetify apply
```

After a Spotify update, Spicetify may require `spicetify backup apply` instead. A restart alone does not copy changed app files. Use `apply`; in the development environment, `refresh -a` once reported success while leaving an old installed route.

## Remove

```sh
spicetify config custom_apps album-mode-
spicetify config extensions album-mode-launcher.js-
spicetify apply
```

You can then delete the `CustomApps/album-mode` folder if you no longer need its source files. Other custom apps remain registered.

## Troubleshooting

| Symptom | Action |
| --- | --- |
| Spicetify command not found | Install Spicetify and reopen the terminal. Check `spicetify -c`. |
| Backup version mismatch | Run `spicetify backup apply`. |
| Old interface after editing/updating | Run the installer again, then `spicetify apply`. |
| Album Mode missing from navigation | Check `spicetify config custom_apps` includes `album-mode`, then apply. |
| macOS denies writing Spotify.app | Allow the invoking terminal in App Management and reopen it. |
| A queue prevents album startup | Clear the explicit Spotify queue yourself; Album Mode preserves it. |
| Search or a shelf is unavailable | The app reports an API error. Spotify's private queries and permissions can change; include versions when reporting a bug. |
| Settings stayed off after a crash/reload | Check autoplay, crossfade, Automix, shuffle and repeat in Spotify. There is no crash-recovery journal yet. |

Release years come from Spotify's date fields. A reissue may show its reissue year; missing dates are omitted rather than guessed. Related albums are adjacent suggestions, not a guarantee of new-to-you music. Recent history covers only the last 50 played tracks and does not imply full-album completion.

## Development and tests

```sh
npm ci
npm run check
npm test
```

Development tools are installed with `npm ci`; downloaded installers and manual source installation need none of these packages. Edit the modules in `src/`, run `npm run format` and `npm run build`, then run the checks. The generated `index.js` is committed so installation keeps working without a build. See [the architecture guide](docs/ARCHITECTURE.md). GitHub Actions runs lint, formatting, generated-file consistency and isolated tests on native macOS, Ubuntu and Windows runners with Node.js 22 and 24. The test suite creates fake catalogues, players, settings and installation roots; it never signs into Spotify or plays audio.

- [Test scope and manual smoke checks](docs/TESTING.md)
- [Observed validation results, 2026-12-04](docs/VALIDATION-2026-12-04.md)
- [Playback boundary investigation and development history](docs/DEVELOPMENT-HISTORY.md)

Album Mode is an independent project and is not affiliated with Spotify or Spicetify.

### App-resolution fix (preview 2)

Spicetify 2.46.7 searches nested app directories before using the root `index.js`. A development checkout containing installer tools can therefore select Tauri's Node binding rather than Album Mode. Installation now uses a reserved `00-runtime` directory and checks `spicetify path -a album-mode` before applying. Do not copy developer dependencies into `00-runtime`. A real-CLI regression test reproduces and checks this case without touching an installed Spotify.
