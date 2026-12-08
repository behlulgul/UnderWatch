"""
Detects the Dota Underlords install and manages its Game State Integration (GSI) config file.

Without a GSI config in `<Underlords>/game/dac/cfg/gamestate_integration/` the game never
sends data to this app, so we find the install via Steam and write the file automatically.
"""
import glob
import os
import re
from typing import Dict, List, Optional

from .config import GSI_PORT

CONFIG_FILENAME = 'gamestate_integration_underwatch.cfg'
# Config files written by earlier versions of this app; replaced by CONFIG_FILENAME to avoid duplicate posts.
LEGACY_CONFIG_FILENAMES = ('gamestate_integration_helper.cfg',)
# 127.0.0.1 (not localhost) like the game's built-in sample: "localhost" may resolve to IPv6 ::1,
# which the IPv4-only server does not accept.
GSI_URI = f'http://127.0.0.1:{GSI_PORT}/upload'
UPLOAD_URI_PATTERN = re.compile(rf'"uri"\s+"https?://(localhost|127\.0\.0\.1):{GSI_PORT}/upload/?"', re.IGNORECASE)

CONFIG_CONTENT = f'''"underwatch"
{{
    "uri"           "{GSI_URI}"
    "timeout"       "5.0"
    "buffer"        "0.05"
    "throttle"      "0.05"
    "heartbeat"     "30.0"
    "data"
    {{
        "public_player_state"   "1"
        "private_player_state"  "1"
    }}
}}
'''


def _steam_roots() -> List[str]:
    roots: List[str] = []
    try:
        import winreg
        for hive, key, value in (
            (winreg.HKEY_CURRENT_USER, r'Software\Valve\Steam', 'SteamPath'),
            (winreg.HKEY_LOCAL_MACHINE, r'SOFTWARE\WOW6432Node\Valve\Steam', 'InstallPath'),
            (winreg.HKEY_LOCAL_MACHINE, r'SOFTWARE\Valve\Steam', 'InstallPath'),
        ):
            try:
                with winreg.OpenKey(hive, key) as k:
                    roots.append(winreg.QueryValueEx(k, value)[0])
            except OSError:
                pass
    except ImportError:
        pass
    roots += [
        r'C:\Program Files (x86)\Steam',
        r'C:\Program Files\Steam',
        os.path.expanduser('~/.steam/steam'),
        os.path.expanduser('~/.local/share/Steam'),
    ]
    return roots


def _steam_libraries() -> List[str]:
    libraries: List[str] = []
    for root in _steam_roots():
        if not root or not os.path.isdir(root):
            continue
        libraries.append(root)
        vdf = os.path.join(root, 'steamapps', 'libraryfolders.vdf')
        try:
            with open(vdf, encoding='utf-8', errors='ignore') as f:
                for match in re.finditer(r'"path"\s+"(.+?)"', f.read()):
                    libraries.append(match.group(1).replace('\\\\', '\\'))
        except OSError:
            pass
    seen, unique = set(), []
    for lib in libraries:
        key = os.path.normcase(os.path.normpath(lib))
        if key not in seen:
            seen.add(key)
            unique.append(lib)
    return unique


def find_underlords_dir() -> Optional[str]:
    """Return the Underlords install folder, or None if it can't be found."""
    candidates = []
    override = os.getenv('UNDERLORDS_PATH')
    if override:
        candidates.append(override)
    candidates += [os.path.join(lib, 'steamapps', 'common', 'Underlords') for lib in _steam_libraries()]
    for path in candidates:
        if os.path.isdir(os.path.join(path, 'game', 'dac')):
            return os.path.normpath(path)
    return None


def config_dir_for(underlords_dir: str) -> str:
    return os.path.join(underlords_dir, 'game', 'dac', 'cfg', 'gamestate_integration')


def _matching_configs(config_dir: str) -> List[str]:
    """Existing GSI config files (any name) that already point at this app."""
    matches = []
    for path in glob.glob(os.path.join(config_dir, 'gamestate_integration_*.cfg')):
        try:
            with open(path, encoding='utf-8', errors='ignore') as f:
                if UPLOAD_URI_PATTERN.search(f.read()):
                    matches.append(path)
        except OSError:
            pass
    return matches


def _config_up_to_date(config_dir: str) -> bool:
    try:
        with open(os.path.join(config_dir, CONFIG_FILENAME), encoding='utf-8') as f:
            return f.read() == CONFIG_CONTENT
    except OSError:
        return False


def _legacy_configs(config_dir: str) -> List[str]:
    matching = {os.path.normcase(p) for p in _matching_configs(config_dir)}
    paths = [os.path.join(config_dir, name) for name in LEGACY_CONFIG_FILENAMES]
    return [p for p in paths if os.path.normcase(p) in matching]


def get_setup_status() -> Dict:
    underlords_dir = find_underlords_dir()
    config_dir = config_dir_for(underlords_dir) if underlords_dir else None
    configs = _matching_configs(config_dir) if config_dir else []
    return {
        'underlords_found': underlords_dir is not None,
        'underlords_path': underlords_dir,
        'config_dir': config_dir,
        'config_installed': bool(configs),
        'config_up_to_date': bool(config_dir) and _config_up_to_date(config_dir) and not _legacy_configs(config_dir),
        'config_files': configs,
        'config_filename': CONFIG_FILENAME,
        'config_content': CONFIG_CONTENT,
    }


def install_gsi_config() -> Dict:
    """Write the GSI config into the Underlords install and remove configs from older app versions.

    Returns the updated status. Raises FileNotFoundError if Underlords isn't installed,
    PermissionError if the folder isn't writable.
    """
    underlords_dir = find_underlords_dir()
    if not underlords_dir:
        raise FileNotFoundError('Dota Underlords installation not found')
    config_dir = config_dir_for(underlords_dir)
    os.makedirs(config_dir, exist_ok=True)
    with open(os.path.join(config_dir, CONFIG_FILENAME), 'w', encoding='utf-8') as f:
        f.write(CONFIG_CONTENT)
    for legacy in _legacy_configs(config_dir):
        try:
            os.remove(legacy)
        except OSError:
            pass
    return get_setup_status()


def ensure_gsi_config() -> str:
    """Install or update the config if needed. Returns a human-readable result line for the launcher."""
    try:
        status = get_setup_status()
        if status['config_up_to_date']:
            return f"Game integration ready ({os.path.join(status['config_dir'], CONFIG_FILENAME)})"
        if not status['underlords_found']:
            if status['config_installed']:
                return f"Game integration ready ({status['config_files'][0]})"
            return 'Dota Underlords not found - open the app in your browser for setup help'
        action = 'updated' if status['config_installed'] else 'installed'
        status = install_gsi_config()
        return (f"Game integration {action} ({os.path.join(status['config_dir'], CONFIG_FILENAME)}). "
                'Restart Underlords if it is running.')
    except PermissionError:
        return 'Could not write the game config (permission denied) - open the app for manual setup steps'
    except Exception as e:  # never block startup on setup problems
        return f'Could not set up game integration automatically: {e}'
