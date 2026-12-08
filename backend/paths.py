"""
Filesystem locations that differ between running from source and running as a packaged .exe.
"""
import os
import sys

APP_NAME = 'Underwatch'
LEGACY_APP_NAME = 'UnderlordsHelper'


def is_frozen() -> bool:
    """True when running from a PyInstaller-built executable."""
    return bool(getattr(sys, 'frozen', False))


def resource_dir() -> str:
    """Directory holding bundled read-only resources (frontend build, etc.)."""
    if is_frozen():
        return getattr(sys, '_MEIPASS', os.path.dirname(sys.executable))
    return os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))


def data_dir() -> str:
    """Writable directory for the database and user .env file."""
    override = os.getenv('UNDERLORDS_DATA_DIR')
    if override:
        path = override
    elif is_frozen():
        base = os.getenv('LOCALAPPDATA') or os.path.expanduser('~')
        path = os.path.join(base, APP_NAME)
        legacy = os.path.join(base, LEGACY_APP_NAME)
        # Keep match history from builds released before the rename
        if not os.path.exists(path) and os.path.isdir(legacy):
            try:
                os.rename(legacy, path)
            except OSError:
                path = legacy
    else:
        path = resource_dir()
    os.makedirs(path, exist_ok=True)
    return path


def frontend_build_dir() -> str:
    return os.path.join(resource_dir(), 'frontend', 'dist')


def database_path() -> str:
    return os.path.join(data_dir(), 'underlords_gsi_v5.db')
