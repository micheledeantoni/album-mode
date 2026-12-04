#!/usr/bin/env python3
"""Install the generated NSIS package and exercise its embedded CLI without developer PATH tools."""
import json
import os
from pathlib import Path
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]
VERSION = json.loads((ROOT / 'installer/release.json').read_text())['version']
setup = ROOT / f'.release/Album-Mode-{VERSION}-preview-windows-x64-setup.exe'
if os.name != 'nt':
    raise SystemExit('This packaged-binary smoke test requires Windows')
with tempfile.TemporaryDirectory(prefix='Album Mode Windows smoke ') as folder:
    folder = Path(folder)
    installed = folder / 'Installed app'
    # NSIS documents /D as an unquoted final parameter, even when its value has spaces.
    subprocess.run(f'"{setup}" /S /D={installed}', check=True, timeout=180, shell=False)
    binary = installed / 'album-mode-installer.exe'
    if not binary.is_file():
        raise RuntimeError('The setup did not install the application')
    spotify = folder / 'Spotify desktop'
    (spotify / 'Apps').mkdir(parents=True)
    (spotify / 'Apps/xpui.spa').write_text('test-only placeholder; never applied')
    (spotify / 'Spotify.exe').write_text('test-only placeholder; never launched')
    prefs = folder / 'prefs'
    prefs.write_text('app.last-launched-version="1.3.12.2781"\n')
    config = folder / 'Spicetify config'
    config.mkdir()
    (config / 'config-xpui.ini').write_text(f'[Setting]\nspotify_path = {spotify}\nprefs_path = {prefs}\n')
    environment = dict(os.environ, SPICETIFY_CONFIG=str(config))
    # The installed application must use its own CLI, not Git/Node/Python/build tools on PATH.
    environment['PATH'] = str(Path(os.environ['SystemRoot']) / 'System32') + ';' + os.environ['SystemRoot']
    report = folder / 'diagnostic.json'
    subprocess.run([str(binary), '--diagnose', str(report)], env=environment, timeout=90, check=True)
    result = json.loads(report.read_text())
    if not result['ok'] or not result['bundled'] or not result['resources']:
        raise RuntimeError(f'Installed-app smoke test failed: {result}')
    if Path(result['inspection']['spotify']) != spotify:
        raise RuntimeError('The packaged application selected an unexpected Spotify installation')
    print('Windows setup installed successfully; packaged app and embedded Spicetify run without Git or Node on PATH.')
    print('No Spotify patch, playback or login was attempted by this smoke test.')
