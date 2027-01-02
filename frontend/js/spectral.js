/* ═══════════════════════════════════════════════════════════════════════════
   Analyse spectrale — stems Demucs (spectrogrammes mel) + piano-roll
   YourMT3 coloré par instrument. Légende avec toggles → includedParts.
   ═══════════════════════════════════════════════════════════════════════════ */

let spectralData = null;
let spectralJobId = null;
const spectralPlayers = {}; // nom de stem -> {audio, button, card, visible}
let spectralPlaying = false;
let spectralPosition = 0;
let spectralRafId = null;
let spectralIncludedParts = new Set();
window.includedParts = spectralIncludedParts;

function _resetPlayerIcons() {
  for (const { button, card } of Object.values(spectralPlayers)) {
    if (button) button.textContent = '▶';
    if (card) card.classList.remove('playing');
  }
}

function stopAllSpectralPlayers() {
  for (const { audio } of Object.values(spectralPlayers)) {
    if (audio) audio.pause();
  }
  _resetPlayerIcons();
}

function updateSpectralTimeUI() {
  const fraction = spectralData?.duration ? spectralPosition / spectralData.duration : 0;
  document.querySelectorAll('.spectral-playhead').forEach(el => {
    const wrap = el.parentElement;
    const canvas = wrap?.querySelector('canvas');
    const rect = wrap?.getBoundingClientRect();
    if (!canvas || !rect) return;
    const gutterCss = (Number(canvas.dataset.gutterX) || 0) * (rect.width / canvas.width);
    el.style.left = (gutterCss + fraction * (rect.width - gutterCss)) + 'px';
  });
  const fill = document.getElementById('spectral-progress-fill');
  if (fill) fill.style.width = (fraction * 100) + '%';
  const timeEl = document.getElementById('spectral-time');
  if (timeEl && spectralData) timeEl.textContent = `${formatTime(spectralPosition)} / ${formatTime(spectralData.duration)}`;
}

function _stopPlayheadLoop() {
  if (spectralRafId !== null) cancelAnimationFrame(spectralRafId);
  spectralRafId = null;
}

function _startPlayheadLoop() {
  if (spectralRafId !== null) return;
  const tick = () => {
    const master = Object.values(spectralPlayers).find(e => e?.audio && !e.audio.paused);
    if (!master) {
      _stopPlayheadLoop();
      spectralPlaying = false;
      const playBtn = document.getElementById('btn-spectral-play');
      if (playBtn) playBtn.textContent = '▶';
      _resetPlayerIcons();
      return;
    }
    spectralPosition = master.audio.currentTime;
    updateSpectralTimeUI();
    spectralRafId = requestAnimationFrame(tick);
  };
  spectralRafId = requestAnimationFrame(tick);
}

function _stemAudio(name, entry) {
  const audio = entry?.audio || new Audio(`/api/spectral-stem/${spectralJobId}/${name}`);
  audio.addEventListener('ended', () => {
    if (entry) { entry.button.textContent = '▶'; entry.card.classList.remove('playing'); }
  });
  if (entry) entry.audio = audio;
  return audio;
}

function playSelectedStems() {
  if (!spectralJobId) return;
  stopAllSpectralPlayers();
  let started = false;
  for (const [name, entry] of Object.entries(spectralPlayers)) {
    if (!entry || !entry.visible) continue;
    const audio = _stemAudio(name, entry);
    try { audio.currentTime = spectralPosition; } catch (_) { /* métadonnées pas encore chargées */ }
    audio.play().catch(err => console.error('[Spectral] Lecture', name, err));
    if (entry.button) entry.button.textContent = '⏸';
    if (entry.card) entry.card.classList.add('playing');
    started = true;
  }
  if (started) {
    spectralPlaying = true;
    const playBtn = document.getElementById('btn-spectral-play');
    if (playBtn) playBtn.textContent = '⏸';
    _startPlayheadLoop();
  }
}

function pauseSelectedStems() {
  stopAllSpectralPlayers();
  spectralPlaying = false;
  _stopPlayheadLoop();
  const playBtn = document.getElementById('btn-spectral-play');
  if (playBtn) playBtn.textContent = '▶';
}

function stopSpectralPlayback() {
  pauseSelectedStems();
  spectralPosition = 0;
  for (const { audio } of Object.values(spectralPlayers)) {
    if (audio) { try { audio.currentTime = 0; } catch (_) {} }
  }
  updateSpectralTimeUI();
}

