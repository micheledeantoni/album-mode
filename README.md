# Album Mode

An album-first listening space for Spotify desktop, built as a Spicetify Custom App.

Find an artist, choose a record, and settle into its track list. The listening screen keeps the cover, song titles and release year in focus, with a small sidebar for the artist's previous/next releases and similar albums.

## What it does

- A home with recently listened albums, personal suggestions and adjacent discoveries.
- Artist search with full-length albums in release order, including their years.
- A dedicated listening screen as soon as you select an album.
- Ordered tracks, current-song highlighting, play/pause, volume and album progress.
- Up to three same-artist albums and three similar albums, selected explicitly.

No backend, app build step, external packages, or API keys. Node.js is needed only for the installer and tests; Spotify runs the app itself.

**Status: experimental.** Search and album listening have been manually exercised on macOS. Automated installation and mocked player tests run on macOS, Linux and Windows. These tests do not establish real Spotify playback compatibility on every system. In particular, stopping exactly at the end of an album is still an unresolved runtime issue; do not rely on a guaranteed silent boundary. See [testing and limitations](docs/TESTING.md).

## Download and contribute

The **Crates** interface uses three side-by-side record bins, one lead sleeve per category, charcoal backgrounds and lime accents. On small windows the bins stack vertically; selecting an album opens the focused listening screen.

**A double-click installer has not shipped yet.** The current installation route below requires Node.js and Spicetify. The source ZIP is for manual installation. The planned Mac/Linux download-first installer is described in the [distribution plan](docs/DISTRIBUTION.md).

Want to help? [Suggest an improvement](https://github.com/micheledeantoni/album-mode/issues/new?template=feature_request.yml) without using Git, or follow the [contribution guide](CONTRIBUTING.md) to submit code and pull requests.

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

After Spotify restarts, select **Album Mode** in its navigation. Spotify may still open its normal home first; installing the app does not replace Spotify's startup route.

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

Choose an artist, select an album, and playback starts from its first track. **Back to albums** ends the listening session and restores the native settings changed for that session. Exit Album Mode returns to Spotify. Pause and volume remain available in the bottom bar.

## Where the installer writes

The installer asks `spicetify -c` for the actual configuration file location. It installs `index.js`, `style.css` and `manifest.json` into the adjacent `CustomApps/album-mode` directory, then registers `album-mode` with Spicetify. It preserves unrelated files and other custom apps. Typical paths are:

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
npm run check
npm test
```

No `npm install` is required. GitHub Actions runs syntax and isolated tests on native macOS, Ubuntu and Windows runners with Node.js 22 and 24. The test suite creates fake catalogues, players, settings and installation roots; it never signs into Spotify or plays audio.

- [Test scope and manual smoke checks](docs/TESTING.md)
- [Playback boundary investigation and development history](docs/DEVELOPMENT-HISTORY.md)

Album Mode is an independent project and is not affiliated with Spotify or Spicetify.
