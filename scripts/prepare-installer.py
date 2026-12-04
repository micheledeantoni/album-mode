#!/usr/bin/env python3
"""Bundle audited Spicetify release files and Album Mode; used only when building."""
import argparse
import hashlib
import io
import json
from pathlib import Path
import shutil
import tarfile
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parents[1]
VERSION = '2.46.7'
ARCHIVES = {
    'darwin-arm64': '02a1ed41a18d4c858b82edf005ef478610274c9d356be728d6c9ee4a3b6f3838',
    'darwin-amd64': '8b2556ae0deedbf24f862f5de37a42dc522b5cd87b95a48bc73bed0b90984336',
    'windows-x64': 'c5a723d31eae529ba13f6922a7a027124238c7f3da7edd182a73eab03c447e9e',
    'linux-amd64': 'be73b8c82c445f0d5425ef6044d5d46330fb7a3413d81031225c71bba55bb3e2',
}

def prepare(platform):
    out = ROOT / 'installer/src-tauri/resources'
    if out.exists():
        shutil.rmtree(out)
    app = out / 'app'
    app.mkdir(parents=True)
    for name in ['index.js', 'style.css', 'manifest.json', 'album-mode-launcher.js']:
        shutil.copy2(ROOT / name, app / name)
    extension = 'zip' if platform.startswith('windows') else 'tar.gz'
    name = f'spicetify-{VERSION}-{platform}.{extension}'
    url = f'https://github.com/spicetify/cli/releases/download/v{VERSION}/{name}'
    data = urllib.request.urlopen(url, timeout=120).read()
    if hashlib.sha256(data).hexdigest() != ARCHIVES[platform]:
        raise RuntimeError('Spicetify archive checksum mismatch')
    vendor = out / 'spicetify'
    vendor.mkdir()
    binary = 'spicetify.exe' if platform.startswith('windows') else 'spicetify'
    allowed = {binary, 'jsHelper', 'css-map.json'}
    if platform.startswith('windows'):
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            for member in archive.infolist():
                parts = Path(member.filename).parts
                if not parts or parts[0] not in allowed:
                    continue
                if '..' in parts or Path(member.filename).is_absolute():
                    raise RuntimeError('Unsafe ZIP entry')
                target = vendor / member.filename
                if member.is_dir():
                    target.mkdir(parents=True, exist_ok=True)
                else:
                    target.parent.mkdir(parents=True, exist_ok=True)
                    target.write_bytes(archive.read(member))
    else:
        with tarfile.open(fileobj=io.BytesIO(data), mode='r:gz') as archive:
            for member in archive.getmembers():
                parts = Path(member.name).parts
                if not parts or parts[0] not in allowed:
                    continue
                if '..' in parts or Path(member.name).is_absolute() or member.issym() or member.islnk():
                    raise RuntimeError('Unsafe archive entry')
                target = vendor / member.name
                if member.isdir():
                    target.mkdir(parents=True, exist_ok=True)
                elif member.isfile():
                    target.parent.mkdir(parents=True, exist_ok=True)
                    with archive.extractfile(member) as source, target.open('wb') as dest:
                        shutil.copyfileobj(source, dest)
                    target.chmod(member.mode & 0o777)
    if not (vendor / binary).is_file() or not (vendor / 'jsHelper/spicetifyWrapper.js').is_file():
        raise RuntimeError('Incomplete Spicetify distribution')
    license_url = f'https://raw.githubusercontent.com/spicetify/cli/v{VERSION}/LICENSE'
    (vendor / 'LICENSE').write_bytes(urllib.request.urlopen(license_url, timeout=30).read())
    (out / 'provenance.json').write_text(json.dumps({
        'spicetify': VERSION, 'platform': platform, 'archive': url,
        'sha256': ARCHIVES[platform], 'license': license_url,
    }, indent=2) + '\n')
    print(f'Prepared {platform}; verified SHA-256 {ARCHIVES[platform]}')

if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('platform', choices=ARCHIVES)
    prepare(parser.parse_args().platform)
