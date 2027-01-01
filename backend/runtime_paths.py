"""Chemins d'exécution, surchargeables par variables d'environnement.

Défauts (comportement historique du projet de développement) :
  - données : <racine du projet>/uploads et <backend>/server.log
  - modèles : ~/piano_transcription_inference_data

Variables :
  AUDIOSCORE_DATA_DIR   dossier racine des données d'exécution
                        (uploads/ et server.log y sont créés)
  AUDIOSCORE_MODEL_DIR  dossier des poids du modèle de transcription
"""
import os


def data_dir():
    """Dossier racine des données d'exécution, ou None pour les défauts historiques."""
    value = os.environ.get('AUDIOSCORE_DATA_DIR')
    return os.path.abspath(value) if value else None


def model_dir():
    """Dossier des poids du modèle (checkpoint piano_transcription)."""
    return os.environ.get('AUDIOSCORE_MODEL_DIR') or os.path.join(
        os.path.expanduser('~'), 'piano_transcription_inference_data')
