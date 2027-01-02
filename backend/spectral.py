"""Analyse spectrale : stems (4 à 12 selon le séparateur) + classification YourMT3.

Pipeline d'exploration (docs/spike-mt3.md) :
  1. Séparation en stems (Demucs / BS-RoFormer / DeFormer / Stem Fission).
  2. Spectrogramme mel par stem (librosa), normalisé et sous-échantillonné.
  3. Classification par instrument avec YourMT3 (`mt3_infer.transcribe`) :
     le PrettyMIDI de sortie préserve le nom et le programme de chaque piste.

Aucun comportement du pipeline piano n'est modifié par ce module.
"""
import glob
import os
import shutil
import subprocess
import sys
import tempfile

import numpy as np

# Stems produits par séparateur, dans l'ordre des fichiers attendus.
SEPARATOR_STEMS = {
    'bs_roformer': ('drums', 'bass', 'other', 'vocals'),
    'htdemucs': ('drums', 'bass', 'other', 'vocals'),
    'htdemucs_6s': ('drums', 'bass', 'other', 'vocals', 'guitar', 'piano'),
    'deformer': ('drums', 'bass', 'vocals', 'piano', 'ac_guitar', 'e_guitar',
                 'wind', 'pitched_perc', 'keys', 'sitar', 'sfx', 'strings'),
    'stem_fission': ('vocals', 'drums', 'bass', 'other'),
}
# Compatibilité historique (séparateur par défaut).
STEMS = SEPARATOR_STEMS['bs_roformer']
MAX_NOTES_PER_INSTRUMENT = 20000


MSST_MODELS_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'msst_models')
# Dépôt ZFTurbo cloné (branche main, non installé) : `inference.py` y
# dispatche aussi `deformer` et `stem_fission` via utils/settings.py.
MSST_REPO_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'msst_repo')


def _collect_stems(out_dir, label, stem_names):
    """Cherche les stems attendus dans `out_dir` (Demucs et msst identiques)."""
    stems = {}
    for name in stem_names:
        matches = glob.glob(os.path.join(out_dir, '**', f'{name}.*'), recursive=True)
        matches = [m for m in matches
                    if os.path.splitext(m)[1].lower() in ('.wav', '.mp3', '.flac')]
        if matches:
            stems[name] = matches[0]
    if not stems:
        raise ValueError(f"Aucun stem introuvable dans la sortie {label}.")
    return stems


def _run_repo_inference(audio_path, model_type, config_path, checkpoint_path=None):
    """Lance `inference.py` du dépôt cloné (cwd = racine du dépôt).

    Sans `--force_cpu` : l'appareil est choisi automatiquement
    (CUDA > XPU pour `bs_roformer`, `stem_fission` et `deformer` > MPS > CPU).
    """
    input_dir = tempfile.mkdtemp(prefix='spectral_repo_in_')
    out_dir = tempfile.mkdtemp(prefix='spectral_repo_out_')
    try:
        shutil.copy2(audio_path, os.path.join(input_dir, os.path.basename(audio_path)))
        cmd = [
            sys.executable, 'inference.py',
            '--model_type', model_type,
            '--config_path', config_path,
        ]
        if checkpoint_path:
            cmd += ['--start_check_point', checkpoint_path]
        cmd += [
            '--input_folder', input_dir,
            '--store_dir', out_dir,
            '--disable_detailed_pbar',
        ]
        result = subprocess.run(cmd, capture_output=True, text=True, timeout=1800,
                                cwd=MSST_REPO_DIR)
        shutil.rmtree(input_dir, ignore_errors=True)
        if result.returncode != 0:
            raise RuntimeError(f"{model_type} (inference.py) a échoué :\n{result.stderr[-2000:]}")
        return out_dir
    except Exception:
        shutil.rmtree(out_dir, ignore_errors=True)
        raise


def _require_files(*paths, label=''):
    missing = [p for p in paths if not os.path.exists(p)]
    if missing:
        raise FileNotFoundError(f"Modèle {label} introuvable : {', '.join(missing)}")


