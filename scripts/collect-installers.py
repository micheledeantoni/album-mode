#!/usr/bin/env python3
"""Collect only our installers, never Tauri's temporary linuxdeploy AppImages."""
import hashlib
import io
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import tempfile


VERSION = __import__('json').loads((Path(__file__).resolve().parents[1] / 'installer/release.json').read_text())['version']

def verify_linux(root, image, deb):
    expected = {name: (root / name).read_bytes() for name in ['index.js', 'album-mode-launcher.js']}
    # Extract the AppImage runtime without starting our desktop application.
    with tempfile.TemporaryDirectory(prefix='album-mode-appimage-') as folder:
        subprocess.run([str(image.resolve()), '--appimage-extract'], cwd=folder, check=True, stdout=subprocess.DEVNULL)
        for name, contents in expected.items():
            candidates = Path(folder).rglob(name)
            if not any(path.read_bytes() == contents for path in candidates if path.is_file()):
                raise RuntimeError(f'The AppImage does not contain the bundled {name}')
    data = subprocess.run(['dpkg-deb', '--fsys-tarfile', str(deb)], check=True, capture_output=True).stdout
    with tarfile.open(fileobj=io.BytesIO(data)) as archive:
        for name, contents in expected.items():
            if not any(member.isfile() and member.name.endswith('/resources/app/' + name)
                       and archive.extractfile(member).read() == contents for member in archive.getmembers()):
                raise RuntimeError(f'The DEB does not contain the bundled {name}')


def collect(root, platform, smoke=True):
    out = root / '.release'
    bundle = root / 'installer/src-tauri/target/release/bundle'
    selected = {}
    for file in sorted(bundle.rglob('*')):
        # Tauri keeps helper AppImages near the result; suffix-only matching is unsafe.
        normalized = file.name.lower().replace(' ', '-').replace('_', '-')
        if file.is_file() and normalized.startswith(f'album-mode-installer-{VERSION}-') and file.suffix in {'.dmg', '.AppImage', '.deb', '.exe'}:
            if file.suffix in selected:
                raise RuntimeError(f'Multiple candidate installers for {file.suffix}')
            selected[file.suffix] = file
    required = {'.exe'} if platform.startswith('windows') else {'.AppImage', '.deb'} if platform.startswith('linux') else {'.dmg'}
    if set(selected) != required:
        raise RuntimeError(f'Expected {sorted(required)}; found {sorted(selected)}')
    if smoke and platform.startswith('linux'):
        verify_linux(root, selected['.AppImage'], selected['.deb'])
    out.mkdir(exist_ok=True)
    checksums = []
    for suffix, file in sorted(selected.items()):
        name = f'Album-Mode-{VERSION}-preview-{platform}' + ('-setup.exe' if suffix == '.exe' else suffix)
        shutil.copy2(file, out / name)
        checksums.append(f'{hashlib.sha256((out / name).read_bytes()).hexdigest()}  {name}')
    (out / f'SHA256SUMS-{platform}.txt').write_text('\n'.join(checksums) + '\n')
    for crate in ['core', 'src-tauri']:
        lock = root / 'installer' / crate / 'Cargo.lock'
        if lock.is_file():
            shutil.copy2(lock, out / f'Cargo-{crate}-{platform}.lock')


if __name__ == '__main__':
    collect(Path(__file__).resolve().parents[1], sys.argv[1])