function seekSpectral(time) {
  if (!spectralData) return;
  spectralPosition = Math.max(0, Math.min(spectralData.duration, time));
  for (const { audio } of Object.values(spectralPlayers)) {
    if (audio) { try { audio.currentTime = spectralPosition; } catch (_) {} }
  }
  updateSpectralTimeUI();
}

function seekFromClick(event, canvas) {
  if (!spectralData || !canvas) return;
  const rect = canvas.getBoundingClientRect();
  const gutterCss = (Number(canvas.dataset.gutterX) || 0) * (rect.width / canvas.width);
  const usable = rect.width - gutterCss;
  if (usable <= 0) return;
  const fraction = Math.max(0, Math.min(1, (event.clientX - rect.left - gutterCss) / usable));
  seekSpectral(fraction * spectralData.duration);
}

function bindSeekToWrap(wrap) {
  if (!wrap || wrap.dataset.seekBound) return;
  wrap.dataset.seekBound = '1';
  const canvas = wrap.querySelector('canvas');
  wrap.addEventListener('click', (event) => {
    if (event.target.tagName === 'BUTTON') return;
    seekFromClick(event, canvas);
  });
}

document.getElementById('btn-spectral-play')?.addEventListener('click', () => {
  if (spectralPlaying) pauseSelectedStems();
  else playSelectedStems();
});
document.getElementById('btn-spectral-stop')?.addEventListener('click', stopSpectralPlayback);
document.getElementById('spectral-progress')?.addEventListener('click', (event) => {
  if (!spectralData) return;
  const rect = event.currentTarget.getBoundingClientRect();
  seekSpectral(((event.clientX - rect.left) / rect.width) * spectralData.duration);
});

/* Met à jour un stem : le son uniquement (le visuel reste toujours affiché)
   et synchronise sa case d'en-tête. */
function setStemVisible(name, visible) {
  const entry = spectralPlayers[name];
  if (!entry) return;
  entry.visible = visible;
  if (entry.headerCheckbox) entry.headerCheckbox.checked = visible;
  if (spectralPlaying) {
    if (visible) {
      const audio = _stemAudio(name, entry);
      try { audio.currentTime = spectralPosition; } catch (_) {}
      audio.play().catch(err => console.error('[Spectral] Lecture', name, err));
      entry.button.textContent = '⏸';
      entry.card.classList.add('playing');
    } else if (entry.audio && !entry.audio.paused) {
      entry.audio.pause();
    }
  }
}

function toggleStemPlayback(name) {
  if (!spectralJobId) return;
  const entry = spectralPlayers[name];
  if (entry?.audio && !entry.audio.paused) {
    entry.audio.pause();
    spectralPlaying = false;
    _stopPlayheadLoop();
    const playBtn = document.getElementById('btn-spectral-play');
    if (playBtn) playBtn.textContent = '▶';
    return;
  }
  stopAllSpectralPlayers();
  const audio = _stemAudio(name, entry);
  audio.play().catch(err => console.error('[Spectral] Lecture', name, err));
  if (entry?.button) entry.button.textContent = '⏸';
  if (entry?.card) entry.card.classList.add('playing');
  // Le playhead doit avancer aussi en lecture isolée d'un stem.
  spectralPlaying = true;
  const playBtn = document.getElementById('btn-spectral-play');
  if (playBtn) playBtn.textContent = '⏸';
  _startPlayheadLoop();
}

const STEM_LABELS = {
  drums: '🥁 Batterie',
  bass: '🎸 Basse',
  other: '🎻 Autre (résiduel)',
  vocals: '🎤 Voix',
  guitar: '🎸 Guitare',
  piano: '🎹 Piano',
  ac_guitar: '🎸 Guitare acoustique',
  e_guitar: '🎸 Guitare électrique',
  wind: '🪈 Vents',
  pitched_perc: '🥁 Percussions accordées',
  keys: '🎼 Claviers',
  sitar: '🎻 Sitar',
  sfx: '🔊 Effets',
  strings: '🎻 Cordes',
};