def separate_stems_4(audio_path, separator='bs_roformer'):
    """Sépare `audio_path` et renvoie ({nom: chemin}, dossier, noms des stems).

    `separator` : 'bs_roformer' (défaut, 4 stems), 'htdemucs' (4),
    'htdemucs_6s' (6, + guitar/piano), 'deformer' (12, par signature),
    'stem_fission' (4, embeddings de timbre). Configs et poids dans
    `backend/msst_models/`. Les fichiers temporaires sont conservés jusqu'au
    retour de l'appelant, puis supprimés.
    """
    if separator not in SEPARATOR_STEMS:
        raise ValueError(
            f"Séparateur inconnu : {separator!r} (attendu : {', '.join(SEPARATOR_STEMS)})")
    stem_names = SEPARATOR_STEMS[separator]

    if separator in ('htdemucs', 'htdemucs_6s'):
        from transcriber import _python_module_command

        out_dir = tempfile.mkdtemp(prefix='spectral_demucs_')
        try:
            cmd = _python_module_command('demucs', [
                '-n', separator,
                '-o', out_dir,
                audio_path,
            ])
            result = subprocess.run(cmd, capture_output=True, text=True, timeout=900)
            if result.returncode != 0:
                raise RuntimeError(f"Demucs a échoué :\n{result.stderr[-2000:]}")
            return _collect_stems(out_dir, 'Demucs', stem_names), out_dir, stem_names
        except Exception:
            shutil.rmtree(out_dir, ignore_errors=True)
            raise

    if separator == 'bs_roformer':
        # Via `inference.py` du dépôt : l'XPU Intel est alors utilisé
        # (le paquet msst 0.1.0 n'a que CPU/CUDA).
        config_path = os.path.join(MSST_MODELS_DIR, 'config_bs_roformer.yaml')
        checkpoint_path = os.path.join(MSST_MODELS_DIR, 'model_bs_roformer.ckpt')
        _require_files(config_path, checkpoint_path, label='BS-RoFormer')
        out_dir = _run_repo_inference(audio_path, 'bs_roformer', config_path, checkpoint_path)
        return _collect_stems(out_dir, 'BS-RoFormer', stem_names), out_dir, stem_names

    # DeFormer et Stem Fission vivent dans le dépôt cloné (branche main) :
    # `inference.py` les dispatche via utils/settings.py.
    if separator == 'deformer':
        config_path = os.path.join(MSST_REPO_DIR, 'configs', 'config_deformer_s.yaml')
        checkpoint_path = os.path.join(MSST_MODELS_DIR, 'deformer_s.pt')
        _require_files(config_path, checkpoint_path, label='DeFormer')
        out_dir = _run_repo_inference(audio_path, 'deformer', config_path, checkpoint_path)
        return _collect_stems(out_dir, 'DeFormer', stem_names), out_dir, stem_names

    # stem_fission : les poids sont nommés dans la config (dossier
    # `pretrained/stem_fission`, résolu depuis la racine du dépôt).
    config_path = os.path.join(MSST_REPO_DIR, 'configs', 'config_musdb18_stem_fission_v1_small.yaml')
    _require_files(config_path, label='Stem Fission')
    out_dir = _run_repo_inference(audio_path, 'stem_fission', config_path)
    return _collect_stems(out_dir, 'Stem Fission', stem_names), out_dir, stem_names


def mel_spectrogram(path, sr=22050, n_mels=64, fmax=8000.0, max_frames=480):
    """Spectrogramme mel normalisé d'un stem : liste de frames × mel (0-255).

    Valeurs : dB relatifs au maximum, bornés à [-60, 0], mappés sur 0-255.
    Le temps est sous-échantillonné par moyenne de blocs pour ≤ `max_frames`.
    """
    import librosa

    y, _ = librosa.load(path, sr=sr, mono=True)
    mel = librosa.feature.melspectrogram(y=y, sr=sr, n_mels=n_mels, fmax=fmax)
    db = librosa.power_to_db(mel, ref=np.max)
    db = np.clip(db, -60.0, 0.0)
    values = ((db + 60.0) / 60.0 * 255.0).round().astype(np.uint8)

    if values.shape[1] > max_frames:
        block = int(np.ceil(values.shape[1] / max_frames))
        n_blocks = int(np.ceil(values.shape[1] / block))
        padded = np.pad(values, ((0, 0), (0, n_blocks * block - values.shape[1])),
                         mode='edge')
        values = padded.reshape(values.shape[0], n_blocks, block).mean(axis=2)
        values = np.clip(values, 0, 255).astype(np.uint8)

    # JSON : [frame][mel] — le frontend dessine mel en ordonnée.
    return values.T.tolist()


