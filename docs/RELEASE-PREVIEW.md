# Download, open, listen

This preview adds **Windows 10/11 x64 setup (.exe)** alongside the Mac DMGs and Linux AppImage/DEB packages.

1. Download the package for your computer and open it.
2. Launch Album Mode Installer and click **Install & open Album Mode**.
3. Spotify starts and the album view opens when its navigation is ready.

Git, Node.js, Rust, GitHub accounts and terminal commands are not required by end users. The setup bundles verified Spicetify 2.46.7 and the Windows package includes a WebView2 bootstrapper. First setup still needs internet. Spotify desktop must already be installed, opened and signed in.

## Windows

Use `Album-Mode-0.3.0-preview-windows-x64-setup.exe`. Installation is per-user. The supported Spotify client is the desktop edition from Spotify's website. A Microsoft Store installation receives an explanatory GUI message and compatible-download link; it is not silently replaced. Windows ARM is not included in this x64 preview.

The setup is not Authenticode-signed; Windows may display a publisher/SmartScreen warning. Mac packages are still not Developer ID signed/notarized. Do not disable system security protections.

## Included and verified

- Crates interface, release years, artist search, focused album view and the global Spotify record-icon button.
- Install/open, repair and remove, preserving other Spicetify registrations.
- Isolated `00-runtime` files and a real-CLI test preventing nested build dependencies from becoming the app.
- Applied scripts/styles verification before restart.
- One-time startup request handled by Spotify itself after its navigation is ready, rather than an early OS deep link.
- Windows packaged-binary smoke test with developer tools excluded from PATH; native build, engine and packaging checks on all four build targets.

## Limits

Linux targets native Spotify on Ubuntu 22.04+/Debian 12-class x64 desktops with WebKitGTK 4.1. Flatpak, Snap, Nix and Linux ARM are not supported by this installer preview. Optional ACL permissions require acl/polkit and leave a user access rule after removal.

Simulated Spotify fixtures, native builds and installer smoke tests do not prove actual audio behavior on every system. Album-end silence remains an unresolved runtime limitation. See README and docs/TESTING.md for manual checks.

[Build, package and smoke-test results](https://github.com/micheledeantoni/album-mode/actions/runs/{{BUILD_RUN}}). SHA-256 files are attached for each platform.
