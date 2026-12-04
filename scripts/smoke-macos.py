#!/usr/bin/env python3
"""Exercise the actual DMG/app against disposable profiles; never apply to real Spotify."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]
VERSION = json.loads((ROOT / 'installer/release.json').read_text())['version']


def run_test(package, allow_existing_cli=False):
    if __import__('sys').platform != 'darwin':
        raise RuntimeError('This packaged-app smoke test requires macOS')
    package = package.resolve()
    summary = {'package': package.name, 'sha256': hashlib.sha256(package.read_bytes()).hexdigest(),
               'fixture_only': True, 'real_spotify_patched': False, 'gatekeeper_tested': False}
    with tempfile.TemporaryDirectory(prefix='Album Mode Mac validation ') as directory:
        temporary = Path(directory)
        mount = temporary / 'Mounted image'
        mount.mkdir()
        subprocess.run(['hdiutil', 'attach', '-quiet', '-nobrowse', '-readonly', '-mountpoint', str(mount), str(package)], check=True)
        try:
            source = mount / 'Album Mode Installer.app'
            installed = temporary / 'Installed app' / source.name
            shutil.copytree(source, installed, symlinks=True)
        finally:
            subprocess.run(['hdiutil', 'detach', '-quiet', str(mount)], check=True)
        resources = installed / 'Contents/Resources/resources'
        executable = installed / 'Contents/MacOS/album-mode-installer'
        for name in ['index.js', 'style.css', 'manifest.json', 'album-mode-launcher.js']:
            if not (resources / 'app' / name).is_file():
                raise RuntimeError(f'App bundle is missing {name}')
        cli = resources / 'spicetify/spicetify'
        if not cli.is_file() or not (resources / 'spicetify/jsHelper/spicetifyWrapper.js').is_file():
            raise RuntimeError('App bundle is missing its CLI/resources')
        spotify = temporary / 'Spotify fixture'
        (spotify / 'Apps').mkdir(parents=True)
        stock = spotify / 'Apps/xpui.spa'
        stock.write_text('fixture only: never patched or launched')
        prefs = temporary / 'prefs'
        prefs.write_text('app.last-launched-version="1.3.12.2781"\n')
        config = temporary / 'Isolated configuration'
        config.mkdir()
        ini = config / 'config-xpui.ini'
        ini.write_text(f'[Setting]\nspotify_path = {spotify}\nprefs_path = {prefs}\n')
        # Expose only selected OS utilities. Neither Git nor Node is available on this PATH.
        tools = temporary / 'OS tools'
        tools.mkdir()
        for name in ['sh', 'bash', 'uname', 'sw_vers', 'id', 'dirname', 'readlink', 'which', 'grep', 'sed']:
            for base in ['/usr/bin', '/bin']:
                candidate = Path(base) / name
                if candidate.is_file():
                    (tools / name).symlink_to(candidate)
                    break
        env = dict(os.environ, SPICETIFY_CONFIG=str(config), PATH=str(tools))
        assert shutil.which('git', path=env['PATH']) is None
        assert shutil.which('node', path=env['PATH']) is None
        version = subprocess.run([str(cli), '--version'], env=env, capture_output=True, text=True, timeout=30, check=True).stdout.strip()
        summary['bundled_cli_version'] = version
        original_ini = ini.read_bytes()
        original_stock = stock.read_bytes()

        def diagnose(label, expected):
            report = temporary / f'{label}.json'
            stderr = temporary / f'{label}-stderr.txt'
            # Finder/Launch Services supplies the macOS app-bundle context. Running
            # Contents/MacOS directly is not equivalent to opening the installed app.
            result = subprocess.run(['/usr/bin/open', '-W', '-n', '-g',
                                     '--env', f'SPICETIFY_CONFIG={config}', '--env', f'PATH={tools}',
                                     '--stderr', str(stderr), str(installed),
                                     '--args', '--diagnose', str(report)], env=env,
                                    capture_output=True, text=True, timeout=90)
            if not report.is_file():
                detail = stderr.read_text() if stderr.exists() else result.stderr
                raise RuntimeError(f'{label}: app did not create its diagnostic report: {detail}')
            data = json.loads(report.read_text())
            # open reports launch success; the app's report carries diagnostic success/failure.
            if bool(data['ok']) != expected or result.returncode != 0:
                raise RuntimeError(f'{label}: unexpected result: {data}')
            return data

        good = diagnose('valid-profile', True)
        if Path(good['inspection']['spotify']) != spotify or not good['resources']:
            raise RuntimeError('The app did not select the fixture and bundled app resources')
        if not good['bundled'] and not allow_existing_cli:
            raise RuntimeError('This should be a clean environment, but an existing Spicetify was selected')
        summary['app_started'] = True
        summary['app_used_bundled_cli'] = good['bundled']
        summary['developer_tools_excluded_from_path'] = True
        prefs.unlink()
        missing_prefs = diagnose('missing-preferences', False)
        if 'preferences' not in missing_prefs['error'].lower():
            raise RuntimeError('Missing preferences did not produce the expected recoverable error')
        prefs.write_text('app.last-launched-version="1.3.12.2781"\n')
        stock.unlink()
        missing_spotify = diagnose('missing-spotify', False)
        if 'resources' not in missing_spotify['error'].lower():
            raise RuntimeError('Missing Spotify did not produce the expected setup error')
        stock.write_bytes(original_stock)
        if ini.read_bytes() != original_ini or stock.read_bytes() != original_stock:
            raise RuntimeError('The diagnostic test changed its fixture unexpectedly')
        summary['missing_preferences_handled'] = True
        summary['missing_spotify_handled'] = True
    return summary


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('platform', choices=['darwin-arm64', 'darwin-amd64'])
    parser.add_argument('--package', type=Path)
    parser.add_argument('--allow-existing-cli', action='store_true', help='For local testing on a Mac which already has Spicetify; CI must not use this flag')
    parser.add_argument('--report', type=Path)
    args = parser.parse_args()
    package = args.package or ROOT / f'.release/Album-Mode-{VERSION}-preview-{args.platform}.dmg'
    result = run_test(package, args.allow_existing_cli)
    print(json.dumps(result, indent=2))
    if args.report:
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(json.dumps(result, indent=2) + '\n')
