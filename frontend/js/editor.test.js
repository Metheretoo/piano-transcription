/**
 * editor.test.js — Filet de sécurité (étape 0, aucune dépendance)
 * Lancer : node --test frontend/js/editor.test.js
 * Charge editor.js dans un contexte vm avec des faux renderer/document/showToast.
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadEditor() {
  const source = fs.readFileSync(path.join(__dirname, 'editor.js'), 'utf8');
  const elements = new Map();
  const fakeElement = () => ({
    innerHTML: '',
    style: {},
    disabled: false,
    textContent: '',
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    addEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    getAttribute() { return null; },
    setAttribute() {},
    closest() { return null; },
  });
  const context = {
    console,
    document: {
      getElementById(id) {
        if (!elements.has(id)) elements.set(id, fakeElement());
        return elements.get(id);
      },
    },
    showToast() {},
    window: {},
  };
  vm.createContext(context);
  vm.runInContext(
    source + '\n;globalThis.__exports = { ScoreEditor, midiToVexflowKey, vexflowKeyToMidi, midiToNoteName, getRestKey, DUR_TO_BEATS };',
    context,
  );
  return context.__exports;
}

const { ScoreEditor, midiToVexflowKey, vexflowKeyToMidi, midiToNoteName, getRestKey } = loadEditor();

function makeRenderer() {
  return {
    onNoteClick(cb) { this._clickCb = cb; },
    onNoteRightClick() {},
    render() {},
    highlightNote() {},
    clearHighlight() {},
    showHighestNote: false,
  };
}

let idSeq = 0;
function nextId() { return 'n' + (++idSeq); }

function makeNote({ pitch = 60, dur = 'q', duration, startBeat = 0, hand = 'treble', isRest = false, id } = {}) {
  const beats = { w: 4, h: 2, q: 1, '8': 0.5, '16': 0.25 }[dur];
  return {
    id: id || nextId(),
    keys: isRest ? [getRestKey(dur, hand)] : [midiToVexflowKey(pitch)],
    durationStr: dur,
    dots: 0,
    isRest,
    startBeat,
    duration: duration ?? beats,
    midiPitch: isRest ? null : pitch,
    hand,
    amplitude: isRest ? 0 : 0.7,
  };
}

function emptyScore(measures = []) {
  return { tempo: 120, timeSignature: [4, 4], keySignature: 'C', totalMeasures: measures.length, measures, pedalMarkings: [], chordSymbols: [] };
}

test('helpers: midiToVexflowKey / vexflowKeyToMidi aller-retour (dièses et bémols)', () => {
  for (const keySig of ['C', 'G', 'F', 'Bb', 'Eb']) {
    for (let pitch = 21; pitch <= 108; pitch++) {
      assert.equal(vexflowKeyToMidi(midiToVexflowKey(pitch, keySig)), pitch, `${pitch} en ${keySig}`);
    }
  }
  assert.equal(midiToVexflowKey(60), 'c/4');
  assert.equal(midiToVexflowKey(61, 'F'), 'db/4');
  assert.equal(midiToVexflowKey(61, 'C'), 'c#/4');
});

test('helpers: noms FR et clés de silence', () => {
  assert.equal(midiToNoteName(60), 'Do 4');
  assert.equal(midiToNoteName(61), 'Do♯ 4');
  assert.equal(midiToNoteName(48), 'Do 3');
  assert.equal(getRestKey('w', 'treble'), 'd/5');
  assert.equal(getRestKey('w', 'bass'), 'f/3');
  assert.equal(getRestKey('q', 'bass'), 'd/3');
});

function same(actual, expected) {
  // Comparaison par valeur : les objets créés dans le contexte vm ont d'autres prototypes.
  assert.equal(JSON.stringify(actual), JSON.stringify(expected));
}

test('_makeRestsForDuration: découpage standard', () => {
  const ed = new ScoreEditor(makeRenderer());
  const one = ed._makeRestsForDuration(0, 1.0, 'treble');
  assert.equal(one.length, 1);
  assert.equal(one[0].durationStr, 'q');
  assert.equal(one[0].startBeat, 0);
  same(one[0].keys, ['b/4']);

  const dotted = ed._makeRestsForDuration(1, 1.5, 'treble');
  assert.deepEqual([dotted[0].durationStr, dotted[0].dots, dotted[0].startBeat], ['q', 1, 1]);

  const half = ed._makeRestsForDuration(0, 2.0, 'bass');
  assert.deepEqual([half[0].durationStr, half[0].dots], ['h', 0]);
  same(half[0].keys, ['d/3']);
});

test('_insertNoteIntoVoice: remplacement exact d’un silence', () => {
  const ed = new ScoreEditor(makeRenderer());
  ed.scoreData = emptyScore([]);
  const voice = [makeNote({ isRest: true, dur: 'q', startBeat: 0, hand: 'treble' })];
  const note = makeNote({ pitch: 64, startBeat: 0, hand: 'treble' });
  assert.equal(ed._insertNoteIntoVoice(voice, note, 'treble'), true);
  assert.equal(voice.length, 1);
  assert.equal(voice[0], note);
});

test('_insertNoteIntoVoice: fusion dans un accord au même startBeat', () => {
  const ed = new ScoreEditor(makeRenderer());
  ed.scoreData = emptyScore([]);
  const chord = makeNote({ pitch: 60, startBeat: 1, hand: 'treble' });
  const voice = [makeNote({ isRest: true, dur: 'q', startBeat: 0, hand: 'treble' }), chord];
  const added = makeNote({ pitch: 67, startBeat: 1, hand: 'treble' });
  assert.equal(ed._insertNoteIntoVoice(voice, added, 'treble'), true);
  assert.equal(voice.length, 2);
  assert.deepEqual(chord.keys, ['c/4', 'g/4']);
  assert.equal(added.duration, chord.duration);
});

test('_insertNoteIntoVoice: découpage d’un silence englobant', () => {
  const ed = new ScoreEditor(makeRenderer());
  ed.scoreData = emptyScore([]);
  const voice = [makeNote({ isRest: true, dur: 'w', startBeat: 0, hand: 'treble' })];
  const note = makeNote({ pitch: 60, startBeat: 1, hand: 'treble' });
  assert.equal(ed._insertNoteIntoVoice(voice, note, 'treble'), true);
  assert.deepEqual(voice.map(n => [n.durationStr, n.startBeat]), [['q', 0], ['q', 1], ['h', 2]]);
});

test('_insertNoteIntoVoice: rejet si débordement de mesure', () => {
  const ed = new ScoreEditor(makeRenderer());
  ed.scoreData = emptyScore([]);
  const voice = [makeNote({ isRest: true, dur: 'w', startBeat: 0, hand: 'treble' })];
  const note = makeNote({ pitch: 60, startBeat: 3.5, dur: 'q', hand: 'treble' });
  assert.equal(ed._insertNoteIntoVoice(voice, note, 'treble'), false);
  assert.equal(voice.length, 1);
});

test('_rebuildMeasures: croissance par ceil et recalcul des startBeat', () => {
  const ed = new ScoreEditor(makeRenderer());
  ed.scoreData = emptyScore([]);
  const treble = [
    makeNote({ pitch: 60, dur: 'w', startBeat: 99, hand: 'treble' }),
    makeNote({ pitch: 62, dur: 'h', startBeat: 99, hand: 'treble' }),
  ]; // total 6 beats -> 2 mesures, pad à 8
  const bass = [makeNote({ pitch: 48, dur: 'w', startBeat: 99, hand: 'bass' })];
  ed._rebuildMeasures(treble, bass);
  assert.equal(ed.scoreData.totalMeasures, 2);
  assert.equal(ed.scoreData.measures.length, 2);
  assert.equal(treble[1].startBeat, 4);
  assert.equal(bass[0].startBeat, 0);
  assert.equal(bass.length, 2);
  assert.equal(bass[1].isRest, true);
});

test('createBlankScore: 5 systèmes × 4 mesures, silences ronds 4/4 Do 120', () => {
  const ed = new ScoreEditor(makeRenderer());
  const blank = ed.createBlankScore();
  assert.equal(blank.totalMeasures, 20);
  assert.equal(blank.measures.length, 20);
  same(blank.timeSignature, [4, 4]);
  assert.equal(blank.keySignature, 'C');
  assert.equal(blank.tempo, 120);
  blank.measures.forEach((m, i) => {
    assert.equal(m.treble.length, 1);
    assert.equal(m.bass.length, 1);
    assert.equal(m.treble[0].durationStr, 'w');
    assert.equal(m.bass[0].durationStr, 'w');
    assert.equal(m.treble[0].startBeat, i * 4);
    assert.equal(m.bass[0].startBeat, i * 4);
  });
  // Chargement sans crash dans le faux renderer.
  ed.loadScore(blank);
  assert.equal(ed.scoreData.totalMeasures, 20);
});

test('loadScore: réinitialise sélection et historique, assainit les silences', () => {
  const ed = new ScoreEditor(makeRenderer());
  const rest = makeNote({ isRest: true, dur: 'h', startBeat: 0, hand: 'bass' });
  rest.keys = ['x/9']; // valeur absurde corrigée par _sanitizeRests
  ed.loadScore(emptyScore([{ treble: [], bass: [rest] }]));
  // loadScore() clone par JSON : on vérifie la copie stockée, pas l'objet d'origine.
  same(ed.scoreData.measures[0].bass[0].keys, ['d/3']);
  assert.equal(ed.selectedNoteId, null);
  same(ed.selectedNoteIds, []);
  assert.equal(ed.historyIdx, -1);
});

test('transposeSelected: +2 demi-tons, un seul historique', () => {
  const ed = new ScoreEditor(makeRenderer());
  const note = makeNote({ pitch: 60, startBeat: 0, hand: 'treble' });
  ed.loadScore(emptyScore([{ treble: [note], bass: [] }]));
  const stored = ed.scoreData.measures[0].treble[0];
  ed._select(stored.id, stored, 0);
  ed.transposeSelected(2);
  same(stored.keys, ['d/4']);
  assert.equal(stored.midiPitch, 62);
  assert.equal(ed.history.length, 1);
});

test('insertNoteAfterSelected: la durée sélectionnée est respectée (croche)', () => {
  const ed = new ScoreEditor(makeRenderer());
  const note = makeNote({ pitch: 60, startBeat: 0, hand: 'treble' });
  const restH = makeNote({ isRest: true, dur: 'h', startBeat: 1, hand: 'treble' });
  ed.loadScore(emptyScore([{ treble: [note, restH], bass: [] }]));
  const stored = ed.scoreData.measures[0].treble[0];
  ed._select(stored.id, stored, 0);
  ed.setSelectedDuration('8');
  ed.insertNoteAfterSelected(false);
  const inserted = ed.scoreData.measures[0].treble[1];
  assert.equal(inserted.durationStr, '8');
  assert.equal(inserted.duration, 0.5);
  assert.equal(inserted.startBeat, 1);
});

test('insertNoteAfterSelected: silence à la durée sélectionnée (blanche)', () => {
  const ed = new ScoreEditor(makeRenderer());
  const note = makeNote({ pitch: 60, startBeat: 0, hand: 'treble' });
  const restH = makeNote({ isRest: true, dur: 'h', startBeat: 1, hand: 'treble' });
  ed.loadScore(emptyScore([{ treble: [note, restH], bass: [] }]));
  const stored = ed.scoreData.measures[0].treble[0];
  ed._select(stored.id, stored, 0);
  ed.setSelectedDuration('h');
  ed.insertNoteAfterSelected(true);
  const inserted = ed.scoreData.measures[0].treble[1];
  assert.equal(inserted.durationStr, 'h');
  assert.equal(inserted.duration, 2);
  assert.equal(ed.selectedDuration, 'h');
});

test('selectIds (marquee): plusieurs notes, vide et additif', () => {
  const ed = new ScoreEditor(makeRenderer());
  const a = makeNote({ pitch: 60, startBeat: 0, hand: 'treble' });
  const b = makeNote({ pitch: 62, startBeat: 1, hand: 'treble' });
  const c = makeNote({ pitch: 64, startBeat: 2, hand: 'treble' });
  ed.loadScore(emptyScore([{ treble: [a, b, c], bass: [] }]));
  const [sa, sb, sc] = ed.scoreData.measures[0].treble;

  ed.selectIds([sa.id, sc.id]);
  same(ed.selectedNoteIds, [sa.id, sc.id]);
  assert.equal(ed.selectedNoteId, sa.id);

  // ID inconnu filtré, ordre conservé.
  ed.selectIds([sb.id, 'inconnu', sa.id]);
  same(ed.selectedNoteIds, [sb.id, sa.id]);

  // Additif : fusion avec l'existant, sans doublon.
  ed.selectIds([sc.id], { additive: true });
  same(ed.selectedNoteIds, [sb.id, sa.id, sc.id]);

  // Sélection vide -> désélection.
  ed.selectIds([]);
  assert.equal(ed.selectedNoteId, null);
  same(ed.selectedNoteIds, []);
});

test('actions en lot: transposition de 2 notes, un seul historique', () => {
  const ed = new ScoreEditor(makeRenderer());
  const a = makeNote({ pitch: 60, startBeat: 0, hand: 'treble' });
  const b = makeNote({ pitch: 64, startBeat: 1, hand: 'treble' });
  ed.loadScore(emptyScore([{ treble: [a, b], bass: [] }]));
  const [sa, sb] = ed.scoreData.measures[0].treble;
  ed.selectIds([sa.id, sb.id]);
  ed.transposeSelected(2);
  same(sa.keys, ['d/4']);
  same(sb.keys, ['f#/4']);
  assert.equal(ed.history.length, 1);
  same(ed.selectedNoteIds, [sa.id, sb.id]);
});

test('actions en lot: enharmonie de 2 notes', () => {
  const ed = new ScoreEditor(makeRenderer());
  const a = makeNote({ pitch: 61, startBeat: 0, hand: 'treble' });
  const b = makeNote({ pitch: 66, startBeat: 1, hand: 'treble' });
  ed.loadScore(emptyScore([{ treble: [a, b], bass: [] }]));
  const [sa, sb] = ed.scoreData.measures[0].treble;
  ed.selectIds([sa.id, sb.id]);
  ed.toggleEnharmonic();
  same(sa.keys, ['db/4']);
  same(sb.keys, ['gb/4']);
  assert.equal(ed.history.length, 1);
});

test('actions en lot: durée (croche) de 2 notes dans la même mesure', () => {
  const ed = new ScoreEditor(makeRenderer());
  const a = makeNote({ pitch: 60, startBeat: 0, hand: 'treble' });
  const b = makeNote({ pitch: 62, startBeat: 1, hand: 'treble' });
  const rest = makeNote({ isRest: true, dur: 'h', startBeat: 2, hand: 'treble' });
  ed.loadScore(emptyScore([{ treble: [a, b, rest], bass: [] }]));
  const [sa, sb] = ed.scoreData.measures[0].treble;
  ed.selectIds([sa.id, sb.id]);
  ed.setDurationSelected('8');
  assert.equal(sa.durationStr, '8');
  assert.equal(sb.durationStr, '8');
  assert.equal(ed.history.length, 1);
});

test('actions en lot: pointage de 2 noires', () => {
  const ed = new ScoreEditor(makeRenderer());
  const a = makeNote({ pitch: 60, startBeat: 0, hand: 'treble' });
  const b = makeNote({ pitch: 62, startBeat: 1, hand: 'treble' });
  const rest = makeNote({ isRest: true, dur: 'h', startBeat: 2, hand: 'treble' });
  ed.loadScore(emptyScore([{ treble: [a, b, rest], bass: [] }]));
  const [sa, sb] = ed.scoreData.measures[0].treble;
  ed.selectIds([sa.id, sb.id]);
  ed.toggleDotSelected();
  assert.equal(sa.dots, 1);
  assert.equal(sb.dots, 1);
  assert.equal(sa.duration, 1.5);
  assert.equal(sb.duration, 1.5);
  assert.equal(ed.history.length, 1);
});

test('actions en lot: suppression de 2 notes', () => {
  const ed = new ScoreEditor(makeRenderer());
  const a = makeNote({ pitch: 60, startBeat: 0, hand: 'treble' });
  const b = makeNote({ pitch: 62, startBeat: 1, hand: 'treble' });
  const rest = makeNote({ isRest: true, dur: 'h', startBeat: 2, hand: 'treble' });
  ed.loadScore(emptyScore([{ treble: [a, b, rest], bass: [] }]));
  const [sa, sb] = ed.scoreData.measures[0].treble;
  ed.selectIds([sa.id, sb.id]);
  ed.deleteSelected();
  same(ed.scoreData.measures[0].treble.map(n => [n.durationStr, n.startBeat]),
    [['q', 0], ['q', 1], ['h', 2]]);
  assert.equal(ed.selectedNoteId, null);
  assert.equal(ed.history.length, 1);
});

test('actions en lot: changement de main de 2 notes', () => {
  const ed = new ScoreEditor(makeRenderer());
  const a = makeNote({ pitch: 60, startBeat: 0, hand: 'treble' });
  const b = makeNote({ pitch: 62, startBeat: 1, hand: 'treble' });
  const restT = makeNote({ isRest: true, dur: 'h', startBeat: 2, hand: 'treble' });
  const restB = makeNote({ isRest: true, dur: 'w', startBeat: 0, hand: 'bass' });
  ed.loadScore(emptyScore([{ treble: [a, b, restT], bass: [restB] }]));
  const [sa, sb] = ed.scoreData.measures[0].treble;
  ed.selectIds([sa.id, sb.id]);
  ed.assignHandSelected('bass');
  const bassVoice = ed.scoreData.measures[0].bass;
  assert.equal(bassVoice.length, 3);
  assert.equal(bassVoice[0].isRest, false);
  assert.equal(bassVoice[1].isRest, false);
  assert.equal(bassVoice[2].isRest, true);
  assert.ok(ed.scoreData.measures[0].treble.every(n => n.isRest));
  assert.equal(ed.history.length, 1);
});

test('addMeasure / removeLastMeasure: croissance et retrait annulables', () => {
  const ed = new ScoreEditor(makeRenderer());
  const restT = makeNote({ isRest: true, dur: 'w', startBeat: 0, hand: 'treble' });
  const restB = makeNote({ isRest: true, dur: 'w', startBeat: 0, hand: 'bass' });
  ed.loadScore(emptyScore([{ treble: [restT], bass: [restB] }]));
  ed.addMeasure();
  assert.equal(ed.scoreData.totalMeasures, 2);
  assert.equal(ed.scoreData.measures[1].treble[0].startBeat, 4);
  assert.equal(ed.history.length, 1);
  ed.undo();
  assert.equal(ed.scoreData.totalMeasures, 1);

  ed.addMeasure();
  ed.removeLastMeasure();
  assert.equal(ed.scoreData.totalMeasures, 1);
  assert.equal(ed.history.length, 2);
});

test('insertion après le dernier silence : la partition grandit (pas de perte)', () => {
  const ed = new ScoreEditor(makeRenderer());
  const restT = makeNote({ isRest: true, dur: 'w', startBeat: 0, hand: 'treble' });
  const restB = makeNote({ isRest: true, dur: 'w', startBeat: 0, hand: 'bass' });
  ed.loadScore(emptyScore([{ treble: [restT], bass: [restB] }]));
  const stored = ed.scoreData.measures[0].treble[0];
  ed._select(stored.id, stored, 0);
  ed.setSelectedDuration('q');
  ed.insertNoteAfterSelected(false);
  assert.equal(ed.scoreData.totalMeasures, 2);
  assert.equal(ed.scoreData.measures.length, 2);
  const inserted = ed.scoreData.measures[1].treble[0];
  assert.equal(inserted.startBeat, 4);
  assert.equal(inserted.durationStr, 'q');
  assert.equal(inserted.isRest, false);
});

function blankOneMeasure() {
  const ed = new ScoreEditor(makeRenderer());
  ed.loadScore(emptyScore([{
    treble: [makeNote({ isRest: true, dur: 'w', startBeat: 0, hand: 'treble' })],
    bass: [makeNote({ isRest: true, dur: 'w', startBeat: 0, hand: 'bass' })],
  }]));
  return ed;
}

test('insertPitch: c en tête (Do4, noire, sans sélection)', () => {
  const ed = blankOneMeasure();
  assert.equal(ed.insertPitch('c'), true);
  const inserted = ed.scoreData.measures[0].treble[0];
  assert.equal(inserted.midiPitch, 60);
  same(inserted.keys, ['c/4']);
  assert.equal(inserted.durationStr, 'q');
  assert.equal(ed.lastPitch, 60);
  assert.equal(ed.history.length, 1);
});

test('insertPitch: Shift+f après une sélection (Fa#4, croissance)', () => {
  const ed = blankOneMeasure();
  const stored = ed.scoreData.measures[0].treble[0];
  ed._select(stored.id, stored, 0);
  assert.equal(ed.insertPitch('f', { sharp: true }), true);
  assert.equal(ed.scoreData.totalMeasures, 2);
  const inserted = ed.scoreData.measures[1].treble[0];
  same(inserted.keys, ['f#/4']);
  assert.equal(inserted.midiPitch, 66);
});

test('insertPitch: Shift+b n’a pas de dièse (aucun changement)', () => {
  const ed = blankOneMeasure();
  assert.equal(ed.insertPitch('b', { sharp: true }), false);
  assert.equal(ed.history.length, 0);
});

test('insertPitch: octave z/m et main gauche (Do3)', () => {
  const ed = blankOneMeasure();
  ed.adjustOctave(1);
  ed.insertPitch('c'); // en tête, octave 5
  assert.equal(ed.scoreData.measures[0].treble[0].midiPitch, 72);

  const ed2 = blankOneMeasure();
  const bassRest = ed2.scoreData.measures[0].bass[0];
  ed2._select(bassRest.id, bassRest, 0);
  ed2.insertPitch('c');
  assert.equal(ed2.scoreData.measures[1].bass[0].midiPitch, 48);
});

test('insertRestKey en tête et selectAll', () => {
  const ed = blankOneMeasure();
  ed.insertRestKey();
  assert.equal(ed.scoreData.measures[0].treble[0].isRest, true);
  assert.equal(ed.scoreData.measures[0].treble[0].durationStr, 'q');
  ed.selectAll();
  assert.equal(ed.selectedNoteIds.length, 3);
});

test('copie/collage mono (régression)', () => {
  const ed = new ScoreEditor(makeRenderer());
  const a = makeNote({ pitch: 60, startBeat: 0, hand: 'treble' });
  const b = makeNote({ pitch: 62, startBeat: 1, hand: 'treble' });
  const rest = makeNote({ isRest: true, dur: 'h', startBeat: 2, hand: 'treble' });
  ed.loadScore(emptyScore([{ treble: [a, b, rest], bass: [] }]));
  const [sa, sb] = ed.scoreData.measures[0].treble;
  ed._select(sa.id, sa, 0);
  ed.copySelected();
  assert.equal(ed.clipboard.length, 1);
  ed._select(sb.id, sb, 0);
  ed.pasteAfterSelected();
  assert.equal(ed.scoreData.measures[0].treble.length, 4);
  const pasted = ed.scoreData.measures[0].treble[2];
  assert.equal(pasted.midiPitch, 60);
  assert.equal(pasted.startBeat, 2);
  assert.equal(ed.history.length, 1);
});

test('copie/collage multi : offsets relatifs préservés', () => {
  const ed = new ScoreEditor(makeRenderer());
  const a = makeNote({ pitch: 60, startBeat: 0, hand: 'treble' });
  const b = makeNote({ pitch: 62, startBeat: 1, hand: 'treble' });
  const rest = makeNote({ isRest: true, dur: 'h', startBeat: 2, hand: 'treble' });
  ed.loadScore(emptyScore([{ treble: [a, b, rest], bass: [] }]));
  const [sa, sb, srest] = ed.scoreData.measures[0].treble;
  ed.selectIds([sa.id, sb.id]);
  ed.copySelected();
  assert.equal(ed.clipboard.length, 2);
  ed._select(srest.id, srest, 0);
  ed.pasteAfterSelected();
  assert.equal(ed.scoreData.totalMeasures, 2);
  const pasted = ed.scoreData.measures[1].treble;
  assert.equal(pasted.length, 3);
  assert.equal(pasted[0].midiPitch, 60);
  assert.equal(pasted[0].startBeat, 4);
  assert.equal(pasted[1].midiPitch, 62);
  assert.equal(pasted[1].startBeat, 5);
  assert.equal(ed.selectedNoteIds.length, 2);
  assert.equal(ed.history.length, 1);
});

test('loadScore: réinitialise la durée d’insertion à la noire', () => {
  const ed = new ScoreEditor(makeRenderer());
  ed.setSelectedDuration('16');
  ed.loadScore(emptyScore([]));
  assert.equal(ed.selectedDuration, 'q');
});

test('setDurationSelected: raccourcissement compensé par un silence', () => {
  const ed = new ScoreEditor(makeRenderer());
  const note = makeNote({ pitch: 60, startBeat: 0, hand: 'treble' });
  const restQ = makeNote({ isRest: true, dur: 'q', startBeat: 1, hand: 'treble' });
  const restH = makeNote({ isRest: true, dur: 'h', startBeat: 2, hand: 'treble' });
  ed.loadScore(emptyScore([{ treble: [note, restQ, restH], bass: [] }]));
  const storedNote = ed.scoreData.measures[0].treble[0];
  ed._select(storedNote.id, storedNote, 0);
  ed.setDurationSelected('8');
  assert.equal(storedNote.duration, 0.5);
  assert.equal(storedNote.durationStr, '8');
  // Compensation : silence de croche après la note, puis les silences d'origine.
  same(
    ed.scoreData.measures[0].treble.map(n => [n.durationStr, n.startBeat]),
    [['8', 0], ['8', 0.5], ['q', 1], ['h', 2]],
  );
});