/* Couleur par famille de programme General MIDI. */
function spectralColorForProgram(program) {
  if (program >= 120) return '#7f8c8d'; // batteries / percussions
  if (program >= 96)  return '#ff6b9d'; // ethnique / voix chantée
  if (program >= 88)  return '#2ecc71'; // effets synthétiques
  if (program >= 80)  return '#e67e22'; // pads synthétiques
  if (program >= 72)  return '#3498db'; // leads synthétiques
  if (program >= 64)  return '#f39c12'; // tuyaux
  if (program >= 56)  return '#ff7f50'; // anches
  if (program >= 48)  return '#ffd166'; // cuivres
  if (program >= 40)  return '#4da6ff'; // cordes / ensembles
  if (program >= 32)  return '#9b59b6'; // cordes
  if (program >= 24)  return '#1abc9c'; // basses
  if (program >= 16)  return '#95a5a6'; // guitares
  if (program >= 8)   return '#a3c2c2'; // orgues
  return '#f5c542';                     // pianos / chromatiques
}

/* Correspondance programme General MIDI -> stems (cohérence gauche/droite).
   Les stems absents du séparateur courant sont simplement ignorés. */
function stemNamesForProgram(program) {
  if (program >= 120) return ['drums'];
  if (program >= 112) return ['sfx'];
  if (program >= 104) return ['pitched_perc'];
  if (program >= 96)  return ['vocals'];
  if (program >= 72)  return ['keys'];
  if (program >= 64)  return ['wind'];
  if (program >= 56)  return ['wind'];
  if (program >= 48)  return ['wind'];
  if (program >= 40)  return ['strings'];
  if (program >= 32)  return ['strings'];
  if (program >= 24)  return ['bass'];
  if (program >= 16)  return ['guitar', 'ac_guitar', 'e_guitar'];
  if (program >= 8)   return ['keys'];
  return ['piano', 'keys'];
}

/* Colormap inferno (5 arrêts) pour les spectrogrammes. */
const INFERNO_STOPS = [
  [0, 0, 4], [67, 25, 127], [204, 71, 120], [251, 178, 50], [252, 255, 191],
];
function infernoColor(v255) {
  const t = Math.max(0, Math.min(255, v255)) / 255 * (INFERNO_STOPS.length - 1);
  const i = Math.min(INFERNO_STOPS.length - 2, Math.floor(t));
  const f = t - i;
  return INFERNO_STOPS[i].map((c, k) => Math.round(c + (INFERNO_STOPS[i + 1][k] - c) * f));
}

function renderSpectrogram(canvas, mel, freqs) {
  // mel : [frame][mel] — hauteur = nombre de bandes mel.
  // Gouttière gauche (fréquences) et bande basse (secondes) pour les échelles.
  const GUTTER_X = 40;
  const GUTTER_BOTTOM = 16;
  const frames = mel.length;
  const bands = frames ? mel[0].length : 0;
  if (!frames || !bands) return;
  const off = document.createElement('canvas');
  off.width = frames;
  off.height = bands;
  const octx = off.getContext('2d');
  const img = octx.createImageData(frames, bands);
  for (let x = 0; x < frames; x++) {
    for (let y = 0; y < bands; y++) {
      // y=0 en haut du canvas → bande mel la plus haute (fmax).
      const [r, g, b] = infernoColor(mel[x][bands - 1 - y]);
      const idx = (y * frames + x) * 4;
      img.data[idx] = r; img.data[idx + 1] = g; img.data[idx + 2] = b; img.data[idx + 3] = 255;
    }
  }
  octx.putImageData(img, 0, 0);
  canvas.width = frames + GUTTER_X;
  canvas.height = bands + GUTTER_BOTTOM;
  canvas.dataset.gutterX = String(GUTTER_X);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(off, GUTTER_X, 0, frames, bands);

  // Échelle des fréquences (ordonnée), repères sur les bandes mel les plus proches.
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.font = '10px sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  for (const tick of [0, 250, 500, 1000, 2000, 4000, 8000]) {
    if (!freqs || !freqs.length) break;
    let nearest = 0;
    for (let b = 1; b < freqs.length; b++) {
      if (Math.abs(freqs[b] - tick) < Math.abs(freqs[nearest] - tick)) nearest = b;
    }
    const y = bands - 1 - nearest;
    ctx.fillText(tick >= 1000 ? `${tick / 1000} k` : String(tick), 2, y);
  }
  // Échelle du temps (abscisse), tous les 5 s.
  const duration = spectralData?.duration || 0;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (let t = 0; t <= duration; t += 5) {
    ctx.fillText(`${t}s`, GUTTER_X + (frames * t) / duration, bands + 3);
  }
}

const PIANO_ROLL_MAX_PITCH = 108; // C8
const PIANO_ROLL_MIN_PITCH = 21;  // A0

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

