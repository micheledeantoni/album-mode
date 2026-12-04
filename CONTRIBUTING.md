# Contributing to Album Mode

You can suggest an improvement without knowing Git. Open a [feature request](https://github.com/micheledeantoni/album-mode/issues/new?template=feature_request.yml), describe what you want to do, and include a sketch or screenshot if useful. For a problem, use the [bug report](https://github.com/micheledeantoni/album-mode/issues/new?template=bug_report.yml).

## Developer setup

You need Git, Node.js 22.13+ or 24+ and a working Spicetify installation. Fork the repository on GitHub, then:

```sh
git clone https://github.com/YOUR-USERNAME/album-mode.git
cd album-mode
git switch -c your-change
npm ci
# Make your changes, then:
npm run format
npm run build
npm run check
npm test
node scripts/install.cjs
spicetify apply
```

Edit the modules under `src/` for catalogue, session logic and React components, and `style.css` for presentation. See [the source map and host contracts](docs/ARCHITECTURE.md). `npm run build` joins the ordered script fragments into the committed `index.js`; do not edit the generated file directly. All npm packages are development tools. Spotify supplies React at runtime. Re-run the installer and `spicetify apply` to load your changes. Applying restarts Spotify. The development environment previously observed stale installed files after `refresh -a`, so use a full apply when checking a change.

## Pull requests

Push your branch to your fork and open a pull request against `master`. Describe the concrete user-visible change, how you tested it, and any limitations. For UI changes include before/after screenshots. Keep changes focused and preserve explicit album selection, complete-track-list validation, queue preservation and native setting restoration.

CI checks ESLint, formatting, generated-file consistency, React interaction tests and simulated player/installer behavior on macOS, Linux and Windows. Add tests for meaningful catalogue, installer or playback changes. An artificial-player pass is not proof of actual silence or device compatibility; record real Spotify/Spicetify versions for manual playback tests. See [testing](docs/TESTING.md).

Do not commit credentials, account cookies, diagnostic exports containing private information, Spotify binaries, or downloaded third-party installers.

## Desktop installer development

The listening app ships its generated entry point, so installation needs no build step. The optional download-first installer lives in `installer/`: a Tauri shell, local UI and a separately testable Rust engine. See [build instructions](docs/DISTRIBUTION.md). Run `cargo test --manifest-path installer/core/Cargo.toml` for the engine and `npm test` for the UI and launcher. End users do not need these tools.
