# -*- mode: python ; coding: utf-8 -*-
"""Spec PyInstaller — AudioScore portable.

Mode de build (variable d'environnement, défaut : onedir) :
  AUDIOSCORE_BUILD_MODE=onedir   -> dist\\AudioScore\\AudioScore.exe + _internal\\
  AUDIOSCORE_BUILD_MODE=onefile  -> dist\\AudioScore.exe (extraction dans %TEMP%)

Le projet de développement n'est pas modifié par cette spec : les sorties
vont dans build\\ et dist\\ (déjà ignorés par git).
"""
import os

_mode = os.environ.get('AUDIOSCORE_BUILD_MODE', 'onedir').lower()

a = Analysis(
    ['launcher.py'],
    pathex=['backend'],
    binaries=[
        # Adaptateurs Intel Unified Runtime, chargés dynamiquement par
        # ur_win_proxy_loader.dll (absents de la table d'imports de sycl8.dll).
        (os.path.join('venv', 'Library', 'bin', 'ur_adapter_level_zero.dll'), '.'),
        (os.path.join('venv', 'Library', 'bin', 'ur_adapter_opencl.dll'), '.'),
        (os.path.join('venv', 'Library', 'bin', 'ur_loader.dll'), '.'),
    ],
    datas=[
        ('frontend', 'frontend'),
        # Modèles basic-pitch (nmp.onnx, nmp.tflite, …) : données du package,
        # recherchées à côté de basic_pitch/__file__ en mode gelé.
        (os.path.join('venv', 'Lib', 'site-packages', 'basic_pitch', 'saved_models'),
         'basic_pitch/saved_models'),
        # Poids/config Transkun (2.0.conf, 2.0.pt), résolus via pkg_resources.
        # En mode gelé, __package__='__main__' fait résoudre la racine (_internal).
        (os.path.join('venv', 'Lib', 'site-packages', 'transkun', 'pretrained'),
         'transkun/pretrained'),
        (os.path.join('venv', 'Lib', 'site-packages', 'transkun', 'pretrained'),
         'pretrained'),
        # hFT-Transformer (dossier local de backend/) : config + poids MAESTRO-V3.
        (os.path.join('backend', 'hft_transformer'), 'hft_transformer'),
        # Sources .py de Transkun : torch._sources/inspect les lit sur disque.
        (os.path.join('venv', 'Lib', 'site-packages', 'transkun'), 'transkun'),
    ],
    hiddenimports=[
        'app', 'runtime_paths', 'verify_prerequisites', 'tonality_detector',
        'transcriber', 'ensemble_voter', 'voice_engine', 'harmonic_filter',
        'score_builder', 'midi_parser', 'musicxml_exporter', 'tempo_map',
        'quantizer', 'rhythm_simplifier', 'note_filter', 'ornament_detector',
        'piano_roll', 'tempo_quantizer', 'run_hft', 'harmonic_analyzer',
        'torch', 'torchaudio', 'librosa', 'demucs', 'transkun.transcribe',
        # Sous-modules Transkun importés dynamiquement via le fichier 2.0.conf
        'transkun', 'transkun.ModelTransformer', 'transkun.Data', 'transkun.Util',
        'transkun.Evaluation', 'transkun.LayersTransformer', 'transkun.SyncBN',
        'transkun.CRF', 'transkun.CRF.NeuralSemiCRFInterface', 'transkun.Model_ablation',
        'transkun.Layers_ablation', 'transkun.train', 'transkun.TrainUtil',
        'transkun.computeMetrics', 'transkun.plotDeviation',
        'transkun.createDatasetMaestro', 'transkun.crfMinimalExample',
        # Backend NVIDIA de Triton, découvert dynamiquement par triton/backends
        'triton.backends.nvidia.driver', 'triton.backends.nvidia.compiler',
        'piano_transcription_inference', 'pretty_midi', 'soundfile', 'numba',
        'madmom', 'basic_pitch', 'scipy', 'waitress', 'flask', 'flask_cors',
        'multipart', 'moduleconf', 'sox', 'pydub', 'seaborn', 'mir_eval',
    ],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=['tkinter', 'test', 'distutils'],
    noarchive=False,
    optimize=0,
)

pyz = PYZ(a.pure)

if _mode == 'onefile':
    exe = EXE(
        pyz,
        a.scripts,
        a.binaries,
        a.datas,
        [],
        name='AudioScore',
        debug=False,
        bootloader_ignore_signals=False,
        strip=False,
        upx=True,
        upx_exclude=[],
        runtime_tmpdir=None,
        console=True,
        disable_windowed_traceback=False,
        argv_emulation=False,
        target_arch=None,
        codesign_identity=None,
        entitlements_file=None,
    )
else:
    exe = EXE(
        pyz,
        a.scripts,
        [],
        exclude_binaries=True,
        name='AudioScore',
        debug=False,
        bootloader_ignore_signals=False,
        strip=False,
        upx=True,
        upx_exclude=[],
        runtime_tmpdir=None,
        console=True,
        disable_windowed_traceback=False,
        argv_emulation=False,
        target_arch=None,
        codesign_identity=None,
        entitlements_file=None,
    )
    coll = COLLECT(
        exe,
        a.binaries,
        a.datas,
        strip=False,
        upx=True,
        upx_exclude=[],
        name='AudioScore',
    )
