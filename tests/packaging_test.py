import hashlib
import importlib.util
from pathlib import Path
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('collect', Path(__file__).resolve().parents[1] / 'scripts/collect-installers.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class PackagingTest(unittest.TestCase):
    def test_helpers_cannot_overwrite_the_installer_or_its_checksum(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            output = root / 'installer/src-tauri/target/release/bundle/appimage'
            output.mkdir(parents=True)
            (output / 'Album Mode Installer_0.3.0_amd64.AppImage').write_bytes(b'our installer')
            (output / 'linuxdeploy-x86_64.AppImage').write_bytes(b'build helper')
            (output / 'linuxdeploy-plugin-gtk.AppImage').write_bytes(b'another helper')
            deb = output.parent / 'deb'
            deb.mkdir()
            (deb / 'album-mode-installer_0.3.0_amd64.deb').write_bytes(b'deb package')
            module.collect(root, 'linux-amd64', smoke=False)
            appimage = root / '.release/Album-Mode-0.3.0-preview-linux-amd64.AppImage'
            self.assertEqual(appimage.read_bytes(), b'our installer')
            lines = (root / '.release/SHA256SUMS-linux-amd64.txt').read_text().splitlines()
            self.assertEqual(len(lines), 2)
            for line in lines:
                checksum, name = line.split('  ', 1)
                self.assertEqual(checksum, hashlib.sha256((root / '.release' / name).read_bytes()).hexdigest())

    def test_missing_expected_package_cannot_produce_a_release(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            with self.assertRaises(RuntimeError):
                module.collect(root, 'linux-amd64', smoke=False)
            self.assertFalse((root / '.release').exists())

    def test_duplicate_installer_candidates_are_rejected(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            bundle = root / 'installer/src-tauri/target/release/bundle'
            for sub in ['first', 'second']:
                path = bundle / sub
                path.mkdir(parents=True)
                (path / 'Album Mode Installer_0.3.0_aarch64.dmg').write_bytes(b'dmg')
            with self.assertRaises(RuntimeError):
                module.collect(root, 'darwin-arm64', smoke=False)


if __name__ == '__main__':
    unittest.main()

class WindowsPackagingTest(unittest.TestCase):
    def test_selects_setup_executable_not_tooling(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            bundle = root / 'installer/src-tauri/target/release/bundle/nsis'
            bundle.mkdir(parents=True)
            (bundle / 'Album Mode Installer_0.3.0_x64-setup.exe').write_bytes(b'our windows setup')
            (bundle / 'WebView2Bootstrapper.exe').write_bytes(b'tool')
            module.collect(root, 'windows-x64', smoke=False)
            file = root / '.release/Album-Mode-0.3.0-preview-windows-x64-setup.exe'
            self.assertEqual(file.read_bytes(), b'our windows setup')
