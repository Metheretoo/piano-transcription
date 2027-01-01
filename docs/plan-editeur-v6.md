# Plan éditeur v6 — 8 demandes, 9 étapes

Implémenté à partir de v5.2 (HEAD `ef973`). Chaque étape est indépendante,
testable, et vérifiée par la suite `node --test frontend/js/editor.test.js`
(filet de sécurité créé à l'étape 0 ; 31 tests au total).

## Demandes → étapes

| # | Demande | Étape | Résultat |
|---|---------|-------|----------|
| 1 | Bouton page d'accueil sans transcription | 1 | `✏️ Éditeur vierge` → `openBlankEditor()` → `editor.loadScore(editor.createBlankScore())` |
| 2 | Éditeur vierge, taille normale | 2 | 20 mesures (5 systèmes × 4), silences ronds, 4/4, Do, 120 BPM |
| 3 | Durée sélectionnée à l'insertion | 3 | `editor.selectedDuration` persistant ; fin du `'q'` codé en dur |
| 4 | Multi-sélection souris (marquee) | 4 | Drag sur le fond du SVG → `selectIds()` ; `Ctrl` = additif |
| 5 | Actions en lot | 5 | Transposition, enharmonie, durée, point, suppression, main : boucle, un seul historique/rendu ; `Ctrl+↑/↓` = ±2 |
| 6 | Ajout de mesures | 6 | `addMeasure()` / `removeLastMeasure()` (`+`/`-`) + croissance à l'insertion/collage |
| 7 | Entrée clavier de hauteur | 7 | `a`=La … `g`=Sol, `Shift` = dièse, `z`/`m` = octave, `r`/`n`/`1`/`2`/`'` |
| 8 | Copie/collage de la sélection | 8 | `clipboard` = tableau trié, offsets relatifs préservés, un seul historique |

## Décisions validées

- **Hauteur anglo-saxonne** : `A`=La, `B`=Si, `C`=Do, `D`=Ré, `E`=Mi, `F`=Fa, `G`=Sol.
- **Touches *plaines* uniquement** pour la hauteur (jamais `Ctrl`/`Alt`) afin d'éviter les
  raccourcis navigateur/système (`Ctrl+W/T/N/O/R/S`, `Ctrl+Tab`, `Alt`+lettre…). Le `Ctrl`
  est réservé à `C/X/V/Z/Y/A` (copier/couper/coller/annuler/rétablir/tout sélectionner).
- **Dièses** : `Shift` + lettre, uniquement pour `a, c, d, f, g` (`Shift+b/e` sans effet).
- **Octave** : `z` = −1, `m` = +1 ; base Do 4 (droite) / Do 3 (gauche), bornée ±2.
- **Durée** : l'insertion reprend toujours la durée *déjà sélectionnée* (boutons Durée /
  touches `w/h/q/8/6`) ; le point `.` reste une action sur la sélection.
- **±1/2 ton** = ±1 demi-ton (↑/↓) et ±2 demi-tons (`Ctrl+↑/↓`).
- **5 portées × 4 mesures** = 5 systèmes (grand staff) × 4 = 20 mesures.
- **Copie/collage** = presse-papiers interne uniquement.

## Risques traités

- `_pushHistory()` une seule fois par opération en lot ; `startBeat` reconstruits par
  mesure locale ; octave +1 de la clé de Fa au rendu (la clé stockée n'est pas la clé affichée).
- Marquee distingué du drag & drop (départ sur le fond, pas sur un notehead) et le
  `click` suivant le `mouseup` est inhibé pour ne pas désélectionner.
- `MPR` responsive : le « 5 × 4 » n'apparaît qu'à largeur suffisante (plafond 5, cf. `renderer.js`).

## Fichiers touchés

`frontend/index.html`, `frontend/css/style.css`, `frontend/js/app.js`,
`frontend/js/editor.js`, `frontend/js/renderer.js`, `frontend/js/editor.test.js` (nouveau),
`README.md`, ce document. Aucun changement backend.