function renderPianoRoll(canvas) {
  if (!spectralData || !canvas) return;
  const duration = spectralData.duration || 0;
  // Échelle adaptative : les données occupent toute la largeur utile
  // (sinon le playhead et les étiquettes de secondes désaccordent).
  const pxPerSec = Math.max(8, Math.ceil(600 / Math.max(duration, 1)));
  const pxPerSemi = 3.5;
  const GUTTER_X = 30;      // échelle des notes (ordonnée)
  const GUTTER_BOTTOM = 16; // échelle du temps (abscisse)
  const width = Math.ceil(duration * pxPerSec) + GUTTER_X;
  const height = Math.ceil((PIANO_ROLL_MAX_PITCH - PIANO_ROLL_MIN_PITCH + 1) * pxPerSemi) + GUTTER_BOTTOM;
  canvas.width = width;
  canvas.height = height;
  canvas.dataset.gutterX = String(GUTTER_X);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#0f1420';
  ctx.fillRect(0, 0, width, height);

  // Grille : toutes les 5 s verticalement, toutes les 12 demi-tons horizontalement.
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 1;
  for (let t = 5; t < duration; t += 5) {
    ctx.beginPath(); ctx.moveTo(GUTTER_X + t * pxPerSec + 0.5, 0); ctx.lineTo(GUTTER_X + t * pxPerSec + 0.5, height - GUTTER_BOTTOM); ctx.stroke();
  }
  for (let p = PIANO_ROLL_MAX_PITCH; p >= PIANO_ROLL_MIN_PITCH; p -= 12) {
    const y = (PIANO_ROLL_MAX_PITCH - p) * pxPerSemi + 0.5;
    ctx.beginPath(); ctx.moveTo(GUTTER_X, y); ctx.lineTo(width, y); ctx.stroke();
  }

  const included = spectralIncludedParts;
  for (const inst of spectralData.instruments || []) {
    if (!included.has(inst.name + '|' + inst.program)) continue;
    const color = spectralColorForProgram(inst.program);
    for (const note of inst.notes || []) {
      if (note.pitch < PIANO_ROLL_MIN_PITCH || note.pitch > PIANO_ROLL_MAX_PITCH) continue;
      const x = GUTTER_X + note.start * pxPerSec;
      const w = Math.max(2, (note.end - note.start) * pxPerSec);
      const y = (PIANO_ROLL_MAX_PITCH - note.pitch) * pxPerSemi;
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.35 + 0.65 * (note.velocity / 127);
      ctx.fillRect(x, y, w, pxPerSemi);
    }
  }
  ctx.globalAlpha = 1;

  // Échelles : noms de notes sur les lignes d'octave, secondes tous les 5 s.
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.font = '10px sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  for (let p = PIANO_ROLL_MAX_PITCH; p >= PIANO_ROLL_MIN_PITCH; p -= 12) {
    if (p % 12 !== 0) continue;
    const y = (PIANO_ROLL_MAX_PITCH - p) * pxPerSemi;
    ctx.fillText(NOTE_NAMES[p % 12] + (Math.floor(p / 12) - 1), 2, y);
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (let t = 0; t <= duration; t += 5) {
    ctx.fillText(`${t}s`, GUTTER_X + t * pxPerSec, height - GUTTER_BOTTOM + 3);
  }
}

function buildLegend() {
  const legend = document.getElementById('spectral-legend');
  if (!legend || !spectralData) return;
  legend.innerHTML = '';
  const seen = new Set();
  for (const inst of spectralData.instruments || []) {
    const key = inst.name + '|' + inst.program;
    if (seen.has(key)) continue;
    seen.add(key);
    const label = document.createElement('label');
    label.className = 'spectral-legend-item';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = true;
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) spectralIncludedParts.add(key);
      else spectralIncludedParts.delete(key);
      renderPianoRoll(document.getElementById('spectral-pianoroll'));
      // Cohérence : la case pilote aussi le mix (le son) via la correspondance
      // programme -> stems (les stems absents sont ignorés).
      for (const stem of stemNamesForProgram(inst.program)) {
        setStemVisible(stem, checkbox.checked);
      }
    });
    const swatch = document.createElement('span');
    swatch.className = 'spectral-swatch';
    swatch.style.background = spectralColorForProgram(inst.program);
    const text = document.createElement('span');
    text.textContent = `${inst.name} (programme ${inst.program}) — ${inst.note_count} notes`;
    label.append(checkbox, swatch, text);
    legend.appendChild(label);
  }
  // Tout est inclus par défaut : initialiser l'ensemble.
  spectralIncludedParts = new Set(seen);
  window.includedParts = spectralIncludedParts;
}

