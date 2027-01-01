"""Check published releases and offer an interactive Windows update."""
import ctypes
import hashlib
import os
import re
import subprocess
import tempfile
import threading

import requests

from .paths import is_frozen
from .version import VERSION

REPOSITORY = 'behlulgul/UnderWatch'
RELEASES_URL = f'https://github.com/{REPOSITORY}/releases/latest'
API_URL = f'https://api.github.com/repos/{REPOSITORY}/releases/latest'
INSTALLER_NAME = 'UnderWatch-Setup.exe'
MAX_INSTALLER_SIZE = 200 * 1024 * 1024
_lock = threading.Lock()
_status = {
    'state': 'checking' if os.name == 'nt' and is_frozen() else 'unavailable',
    'current_version': VERSION,
    'release_url': RELEASES_URL,
}


def get_update_status():
    with _lock:
        return dict(_status)


def _set_status(state, **details):
    with _lock:
        _status.clear()
        _status.update(state=state, current_version=VERSION, release_url=RELEASES_URL, **details)


def _version_tuple(version):
    if not isinstance(version, str) or not re.fullmatch(r'v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)', version):
        raise ValueError('Release version must use vMAJOR.MINOR.PATCH')
    return tuple(int(part) for part in version.lstrip('v').split('.'))


def _release_info(release):
    version = release.get('tag_name')
    if _version_tuple(version) <= _version_tuple(VERSION):
        return None
    expected_url = f'https://github.com/{REPOSITORY}/releases/download/{version}/{INSTALLER_NAME}'
    assets = [asset for asset in release.get('assets', []) if asset.get('name') == INSTALLER_NAME]
    if len(assets) != 1:
        raise ValueError('Release does not contain exactly one Windows installer')
    asset = assets[0]
    digest = asset.get('digest')
    size = asset.get('size')
    if (asset.get('browser_download_url') != expected_url or
            not isinstance(digest, str) or not re.fullmatch(r'sha256:[a-f0-9]{64}', digest) or
            not isinstance(size, int) or isinstance(size, bool) or not 0 < size <= MAX_INSTALLER_SIZE):
        raise ValueError('Release installer metadata is invalid')
    return version, expected_url, digest[7:], size


def _download_installer(url, expected_digest, expected_size):
    directory = tempfile.mkdtemp(prefix='underwatch-update-')
    path = os.path.join(directory, INSTALLER_NAME)
    digest = hashlib.sha256()
    size = 0
    try:
        with requests.get(url, stream=True, timeout=(10, 60)) as response:
            response.raise_for_status()
            with open(path, 'xb') as installer:
                for chunk in response.iter_content(chunk_size=1024 * 1024):
                    size += len(chunk)
                    if size > expected_size:
                        raise ValueError('Downloaded installer exceeds the published size')
                    digest.update(chunk)
                    installer.write(chunk)
        if size != expected_size or digest.hexdigest() != expected_digest:
            raise ValueError('Downloaded installer failed integrity verification')
        return path
    except Exception:
        if os.path.exists(path):
            os.remove(path)
        os.rmdir(directory)
        raise


def check_for_updates():
    if os.name != 'nt' or not is_frozen():
        _set_status('unavailable')
        return
    try:
        response = requests.get(API_URL, headers={'Accept': 'application/vnd.github+json'}, timeout=10)
        response.raise_for_status()
        release = _release_info(response.json())
        if release is None:
            _set_status('current')
            return
        version, url, digest, size = release
        _set_status('available', latest_version=version)
        answer = ctypes.windll.user32.MessageBoxW(
            None,
            f'UnderWatch {version} is available. Download and start its installer?\n\n'
            'Save your work. The installer may ask you to close UnderWatch.',
            'UnderWatch update', 0x00000004 | 0x00000040 | 0x00010000,
        )
        if answer == 0:
            raise OSError('Unable to display the update confirmation')
        if answer != 6:
            _set_status('declined', latest_version=version)
            return
        _set_status('downloading', latest_version=version)
        path = _download_installer(url, digest, size)
        subprocess.Popen([path], close_fds=True)
        _set_status('installer_started', latest_version=version)
    except (requests.RequestException, ValueError, OSError, TypeError, KeyError) as exc:
        print(f'[Update] {exc}', flush=True)
        _set_status('error', message=str(exc))


def start_update_check():
    threading.Thread(target=check_for_updates, daemon=True).start()
