## Fixed in preview 2

Fixed the app-directory resolution failure when the developer checkout contains nested `index.js` files (for example Tauri's Node CLI). Spicetify could load that Node binding instead of Album Mode, leaving the global button visible but the route broken. Installation now isolates runtime files under `00-runtime` and verifies the actual native CLI resolution before applying. Added a real-CLI regression on the three build platforms.

A first download-first preview of Album Mode for Spotify desktop.

## Downloads

- Mac Apple Silicon: `darwin-arm64.dmg`
- Mac Intel: `darwin-amd64.dmg`
- Linux x64: `.AppImage` or `.deb`

Download the package for your computer, open the installer and choose **Install / update**. Spotify desktop must already be installed, opened and signed in. Git, Node.js, Rust and a separately installed Spicetify are not required. The installer bundles a SHA-256-verified Spicetify 2.46.7 distribution.

## Included

- Crates interface, release years and a dedicated album listening view.
- Global record-icon button in Spotify's top bar: **Open Album Mode**.
- Guided Install/update, Repair and Remove; other customizations are preserved.
- Verification of the files actually applied to Spotify before showing success.
- Setup/error guidance and a Linux user-specific permission action for supported native Spotify folders.

## Preview limitations

Mac packages are not Developer ID signed or notarized. macOS may block the first launch; review the app in Privacy & Security. App Management permission is separately needed to modify Spotify. Do not disable Gatekeeper.

Linux targets native Spotify on Ubuntu 22.04+/Debian 12-class x64 desktops with WebKitGTK 4.1. For AppImage, allow execution in file properties; FUSE may be required. The DEB package declares dependencies. Flatpak, Snap, Nix and Linux ARM are not supported by this installer preview. Optional ACL permission handling needs polkit and acl and leaves the user access rule in place after removal.

First setup still needs internet for some Spicetify preprocessing. Arbitrary outdated/broken Spicetify backups are reported rather than silently restored. Actual Spotify audio compatibility on every system has not been established; album-end silence remains an unresolved runtime limitation. Native compilation and simulated tests do not prove audible behavior. Linux release packaging also extracts the AppImage and DEB to verify the bundled app sources before publication.

See the README and docs/DISTRIBUTION.md for setup, manual routes and developer instructions. SHA-256 files are attached for the packages.

[Native build and engine tests](https://github.com/micheledeantoni/album-mode/actions/runs/{{BUILD_RUN}}). Source lockfiles pin the dependencies resolved in this build.
