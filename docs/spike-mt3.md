# Spike MT3 — exploitabilité en local (2027-01-01)

Objectif : vérifier que `mt3-infer` (openmirlab) tourne dans le venv du
projet (Python 3.10.11, numpy 1.26.4, torch 2.7.1+xpu, XPU détecté),
sans casser l'existant, et que la sortie préserve l'instrument par note.

## Installation

```powershell
venv\Scripts\python.exe -m pip install "mt3-infer @ git+https://github.com/openmirlab/mt3-infer.git"
venv\Scripts\python.exe -m pip install "transformers==4.43.4"   # voir ci-dessous
```

- `mt3-infer 0.2.0` installé, import OK. numpy et torch inchangés.
- `transformers` est arrivé en 5.20.2 (contrainte déclarée `>=4.35.0`,
  sans borne supérieure) puis redescendu en 4.43.4 : en 5.x, MR-MT3 échoue
  sur `T5Stack.get_extended_attention_mask` (supprimé).
- Cache des checkpoints : `$MT3_CHECKPOINT_DIR` (défaut `.mt3_checkpoints/`,
  ajouté au `.gitignore`). Premier usage uniquement : ~175 Mo (MR-MT3,
  sha256 vérifié) puis ~536 Mo (YourMT3, git-lfs). Ensuite : inférence
  100 % locale, sans appel réseau.
- Appareil : **CPU** pour les trois modèles — `mt3-infer` ne reconnaît que
  `cpu` / `cuda` / `cuda:N` ; l'XPU Intel n'est pas détecté.

## Résultats sur « Mazurka short.flac » (3,1 s, piano seul)

| Modèle | Résultat | Instruments émis |
|---|---|---|
| `mr_mt3` (MIT) | ❌ `T5Block.forward() got an unexpected keyword argument 'past_key_values'` | — |
| `mt3_pytorch` (pas de licence déclarée) | ❌ même erreur | — |
| `yourmt3` (Apache-2.0, 8 stems) | ✅ ~50 s (chargement inclus) | `Acoustic Piano`, programme 0, 28 notes |

Le bug est dans le code vendored commun (`models/mr_mt3/t5.py:544` :
`past_key_values=` alors que `T5Block` prend `past_key_value` depuis
longtemps). Il frappe donc les deux modèles hérités de la même base T5,
pas seulement une version de `transformers` : **YourMT3 est le seul à
fonctionner tel quel en 0.2.0.**

## Conséquences pour la suite

- **Choix par défaut : YourMT3** (licence propre, 8 stems, classification
  par instrument préservée dans le MIDI de sortie).
- Le piano reste traité par le pipeline piano actuel ; MT3 ne sert que pour
  les autres classes.
- `run_mt3()` actuel (`/mt3` Docker, tuples sans instrument) doit être
  remplacé par l'API `mt3_infer.transcribe(y, sr=16000, model=...)` qui
  renvoie un `PrettyMIDI` complet (nom + programme par instrument).
- Testé sur « 03 Piste 3 » (247,5 s, multi-instruments + voix) :
  `yourmt3` produit 11 instruments / 7 005 notes en 257,8 s CPU
  (classification par famille, pas de distinction soprano/alto/tenor/bass).

## Comparaison des séparateurs (exploration A/B/C, comportement inchangé)

### `htdemucs` (4 stems) vs `htdemucs_6s` (6 stems)

- Mazurka short (3,1 s) : `other` domine dans les deux cas (RMS 0,0591
  vs 0,060), tous les autres stems quasi silencieux.
- Mazurka complète (vrai piano) : `other` 0,0849, `piano` seulement 0,007
  dans le modèle 6s — le piano classique est classé surtout « other »
  (le modèle 6s est entraîné sur pop/rock, pas sur piano classique).
  `--two-stems other` capture donc mieux le piano que le stem `piano` du 6s.

### BS-RoFormer (`msst`, 4 stems) vs Demucs (`htdemucs`), « 03 Piste 3 », premiers 60 s

| Stem    | BS-RoFormer | Demucs |
| ------- | ----------- | ------ |
| bass    | 0,0633      | 0,0004 |
| drums   | 0,0014      | 0,0011 |
| other   | 0,0530      | 0,0859 |
| vocals  | 0,0703      | 0,0635 |

Original : RMS 0,1145. Les deux modèles diffèrent fortement sur la basse
dans l'intro (BS-RoFormer en attribue beaucoup plus). BS-RoFormer est
beaucoup plus lent sur CPU : 154,1 s pour 60 s (2,57× temps réel) contre
~0,24× pour Demucs sur le fichier complet (58,3 s pour 247,5 s).

### DeFormer (12 stems) sur XPU

- Avec `attention_chunk_rows: 32` (config livrée), DeFormer faisait un OOM
  sur l'XPU à `F.scaled_dot_product_attention` (`layers.py:123`) : la matrice
  de scores fp32 fait ~4,2 GiB à ce chunk, et l'autocast bf16 n'était actif
  que sur CUDA (`_body_autocast` : `enabled=x.is_cuda`).
- Deux patchs locaux (dépôt `msst_repo`, gitignoré) : `attention_chunk_rows`
  32 → 16 et autocast bf16 activé aussi sur XPU. Sortie inchangée (basse
  RMS 0,0734 vs 0,0732 en CPU).
- « 03 Piste 3 », 20 s : **88 s sur XPU contre 1303 s sur CPU** (~15×).
  DeFormer est donc ajouté à `INTEL_GPU_MODELS` (`bs_roformer`, `stem_fission`,
  `deformer`). Demucs reste sur CPU (son CLI n'a que `cuda`/`cpu`).
