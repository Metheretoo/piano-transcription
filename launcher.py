"""Point d'entrée de l'édition portable (PyInstaller).

Comportement :
  - `AudioScore.exe` : démarre le serveur (Waitress) et ouvre le navigateur.
    Si un serveur répond déjà sur /api/health, il ouvre simplement le navigateur.
  - `AudioScore.exe --run-module <module> <args...>` : exécute le module en
    `__main__` (équivalent de `python -m <module>`), utilisé par les
    subprocess de Transkun et Demucs en mode gelé.

En mode gelé, les données vont par défaut dans %APPDATA%\\AudioScore
(sauf variables AUDIOSCORE_DATA_DIR / AUDIOSCORE_MODEL_DIR déjà définies).
En développement, les défauts historiques du projet sont conservés.
"""
import os
import sys


def _is_frozen():
    return bool(getattr(sys, 'frozen', False))


def _backend_dir():
    if _is_frozen():
        return os.path.join(sys._MEIPASS, 'backend')  # noqa: SLF001
    return os.path.join(os.path.dirname(os.path.abspath(__file__)), 'backend')


def _run_module(module_name, args):
    import runpy
    sys.argv = [module_name, *args]
    runpy.run_module(module_name, run_name='__main__')


def main(argv=None):
    argv = list(sys.argv[1:] if argv is None else argv)

    # Console UTF-8 (sinon cp1252 sur Windows et les ✅/⚠️ lèvent UnicodeEncodeError).
    os.environ.setdefault('PYTHONIOENCODING', 'utf-8')
    for _stream in (sys.stdout, sys.stderr):
        try:
            _stream.reconfigure(encoding='utf-8')
        except (AttributeError, ValueError):
            pass

    if _is_frozen():
        # Données hors de l'archive (lecture seule possible, clé USB…).
        appdata = os.environ.get('APPDATA') or os.path.expanduser('~')
        os.environ.setdefault('AUDIOSCORE_DATA_DIR', os.path.join(appdata, 'AudioScore'))
        os.environ.setdefault('AUDIOSCORE_MODEL_DIR', os.path.join(appdata, 'AudioScore', 'models'))
        # Les DLL Intel XPU (sycl8.dll, ur_win_proxy_loader.dll) vivent dans
        # _internal\, hors de torch\lib\ : torch n'ajoute que torch\lib au chemin
        # de recherche en mode gelé, d'où le chargement échouant de c10_xpu.dll.
        _exe_dir = os.path.dirname(sys.executable)
        _dll_dirs = [_exe_dir, os.path.join(_exe_dir, '_internal')]
        if hasattr(sys, '_MEIPASS'):
            _dll_dirs.append(sys._MEIPASS)  # racine d'extraction du one-file (_MEIxxxxxx)
        for _dll_dir in _dll_dirs:
            try:
                if os.path.isdir(_dll_dir):
                    os.add_dll_directory(_dll_dir)
                    os.environ['PATH'] = _dll_dir + os.pathsep + os.environ.get('PATH', '')
            except (AttributeError, OSError):
                pass

    if argv and argv[0] == '--run-module' and len(argv) >= 2:
        _run_module(argv[1], argv[2:])
        return 0

    if os.path.dirname(__file__) not in sys.path:
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    sys.path.insert(0, _backend_dir())

    port = int(os.environ.get('AUDIOSCORE_PORT', '5000'))
    host = os.environ.get('AUDIOSCORE_HOST', '0.0.0.0')
    url = f'http://localhost:{port}'

    # Déjà en route ? Ouvrir le navigateur et quitter (le serveur continue).
    try:
        import urllib.request
        with urllib.request.urlopen(f'http://127.0.0.1:{port}/api/health', timeout=1) as resp:
            if resp.status == 200:
                import webbrowser
                webbrowser.open(url)
                return 0
    except Exception:
        pass

    import webbrowser
    import threading
    import urllib.request
    import app as app_module  # noqa: F401  (initialise le pipeline)
    from waitress import serve

    def _open_browser_when_ready():
        # Ouvrir le navigateur dès que /api/health répond (évite la course
        # « connexion refusée » jusqu'à F5 : serve() lie le socket juste après).
        for _ in range(40):  # ~10 s max
            try:
                with urllib.request.urlopen(
                    f'http://127.0.0.1:{port}/api/health', timeout=1
                ) as resp:
                    if resp.status == 200:
                        webbrowser.open(url)
                        return
            except Exception:
                pass
            threading.Event().wait(0.25)
        webbrowser.open(url)

    threading.Thread(target=_open_browser_when_ready, daemon=True).start()
    print(f'🎵 AudioScore — http://localhost:{port} (Ctrl+C pour arrêter)')
    serve(app_module.app, host=host, port=port, threads=4)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