function renderSpectral() {
  const stemsEl = document.getElementById('spectral-stems');
  if (!stemsEl || !spectralData) return;
  stemsEl.innerHTML = '';
  // Deux zones seulement : piano-roll à gauche, cartes de stems à droite.
  // La case d'en-tête pilote le son uniquement ; le visuel reste affiché.
  // Pistes quasi vides (RMS < 0,005, ex. drums/vocals sur un piano solo) :
  // pas de carte, pas de son. Si tout est sous le seuil, on garde tout.
  const entries = Object.entries(spectralData.stems || {});
  const visibleEntries = entries.filter(([, data]) => (data.rms ?? 0) >= 0.005);
  for (const [name, data] of (visibleEntries.length ? visibleEntries : entries)) {
    const card = document.createElement('div');
    card.className = 'spectral-stem-card';
    const header = document.createElement('div');
    header.className = 'spectral-stem-header';
    const title = document.createElement('strong');
    title.textContent = STEM_LABELS[name] || name;
    const meta = document.createElement('span');
    meta.className = 'spectral-stem-meta';
    meta.textContent = `RMS ${data.rms}`;
    const toggle = document.createElement('label');
    toggle.className = 'spectral-stem-toggle';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = true;
    cb.addEventListener('change', () => setStemVisible(name, cb.checked));
    toggle.append(cb, document.createTextNode(' ' + (STEM_LABELS[name] || name)));

    const playBtn = document.createElement('button');
    playBtn.className = 'spectral-stem-play';
    playBtn.type = 'button';
    playBtn.textContent = '▶';
    playBtn.title = `Écouter la piste « ${STEM_LABELS[name] || name} » en isolation`;
    playBtn.addEventListener('click', () => toggleStemPlayback(name));
    header.append(title, meta, toggle, playBtn);

    const wrap = document.createElement('div');
    wrap.className = 'spectral-canvas-wrap';
    const canvas = document.createElement('canvas');
    canvas.className = 'spectral-canvas';
    renderSpectrogram(canvas, data.mel, spectralData.mel?.freqs);
    const playhead = document.createElement('div');
    playhead.className = 'spectral-playhead';
    wrap.append(canvas, playhead);
    card.append(header, wrap);
    stemsEl.appendChild(card);
    spectralPlayers[name] = {
      audio: null, button: playBtn, card, visible: true,
      headerCheckbox: cb,
    };
    bindSeekToWrap(wrap);
  }
  buildLegend();
  renderPianoRoll(document.getElementById('spectral-pianoroll'));
  bindSeekToWrap(document.getElementById('spectral-pianoroll-wrap'));
  updateSpectralTimeUI();
}

async function runSpectralAnalysis(file) {
  const maxDurationEl = document.getElementById('spectral-max-duration');
  const maxDuration = maxDurationEl ? (maxDurationEl.value || 60) : 60;
  showSection('loading');
  const stepEl = document.getElementById('loading-step');
  if (stepEl) stepEl.textContent = '📊 Analyse spectrale : séparation Demucs + YourMT3…';
  const formData = new FormData();
  formData.append('audio', file, file.name);
  formData.append('max_duration', String(maxDuration));
  formData.append('separator', document.getElementById('spectral-separator')?.value || 'bs_roformer');

  try {
    const response = await fetch('/api/spectral', { method: 'POST', body: formData });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Échec de l\'analyse spectrale');
    spectralData = data;
    spectralJobId = data.jobId || null;
    stopSpectralPlayback();
    for (const key of Object.keys(spectralPlayers)) delete spectralPlayers[key];
    const meta = document.getElementById('spectral-meta');
    if (meta) {
      meta.textContent = (data.file_name ? `Fichier : ${data.file_name} · ` : '') +
        `Durée analysée : ${data.duration} s` +
        (data.truncated ? ' (tronqué)' : '') +
        ` · ${data.instruments?.length || 0} instruments détectés`;
    }
    renderSpectral();
    showSection('spectral');
  } catch (err) {
    showSection('upload');
    showToast(`📊 ${err.message}`, 'error', 8000);
    console.error('[Spectral]', err);
  }
}

document.getElementById('btn-spectral-new')?.addEventListener('click', () => {
  stopSpectralPlayback();
  showSection('upload');
  resetModeState();
});

