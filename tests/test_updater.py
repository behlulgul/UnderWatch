import hashlib
import unittest
from unittest.mock import Mock, patch

from backend import updater


def release(version='v2.0.0', content=b'installer'):
    return {
        'tag_name': version,
        'assets': [{
            'name': updater.INSTALLER_NAME,
            'browser_download_url': (
                f'https://github.com/{updater.REPOSITORY}/releases/download/'
                f'{version}/{updater.INSTALLER_NAME}'
            ),
            'digest': f'sha256:{hashlib.sha256(content).hexdigest()}',
            'size': len(content),
        }],
    }


class UpdaterTests(unittest.TestCase):
    def test_release_versions_and_metadata(self):
        self.assertIsNone(updater._release_info(release('v1.0.0')))
        self.assertIsNotNone(updater._release_info(release()))
        with self.assertRaises(ValueError):
            updater._release_info(release('v2.0.0-rc.1'))
        invalid = release()
        invalid['assets'][0]['browser_download_url'] = 'https://example.com/installer.exe'
        with self.assertRaises(ValueError):
            updater._release_info(invalid)

    def test_download_verifies_digest_and_size(self):
        response = Mock()
        response.__enter__ = Mock(return_value=response)
        response.__exit__ = Mock(return_value=False)
        response.iter_content.return_value = [b'installer']
        with patch.object(updater.requests, 'get', return_value=response):
            with self.assertRaisesRegex(ValueError, 'integrity'):
                updater._download_installer('https://example.com', '0' * 64, 9)

    @patch.object(updater, '_download_installer')
    @patch.object(updater.requests, 'get')
    @patch.object(updater, 'is_frozen', return_value=True)
    def test_declining_update_never_downloads(self, _frozen, get, download):
        get.return_value.json.return_value = release()
        message_box = Mock(return_value=7)
        windll = Mock()
        windll.user32.MessageBoxW = message_box
        with patch.object(updater.os, 'name', 'nt'), patch.object(updater.ctypes, 'windll', windll, create=True):
            updater.check_for_updates()
        self.assertEqual(updater.get_update_status()['state'], 'declined')
        download.assert_not_called()

    @patch.object(updater.subprocess, 'Popen')
    @patch.object(updater, '_download_installer', return_value='installer.exe')
    @patch.object(updater.requests, 'get')
    @patch.object(updater, 'is_frozen', return_value=True)
    def test_approval_downloads_before_starting_installer(self, _frozen, get, download, start):
        get.return_value.json.return_value = release()
        windll = Mock()
        windll.user32.MessageBoxW.return_value = 6
        with patch.object(updater.os, 'name', 'nt'), patch.object(updater.ctypes, 'windll', windll, create=True):
            updater.check_for_updates()
        download.assert_called_once()
        start.assert_called_once_with(['installer.exe'], close_fds=True)
        self.assertEqual(updater.get_update_status()['state'], 'installer_started')


if __name__ == '__main__':
    unittest.main()
