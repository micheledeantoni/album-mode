#!/usr/bin/env python3
import hashlib
from pathlib import Path
import shutil
import sys
root = Path(__file__).resolve().parents[1]
out = root / '.release'
out.mkdir(exist_ok=True)
platform = sys.argv[1]
checksums = []
for file in sorted((root / 'installer/src-tauri/target/release/bundle').rglob('*')):
    if file.is_file() and file.suffix in {'.dmg', '.AppImage', '.deb'}:
        name = f'Album-Mode-0.2.0-preview-{platform}{file.suffix}'
        shutil.copy2(file, out / name)
        checksums.append(f'{hashlib.sha256(file.read_bytes()).hexdigest()}  {name}')
if not checksums:
    raise SystemExit('No installer packages were built')
(out / f'SHA256SUMS-{platform}.txt').write_text('\n'.join(checksums) + '\n')