def _rms(path, sr=16000):
    import librosa
    y, _ = librosa.load(path, sr=sr, mono=True)
    return float(np.sqrt(np.mean(np.square(y)))) if y.size else 0.0


def _yourmt3_preprocess_overlap(self, audio, sr):
    """Comme `YourMT3Adapter.preprocess`, mais hop = moitié de la longueur :
    chaque segment recouvre le précédent à 50 % (les notes près des frontières
    de segment ont alors une seconde chance d'être détectées)."""
    import torch
    import torchaudio
    from mt3_infer.models.yourmt3.utils.audio import slice_padded_array

    audio_tensor = torch.from_numpy(audio.astype('float32')).unsqueeze(0)
    target_sr = self.model.audio_cfg['sample_rate']
    if sr != target_sr:
        audio_tensor = torchaudio.functional.resample(audio_tensor, sr, target_sr)
    segments = slice_padded_array(
        audio_tensor.numpy(),
        self.model.audio_cfg['input_frames'],
        self.model.audio_cfg['input_frames'] // 2,
    )
    return torch.from_numpy(segments.astype('float32')).unsqueeze(1)


def _yourmt3_decode_overlap(self, outputs):
    """Comme `YourMT3Adapter.decode`, mais les temps de départ des segments
    supposent le recouvrement à 50 % (hop = input_frames // 2)."""
    import mido
    import tempfile
    from collections import Counter
    from pathlib import Path

    from mt3_infer.models.yourmt3.utils.event2note import merge_zipped_note_events_and_ties_to_notes
    from mt3_infer.models.yourmt3.utils.note2event import mix_notes
    from mt3_infer.models.yourmt3.utils.utils import write_model_output_as_midi

    total_segments = sum(arr.shape[0] for arr in outputs)
    input_frames = self.model.audio_cfg['input_frames']
    sample_rate = self.model.audio_cfg['sample_rate']
    start_secs_file = [input_frames // 2 * i / sample_rate for i in range(total_segments)]

    num_channels = self.model.task_manager.num_decoding_channels
    pred_notes_in_file = []
    n_err_cnt = Counter()
    for ch in range(num_channels):
        pred_token_arr_ch = [arr[:, ch, :] for arr in outputs]
        zipped, _events, ne_err_cnt = self.model.task_manager.detokenize_list_batches(
            pred_token_arr_ch, start_secs_file, return_events=True)
        pred_notes_ch, n_err_cnt_ch = merge_zipped_note_events_and_ties_to_notes(zipped)
        pred_notes_in_file.append(pred_notes_ch)
        n_err_cnt += n_err_cnt_ch

    pred_notes = mix_notes(pred_notes_in_file)
    with tempfile.TemporaryDirectory() as tmpdir:
        write_model_output_as_midi(pred_notes, tmpdir, "yourmt3_output",
                                   self.model.midi_output_inverse_vocab)
        midi_path = Path(tmpdir) / "model_output" / "yourmt3_output.mid"
        if not midi_path.exists():
            raise RuntimeError(f"MIDI file not created at {midi_path}")
        return mido.MidiFile(str(midi_path))


def _dedup_overlapping_notes(notes):
    """Fusionne les doublons du recouvrement : même hauteur, onsets à < 0,35 s.
    On garde le premier et on étend sa durée à celle du doublon si besoin."""
    kept = []
    for note in notes:  # déjà triées par `start`
        if kept and kept[-1]['pitch'] == note['pitch'] and note['start'] - kept[-1]['start'] < 0.35:
            kept[-1]['end'] = max(kept[-1]['end'], note['end'])
        else:
            kept.append(dict(note))
    return kept


def yourmt3_instruments(audio_path):
    """Transcription YourMT3 → [{name, program, note_count, notes}] triés.

    Recouvrement à 50 % des segments de ~2,05 s (hop = input_frames // 2) :
    les notes près des frontières de segment sont détectées ~1 s plus tôt
    qu'avec des segments contigus, puis dédupliquées.
    """
    import librosa
    import mt3_infer
    import pretty_midi

    y, _ = librosa.load(audio_path, sr=16000, mono=True)
    from mt3_infer.adapters import yourmt3 as _ym_adapter
    _orig_preprocess = _ym_adapter.YourMT3Adapter.preprocess
    _orig_decode = _ym_adapter.YourMT3Adapter.decode
    try:
        _ym_adapter.YourMT3Adapter.preprocess = _yourmt3_preprocess_overlap
        _ym_adapter.YourMT3Adapter.decode = _yourmt3_decode_overlap
        midi = mt3_infer.transcribe(y.astype(np.float32), model='yourmt3', sr=16000)
    finally:
        _ym_adapter.YourMT3Adapter.preprocess = _orig_preprocess
        _ym_adapter.YourMT3Adapter.decode = _orig_decode

    fd, temp_mid = tempfile.mkstemp(suffix='.mid')
    os.close(fd)
    try:
        midi.save(temp_mid)
        pm = pretty_midi.PrettyMIDI(temp_mid)
    finally:
        if os.path.exists(temp_mid):
            os.remove(temp_mid)

    instruments = []
    for inst in pm.instruments:
        notes = _dedup_overlapping_notes([
            {
                'start': round(float(n.start), 3),
                'end': round(float(n.end), 3),
                'pitch': int(n.pitch),
                'velocity': int(n.velocity),
            }
            for n in sorted(inst.notes, key=lambda n: n.start)
        ])[:MAX_NOTES_PER_INSTRUMENT]
        if notes:
            instruments.append({
                'name': inst.name or 'Instrument',
                'program': int(inst.program),
                'note_count': len(notes),
                'notes': notes,
            })
    return instruments


def analyze_spectral(audio_path, max_duration=60.0, keep_dir=False, separator='bs_roformer'):
    """Analyse complète : stems (mel + RMS) et instruments YourMT3.

    Si `max_duration` > 0 et le fichier est plus long, l'audio est tronqué
    avant les deux analyses (aperçu rapide). Renvoie un dict
    JSON-sérialisable ; avec `keep_dir=True`, un tuple
    `(résultat, dossier_des_stems, {nom: chemin}, noms_des_stems)`
    pour lecture des pistes. `separator` : voir SEPARATOR_STEMS.
    """
    import librosa
    import soundfile as sf

    duration = float(librosa.get_duration(path=audio_path))
    truncated = bool(max_duration and max_duration > 0 and duration > max_duration)
    work_path = audio_path
    temp_wav = None
    if truncated:
        y, sr = librosa.load(audio_path, sr=44100, mono=True, duration=max_duration)
        fd, temp_wav = tempfile.mkstemp(suffix='.wav')
        os.close(fd)
        sf.write(temp_wav, y, sr)
        work_path = temp_wav
        duration = float(len(y) / sr)

    stems, out_dir, stem_names = separate_stems_4(work_path, separator=separator)
    try:
        stem_data = {
            name: {'mel': mel_spectrogram(path), 'rms': round(_rms(path), 4)}
            for name, path in stems.items()
        }
        instruments = yourmt3_instruments(work_path)
    finally:
        if not keep_dir:
            shutil.rmtree(out_dir, ignore_errors=True)
        if temp_wav and os.path.exists(temp_wav):
            os.remove(temp_wav)

    # Fréquences centrales des 64 bandes mel (même grille que melspectrogram) :
    # sert à l'échelle d'ordonnée des spectrogrammes.
    import librosa as _librosa
    _edges = _librosa.mel_frequencies(66, fmin=0.0, fmax=8000.0)
    _freqs = [round(float(v), 1) for v in ((_edges[:-1] + _edges[1:]) / 2.0)[:64]]

    result = {
        'success': True,
        'duration': round(duration, 2),
        'truncated': truncated,
        'mel': {'n_mels': 64, 'fmax': 8000.0, 'sr': 22050, 'freqs': _freqs},
        'stems': stem_data,
        'instruments': instruments,
    }
    if keep_dir:
        return result, out_dir, stems, stem_names
    return result
