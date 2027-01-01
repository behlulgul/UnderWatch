"""
One-click launcher for UnderWatch, the Dota Underlords companion.

Runs the backend with the pre-built web UI, sets up the game's GSI config automatically,
and opens the app in the default browser. This is the entry point for the packaged .exe.

Usage: python launcher.py [--no-browser]
"""
import json
import logging
import os
import socket
import sys
import time
import urllib.request
import webbrowser

os.environ.setdefault('PRODUCTION', 'true')

PORT = 3000
APP_URL = f'http://localhost:{PORT}/dashboard'
HEALTH_URL = f'http://127.0.0.1:{PORT}/api/health'


def _pause_before_exit():
    if sys.stdin and sys.stdin.isatty():
        try:
            input('\nPress Enter to close this window...')
        except EOFError:
            pass


def _prepare_console():
    if os.name != 'nt':
        return
    try:
        import ctypes
        kernel32 = ctypes.windll.kernel32
        kernel32.SetConsoleTitleW('UnderWatch')
        # Disable QuickEdit: a stray click in the console would otherwise freeze the server.
        handle = kernel32.GetStdHandle(-10)
        mode = ctypes.c_uint32()
        if kernel32.GetConsoleMode(handle, ctypes.byref(mode)):
            ENABLE_QUICK_EDIT_MODE, ENABLE_EXTENDED_FLAGS = 0x0040, 0x0080
            kernel32.SetConsoleMode(handle, (mode.value & ~ENABLE_QUICK_EDIT_MODE) | ENABLE_EXTENDED_FLAGS)
    except Exception:
        pass


def _helper_already_running() -> bool:
    try:
        with urllib.request.urlopen(HEALTH_URL, timeout=1.5) as response:
            return 'gsi_endpoint' in json.loads(response.read().decode('utf-8'))
    except Exception:
        return False


def _port_in_use() -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        try:
            s.bind(('0.0.0.0', PORT))
            return False
        except OSError:
            return True


def _open_browser_when_ready(open_browser: bool):
    for _ in range(60):
        if _helper_already_running():
            break
        time.sleep(0.5)
    print('-' * 60)
    print(f'  Ready! Open {APP_URL}')
    print('  Keep this window open while you play. Close it to stop UnderWatch.')
    print('-' * 60, flush=True)
    if open_browser:
        webbrowser.open(APP_URL)


def main() -> int:
    _prepare_console()
    open_browser = '--no-browser' not in sys.argv

    print('=' * 60)
    print('  UnderWatch - Dota Underlords companion')
    print('=' * 60)

    if _helper_already_running():
        print('UnderWatch is already running - opening it in your browser.')
        if open_browser:
            webbrowser.open(APP_URL)
        time.sleep(2)
        return 0

    if _port_in_use():
        print(f'[ERROR] Port {PORT} is used by another program.')
        print('        Underlords only sends data to port 3000, so close that program and try again.')
        _pause_before_exit()
        return 1

    from backend.paths import frontend_build_dir, data_dir
    if not os.path.exists(os.path.join(frontend_build_dir(), 'index.html')):
        print('[ERROR] The web interface has not been built yet.')
        print('        Run build_exe.bat (or "npm run build" in the frontend folder) first.')
        _pause_before_exit()
        return 1

    from backend.gsi_setup import ensure_gsi_config
    print(f'[Setup] {ensure_gsi_config()}')
    print(f'[Data]  Matches are saved in {data_dir()}')

    from backend.updater import start_update_check
    start_update_check()

    from backend.app import run
    from backend.config import DEBUG
    if not DEBUG:
        # The game posts several times per second; per-request logs would bury the useful messages.
        logging.getLogger('werkzeug').setLevel(logging.ERROR)
    try:
        run(on_ready=lambda: _open_browser_when_ready(open_browser))
    except Exception:
        _pause_before_exit()
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
