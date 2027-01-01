@echo off
REM ============================================================================
REM  build_portable.bat — Construire l'édition portable (instantané, non destructif)
REM  Le projet de développement (venv, lanceurs .bat/.vbs) n'est pas modifié.
REM  Sorties : build\ et dist\ (déjà ignorés par git).
REM ============================================================================
chcp 65001 >nul
cd /d "%~dp0"
set PYTHONIOENCODING=utf-8

if not exist "venv\Scripts\activate.bat" (
    echo [!] venv introuvable à la racine — lancez d'abord l'installation du projet.
    pause
    exit /b 1
)
call "venv\Scripts\activate.bat"

echo [1/3] Installation de PyInstaller dans le venv de développement...
python -m pip install --quiet pyinstaller

echo [2/3] Build one-dir...
set AUDIOSCORE_BUILD_MODE=onedir
python -m PyInstaller --clean --noconfirm AudioScore.spec

echo [3/3] Build one-file...
set AUDIOSCORE_BUILD_MODE=onefile
python -m PyInstaller --clean --noconfirm AudioScore.spec

echo.
echo Zip des deux variantes (contenu de dist\) :
powershell -NoProfile -Command "Compress-Archive -Path 'dist\AudioScore\*' -DestinationPath 'dist\AudioScore-Windows-onedir.zip' -Force"
powershell -NoProfile -Command "Compress-Archive -Path 'dist\AudioScore.exe' -DestinationPath 'dist\AudioScore-Windows-onefile.zip' -Force"

echo.
echo Terminé :
echo   dist\AudioScore\AudioScore.exe          (one-dir)
echo   dist\AudioScore.exe                     (one-file)
echo   dist\AudioScore-Windows-onedir.zip
echo   dist\AudioScore-Windows-onefile.zip
pause
