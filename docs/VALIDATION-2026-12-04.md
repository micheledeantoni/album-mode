# Validation record — 2026-12-04

This record separates observations from simulations. It is not a compatibility or security certification.

| Area | Evidence | What remains open |
| --- | --- | --- |
| Windows | Owner downloaded the 0.3.0 setup, installed and used the app; native CI installs NSIS and exercises the packaged app/embedded CLI against a disposable Spotify fixture without developer tools on PATH | Broader Spotify editions/devices; real end-of-album audio |
| Mac listening interface | Owner has used the app, search, album selection and native entry button; applied scripts/styles were checked after the directory-resolution fix | Full installer/remove cycle against real Spotify; first-download OS approvals |
| Mac Apple Silicon installer | The published 0.3.0 DMG was checksum-checked, copied out of its image and launched on the owner's Mac through Launch Services. Its normal graphical installer also rendered successfully, detected the owner's actual Spotify and showed the enabled Open Album Mode action. Valid, missing-preferences and missing-Spotify diagnostic cases passed | This local Mac already has Spicetify; the app reused it. The bundled CLI was separately executed. This is not a clean-machine claim |
| Mac clean environments | Passed on fresh hosted Apple Silicon and Intel runners, requiring the packaged app to use its bundled CLI; valid/missing-preferences/missing-Spotify profiles exercised | Hosted fixtures do not establish actual Spotify audio or downloaded-app trust dialogs |
| Linux | Native builds, extracted AppImage/DEB content checks, real CLI resolution regression and isolated engine tests | Owner/end-user installation and playback with real Linux Spotify |
| Playback boundary | Event/queue/settings/timing regressions pass under mocks; prior real natural-end trials had problems | Reliable natural-end silence remains unresolved and must not be advertised as guaranteed |

Published Apple Silicon package tested locally:

- Release: `v0.3.0-preview.1`
- File: `Album-Mode-0.3.0-preview-darwin-arm64.dmg`
- SHA-256: `4b24ddc22306d70c52fe30b2c4d5d94bfa05f7543b6720422ba6e70916e66ffc`
- Bundled Spicetify version exercised: `2.46.7`
- Test fixtures only; real Spotify was not patched by this package check.

Additional simulated engine cases cover missing preferences before registration, retry after a denied apply without duplicate registrations, and preservation of user files and other apps during repair.

## Sharing decision

For this small personal project, a clearly labelled public preview is reasonable without recruiting a fixed number of testers first. The practical standard is a clear download path, an explained removal/recovery path, reproducible checks, an issue-reporting route and honest known limits. Windows has an owner-confirmed installation/use report; Mac has owner app use plus a limited published-package check; Linux should remain explicitly experimental. The end-of-album claim remains limited regardless of passing test counts.

The current binaries remain unsigned/not notarized as documented. A wider audience may encounter OS publisher/trust approvals. Spotify updates can require reapplying Spicetify or waiting for compatibility fixes.

## Completed automated run

[Native builds and expanded installer checks](https://github.com/micheledeantoni/album-mode/actions/runs/47338978552) passed on Mac Apple Silicon, Mac Intel, Linux x64 and Windows x64. The suite includes 67 JavaScript checks (the real-CLI check runs separately in packaged builds), 17 isolated Rust engine tests, and four packaging tests. Each Mac also passed the actual copied-app diagnostic script with the bundled CLI. These counts describe coverage categories, not a probability that every real Spotify setup will work.

The application release remains 0.3.0-preview.1: these changes add validation and documentation, not a new end-user feature requiring a reinstall.
