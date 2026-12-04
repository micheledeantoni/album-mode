#!/usr/bin/env python3
"""Publish verified artifacts from a successful native build in this repository."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile

REPO = os.environ['GITHUB_REPOSITORY']
RUN = os.environ['BUILD_RUN']
metadata = json.loads(Path('installer/release.json').read_text())
TAG = metadata['tag']
VERSION = metadata['version']
if not RUN.isdigit():
    raise SystemExit('Invalid build run ID')


def gh(*args):
    return subprocess.check_output(['gh', *args], text=True)


run = json.loads(gh('api', f'repos/{REPO}/actions/runs/{RUN}'))
if run['name'] != 'Build desktop installers' or run['head_branch'] != 'master' or run['head_repository']['full_name'] != REPO or run['conclusion'] != 'success':
    raise SystemExit('Only a successful master build from this repository can be published')
expected = {
    f'Album-Mode-{VERSION}-preview-darwin-arm64.dmg',
    f'Album-Mode-{VERSION}-preview-darwin-amd64.dmg',
    f'Album-Mode-{VERSION}-preview-linux-amd64.AppImage',
    f'Album-Mode-{VERSION}-preview-linux-amd64.deb',
    f'Album-Mode-{VERSION}-preview-windows-x64-setup.exe',
}
with tempfile.TemporaryDirectory(prefix='album-mode-release-') as folder:
    gh('run', 'download', RUN, '--repo', REPO, '--dir', folder)
    files, seen = [], set()
    manifests = list(Path(folder).rglob('SHA256SUMS-*.txt'))
    if len(manifests) != 4:
        raise SystemExit('Expected one checksum file per supported platform')
    for manifest in manifests:
        for line in manifest.read_text().splitlines():
            checksum, name = line.split('  ', 1)
            if name not in expected or name in seen or Path(name).name != name:
                raise SystemExit(f'Unexpected or duplicate release asset: {name}')
            asset = manifest.parent / name
            with asset.open('rb') as stream:
                actual = hashlib.file_digest(stream, 'sha256').hexdigest()
            if actual != checksum:
                raise SystemExit(f'Checksum failed: {name}')
            seen.add(name)
            files.append(str(asset))
        files.append(str(manifest))
    if seen != expected:
        raise SystemExit('The build is missing an expected platform package')
    notes = Path(folder) / 'notes.md'
    notes.write_text(Path('docs/RELEASE-PREVIEW.md').read_text().replace('{{BUILD_RUN}}', RUN))
    # Keep an existing draft private until every platform and checksum is complete.
    try:
        release = json.loads(gh('release', 'view', TAG, '--repo', REPO, '--json', 'isDraft'))
        if not release['isDraft']:
            raise SystemExit('This preview tag is already public; use a new version instead of replacing it')
    except subprocess.CalledProcessError:
        gh('release', 'create', TAG, '--repo', REPO, '--draft', '--prerelease', '--target', run['head_sha'],
           '--title', f'Album Mode {VERSION} — Windows, Mac and Linux preview', '--notes-file', str(notes))
    gh('release', 'upload', TAG, '--repo', REPO, '--clobber', *files)
    print(gh('release', 'edit', TAG, '--repo', REPO, '--target', run['head_sha'],
             '--notes-file', str(notes), '--draft=false', '--prerelease'))
