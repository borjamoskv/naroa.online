/* Naroa — banda sonora original: doce piezas, una por mes («Apirila» es la de abril).
 * Suena la del mes en curso. Motor autónomo escrito desde cero: síntesis pura Web Audio, sin muestras ni red.
 * Electrónica cálida y alegre, de sintetizador analógico: arpegio en corcheas, bajo que rebota a la octava,
 * cuerdas de sintetizador, teclado eléctrico (melodía y acordes a contratiempo), trombones en el puente y una
 * caja seca y acordes de quinta saturados. Phaser lento y ecos cruzados a tempo, en tresillo y a distancia.
 * Todo bombea un poco con el bombo.
 * El pulso respira con el scroll del visitante: 96 pulsos por minuto en reposo, entre 84 y 116 en marcha.
 * La melodía descansa en reposo y despierta cuando el visitante se mueve; con ella se abre el filtro general,
 * el bombo pasa a marcar los cuatro tiempos, el charles se abre y una voz espacial dobla las notas largas.
 * Al pararse, la última frase se queda rebotando en los ecos.
 * Audio espacial: el arpegio, las cuerdas, los ecos y el paisaje del mes (viento, lluvia, mar, brasas)
 * rodean al oyente en 3D (HRTF) y giran con el scroll.
 * API: window.NAROA_SCORE.{start, stop, toggle, setVolume, setIntensity, setSilent, setPace, wake, setTurn, setMonth, on}
 */
(() => {
  'use strict';
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC || window.NAROA_SCORE) return;

  const BPM = 96;
  const EIGHTH = 60 / BPM / 2;
  const LOOKAHEAD = 0.4;
  const TICK_MS = 60;
  // Margen del pulso alrededor del tempo base: de 84 a 116 pulsos por minuto.
  const PACE_MIN = 84 / BPM, PACE_MAX = 116 / BPM;
  // Segundos sin noticias del scroll tras los que el pulso vuelve solo al tempo base.
  const PACE_HOLD = 0.6;
  // La melodía aguanta un poco más: una pausa corta entre dos gestos no la corta.
  const WAKE_HOLD = 2.5;
  // Umbral de intensidad a partir del cual suena la mano derecha, e intensidad de reposo.
  const MELODY_GATE = 0.35, REST = 0.31;
  // Nivel general del paisaje: presente pero siempre por debajo del piano (unos 12–16 dB).
  const NATURE = 1.4;
  // Envolvente: nivel de la sala que llega por detrás y de las reflexiones tempranas; el scroll los sube hasta un `WRAP_OPEN` más.
  const WRAP = 0.7, WALLS = 0.16, WRAP_OPEN = 0.7;
  // Nivel de los instrumentos antes de la cinta; cada pieza lo corrige con su `level` para que los doce meses suenen igual de fuerte.
  const BUS = 0.72;
  // Mezcla: pico de cada instrumento. Teclado, arpegio, bajo y cuerdas pasan por la cinta; la caja de ritmos va aparte.
  const MIX = { keys: 0.19, arp: 0.29, bass: 0.06, pad: 0.088, kick: 0.33, hat: 0.34, snare: 0.62, power: 0.17, lead: 0.07, sweep: 1.2 };
  // Filtro general: entornado en reposo, se abre con el scroll del visitante.
  const FILTER_REST = 4000, FILTER_OPEN = 9500;
  const VOLUME_KEY = 'naroa-score-volume';

  // ── Partitura ────────────────────────────────────────────────────────────
  // Mano izquierda: ocho corcheas por compás (MIDI, Do4 = 60), escritas en Fa y
  // transportadas a Do mayor al sonar. Armonía luminosa: I, IV y V mandan.
  const LH = {
    F: [41, 48, 57, 48, 53, 48, 57, 48],
    Bb: [46, 53, 62, 53, 58, 53, 62, 53],
    FA: [45, 53, 60, 53, 57, 53, 60, 53],
    C: [48, 55, 64, 55, 60, 55, 64, 55],
    CE: [40, 48, 55, 48, 52, 48, 55, 48],
    Dm: [38, 45, 53, 45, 50, 45, 53, 45],
    Gm7: [43, 50, 58, 50, 53, 50, 58, 50],
    C7sus: [36, 43, 46, 53, 55, 53, 46, 43]
  };
  // Mano derecha: [corchea de entrada 0–7, nota MIDI, duración en corcheas].
  // Melodía pentatónica con saltos y entradas a contratiempo.
  const A = [
    { lh: LH.F, rh: [[0, 72, 1], [1, 74, 1], [2, 77, 2], [5, 81, 3]] },
    { lh: LH.Bb, rh: [[0, 79, 2], [3, 77, 1], [4, 74, 2], [6, 77, 2]] },
    { lh: LH.FA, rh: [[0, 81, 3], [3, 84, 1], [4, 81, 2], [6, 77, 2]] },
    { lh: LH.C, rh: [[0, 79, 3], [3, 76, 1], [4, 79, 4]] },
    { lh: LH.F, rh: [[0, 72, 1], [1, 74, 1], [2, 77, 2], [5, 81, 1], [6, 84, 2]] },
    { lh: LH.Bb, rh: [[0, 86, 2], [2, 84, 1], [3, 81, 2], [5, 77, 1], [6, 74, 2]] },
    { lh: LH.C, rh: [[0, 76, 2], [2, 79, 2], [4, 84, 3], [7, 79, 1]] },
    { lh: LH.F, rh: [[0, 77, 4], [5, 72, 1], [6, 69, 2]], breathe: true }
  ];
  // Puente: tres trombones sostienen el acorde de cada compás y deslizan la vara al siguiente.
  const B = [
    { brass: [53, 58, 62], lh: LH.Bb, rh: [[1, 74, 1], [2, 77, 1], [3, 82, 3], [6, 81, 2]] },
    { brass: [52, 55, 60], lh: LH.C, rh: [[0, 79, 2], [2, 76, 2], [5, 79, 1], [6, 84, 2]] },
    { brass: [53, 57, 62], lh: LH.Dm, rh: [[0, 81, 3], [3, 77, 1], [4, 74, 2], [6, 77, 2]] },
    { brass: [53, 57, 60], lh: LH.FA, rh: [[0, 84, 4], [4, 81, 2], [6, 77, 2]] },
    { brass: [53, 58, 62], lh: LH.Bb, rh: [[1, 74, 1], [2, 77, 1], [3, 82, 3], [6, 86, 2]] },
    { brass: [52, 55, 60], lh: LH.CE, rh: [[0, 84, 3], [3, 79, 1], [4, 76, 4]] },
    { brass: [53, 58, 62], lh: LH.Gm7, rh: [[0, 74, 2], [2, 77, 2], [4, 82, 2], [6, 81, 2]] },
    { brass: [53, 55, 58], lh: LH.C7sus, rh: [[0, 79, 6], [6, 76, 2]], breathe: true }
  ];
  const INTRO = [
    { lh: LH.F, rh: [], soft: true },
    { lh: LH.Bb, rh: [], soft: true }
  ];
  const OUTRO = [
    { lh: LH.F, rh: [[0, 77, 8]], soft: true, breathe: true },
    { lh: [41, 48, 53, 57, 60, 65, null, null], rh: [], soft: true, final: true },
    { lh: [null, null, null, null, null, null, null, null], rh: [] }
  ];
  const tag = (bars, section, extra = {}) => bars.map((bar, pos) => ({ ...bar, ...extra, section, pos }));
  // ── Las doce piezas ──────────────────────────────────────────────────────
  // Una por mes, con el nombre del mes en euskera. «Apirila» (abril) es la partitura escrita nota a nota
  // de arriba; las otras once se escriben por grados sobre la escala del mes. Cada compás es
  // [grado del acorde, 'entrada grado duración, …']: el grado 0 es la tónica, el 7 su octava.
  const SCALES = {
    mayor: [0, 2, 4, 5, 7, 9, 11], menor: [0, 2, 3, 5, 7, 8, 10], dorica: [0, 2, 3, 5, 7, 9, 10],
    mixolidia: [0, 2, 4, 5, 7, 9, 10], lidia: [0, 2, 4, 6, 7, 9, 11]
  };
  // Figuras de mano izquierda: ocho corcheas en grados sobre el bajo del acorde (null = silencio).
  const FIGURES = {
    saltarina: [0, 4, 9, 4, 7, 4, 9, 4], quieta: [0, null, 4, null, 9, null, 7, null],
    tresillo: [0, 4, 9, 0, 4, 9, 0, 4], rafaga: [0, 4, 7, 9, 7, 9, 11, 9],
    ola: [0, 4, 7, 9, 11, 9, 7, 4], danza: [0, 7, 9, 7, 0, 7, 9, 7],
    barca: [0, 7, 4, 9, 7, 4, 9, 7], brinco: [0, 9, 4, 9, 0, 9, 4, 9],
    lluvia: [0, 7, 4, 7, 9, 7, 4, 7], niebla: [0, null, 7, 4, 9, null, 7, 4],
    campana: [0, 9, 7, 9, 4, 9, 7, 9]
  };
  // Segunda voz de «Apirila» (escrita en Fa mayor): la nota de la escala que queda una tercera por debajo.
  const F_MAJOR = [0, 2, 4, 5, 7, 9, 11];
  const thirdBelow = midi => {
    let found = 0;
    for (let note = midi - 1; note > midi - 6; note--) if (F_MAJOR.includes(((note - 5) % 12 + 12) % 12) && ++found === 2) return note;
    return null;
  };
  const voice = bars => bars.map(bar => ({ ...bar, second: bar.rh.map(([, midi, length]) => (length >= 2 ? thirdBelow(midi) : null)) }));
  const arrange = (intro, a, b, outro, back = a) => [
    ...tag(intro, 'Entrada'),
    ...tag(a, 'A'),
    ...tag(a, 'A · eco', { thin: true }),
    ...tag(b, 'B'),
    ...tag(back, 'A · regreso', { bloom: true }),
    ...tag(outro, 'Cierre')
  ];
  function compose({ title, tonic, sing, scale, figure, accent, swing, nature, level, A: verse, B: bridge }) {
    const steps = SCALES[scale], shape = FIGURES[figure];
    const wrap = step => ((step % 7) + 7) % 7;
    // `raised` es el grado que el compás sube medio tono (la sensible de una cadencia en menor).
    const pitch = (ref, step, raised = null) => ref + 12 * Math.floor(step / 7) + steps[wrap(step)] + (wrap(step) === raised ? 1 : 0);
    // El bajo de cada acorde vive entre La1 y Sol#2.
    const low = degree => (pitch(tonic, degree) > 44 ? degree - 7 : degree);
    // Armonía de frase: el compás que cierra en dominante lleva séptima y, en menor, sensible (una cadencia
    // de verdad); el que lo prepara desde el II o el IV también lleva séptima.
    const colour = (degree, i) => ({
      seventh: (i === 7 && degree === 4) || (i === 6 && (degree === 1 || degree === 3)),
      raised: i === 7 && degree === 4 && scale === 'menor' ? wrap(degree + 2) : null
    });
    const left = (degree, { seventh = false, raised = null } = {}, next = null) => {
      const offsets = shape.slice();
      if (seventh) {
        const octave = offsets.indexOf(7), fifth = offsets.lastIndexOf(4);
        if (octave >= 0) offsets[octave] = 6; else if (fifth > 0) offsets[fifth] = 6;
      }
      const notes = offsets.map(offset => (offset == null ? null : pitch(tonic, low(degree) + offset, raised)));
      // El bajo camina: la última corchea se acerca por grado conjunto al bajo del compás siguiente.
      if (next != null && next !== degree) notes[7] = pitch(tonic, low(next) + (low(next) > low(degree) ? -1 : 1), raised);
      return notes;
    };
    const read = text => text.split(',').map(note => note.trim().split(/\s+/).map(Number));
    const right = (notes, raised) => notes.map(([at, step, length]) => [at, pitch(sing, step, raised), length]);
    // En la vuelta la melodía se adorna: una nota de paso rellena cada salto de tercera entre notas seguidas.
    const adorn = notes => notes.flatMap(([at, step, length], i) => {
      const next = notes[i + 1];
      if (next && length >= 2 && next[0] === at + length && Math.abs(next[1] - step) === 2) {
        return [[at, step, length - 1], [next[0] - 1, (step + next[1]) / 2, 1]];
      }
      return [[at, step, length]];
    });
    // Tres trombones: las notas del acorde más cercanas a su tesitura, sin cruzarse.
    const horns = (degree, raised) => {
      const chairs = [48, 53, 57], tones = [0, 2, 4].map(third => pitch(tonic, degree + third, raised) % 12);
      let best = null, bestCost = Infinity;
      [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]].forEach(order => {
        const notes = order.map((tone, voice) => {
          const near = chairs[voice] - ((chairs[voice] - tones[tone]) % 12 + 12) % 12;
          return chairs[voice] - near > 6 ? near + 12 : near;
        });
        const cost = notes.reduce((sum, note, voice) => sum + Math.abs(note - chairs[voice]), 0);
        if (notes[0] < notes[1] && notes[1] < notes[2] && cost < bestCost) { best = notes; bestCost = cost; }
      });
      return best || chairs;
    };
    const section = (specs, decorate, brassy, voiced) => specs.map(([degree, melody], i) => {
      const tint = colour(degree, i), notes = decorate ? adorn(read(melody)) : read(melody);
      // Al final de la frase la figura se queda quieta: el bajo no camina hacia la sección siguiente.
      const next = i < 7 ? specs[i + 1][0] : null;
      return {
        lh: left(degree, tint, next), rh: right(notes, tint.raised),
        // Segunda voz: una tercera por debajo de cada nota larga, dentro de la escala y de la armonía del compás.
        ...(voiced ? { second: notes.map(([, step, length]) => (length >= 2 ? pitch(sing, step - 2, tint.raised) : null)) } : {}),
        ...(brassy ? { brass: horns(degree, tint.raised) } : {}), ...(i === 7 ? { breathe: true } : {}),
        // La última corchea es la nota que camina: la toca el bajo, no el arpegio.
        ...(next != null && next !== degree ? { walk: true } : {})
      };
    });
    const home = pitch(sing, 7) <= 79 ? 7 : 0;
    return {
      title, transpose: 0, swing, accent, nature, level,
      bars: arrange(
        verse.slice(0, 2).map(([degree]) => ({ lh: left(degree), rh: [], soft: true })),
        section(verse, false, false, false),
        section(bridge, false, true, true),
        [
          { lh: left(0), rh: [[0, pitch(sing, home), 8]], soft: true, breathe: true },
          { lh: [0, 4, 7, 9, 11, 14, null, null].map(offset => (offset == null ? null : pitch(tonic, offset))), rh: [], soft: true, final: true },
          { lh: [null, null, null, null, null, null, null, null], rh: [] }
        ],
        section(verse, true, false, true)
      )
    };
  }
  // `level` iguala el volumen de los doce meses (medido renderizando cada pieza sin tiempo real el 2026-11-17,
  // con `tools/measure_soundtrack.py`).
  // Paisaje de cada mes: capas de ruido pardo filtrado (viento, lluvia, mar, brasas) y, según la estación,
  // pájaros o grillos sintetizados. Los números son niveles; 0 o ausente = sin esa capa.
  const PIECES = [
    compose({
      // Enero: escarcha al sol. La bemol mayor, arpegio quieto y notas largas.
      title: 'Urtarrila', level: 1.10, tonic: 32, sing: 68, scale: 'mayor', figure: 'quieta', swing: 0.03,
      accent: [1, 0, 0.7, 0, 0.8, 0, 0.66, 0.5], nature: { wind: 0.125, cold: true, whistle: 0.05 },
      A: [
        [0, '0 4 3, 4 2 2, 6 1 2'], [5, '0 0 4, 5 2 3'], [2, '0 2 2, 2 4 2, 4 6 4'], [4, '0 8 3, 3 6 1, 4 3 4'],
        [0, '0 4 3, 4 2 2, 6 4 2'], [5, '0 5 2, 2 7 4, 6 5 2'], [3, '0 3 3, 3 5 1, 4 7 2, 6 5 2'], [4, '0 4 4, 5 1 1, 6 -1 2']
      ],
      B: [
        [5, '1 7 1, 2 9 2, 4 7 2, 6 5 2'], [4, '0 8 3, 3 6 1, 4 8 4'], [0, '0 9 4, 4 7 2, 6 4 2'], [2, '0 6 4, 4 4 4'],
        [5, '1 7 1, 2 9 2, 4 7 2, 6 9 2'], [4, '0 8 3, 3 6 1, 4 3 4'], [3, '0 5 2, 2 7 2, 4 5 2, 6 3 2'], [4, '0 4 6, 6 1 2']
      ]
    }),
    compose({
      // Febrero: carnaval bajo la lluvia. Re dórico, bajo en tresillo (3+3+2).
      title: 'Otsaila', level: 1.04, tonic: 38, sing: 62, scale: 'dorica', figure: 'tresillo', swing: 0.04,
      accent: [1, 0.5, 0.62, 0.95, 0.5, 0.62, 0.9, 0.55], nature: { rain: 0.135, wind: 0.05 },
      A: [
        [0, '0 7 3, 3 9 3, 6 11 2'], [3, '0 10 3, 3 8 1, 4 7 2, 6 5 2'], [0, '0 4 3, 3 7 3, 6 9 2'], [3, '0 10 2, 2 9 1, 3 7 3, 6 5 2'],
        [6, '0 6 3, 3 8 3, 6 10 2'], [3, '0 12 3, 3 10 1, 4 9 1, 5 8 1, 6 7 2'], [0, '0 9 3, 3 7 1, 4 4 2, 6 7 2'], [4, '0 8 4, 5 6 1, 6 4 2']
      ],
      B: [
        [3, '1 7 1, 2 8 1, 3 10 3, 6 12 2'], [0, '0 11 3, 3 9 1, 4 7 4'], [3, '1 5 1, 2 7 1, 3 10 3, 6 8 2'], [0, '0 9 4, 4 7 2, 6 4 2'],
        [6, '0 6 2, 2 8 2, 4 10 2, 6 13 2'], [3, '0 12 3, 3 10 1, 4 7 4'], [1, '0 8 2, 2 10 2, 4 12 2, 6 10 2'], [4, '0 11 6, 6 8 2']
      ]
    }),
    compose({
      // Marzo: viento del sur. Sol mixolidio, ráfagas de corcheas que suben.
      title: 'Martxoa', level: 1.01, tonic: 43, sing: 67, scale: 'mixolidia', figure: 'rafaga', swing: 0.06,
      nature: { wind: 0.11, whistle: 0.035, birds: 3 },
      A: [
        [0, '0 0 1, 1 1 1, 2 2 1, 3 4 1, 4 7 4'], [6, '0 6 2, 2 8 1, 3 10 1, 4 8 2, 6 6 2'], [3, '0 3 1, 1 4 1, 2 5 1, 3 7 1, 4 10 2, 6 7 2'], [0, '0 9 3, 3 7 1, 4 4 4'],
        [0, '0 0 1, 1 1 1, 2 2 1, 3 4 1, 4 7 2, 6 9 2'], [6, '0 10 2, 2 8 1, 3 6 1, 4 8 4'], [3, '0 7 2, 2 5 2, 4 3 2, 6 5 2'], [4, '0 4 4, 5 1 1, 6 4 2']
      ],
      B: [
        [3, '1 5 1, 2 7 1, 3 10 3, 6 9 2'], [0, '0 9 2, 2 7 2, 5 4 1, 6 7 2'], [6, '0 8 3, 3 6 1, 4 3 2, 6 6 2'], [3, '0 5 4, 4 7 2, 6 5 2'],
        [3, '1 5 1, 2 7 1, 3 10 3, 6 9 2'], [0, '0 9 3, 3 7 1, 4 4 4'], [6, '0 6 1, 1 8 1, 2 10 2, 4 8 2, 6 6 2'], [4, '0 8 6, 6 4 2']
      ]
    }),
    // Abril: la pieza original, en Do mayor (escrita en Fa y transportada).
    { title: 'Apirila', level: 0.98, transpose: -5, swing: 0.08, nature: { rain: 0.1, birds: 5 }, bars: arrange(INTRO, A, voice(B), OUTRO, voice(A)) },
    compose({
      // Mayo: todo florece. Fa lidio, olas de arpegio y saltos de sexta.
      title: 'Maiatza', level: 1.02, tonic: 41, sing: 65, scale: 'lidia', figure: 'ola', swing: 0.08,
      nature: { wind: 0.05, birds: 9 },
      A: [
        [0, '0 2 2, 2 7 3, 5 4 1, 6 9 2'], [1, '0 8 3, 3 5 1, 4 10 2, 6 8 2'], [0, '0 9 2, 2 4 2, 4 7 3, 7 4 1'], [5, '0 5 3, 3 7 1, 4 9 4'],
        [0, '0 2 2, 2 7 3, 5 9 1, 6 11 2'], [1, '0 10 2, 2 8 2, 4 5 2, 6 8 2'], [2, '0 9 3, 3 6 1, 4 4 2, 6 6 2'], [4, '0 4 4, 5 6 1, 6 8 2']
      ],
      B: [
        [5, '1 5 1, 2 7 1, 3 9 3, 6 7 2'], [1, '0 8 2, 2 10 2, 4 8 2, 6 5 2'], [0, '0 7 3, 3 9 1, 4 11 4'], [4, '0 11 2, 2 8 2, 4 6 4'],
        [5, '1 5 1, 2 7 1, 3 9 2, 5 7 1, 6 9 2'], [1, '0 10 3, 3 8 1, 4 5 4'], [2, '0 6 2, 2 9 2, 4 6 2, 6 4 2'], [4, '0 8 6, 6 4 2']
      ]
    }),
    compose({
      // Junio: hogueras de San Juan. Re mayor, danza de notas repetidas.
      title: 'Ekaina', level: 0.98, tonic: 38, sing: 62, scale: 'mayor', figure: 'danza', swing: 0.1,
      nature: { embers: 0.05, birds: 4 },
      A: [
        [0, '0 7 1, 1 7 1, 2 9 2, 4 11 2, 6 9 2'], [4, '0 8 1, 1 8 1, 2 11 2, 4 8 2, 6 6 2'], [5, '0 7 1, 1 7 1, 2 9 2, 4 12 2, 6 9 2'], [3, '0 10 3, 3 9 1, 4 7 4'],
        [0, '0 7 1, 1 7 1, 2 9 2, 4 11 2, 6 9 2'], [4, '0 8 1, 1 8 1, 2 11 2, 4 12 1, 5 11 1, 6 8 2'], [3, '0 10 2, 2 12 2, 4 10 2, 6 7 2'], [4, '0 8 4, 5 6 1, 6 4 2']
      ],
      B: [
        [3, '1 7 1, 2 10 2, 4 12 2, 6 10 2'], [0, '0 11 3, 3 9 1, 4 7 4'], [3, '1 7 1, 2 10 2, 4 12 2, 6 10 2'], [4, '0 11 2, 2 8 2, 4 6 2, 6 8 2'],
        [5, '0 9 3, 3 7 1, 4 5 2, 6 7 2'], [3, '0 10 3, 3 12 1, 4 10 4'], [1, '0 8 2, 2 10 2, 4 12 2, 6 10 2'], [4, '0 11 6, 6 8 2']
      ]
    }),
    compose({
      // Julio: siesta junto al mar. Mi mayor, barcarola perezosa que entra a contratiempo.
      title: 'Uztaila', level: 1.05, tonic: 40, sing: 64, scale: 'mayor', figure: 'barca', swing: 0.15,
      nature: { sea: 0.063, crickets: 0.004 },
      A: [
        [0, '1 4 2, 3 7 3, 6 9 2'], [3, '1 7 2, 3 5 3, 6 7 2'], [0, '1 9 2, 3 11 3, 6 9 2'], [3, '0 7 4, 5 5 1, 6 7 2'],
        [5, '1 5 2, 3 7 3, 6 9 2'], [3, '0 10 3, 3 9 1, 4 7 4'], [0, '1 4 2, 3 7 2, 5 9 1, 6 11 2'], [4, '0 8 5, 6 4 2']
      ],
      B: [
        [3, '1 7 1, 2 10 3, 5 9 1, 6 7 2'], [0, '0 9 4, 5 7 1, 6 4 2'], [3, '1 7 1, 2 10 3, 5 9 1, 6 10 2'], [0, '0 11 4, 4 9 4'],
        [1, '0 8 3, 3 10 1, 4 8 2, 6 5 2'], [3, '0 7 3, 3 5 1, 4 7 4'], [0, '1 4 2, 3 7 2, 5 9 1, 6 11 2'], [4, '0 11 6, 6 8 2']
      ]
    }),
    compose({
      // Agosto: Aste Nagusia. Si bemol mayor, fanfarria que brinca.
      title: 'Abuztua', level: 0.97, tonic: 34, sing: 70, scale: 'mayor', figure: 'brinco', swing: 0.12,
      nature: { sea: 0.05, wind: 0.04 },
      A: [
        [0, '0 0 1, 1 0 1, 2 2 1, 3 4 1, 4 7 2, 6 4 2'], [0, '0 2 2, 2 4 1, 3 2 1, 4 0 4'], [3, '0 3 1, 1 3 1, 2 5 1, 3 7 1, 4 7 2, 6 5 2'], [0, '0 4 3, 3 2 1, 4 0 4'],
        [4, '0 4 1, 1 4 1, 2 6 1, 3 8 1, 4 6 2, 6 4 2'], [3, '0 5 2, 2 7 2, 4 5 2, 6 3 2'], [0, '0 0 1, 1 2 1, 2 4 1, 3 7 1, 4 4 2, 6 2 2'], [4, '0 1 4, 5 -1 1, 6 -3 2']
      ],
      B: [
        [3, '1 5 1, 2 7 2, 4 5 2, 6 3 2'], [0, '0 4 2, 2 7 2, 4 4 4'], [4, '0 8 2, 2 6 2, 4 4 2, 6 6 2'], [0, '0 7 4, 4 4 2, 6 2 2'],
        [3, '1 5 1, 2 7 2, 4 8 1, 5 7 1, 6 5 2'], [0, '0 4 3, 3 2 1, 4 0 4'], [1, '0 1 2, 2 3 2, 4 5 2, 6 3 2'], [4, '0 4 6, 6 1 2']
      ]
    }),
    compose({
      // Septiembre: la vuelta. Fa mayor que empieza en su relativo menor, terceras que caen.
      title: 'Iraila', level: 1.02, tonic: 41, sing: 65, scale: 'mayor', figure: 'saltarina', swing: 0.08,
      nature: { wind: 0.07, sea: 0.025, leaves: 0.2 },
      A: [
        [5, '0 9 3, 3 7 1, 4 5 2, 6 7 2'], [3, '0 10 3, 3 8 1, 4 7 2, 6 5 2'], [0, '0 9 2, 2 7 2, 4 4 3, 7 7 1'], [4, '0 8 3, 3 6 1, 4 4 4'],
        [5, '0 9 3, 3 7 1, 4 5 2, 6 9 2'], [3, '0 10 2, 2 7 2, 4 5 2, 6 7 2'], [1, '0 8 3, 3 5 1, 4 3 2, 6 5 2'], [4, '0 4 4, 5 6 1, 6 8 2']
      ],
      B: [
        [3, '1 5 1, 2 7 1, 3 10 3, 6 7 2'], [0, '0 9 4, 4 7 2, 6 4 2'], [3, '1 5 1, 2 7 1, 3 10 2, 5 9 1, 6 7 2'], [4, '0 8 3, 3 6 1, 4 8 4'],
        [5, '0 9 2, 2 7 2, 4 5 2, 6 2 2'], [2, '0 4 3, 3 6 1, 4 9 4'], [3, '0 10 2, 2 7 2, 4 5 2, 6 3 2'], [4, '0 8 6, 6 4 2']
      ]
    }),
    compose({
      // Octubre: hojas doradas. Si mayor, líneas que bajan por grados.
      title: 'Urria', level: 0.98, tonic: 35, sing: 71, scale: 'mayor', figure: 'lluvia', swing: 0.06,
      nature: { rain: 0.11, wind: 0.08, leaves: 0.16 },
      A: [
        [0, '0 7 2, 2 6 1, 3 5 1, 4 4 4'], [4, '0 6 2, 2 5 1, 3 4 1, 4 3 4'], [5, '0 5 2, 2 4 1, 3 3 1, 4 2 4'], [4, '0 4 3, 3 1 1, 4 -1 4'],
        [0, '0 7 2, 2 6 1, 3 4 1, 4 2 2, 6 4 2'], [2, '0 6 3, 3 4 1, 4 2 2, 6 4 2'], [5, '0 5 2, 2 7 2, 4 5 2, 6 2 2'], [4, '0 1 4, 5 -1 1, 6 -3 2']
      ],
      B: [
        [5, '1 2 1, 2 5 2, 4 7 2, 6 5 2'], [4, '0 6 3, 3 3 1, 4 1 4'], [0, '0 2 2, 2 4 2, 4 7 4'], [0, '0 4 4, 4 2 2, 6 0 2'],
        [5, '1 2 1, 2 5 2, 4 7 1, 5 5 1, 6 2 2'], [4, '0 3 2, 2 6 2, 4 3 4'], [3, '0 5 2, 2 3 2, 4 0 2, 6 3 2'], [4, '0 4 6, 6 1 2']
      ]
    }),
    compose({
      // Noviembre: un claro entre el sirimiri. Sol mayor, vaivén a contratiempo y notas vecinas.
      title: 'Azaroa', level: 1.03, tonic: 43, sing: 67, scale: 'mayor', figure: 'niebla', swing: 0.05,
      accent: [1, 0, 0.72, 0.5, 0.85, 0, 0.7, 0.5], nature: { drizzle: 0.115, wind: 0.045 },
      A: [
        [0, '0 4 3, 3 5 1, 4 4 2, 6 2 2'], [3, '0 3 3, 3 4 1, 4 5 4'], [0, '0 4 3, 3 5 1, 4 4 2, 6 7 2'], [4, '0 6 3, 3 5 1, 4 4 4'],
        [5, '0 7 3, 3 5 1, 4 2 2, 6 5 2'], [2, '0 6 3, 3 4 1, 4 2 4'], [3, '0 5 2, 2 7 2, 4 5 2, 6 3 2'], [4, '0 4 4, 5 1 1, 6 4 2']
      ],
      B: [
        [5, '1 5 1, 2 7 2, 4 9 2, 6 7 2'], [4, '0 8 3, 3 6 1, 4 10 4'], [0, '0 9 3, 3 7 1, 4 4 4'], [0, '0 4 2, 2 2 2, 4 0 4'],
        [5, '1 5 1, 2 7 2, 4 9 2, 6 7 2'], [4, '0 8 2, 2 10 2, 4 8 2, 6 6 2'], [3, '0 7 3, 3 5 1, 4 3 2, 6 5 2'], [4, '0 4 6, 6 1 2']
      ]
    }),
    compose({
      // Diciembre: nana junto al fuego. Mi bemol mayor, campanas en terceras.
      title: 'Abendua', level: 1.02, tonic: 39, sing: 63, scale: 'mayor', figure: 'campana', swing: 0.04,
      nature: { embers: 0.05, wind: 0.04, cold: true, whistle: 0.02 },
      A: [
        [0, '0 11 2, 2 9 2, 4 11 2, 6 9 2'], [3, '0 12 2, 2 10 2, 4 7 4'], [0, '0 11 2, 2 9 2, 4 7 2, 6 9 2'], [4, '0 8 3, 3 6 1, 4 4 4'],
        [5, '0 9 2, 2 7 2, 4 5 2, 6 7 2'], [3, '0 10 3, 3 12 1, 4 10 4'], [1, '0 8 2, 2 10 2, 4 8 2, 6 5 2'], [4, '0 4 4, 5 6 1, 6 8 2']
      ],
      B: [
        [3, '1 7 1, 2 10 2, 4 12 2, 6 10 2'], [0, '0 11 4, 4 9 2, 6 7 2'], [3, '1 7 1, 2 10 2, 4 12 1, 5 10 1, 6 7 2'], [0, '0 9 4, 4 4 4'],
        [5, '0 5 2, 2 7 2, 4 9 2, 6 7 2'], [2, '0 6 3, 3 9 1, 4 11 4'], [3, '0 10 2, 2 7 2, 4 5 2, 6 3 2'], [4, '0 8 6, 6 4 2']
      ]
    })
  ];
  // La segunda voz no roza el acorde: si su tercera queda a medio tono de una nota de la izquierda, baja a la
  // nota del acorde más cercana (hasta una cuarta por debajo de la melodía) o calla.
  PIECES.forEach(entry => entry.bars.forEach(bar => {
    if (!bar.second) return;
    const chord = new Set(bar.lh.slice(0, 7).filter(note => note != null).map(note => note % 12));
    const rubs = note => { const pc = note % 12; return !chord.has(pc) && [...chord].some(tone => (pc - tone + 12) % 12 === 1 || (tone - pc + 12) % 12 === 1); };
    bar.second = bar.second.map((under, i) => {
      if (under == null || !rubs(under)) return under;
      const top = bar.rh[i][1];
      for (let note = top - 3; note >= top - 5; note--) if (chord.has(note % 12)) return note;
      return null;
    });
  }));
  const TITLES = Object.freeze(PIECES.map(entry => entry.title));
  const INTRO_BARS = INTRO.length;

  // ── Estado ───────────────────────────────────────────────────────────────
  let ctx = null, bus = null, master = null, analyser = null, wow = null, noise = null, metal = null;
  // Instrumentos: teclado, arpegio y cuerdas (estos dos, en el espacio), caja de ritmos, filtro general y bombeo.
  let keys = null, arp = null, pad = null, drums = null, hatTone = null, snareTone = null, silk = null, pump = null, filterAt = 0;
  let powerDrive = null;
  // Voz espacial y realimentación de los ecos cruzados [nodo, valor base].
  let lead = null, loops = [];
  let wrap = null, walls = null, wrapAt = -1;
  let timer = null, playing = false, silent = false, resumeOnVisible = false, hasStarted = false;
  let barIndex = 0, eighth = 0, nextTime = 0, passes = 0, rubatoPhase = 0;
  // Suena la pieza del mes en curso, según el reloj del visitante.
  let piece = PIECES[new Date().getMonth()] || PIECES[3];
  // En reposo suena sin melodía (intensidad < 0.35): arpegio, bajo, cuerdas, caja, quintas y delays.
  // `intensity` es la que suena; `rest`, a la que vuelve; `presence`, a la que la lleva el scroll.
  let volume = 0.8, intensity = REST, rest = REST, presence = REST, wakeStamp = -Infinity;
  // Espacio: fuentes que rodean al oyente y giran con el scroll; paisaje del mes.
  let orbit = [], orbitAt = 0, turn = 0, turnGoal = 0, seats = [];
  // Si la melodía está cantando ahora mismo.
  let singing = false;
  let natureOut = null, natureSides = [], natureParts = [], natureSwell = -1, nextBird = 0;
  // Pulso: multiplicador del tempo base. `pace` es el que suena; `paceGoal`, al que se acerca nota a nota.
  let pace = 1, paceGoal = 1, paceStamp = 0;
  // Envíos de los ecos a tempo [nodo, nivel base]: se recogen al apretar el paso y se abren al serenarse.
  let echoSends = [], echoWet = 1;
  const listeners = new Set();
  try {
    const saved = parseFloat(localStorage.getItem(VOLUME_KEY));
    if (saved >= 0 && saved <= 1) volume = saved;
  } catch {}

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const rand = (lo, hi) => lo + Math.random() * (hi - lo);
  const emit = () => listeners.forEach(fn => { try { fn(snapshot()); } catch {} });
  function snapshot() {
    const bar = piece.bars[barIndex] || piece.bars[0];
    return { playing, silent, volume, intensity, tempo: Math.round(BPM * pace * 10) / 10, title: piece.title, month: PIECES.indexOf(piece), section: bar.section, bar: barIndex + 1, bars: piece.bars.length, pass: passes + 1 };
  }

  // ── Cadena de audio ──────────────────────────────────────────────────────
  function build() {
    ctx = new AC({ latencyHint: 'playback' });
    bus = ctx.createGain();
    bus.gain.value = BUS * (piece.level || 1);
    // El teclado eléctrico queda delante, visto desde la banqueta: los graves a la izquierda y los agudos a la
    // derecha, en cinco posiciones según el registro de cada nota. Su vibrato lo mece de un lado a otro.
    keys = ctx.createGain();
    if (typeof ctx.createStereoPanner === 'function') {
      const sweep = ctx.createStereoPanner(), rotor = ctx.createOscillator(), reach = ctx.createGain();
      rotor.frequency.value = 4.6; reach.gain.value = 0.28;
      rotor.connect(reach); reach.connect(sweep.pan); rotor.start();
      keys.connect(sweep); sweep.connect(bus);
    } else keys.connect(bus);
    seats = [-0.4, -0.2, 0, 0.2, 0.4].map(pan => {
      if (typeof ctx.createStereoPanner !== 'function') return keys;
      const chair = ctx.createStereoPanner(); chair.pan.value = pan;
      chair.connect(keys); return chair;
    });
    // Fuente que rodea al oyente, al estilo Portal: HRTF en 3D si el navegador lo ofrece, estéreo simple si no.
    // `drift` es su giro propio (rad/s) y `pull` cuánto la arrastra el scroll.
    orbit = [];
    const surround = (source, target, degrees, height, drift, pull) => {
      const angle = degrees * Math.PI / 180;
      if (typeof ctx.createPanner !== 'function') {
        if (typeof ctx.createStereoPanner !== 'function') { source.connect(target); return; }
        const flat = ctx.createStereoPanner(); flat.pan.value = clamp(Math.sin(angle), -1, 1);
        source.connect(flat); flat.connect(target); return;
      }
      const panner = ctx.createPanner();
      panner.panningModel = 'HRTF'; panner.distanceModel = 'inverse'; panner.rolloffFactor = 0;
      source.connect(panner); panner.connect(target);
      const body = { panner, angle, height, drift, pull };
      orbit.push(body); steer(body, ctx.currentTime, 0);
    };

    // Saturación suave de cinta.
    const tape = ctx.createWaveShaper();
    const curve = new Float32Array(2048);
    for (let i = 0; i < curve.length; i++) {
      const x = (i / (curve.length - 1)) * 2 - 1;
      curve[i] = Math.tanh(1.5 * x) / Math.tanh(1.5);
    }
    tape.curve = curve;
    tape.oversample = '2x';

    // Filtro general con un punto de resonancia: entornado en reposo, lo abre el scroll (`breathePace`).
    silk = ctx.createBiquadFilter();
    silk.type = 'lowpass'; silk.frequency.value = FILTER_REST; silk.Q.value = 0.9; filterAt = FILTER_REST;
    const body = ctx.createBiquadFilter();
    body.type = 'lowshelf'; body.frequency.value = 220; body.gain.value = 1.5;
    const rumble = ctx.createBiquadFilter();
    rumble.type = 'highpass'; rumble.frequency.value = 32; rumble.Q.value = 0.5;
    // Bombeo: con cada bombo todo lo que pasa por aquí cede un instante y vuelve (`kick`).
    pump = ctx.createGain();

    // Sala pequeña y oscura generada en el momento (sin descargar nada).
    const room = ctx.createConvolver();
    const seconds = 3.6, rate = ctx.sampleRate, length = Math.floor(seconds * rate);
    const impulse = ctx.createBuffer(2, length, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      const predelay = Math.floor(0.018 * rate);
      let smooth = 0;
      for (let i = predelay; i < length; i++) {
        const t = (i - predelay) / rate;
        smooth += ((Math.random() * 2 - 1) - smooth) * 0.13;
        data[i] = smooth * Math.exp(-t / 0.82) * (1 - Math.exp(-t / 0.012));
      }
    }
    room.buffer = impulse;
    const send = ctx.createGain(); send.gain.value = 0.7;
    // Por delante llega menos sala que antes: parte de ella sale ahora por detrás (`wrap`).
    const wet = ctx.createGain(); wet.gain.value = 0.62;

    const glue = ctx.createDynamicsCompressor();
    glue.threshold.value = -20; glue.knee.value = 18; glue.ratio.value = 2.5;
    glue.attack.value = 0.02; glue.release.value = 0.3;

    master = ctx.createGain();
    master.gain.value = 0;
    analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;

    // Phaser lento: cuatro pasa-todo barridos que abren muescas móviles en el timbre.
    const swirl = ctx.createOscillator(), phased = ctx.createGain();
    swirl.frequency.value = 0.11; phased.gain.value = 0.85;
    let stage = bus;
    [380, 720, 1150, 1700].forEach(center => {
      const pass = ctx.createBiquadFilter(), depth = ctx.createGain();
      pass.type = 'allpass'; pass.frequency.value = center; pass.Q.value = 0.7;
      depth.gain.value = center * 0.55;
      swirl.connect(depth); depth.connect(pass.frequency);
      stage.connect(pass); stage = pass;
    });
    stage.connect(phased); phased.connect(tape); swirl.start();

    bus.connect(tape); tape.connect(silk); silk.connect(body); body.connect(rumble); rumble.connect(pump);
    pump.connect(glue);
    // A la sala no llegan los graves: el bajo se queda seco y la reverberación no emborrona.
    const roomTone = ctx.createBiquadFilter();
    roomTone.type = 'highpass'; roomTone.frequency.value = 150; roomTone.Q.value = 0.5;
    pump.connect(send); send.connect(roomTone); roomTone.connect(room); room.connect(wet); wet.connect(glue);
    // Sonido envolvente: la cola de la sala no se queda delante. Cada canal sale además por detrás, uno a cada
    // lado, y cuatro reflexiones tempranas (11–37 ms) devuelven el sonido desde paredes alrededor del oyente.
    // Con el scroll, la parte de atrás crece y la sala se abre (`turnSpace`).
    wrap = ctx.createGain(); wrap.gain.value = WRAP;
    wrap.connect(glue);
    if (typeof ctx.createChannelSplitter === 'function') {
      // Por detrás solo la cola de medios y agudos: los graves llegan iguales a los dos oídos y no envuelven.
      const halves = ctx.createChannelSplitter(2), backTone = ctx.createBiquadFilter();
      backTone.type = 'highpass'; backTone.frequency.value = 380; backTone.Q.value = 0.5;
      room.connect(backTone); backTone.connect(halves);
      [[0, -125, 0.004], [1, 125, -0.004]].forEach(([channel, degrees, drift]) => {
        const half = ctx.createGain();
        halves.connect(half, channel);
        surround(half, wrap, degrees, 0.2, drift, 0.25);
      });
    }
    walls = ctx.createGain(); walls.gain.value = WALLS;
    walls.connect(glue);
    // Las paredes no devuelven graves (el bajo sigue seco y delante) y se tragan el brillo.
    const wallLow = ctx.createBiquadFilter(), wallTone = ctx.createBiquadFilter();
    wallLow.type = 'highpass'; wallLow.frequency.value = 320; wallLow.Q.value = 0.5;
    wallTone.type = 'lowpass'; wallTone.frequency.value = 4500; wallTone.Q.value = 0.4;
    pump.connect(wallLow); wallLow.connect(wallTone);
    [[0.011, -50, 0.7], [0.017, 55, 0.62], [0.029, -140, 0.5], [0.037, 135, 0.45]].forEach(([seconds, degrees, level]) => {
      const bounce = ctx.createDelay(0.1), loud = ctx.createGain();
      bounce.delayTime.value = seconds; loud.gain.value = level;
      wallTone.connect(bounce); bounce.connect(loud);
      surround(loud, walls, degrees, degrees > 0 ? 0.05 : -0.05, 0, 0.35);
    });
    // Voz espacial: va al centro y deja más sala que nadie.
    lead = ctx.createGain();
    const leadRoom = ctx.createGain(); leadRoom.gain.value = 0.6;
    lead.connect(bus); lead.connect(leadRoom); leadRoom.connect(send);
    // Eco de cinta: una repetición blanda que se va oscureciendo y cabecea.
    const echo = ctx.createDelay(1), echoTone = ctx.createBiquadFilter();
    const echoSend = ctx.createGain(), echoBack = ctx.createGain();
    echo.delayTime.value = 0.33;
    echoTone.type = 'lowpass'; echoTone.frequency.value = 1300; echoTone.Q.value = 0.4;
    echoSend.gain.value = 0.14; echoBack.gain.value = 0.36;
    pump.connect(echoSend); echoSend.connect(echo); echo.connect(echoTone);
    echoTone.connect(echoBack); echoBack.connect(echo);
    echoTone.connect(glue); echoTone.connect(send);
    const sway = ctx.createOscillator(), swayDepth = ctx.createGain();
    sway.frequency.value = 0.23; swayDepth.gain.value = 0.0022;
    sway.connect(swayDepth); swayDepth.connect(echo.delayTime); sway.start();

    // Delays cruzados: corchea con puntillo a la izquierda, negra a la derecha, realimentándose entre sí.
    const pingSend = ctx.createGain(), ping = ctx.createDelay(2), pong = ctx.createDelay(2);
    const pingBack = ctx.createGain(), pongBack = ctx.createGain(), loopTone = ctx.createBiquadFilter();
    // Son la firma del sonido: se oyen como un segundo arpegio que rebota entre las corcheas, y más claros que antes.
    pingSend.gain.value = 0.46;
    echoSends = [[pingSend, 0.46]];
    ping.delayTime.value = EIGHTH * 3; pong.delayTime.value = EIGHTH * 2;
    pingBack.gain.value = 0.56; pongBack.gain.value = 0.5;
    loops = [[pingBack, 0.56], [pongBack, 0.5]];
    loopTone.type = 'lowpass'; loopTone.frequency.value = 2600; loopTone.Q.value = 0.4;
    // Los ecos cruzados tampoco repiten los graves.
    const loopLow = ctx.createBiquadFilter();
    loopLow.type = 'highpass'; loopLow.frequency.value = 180; loopLow.Q.value = 0.5;
    pump.connect(pingSend); pingSend.connect(loopTone); loopTone.connect(loopLow); loopLow.connect(ping);
    ping.connect(pingBack); pingBack.connect(pong);
    pong.connect(pongBack); pongBack.connect(loopTone);
    // Cada repetición ocupa un punto alrededor del oyente y deriva despacio.
    surround(ping, glue, -55, 0.1, 0.035, 0.6); surround(pong, glue, 55, 0.1, -0.03, 0.6);
    ping.connect(send); pong.connect(send);
    // Las repeticiones cabecean de tono, cada lado a su ritmo.
    [[ping, 0.17, 0.004], [pong, 0.13, 0.005]].forEach(([line, hz, amount]) => {
      const lfo = ctx.createOscillator(), depth = ctx.createGain();
      lfo.frequency.value = hz; depth.gain.value = amount;
      lfo.connect(depth); depth.connect(line.delayTime); lfo.start();
    });
    // Dos ecos más, cada uno con su bucle: uno en tresillo de negra, cercano y algo más claro, que rellena
    // los huecos entre corcheas; y uno lejano, a blanca con puntillo, muy oscuro, que devuelve la frase al fondo de la sala.
    // El tresillo queda detrás a la derecha; el lejano, detrás a la izquierda y algo más alto.
    [[EIGHTH * 4 / 3, 0.17, 0.3, 2200, 125, 0.21, 0.003, 0.25], [EIGHTH * 6, 0.2, 0.42, 1100, -145, 0.09, 0.005, 0.6]]
      .forEach(([seconds, level, feedback, cutoff, degrees, hz, amount, toRoom]) => {
        const line = ctx.createDelay(2), lineSend = ctx.createGain(), lineBack = ctx.createGain();
        const lineTone = ctx.createBiquadFilter(), lineRoom = ctx.createGain();
        line.delayTime.value = seconds;
        lineSend.gain.value = level; lineBack.gain.value = feedback; lineRoom.gain.value = toRoom;
        echoSends.push([lineSend, level]);
        lineTone.type = 'lowpass'; lineTone.frequency.value = cutoff; lineTone.Q.value = 0.4;
        pump.connect(lineSend); lineSend.connect(lineTone); lineTone.connect(line);
        line.connect(lineBack); lineBack.connect(lineTone);
        surround(line, glue, degrees, degrees > 0 ? 0.15 : 0.3, degrees > 0 ? 0.04 : -0.045, 0.6);
        line.connect(lineRoom); lineRoom.connect(send);
        const lfo = ctx.createOscillator(), depth = ctx.createGain();
        lfo.frequency.value = hz; depth.gain.value = amount;
        lfo.connect(depth); depth.connect(line.delayTime); lfo.start();
      });

    // Audio espacial: el arpegio da vueltas alrededor del oyente (una cada minuto, más deprisa con el scroll)
    // y las cuerdas quedan detrás y por encima. Bajo, teclado y caja de ritmos se quedan delante.
    arp = ctx.createGain(); pad = ctx.createGain();
    surround(arp, bus, 40, 0.05, 0.11, 0.9); surround(pad, bus, 180, 0.45, -0.02, 0.4);

    // Ruido pardo para la bordonera de la caja, el paisaje y el aire de sala (nunca ruido blanco).
    noise = ctx.createBuffer(1, rate * 2, rate);
    const grain = noise.getChannelData(0);
    let brown = 0;
    for (let i = 0; i < grain.length; i++) {
      brown = (brown + (Math.random() * 2 - 1) * 0.04) / 1.02;
      grain[i] = brown * 3;
    }
    // Caja de ritmos: va aparte, sin cinta ni filtro general, y no bombea consigo misma.
    drums = ctx.createGain(); drums.gain.value = piece.level || 1;
    drums.connect(glue);
    // Charles: tres parejas de ondas cuadradas agudas y desafinadas, multiplicadas entre sí como en las cajas
    // de ritmos analógicas; de ahí sale su brillo metálico, sin ruido.
    metal = ctx.createBuffer(1, Math.floor(rate * 0.5), rate);
    const shimmer = metal.getChannelData(0);
    [[3173, 7603], [4217, 9011], [5381, 6229]].forEach(([one, other]) => {
      let a = Math.random(), b = Math.random();
      for (let i = 0; i < shimmer.length; i++) {
        a += one / rate; b += other / rate;
        shimmer[i] += (a % 1 < 0.5 ? 1 : -1) * (b % 1 < 0.5 ? 1 : -1) / 3;
      }
    });
    hatTone = ctx.createBiquadFilter();
    hatTone.type = 'highpass'; hatTone.frequency.value = 7200; hatTone.Q.value = 0.8;
    if (typeof ctx.createStereoPanner === 'function') {
      const side = ctx.createStereoPanner(); side.pan.value = 0.3;
      hatTone.connect(side); side.connect(drums);
    } else hatTone.connect(drums);
    // Caja seca, con la bordonera de ruido pardo al frente.
    snareTone = ctx.createBiquadFilter();
    snareTone.type = 'bandpass'; snareTone.frequency.value = 2300; snareTone.Q.value = 0.72;
    snareTone.connect(drums);

    // Las quintas van a un amplificador saturado con el grave recortado y el agudo de un altavoz pequeño.
    powerDrive = ctx.createWaveShaper();
    powerDrive.curve = Float32Array.from(curve, (_, i) => Math.tanh(7.5 * (2 * i / (curve.length - 1) - 1)));
    powerDrive.oversample = '2x';
    const powerHighpass = ctx.createBiquadFilter(), powerLowpass = ctx.createBiquadFilter(), powerLevel = ctx.createGain();
    powerHighpass.type = 'highpass'; powerHighpass.frequency.value = 165; powerHighpass.Q.value = 0.6;
    powerLowpass.type = 'lowpass'; powerLowpass.frequency.value = 3550; powerLowpass.Q.value = 0.65;
    powerLevel.gain.value = MIX.power;
    powerDrive.connect(powerHighpass); powerHighpass.connect(powerLowpass); powerLowpass.connect(powerLevel); powerLevel.connect(drums);
    const air = ctx.createBufferSource(), airTone = ctx.createBiquadFilter(), airGain = ctx.createGain();
    air.buffer = noise; air.loop = true;
    airTone.type = 'lowpass'; airTone.frequency.value = 480;
    airGain.gain.value = 0.012;
    air.connect(airTone); airTone.connect(airGain); airGain.connect(glue); air.start();

    // Paisaje del mes, al estilo Portal: dos focos opuestos que rodean al oyente y giran despacio.
    natureOut = ctx.createGain(); natureOut.gain.value = 0; natureSwell = -1;
    const natureRoom = ctx.createGain(); natureRoom.gain.value = 0.3;
    natureOut.connect(master); natureOut.connect(natureRoom); natureRoom.connect(send);
    natureSides = [[-105, 0.25], [80, -0.1]].map(([degrees, height]) => {
      const side = ctx.createGain();
      surround(side, natureOut, degrees, height, 0.017, 0.35);
      return side;
    });
    plant();

    // Tras el compresor, un poco de ganancia y un techo que solo actúa en los picos.
    const lift = ctx.createGain(); lift.gain.value = 0.8;
    const ceiling = ctx.createDynamicsCompressor();
    ceiling.threshold.value = -4; ceiling.knee.value = 2; ceiling.ratio.value = 16;
    ceiling.attack.value = 0.003; ceiling.release.value = 0.12;
    glue.connect(lift); lift.connect(ceiling); ceiling.connect(master);
    master.connect(analyser); analyser.connect(ctx.destination);

    // Deriva de cinta: wow lento y un hilo de flutter, en cents.
    wow = ctx.createGain(); wow.gain.value = 1;
    const slow = ctx.createOscillator(), slowDepth = ctx.createGain();
    slow.frequency.value = 0.41; slowDepth.gain.value = 6;
    const fast = ctx.createOscillator(), fastDepth = ctx.createGain();
    fast.frequency.value = 5.7; fastDepth.gain.value = 0.9;
    slow.connect(slowDepth); slowDepth.connect(wow);
    fast.connect(fastDepth); fastDepth.connect(wow);
    const tide = ctx.createOscillator(), tideDepth = ctx.createGain();
    tide.frequency.value = 0.063; tideDepth.gain.value = 7;
    tide.connect(tideDepth); tideDepth.connect(wow);
    slow.start(); fast.start(); tide.start();
  }

  // ── Espacio ──────────────────────────────────────────────────────────────
  function steer(body, when, glide) {
    const x = Math.sin(body.angle), z = -Math.cos(body.angle), panner = body.panner;
    if (panner.positionX) {
      [[panner.positionX, x], [panner.positionY, body.height], [panner.positionZ, z]].forEach(([param, value]) => {
        if (glide) param.setTargetAtTime(value, when, glide); else param.setValueAtTime(value, when);
      });
    } else if (typeof panner.setPosition === 'function') panner.setPosition(x, body.height, z);
  }
  // Las fuentes derivan solas muy despacio; el scroll las hace girar hacia donde va el visitante.
  function turnSpace() {
    const now = ctx.currentTime, dt = clamp(now - orbitAt, 0, 0.25);
    orbitAt = now;
    if (silent || now - paceStamp > PACE_HOLD) turnGoal = 0;
    turn += (turnGoal - turn) * Math.min(1, dt / 0.45);
    orbit.forEach(body => { body.angle += (body.drift + turn * body.pull) * dt; steer(body, now, 0.12); });
    // Al moverse, la sala rodea más: crecen la cola de detrás y las reflexiones.
    const open = 1 + WRAP_OPEN * Math.abs(turn);
    if (wrap && Math.abs(open - wrapAt) > 0.01) {
      wrapAt = open;
      wrap.gain.setTargetAtTime(WRAP * open, now, 0.5);
      walls.gain.setTargetAtTime(WALLS * open, now, 0.5);
    }
    // El paisaje se abre un poco con el movimiento y calla del todo en el silencio contemplativo.
    const swell = silent ? 0 : NATURE * (1 + 0.45 * Math.abs(turn));
    if (natureOut && Math.abs(swell - natureSwell) > 0.01) {
      natureSwell = swell;
      natureOut.gain.setTargetAtTime(swell, now, silent ? 0.25 : 0.6);
    }
  }

  // ── Paisaje ──────────────────────────────────────────────────────────────
  // Todo sale del mismo ruido pardo filtrado (nunca ruido blanco) y de senos: nada se descarga.
  function uproot() {
    natureParts.forEach(part => { try { if (part.stop) part.stop(); part.disconnect(); } catch {} });
    natureParts = [];
  }
  function plant() {
    if (!ctx || !noise) return;
    uproot();
    const recipe = piece.nature || {}, now = ctx.currentTime;
    const keep = (...nodes) => { natureParts.push(...nodes); return nodes[0]; };
    const filter = (type, frequency, q) => {
      const node = ctx.createBiquadFilter();
      node.type = type; node.frequency.value = frequency; node.Q.value = q;
      return keep(node);
    };
    const lfo = (hz, amount, param) => {
      const osc = ctx.createOscillator(), depth = ctx.createGain();
      osc.frequency.value = hz; depth.gain.value = amount;
      osc.connect(depth); depth.connect(param); osc.start(now);
      keep(osc, depth);
    };
    // Cada capa suena dos veces, decorrelacionada, una en cada foco.
    const layer = shape => natureSides.forEach((side, i) => {
      const src = ctx.createBufferSource(), level = ctx.createGain();
      src.buffer = noise; src.loop = true;
      shape(src, level, i).connect(level); level.connect(side);
      src.start(now, (i * 0.83 + natureParts.length * 0.071) % 1.9);
      keep(src, level);
    });
    // Viento: una banda que sube y baja con las rachas. En los meses fríos silba más agudo.
    if (recipe.wind) layer((src, level, i) => {
      const centre = (recipe.cold ? 760 : 520) * (i ? 1.12 : 1);
      const band = filter('bandpass', centre, recipe.cold ? 1.6 : 1.1);
      level.gain.value = recipe.wind * 0.62;
      lfo(0.071 + i * 0.023, recipe.wind * 0.38, level.gain);
      lfo(0.043 + i * 0.017, centre * 0.3, band.frequency);
      src.connect(band); return band;
    });
    // Silbo del viento: una banda estrecha que sube y baja de tono y aparece solo en las rachas.
    if (recipe.whistle) layer((src, level, i) => {
      const reed = filter('bandpass', i ? 1280 : 980, 11);
      level.gain.value = recipe.whistle * 0.4;
      lfo(0.071 + i * 0.023, recipe.whistle * 0.6, level.gain);
      lfo(0.19 + i * 0.07, i ? 260 : 210, reed.frequency);
      src.connect(reed); return reed;
    });
    // Lluvia: la parte alta del ruido pardo. El sirimiri es más fino y más tenue.
    const rain = recipe.rain || recipe.drizzle;
    if (rain) layer((src, level, i) => {
      const high = filter('highpass', (recipe.drizzle ? 2200 : 1400) * (i ? 1.08 : 1), -3);
      const top = filter('lowpass', recipe.drizzle ? 6000 : 5200, -3);
      level.gain.value = rain * 0.88;
      lfo(0.11 + i * 0.037, rain * 0.12, level.gain);
      src.connect(high); high.connect(top); return top;
    });
    // Mar: olas lentas que abren el filtro al romper, cada lado a su compás.
    if (recipe.sea) layer((src, level, i) => {
      const body = filter('lowpass', 520, -3), period = i ? 12.3 : 9.5;
      level.gain.value = recipe.sea * 0.55;
      lfo(1 / period, recipe.sea * 0.45, level.gain);
      lfo(1 / period, 330, body.frequency);
      src.connect(body); return body;
    });
    // Espuma: el siseo agudo de la ola al romper, un poco después de la cresta.
    if (recipe.sea) natureSides.forEach((side, i) => {
      const src = ctx.createBufferSource(), level = ctx.createGain(), period = i ? 12.3 : 9.5;
      const high = filter('highpass', 1700, -3), top = filter('lowpass', 4800, -3);
      const swell = ctx.createOscillator(), depth = ctx.createGain();
      src.buffer = noise; src.loop = true;
      level.gain.value = recipe.sea * 1.1;
      swell.frequency.value = 1 / period; depth.gain.value = recipe.sea * 1.1;
      swell.connect(depth); depth.connect(level.gain);
      src.connect(high); high.connect(top); top.connect(level); level.connect(side);
      src.start(now, 0.4 + i * 0.57); swell.start(now + period * 0.2);
      keep(src, level, swell, depth);
    });
    // Brasas: un rumor grave; los chasquidos se reparten aparte.
    if (recipe.embers) layer((src, level) => {
      const glow = filter('lowpass', 140, -3);
      level.gain.value = recipe.embers;
      src.connect(glow); return glow;
    });
    // Grillos: un seno agudo troceado en pulsos y en frases.
    if (recipe.crickets) natureSides.forEach((side, i) => {
      const song = ctx.createOscillator(), chop = ctx.createOscillator(), chopDepth = ctx.createGain();
      const pulse = ctx.createGain(), phrase = ctx.createGain(), level = ctx.createGain();
      song.frequency.value = i ? 4650 : 4200;
      chop.type = 'square'; chop.frequency.value = i ? 31 : 27;
      pulse.gain.value = 0.5; chopDepth.gain.value = 0.5; phrase.gain.value = 0.5; level.gain.value = recipe.crickets;
      chop.connect(chopDepth); chopDepth.connect(pulse.gain);
      lfo(i ? 0.61 : 0.83, 0.5, phrase.gain);
      song.connect(pulse); pulse.connect(phrase); phrase.connect(level); level.connect(side);
      song.start(now); chop.start(now);
      keep(song, chop, chopDepth, pulse, phrase, level);
    });
    nextBird = now + rand(2, 6);
  }
  // Un grano: una ráfaga muy corta de ruido pardo en una banda, en uno de los dos focos.
  function grain(when, length, frequency, q, level) {
    const src = ctx.createBufferSource(), band = ctx.createBiquadFilter(), amp = ctx.createGain();
    src.buffer = noise;
    band.type = 'bandpass'; band.frequency.value = frequency; band.Q.value = q;
    amp.gain.setValueAtTime(0, when);
    amp.gain.linearRampToValueAtTime(level, when + Math.min(0.004, length * 0.3));
    amp.gain.exponentialRampToValueAtTime(0.0001, when + length);
    src.connect(band); band.connect(amp); amp.connect(natureSides[Math.random() < 0.5 ? 0 : 1]);
    src.start(when, rand(0, 1.8)); src.stop(when + length + 0.02);
    src.onended = () => { try { amp.disconnect(); } catch {} };
  }
  // Lo que no es continuo: chasquidos de brasa, gotas, hojas y frases de pájaro, repartidos entre los dos focos.
  function sprinkle() {
    const recipe = piece.nature;
    if (!recipe || !natureSides.length) return;
    const now = ctx.currentTime;
    if (recipe.embers && Math.random() < 0.16) {
      grain(now + rand(0.02, 0.08), rand(0.012, 0.05), rand(1500, 3400), 2, recipe.embers * rand(1.5, 6));
    }
    // De tarde en tarde un leño se asienta: un golpe grave y sordo.
    if (recipe.embers && Math.random() < 0.012) {
      const log = ctx.createOscillator(), amp = ctx.createGain(), when = now + 0.03;
      log.frequency.setValueAtTime(rand(85, 120), when);
      log.frequency.exponentialRampToValueAtTime(48, when + 0.09);
      amp.gain.setValueAtTime(0, when);
      amp.gain.linearRampToValueAtTime(recipe.embers * 0.5, when + 0.006);
      amp.gain.exponentialRampToValueAtTime(0.0001, when + 0.14);
      log.connect(amp); amp.connect(natureSides[Math.random() < 0.5 ? 0 : 1]);
      log.start(when); log.stop(when + 0.16);
      log.onended = () => { try { amp.disconnect(); } catch {} };
    }
    // Gotas: sobre el fondo de lluvia, golpecitos sueltos con su propio tono, más espaciados en el sirimiri.
    const rain = recipe.rain || recipe.drizzle;
    if (rain) for (let drop = 0; drop < 3; drop++) {
      if (Math.random() > (recipe.drizzle ? 0.16 : 0.3)) continue;
      grain(now + rand(0.01, 0.07), rand(0.006, 0.02), rand(1900, 5200), rand(6, 11), rain * rand(3, 11));
    }
    // Hojas: ráfagas secas y cortas, como una rama que se sacude.
    if (recipe.leaves && Math.random() < 0.035) {
      let when = now + 0.03;
      for (let i = 0, count = 3 + Math.floor(rand(0, 6)); i < count; i++) {
        const length = rand(0.03, 0.09);
        grain(when, length, rand(2400, 4300), 1.4, recipe.leaves * rand(0.5, 1.6));
        when += length * rand(0.5, 1.1);
      }
    }
    if (recipe.birds && now >= nextBird) {
      // De dos a cinco silbos que barren hacia arriba o hacia abajo.
      const side = natureSides[Math.random() < 0.5 ? 0 : 1], base = rand(2500, 3900), rising = Math.random() < 0.6;
      let when = now + 0.05;
      for (let i = 0, count = 2 + Math.floor(rand(0, 4)); i < count; i++) {
        const osc = ctx.createOscillator(), amp = ctx.createGain(), length = rand(0.06, 0.13);
        const from = base * rand(0.94, 1.06), to = from * (rising ? rand(1.12, 1.3) : rand(0.78, 0.9));
        osc.frequency.setValueAtTime(from, when);
        osc.frequency.exponentialRampToValueAtTime(to, when + length);
        amp.gain.setValueAtTime(0, when);
        amp.gain.linearRampToValueAtTime(rand(0.006, 0.012), when + length * 0.3);
        amp.gain.exponentialRampToValueAtTime(0.0001, when + length);
        osc.connect(amp); amp.connect(side);
        osc.start(when); osc.stop(when + length + 0.02);
        osc.onended = () => { try { amp.disconnect(); } catch {} };
        when += length + rand(0.04, 0.11);
      }
      nextBird = now + rand(30, 90) / recipe.birds;
    }
  }

  // ── Teclado eléctrico ────────────────────────────────────────────────────
  // Canta la melodía. Cada tecla conserva una pequeña desafinación fija, como en un instrumento con años.
  const keyHash = (midi, salt) => { const x = Math.sin(midi * 12.9898 + salt) * 43758.5453; return x - Math.floor(x); };
  const keyTuning = midi => (keyHash(midi, 1.7) - 0.5) * 5;
  const hertz = midi => 440 * Math.pow(2, (midi + piece.transpose - 69) / 12);

  // Una lengüeta por nota: un seno modulado en frecuencia por otro a su misma altura (tocar fuerte lo hace
  // ladrar) y, solo en el ataque, por uno muy agudo que deja el tintineo de la púa. Con `stab` la nota es un
  // golpe corto de acorde: se suelta enseguida y no lleva púa.
  function strike(midi, when, velocity, sustain = 1, stab = false) {
    const freq = hertz(midi);
    const vel = clamp(velocity, 0.05, 1);
    // Cada nota suena desde su sitio en el teclado: Do2 a la izquierda, Do6 a la derecha.
    const seat = seats[clamp(Math.round((midi + piece.transpose - 36) / 12), 0, 4)] || keys;
    const out = ctx.createGain();
    const peak = vel * MIX.keys;
    const tail = sustain * clamp(1.7 - Math.log2(freq / 55) * 0.24, 0.5, 1.6);
    const release = stab ? 0.09 : 0.3;
    out.gain.setValueAtTime(0, when);
    out.gain.linearRampToValueAtTime(peak, when + 0.005);
    out.gain.setTargetAtTime(peak * 0.5, when + 0.005, 0.16);
    out.gain.setTargetAtTime(0, when + release, tail);
    const end = when + release + tail * 5;

    const reed = ctx.createOscillator(), bark = ctx.createOscillator(), barkDepth = ctx.createGain();
    const tuning = keyTuning(midi) + rand(-0.6, 0.6);
    reed.frequency.value = freq; bark.frequency.value = freq;
    reed.detune.value = tuning; bark.detune.value = tuning;
    wow.connect(reed.detune);
    barkDepth.gain.setValueAtTime(freq * (0.35 + 1.5 * vel), when);
    barkDepth.gain.setTargetAtTime(freq * 0.18, when + 0.01, 0.1 + 0.25 * vel);
    bark.connect(barkDepth); barkDepth.connect(reed.frequency);
    let tineDepth = null;
    if (!stab) {
      const tine = ctx.createOscillator();
      tineDepth = ctx.createGain();
      // La púa no pasa de 9 kHz, para que no se pliegue.
      const ratio = Math.min(9, Math.max(3, Math.floor(9000 / freq)));
      tine.frequency.value = freq * ratio;
      tineDepth.gain.setValueAtTime(freq * ratio * 0.22 * vel, when);
      tineDepth.gain.setTargetAtTime(0, when + 0.004, 0.05);
      tine.connect(tineDepth); tineDepth.connect(reed.frequency);
      tine.start(when); tine.stop(when + 0.5);
    }
    reed.connect(out); out.connect(seat);
    reed.start(when); bark.start(when);
    reed.stop(end); bark.stop(end);
    reed.onended = () => {
      try { wow.disconnect(reed.detune); } catch {}
      try { out.disconnect(); barkDepth.disconnect(); if (tineDepth) tineDepth.disconnect(); } catch {}
    };
  }
  // El acorde del compás en posición cerrada, de Sol3 a Fa#4 (notas tal como suenan).
  const chordOf = bar => [...new Set(bar.lh.slice(0, 7).filter(note => note != null).map(note => ((note + piece.transpose) % 12 + 12) % 12))]
    .slice(0, 4).map(pc => 55 + ((pc - 55) % 12 + 12) % 12).sort((a, b) => a - b);
  // El segundo golpe contesta de arriba abajo. Sin melodía, abre el acorde en compases alternos.
  function comp(bar, when, level) {
    const notes = chordOf(bar);
    const answer = eighth === 6;
    if (answer) {
      if (!singing && !bar.breathe && bar.pos % 2 === 1 && notes.length >= 3) {
        notes.push(notes.shift() + 12);
      }
      notes.reverse();
      level *= bar.breathe ? 0.58 : 0.86;
    }
    const spread = answer ? 0.016 : 0.008;
    notes.forEach((note, i) => strike(note - piece.transpose, when + i * spread / pace, level * rand(0.9, 1.06), answer ? 0.24 : 0.3, true));
  }

  // Un golpe de púa abre dos notas. Se prefiere una quinta que ya esté en la armonía del compás;
  // si el acorde no contiene una quinta justa, se dobla la nota a la octava.
  function downstroke(bar, when, step, strength, drive) {
    const chord = chordOf(bar), bass = (bar.lh[0] + piece.transpose + 120) % 12;
    const roots = chord.filter(note => chord.some(other => (other - note + 12) % 12 === 7));
    const root = roots.find(note => note % 12 === bass) ?? roots[0] ?? chord[0];
    const midi = 48 + root % 12 - piece.transpose;
    const end = when + step * (0.48 - 0.13 * drive);
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0, when);
    amp.gain.linearRampToValueAtTime(strength * (0.24 + 0.26 * drive), when + 0.004);
    amp.gain.exponentialRampToValueAtTime(0.001, end);
    amp.connect(powerDrive);
    const voices = [midi, midi + (roots.length ? 7 : 12)].map((note, i) => {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth'; osc.frequency.value = hertz(note); osc.detune.value = i ? 3 : -2;
      osc.connect(amp); osc.start(when + i * 0.005); osc.stop(end + 0.004);
      return osc;
    });
    voices[0].onended = () => { try { amp.disconnect(); } catch {} };
  }

  // ── Voz espacial ─────────────────────────────────────────────────────────
  // Un seno que se desliza de una nota a la siguiente y vibra al final, como un theremin. Dobla las notas
  // largas de la melodía cuando el visitante hace scroll con ganas, y deja mucha sala.
  let lastLead = null;
  function croon(midi, when, seconds, velocity) {
    const freq = hertz(midi), osc = ctx.createOscillator(), amp = ctx.createGain();
    const lip = ctx.createOscillator(), lipDepth = ctx.createGain();
    // Si la nota anterior acaba de sonar, llega deslizándose desde ella; si no, sube un poco al entrar.
    const from = lastLead && when - lastLead.until < 0.3 ? lastLead.freq : freq * 0.97;
    lastLead = { freq, until: when + seconds };
    osc.frequency.setValueAtTime(from, when);
    osc.frequency.exponentialRampToValueAtTime(freq, when + 0.09);
    lip.frequency.value = rand(5, 5.6);
    lipDepth.gain.setValueAtTime(0, when);
    lipDepth.gain.setValueAtTime(0, when + Math.min(0.2, seconds * 0.4));
    lipDepth.gain.linearRampToValueAtTime(16, when + seconds);
    lip.connect(lipDepth); lipDepth.connect(osc.detune);
    wow.connect(osc.detune);
    amp.gain.setValueAtTime(0, when);
    amp.gain.linearRampToValueAtTime(clamp(velocity, 0.05, 1) * MIX.lead, when + 0.07);
    amp.gain.setTargetAtTime(0, when + seconds, 0.1);
    osc.connect(amp); amp.connect(lead);
    const end = when + seconds + 0.6;
    osc.start(when); lip.start(when); osc.stop(end); lip.stop(end);
    osc.onended = () => { try { wow.disconnect(osc.detune); amp.disconnect(); lipDepth.disconnect(); } catch {} };
  }

  // ── Arpegio ──────────────────────────────────────────────────────────────
  // Sintetizador analógico pulsado: sierra y cuadrada por un filtro resonante que se cierra enseguida. Toca la
  // figura del compás por encima de como está escrita (`lift`, en semitonos); el bajo de verdad lo lleva `thrum`.
  function pluck(midi, when, velocity, hold = 1, lift = 12) {
    const freq = hertz(midi + lift);
    const vel = clamp(velocity, 0.05, 1);
    const tone = ctx.createBiquadFilter(), amp = ctx.createGain();
    tone.type = 'lowpass'; tone.Q.setValueAtTime(3.2 + 2.4 * vel, when); tone.Q.setTargetAtTime(1.8, when + 0.01, 0.07);
    tone.frequency.setValueAtTime(Math.min(8000, freq * (4 + 9 * vel) + 500), when);
    tone.frequency.setTargetAtTime(Math.min(4000, freq * 4 + 400), when, 0.07 + 0.05 * vel);
    const ring = 0.11 * hold;
    amp.gain.setValueAtTime(0, when);
    amp.gain.linearRampToValueAtTime(vel * MIX.arp, when + 0.003);
    amp.gain.setTargetAtTime(0, when + 0.012, ring);
    const end = when + 0.012 + ring * 6;
    const oscs = [['sawtooth', -5, 0.6], ['square', 6, 0.25]].map(([type, cents, level]) => {
      const osc = ctx.createOscillator(), part = ctx.createGain();
      osc.type = type; osc.frequency.value = freq; osc.detune.value = cents + rand(-2, 2);
      part.gain.value = level;
      osc.connect(part); part.connect(tone);
      osc.start(when); osc.stop(end);
      return osc;
    });
    tone.connect(amp); amp.connect(arp);
    oscs[0].onended = () => { try { amp.disconnect(); } catch {} };
  }

  // ── Bajo ─────────────────────────────────────────────────────────────────
  // Sierra con un seno debajo, por un filtro que se abre con el ataque y se cierra sobre la nota.
  let lastThrum = null;
  function thrum(midi, when, seconds, velocity) {
    const freq = hertz(midi);
    const from = lastThrum && when - lastThrum.until < 0.25 ? lastThrum.freq : freq;
    lastThrum = { freq, until: when + seconds };
    const vel = clamp(velocity, 0.05, 1);
    const tone = ctx.createBiquadFilter(), amp = ctx.createGain();
    tone.type = 'lowpass'; tone.Q.value = 1.7;
    tone.frequency.setValueAtTime(Math.min(1900, 280 + 1350 * vel), when);
    tone.frequency.setTargetAtTime(freq * 3.5 + 115, when, 0.075);
    const peak = vel * MIX.bass;
    amp.gain.setValueAtTime(0, when);
    amp.gain.linearRampToValueAtTime(peak, when + 0.006);
    amp.gain.setTargetAtTime(peak * 0.75, when + 0.006, 0.12);
    amp.gain.setTargetAtTime(0, when + seconds, 0.035);
    const end = when + seconds + 0.25;
    const oscs = [['sawtooth', 0.66], ['sine', 0.56]].map(([type, level]) => {
      const osc = ctx.createOscillator(), part = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(from, when);
      osc.frequency.setTargetAtTime(freq, when, 0.035);
      part.gain.value = level;
      osc.connect(part); part.connect(tone);
      osc.start(when); osc.stop(end);
      return osc;
    });
    tone.connect(amp); amp.connect(bus);
    oscs[0].onended = () => { try { amp.disconnect(); } catch {} };
  }
  // El bajo del compás: la fundamental en los tiempos 1 y 3 y su octava a contratiempo. Con el scroll la octava
  // rebota en cada corchea. Si el compás camina hacia el acorde siguiente, la última corchea es suya.
  //            corchea: 0            1            2            3            4            5            6            7
  const BASS = [[0, 1.7, 1, 0], [12, 0.7, 0.6, 0.55], [0, 0.8, 0.7, 0.3], [12, 0.8, 0.62, 0], [0, 1.7, 0.9, 0], [12, 0.7, 0.6, 0.55], [12, 0.8, 0.66, 0], [0, 0.7, 0.6, 0.3]];
  function bassline(bar, root, when, step, drive, hush) {
    if (bar.final) { if (eighth === 0) thrum(root, when, step * 6, 0.7 * hush); return; }
    if (bar.walk && eighth === 7) { thrum(bar.lh[7], when, step * 0.8, 0.7 * hush); return; }
    if (bar.soft && eighth % 4) return;
    const [jump, length, level, gate] = BASS[eighth];
    if (drive < gate) return;
    thrum(root + jump, when, step * (bar.soft ? 3.4 : length), level * hush * rand(0.94, 1.04));
  }

  // ── Cuerdas ──────────────────────────────────────────────────────────────
  // Cuerdas de sintetizador: el acorde del compás en posición cerrada (de Sol3 a Fa#4), dos sierras
  // desafinadas por nota. Entran despacio y se relevan con el compás siguiente.
  function swell(bar, when, seconds, level) {
    const notes = chordOf(bar);
    if (notes.length < 2) return;
    const tone = ctx.createBiquadFilter(), amp = ctx.createGain();
    tone.type = 'lowpass'; tone.frequency.value = 2200; tone.Q.value = 0.5;
    const peak = level * MIX.pad;
    amp.gain.setValueAtTime(0, when);
    amp.gain.linearRampToValueAtTime(peak, when + 0.4);
    amp.gain.setValueAtTime(peak, when + seconds);
    amp.gain.linearRampToValueAtTime(0, when + seconds + 0.6);
    const end = when + seconds + 0.65;
    const oscs = notes.flatMap(midi => [-9, 8].map(cents => [midi, cents])).map(([midi, cents]) => {
      const osc = ctx.createOscillator(), part = ctx.createGain();
      osc.type = 'sawtooth'; osc.frequency.value = 440 * Math.pow(2, (midi - 69) / 12);
      osc.detune.value = cents + rand(-2, 2);
      wow.connect(osc.detune);
      part.gain.value = 1 / (notes.length * 2);
      osc.connect(part); part.connect(tone);
      osc.start(when); osc.stop(end);
      return osc;
    });
    tone.connect(amp); amp.connect(pad);
    oscs[0].onended = () => {
      oscs.forEach(osc => { try { wow.disconnect(osc.detune); } catch {} });
      try { amp.disconnect(); } catch {}
    };
  }

  // ── Caja de ritmos ───────────────────────────────────────────────────────
  // Bombo: un seno que cae de tono; empieza alto para que el golpe se oiga también en altavoces pequeños.
  // Con él, todo lo que pasa por `pump` cede un instante y vuelve.
  function kick(when, level, drive) {
    const osc = ctx.createOscillator(), amp = ctx.createGain();
    osc.frequency.setValueAtTime(240, when);
    osc.frequency.exponentialRampToValueAtTime(50, when + 0.085);
    amp.gain.setValueAtTime(0, when);
    amp.gain.linearRampToValueAtTime(MIX.kick * level, when + 0.004);
    amp.gain.setTargetAtTime(0, when + 0.05, 0.07);
    osc.connect(amp); amp.connect(drums);
    osc.start(when); osc.stop(when + 0.5);
    osc.onended = () => { try { amp.disconnect(); } catch {} };
    pump.gain.setTargetAtTime(1 - (0.14 + 0.3 * drive) * level, when, 0.006);
    pump.gain.setTargetAtTime(1, when + 0.04, 0.09);
  }
  // Charles: `ring` es lo que tarda en apagarse (0,09 s cerrado; más, abierto).
  function hat(when, level, ring = 0.09) {
    const src = ctx.createBufferSource(), amp = ctx.createGain();
    src.buffer = metal;
    amp.gain.setValueAtTime(0, when);
    amp.gain.linearRampToValueAtTime(MIX.hat * level, when + 0.002);
    amp.gain.exponentialRampToValueAtTime(0.0001, when + ring);
    src.connect(amp); amp.connect(hatTone);
    src.start(when, rand(0, 0.1)); src.stop(when + ring + 0.02);
    src.onended = () => { try { amp.disconnect(); } catch {} };
  }
  // Una membrana breve debajo de la bordonera: golpe seco en el dos y el cuatro.
  function snare(when, level) {
    const wire = ctx.createBufferSource(), wireAmp = ctx.createGain();
    wire.buffer = noise;
    wireAmp.gain.setValueAtTime(0, when);
    wireAmp.gain.linearRampToValueAtTime(MIX.snare * level, when + 0.002);
    wireAmp.gain.exponentialRampToValueAtTime(0.0001, when + 0.08);
    wire.connect(wireAmp); wireAmp.connect(snareTone);
    wire.start(when, rand(0, 1.7)); wire.stop(when + 0.09);
    wire.onended = () => { try { wireAmp.disconnect(); } catch {} };
    const skin = ctx.createOscillator(), skinAmp = ctx.createGain();
    skin.type = 'triangle';
    skin.frequency.setValueAtTime(185, when);
    skin.frequency.exponentialRampToValueAtTime(133, when + 0.058);
    skinAmp.gain.setValueAtTime(0, when);
    skinAmp.gain.linearRampToValueAtTime(0.17 * level, when + 0.002);
    skinAmp.gain.exponentialRampToValueAtTime(0.0001, when + 0.073);
    skin.connect(skinAmp); skinAmp.connect(drums);
    skin.start(when); skin.stop(when + 0.08);
    skin.onended = () => { try { skinAmp.disconnect(); } catch {} };
  }
  // El compás: bombo en los tiempos 1 y 3, caja en el 2 y el 4 y charles a contratiempo. Con el
  // scroll el bombo marca los cuatro tiempos, el charles a contratiempo se abre y entre corchea y corchea asoma
  // otro, cerrado. En los compases suaves, solo el primer bombo y el charles; en el acorde final y en el compás
  // de silencio, nada.
  function groove(bar, when, drive, step) {
    if (bar.final) return;
    const soft = !!bar.soft, level = soft ? 0.6 : 1;
    const open = soft ? 0 : clamp((drive - 0.4) / 0.4, 0, 1);
    if (open > 0) hat(when + step * 0.5, 0.3 * open * rand(0.8, 1.1));
    if (eighth % 2) {
      hat(when, level * (0.5 + 0.5 * drive) * (eighth % 4 === 3 ? 1 : 0.8) * rand(0.85, 1.05), open > 0 && eighth === 7 && bar.breathe ? 0.28 : 0.075 + 0.1 * open);
      return;
    }
    const strong = eighth % 4 === 0;
    if (strong ? !soft || eighth === 0 : !soft && drive > 0.2) kick(when, level * (strong ? 0.8 + 0.2 * drive : 0.5 + 0.5 * drive), drive);
    if (!strong && !soft) snare(when, 0.72 + 0.28 * drive);
  }
  // Barrido: un soplo de ruido pardo que sube de tono en la segunda mitad del compás que cierra cada frase.
  // Sale por el arpegio, así que da la vuelta alrededor del oyente con él.
  function sweep(when, seconds, level) {
    const src = ctx.createBufferSource(), band = ctx.createBiquadFilter(), amp = ctx.createGain();
    src.buffer = noise; src.loop = true;
    band.type = 'bandpass'; band.Q.value = 2.2;
    band.frequency.setValueAtTime(320, when);
    band.frequency.exponentialRampToValueAtTime(2600, when + seconds);
    amp.gain.setValueAtTime(0, when);
    amp.gain.linearRampToValueAtTime(MIX.sweep * level, when + seconds * 0.92);
    amp.gain.linearRampToValueAtTime(0, when + seconds + 0.03);
    src.connect(band); band.connect(amp); amp.connect(arp);
    src.start(when, rand(0, 1.5)); src.stop(when + seconds + 0.05);
    src.onended = () => { try { amp.disconnect(); } catch {} };
  }
  // Cuando la melodía se retira, los ecos cruzados se quedan un rato con su última frase: la realimentación
  // sube durante dos compases y vuelve sola.
  function linger(when) {
    loops.forEach(([node, base]) => {
      node.gain.setTargetAtTime(Math.min(0.78, base * 1.32), when, 0.25);
      node.gain.setTargetAtTime(base, when + EIGHTH * 16, 1.2);
    });
  }

  // ── Trombones ────────────────────────────────────────────────────────────
  // Diente de sierra filtrado que se abre con el soplo, vibrato tardío y vara que desliza.
  let lastBrass = null;
  function brass(notes, when, seconds, level) {
    const previous = lastBrass;
    lastBrass = notes;
    notes.forEach((midi, i) => {
      const start = when + rand(0, 0.045) + i * 0.012;
      const freq = 440 * Math.pow(2, (midi + piece.transpose - 69) / 12);
      const from = previous ? 440 * Math.pow(2, (previous[i] + piece.transpose - 69) / 12) : freq * 0.944;
      const osc = ctx.createOscillator(), bore = ctx.createBiquadFilter(), bell = ctx.createBiquadFilter(), amp = ctx.createGain();
      osc.type = 'sawtooth';
      osc.detune.value = rand(-7, 7);
      osc.frequency.setValueAtTime(from, start);
      osc.frequency.exponentialRampToValueAtTime(freq, start + rand(0.16, 0.3));
      wow.connect(osc.detune);
      const lip = ctx.createOscillator(), lipDepth = ctx.createGain();
      lip.frequency.value = rand(4.6, 5.4);
      lipDepth.gain.setValueAtTime(0, start);
      lipDepth.gain.linearRampToValueAtTime(11, start + seconds * 0.7);
      lip.connect(lipDepth); lipDepth.connect(osc.detune);
      const peak = level * (i === 1 ? 0.05 : 0.04);
      const swell = start + seconds * 0.55, off = start + seconds + 0.12;
      bore.type = 'lowpass'; bore.Q.value = 1.1;
      bore.frequency.setValueAtTime(240, start);
      bore.frequency.linearRampToValueAtTime(520 + 520 * level, start + 0.14);
      bore.frequency.linearRampToValueAtTime(700 + 800 * level, swell);
      bore.frequency.linearRampToValueAtTime(300, off + 0.25);
      bell.type = 'peaking'; bell.frequency.value = 500; bell.Q.value = 1.2; bell.gain.value = 5;
      amp.gain.setValueAtTime(0, start);
      amp.gain.linearRampToValueAtTime(peak * 0.7, start + 0.11);
      amp.gain.linearRampToValueAtTime(peak, swell);
      amp.gain.linearRampToValueAtTime(peak * 0.75, off);
      amp.gain.linearRampToValueAtTime(0, off + 0.3);
      osc.connect(bore); bore.connect(bell); bell.connect(amp);
      if (typeof ctx.createStereoPanner === 'function') {
        const seat = ctx.createStereoPanner(); seat.pan.value = (i - 1) * 0.45;
        amp.connect(seat); seat.connect(bus);
      } else amp.connect(bus);
      osc.start(start); lip.start(start);
      osc.stop(off + 0.35); lip.stop(off + 0.35);
      osc.onended = () => { try { wow.disconnect(osc.detune); amp.disconnect(); lipDepth.disconnect(); } catch {} };
    });
  }

  // ── Intérprete ───────────────────────────────────────────────────────────
  // Un secuenciador con algo de mano: notas fantasma, algún acento que se adelanta y un pelo de holgura.
  function human(when, vel) {
    const r = Math.random();
    if (r < 0.08) return [when, vel * rand(0.45, 0.65)];
    if (r < 0.12) return [when - rand(0.003, 0.008), vel * 1.15];
    return [when + rand(-0.004, 0.006), vel];
  }
  let drift = 0;

  const LH_ACCENT = [1, 0.55, 0.82, 0.55, 0.9, 0.55, 0.78, 0.6];
  let thinMask = new Set();

  function scheduleEighth(when) {
    const bar = piece.bars[barIndex];
    // Balanceo ligero: las corcheas a contratiempo llegan un pelo tarde.
    if (eighth % 2 === 1 && !bar.final) when += EIGHTH / pace * piece.swing * clamp(1 - 1.6 * (pace - 1), 0.65, 1.2);
    if (eighth === 0 && bar.thin) {
      // Cada pasada del eco calla notas distintas.
      thinMask = new Set(bar.rh.map((_, i) => i).filter(i => i > 0 && Math.random() < 0.3));
    }
    // Con el pulso cambia la mano: al apretar toca con más decisión y más seco; al serenarse, más suave y ligado.
    const hush = (bar.soft ? 0.72 : 1) * clamp(1 + 0.8 * (pace - 1), 0.88, 1.17);
    const pedal = 1 / pace, step = EIGHTH / pace;
    // Cuánto empuja el visitante: 0 en reposo, 1 con el scroll rápido.
    const drive = clamp((intensity - REST) / (0.9 - REST), 0, 1);
    // En las vueltas impares el eco invierte el dibujo del arpegio; el bajo y la nota que camina siguen en su sitio.
    const left = bar.lh[bar.thin && passes % 2 === 1 && eighth > 0 && eighth < 7 ? 7 - eighth : eighth];
    // Fraseo: el arpegio crece hacia el centro de la frase de ocho compases y se apaga al respirar.
    const phrase = (0.92 + 0.1 * Math.sin((bar.pos + eighth / 8) / 8 * Math.PI)) * (bar.breathe && eighth >= 4 ? 1 - 0.05 * (eighth - 3) : 1);
    // La melodía no entra en cualquier corchea: espera a un tiempo fuerte o a la primera nota del compás.
    // Y al retirarse termina el compás que estaba diciendo.
    const awake = intensity >= MELODY_GATE;
    if (awake && !singing && (eighth === 0 || eighth === 4 || (bar.rh[0] && bar.rh[0][0] === eighth))) singing = true;
    else if (!awake && singing && eighth === 0) { singing = false; linger(when); }
    const root = bar.lh[0];
    if (eighth === 0) {
      // En el puente el acorde lo sostienen los trombones; en el resto, las cuerdas.
      if (bar.brass) brass(bar.brass, when, step * 8, 0.55 + 0.45 * (bar.pos / 7));
      else {
        lastBrass = null;
        if (root != null && !bar.final) swell(bar, when, step * 8, (bar.soft ? 0.7 : 1) * (0.85 + 0.15 * drive));
      }
    }
    if (root != null) {
      groove(bar, when, drive, step);
      bassline(bar, root, when, step, drive, hush);
      const strong = eighth === 0 || eighth === 4;
      const upbeat = drive >= 0.24 && (eighth === 3 || (eighth === 7 && !bar.breathe));
      const fast = drive >= 0.62 && (eighth % 2 === 0 || !bar.breathe);
      if (!bar.final && (barIndex < INTRO_BARS ? strong : !bar.soft && (strong || upbeat || fast))) {
        downstroke(bar, when, step, (strong ? 1 : 0.63) * hush, drive);
      }
    }
    // Acordes a contratiempo (3 + 3 + 2 con el bajo): en A, en el puente y en la vuelta; «A en eco» los calla.
    if (root != null && !bar.soft && !bar.final && !bar.thin && (eighth === 3 || eighth === 6)) comp(bar, when, (0.3 + 0.12 * drive) * hush * (singing ? 0.7 : 1));
    if (bar.breathe && !bar.soft && eighth === 4) sweep(when, step * 4, 0.55 + 0.45 * drive);
    if (bar.final) {
      // El acorde final lo despliega el teclado, nota a nota.
      if (left != null) strike(left, when + eighth * rand(0.03, 0.045), 0.42 * hush * rand(0.9, 1.05), 1.5);
    } else if (left != null && !(bar.walk && eighth === 7) && !(eighth % 2 === 1 && Math.random() < 0.03)) {
      // Cuando la melodía canta, el arpegio cede un poco para dejarla oír.
      // El arpegio salta de octava: las corcheas a contratiempo suenan una octava más arriba y algo más suaves.
      const high = eighth % 2 === 1;
      // Deja pasar el ataque del teclado. En los huecos de la melodía el arpegio recupera presencia.
      const melodyHit = singing && bar.rh.some(([onset], i) => onset === eighth && !(bar.thin && thinMask.has(i)));
      const space = melodyHit ? 0.65 : singing ? 0.94 : 1;
      const [at, vel] = human(when, (high ? 0.52 : 0.62) * (piece.accent || LH_ACCENT)[eighth] * hush * phrase * space * (1 - 0.18 * drive) * rand(0.9, 1.08));
      pluck(left, at, vel, pedal, high ? 24 : 12);
    }
    if (singing) {
      bar.rh.forEach(([at, midi, length], i) => {
        if (at !== eighth) return;
        if (bar.thin && thinMask.has(i)) return;
        // La melodía entra un instante después del bajo, como una mano que se abre.
        const lag = 0.006 + rand(0, 0.012);
        const arc = 0.68 + 0.14 * Math.sin(bar.pos / 8 * Math.PI) + (at === 0 ? 0.05 : 0);
        const [hit, vel] = human(when + lag, arc * hush * rand(0.9, 1.07) * (0.6 + 0.4 * intensity) * clamp((intensity - 0.33) / 0.3, 0.3, 1));
        strike(midi, hit, vel, clamp(0.8 + length * 0.12, 0.9, 1.7) * Math.sqrt(pedal));
        // Con el scroll decidido, la voz espacial dobla las notas largas.
        if (length >= 2 && intensity >= 0.55) croon(midi, hit, length * step * 0.9, vel * clamp((intensity - 0.5) / 0.3, 0.25, 1));
        // Con el scroll rápido la mano se abre: la segunda voz suena un instante después y más suave.
        const under = bar.second && bar.second[i];
        if (under != null && intensity >= 0.75) strike(under, hit + rand(0.008, 0.02), vel * 0.5, clamp(0.8 + length * 0.12, 0.9, 1.7) * Math.sqrt(pedal));
        if (bar.bloom && length >= 4 && Math.random() < 0.55) {
          strike(midi - 12, hit + step * 0.5, vel * 0.45, 1.3);
        }
      });
    }
  }

  // El pulso se acerca a su meta corchea a corchea, como un intérprete que aprieta o afloja el paso:
  // nunca salta, y solo decide la distancia a la nota siguiente, sin tocar las ya programadas.
  function breathePace() {
    // La mano derecha despierta deprisa con el gesto y se retira despacio, apagándose.
    if (silent || ctx.currentTime - wakeStamp > WAKE_HOLD) presence = rest;
    intensity = Math.abs(presence - intensity) < 0.03 ? presence : intensity + clamp(presence - intensity, -0.03, 0.12);
    // Con la melodía se abre el filtro general, y se vuelve a entornar cuando el visitante se para.
    const cutoff = FILTER_REST * Math.pow(FILTER_OPEN / FILTER_REST, clamp((intensity - REST) / (1 - REST), 0, 1));
    if (Math.abs(cutoff - filterAt) > 15) { filterAt = cutoff; silk.frequency.setTargetAtTime(cutoff, nextTime, 0.3); }
    if (silent || ctx.currentTime - paceStamp > PACE_HOLD) paceGoal = 1;
    const gap = paceGoal - pace;
    if (Math.abs(gap) < 0.003) { pace = paceGoal; breatheEchoes(); return; }
    // Aprieta con más decisión de la que afloja; como mucho un 3 % de una corchea a la siguiente.
    pace += clamp(gap * (paceGoal === 1 ? 0.2 : 0.24), -0.03, 0.03);
    breatheEchoes();
  }

  // Los ecos están medidos a 96: al correr se recogen para no emborronar; al serenarse se abren.
  function breatheEchoes() {
    const wet = clamp(1 - 1.7 * (pace - 1), 0.66, 1.2);
    if (Math.abs(wet - echoWet) < 0.004) return;
    echoWet = wet;
    echoSends.forEach(([node, base]) => node.gain.setTargetAtTime(base * wet, nextTime, 0.35));
  }

  function advance() {
    const bar = piece.bars[barIndex];
    rubatoPhase += 0.21;
    // Pulso firme, de caja de ritmos: apenas una deriva de cinta, y la frase se ensancha muy poco al respirar.
    drift = clamp(drift + rand(-0.002, 0.002), -0.01, 0.01);
    let stretch = 1 + drift + 0.004 * Math.sin(rubatoPhase) + rand(-0.003, 0.003);
    if (bar.breathe && eighth >= 5) stretch *= 1 + (eighth - 4) * 0.012;
    breathePace();
    nextTime += EIGHTH * stretch / pace;
    eighth += 1;
    if (eighth < 8) return;
    eighth = 0;
    barIndex += 1;
    if (barIndex >= piece.bars.length) { barIndex = INTRO_BARS; passes += 1; }
    emit();
  }

  function tick() {
    if (!playing || !ctx) return;
    while (nextTime < ctx.currentTime + LOOKAHEAD) {
      if (!silent) scheduleEighth(nextTime);
      advance();
    }
    turnSpace();
    if (!silent) sprinkle();
  }

  function fade(target, seconds) {
    const now = ctx.currentTime;
    const gain = master.gain;
    if (typeof gain.cancelAndHoldAtTime === 'function') {
      gain.cancelAndHoldAtTime(now);
    } else {
      const current = gain.value;
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(current, now);
    }
    gain.linearRampToValueAtTime(target, now + seconds);
  }

  // ── Control ──────────────────────────────────────────────────────────────
  async function start() {
    if (playing) return true;
    try {
      if (!ctx) build();
      if (ctx.state !== 'running') await ctx.resume();
    } catch { return false; }
    playing = true;
    pace = paceGoal = 1;
    intensity = presence = rest; singing = false;
    turn = turnGoal = 0; orbitAt = ctx.currentTime;
    nextTime = ctx.currentTime + 0.12;
    breatheEchoes();
    fade(silent ? 0 : volume, hasStarted ? 0.75 : 2.2);
    hasStarted = true;
    clearInterval(timer);
    timer = setInterval(tick, TICK_MS);
    tick();
    emit();
    return true;
  }

  function stop(seconds = 0.28) {
    if (!playing || !ctx) return;
    playing = false;
    clearInterval(timer); timer = null;
    fade(0, seconds);
    const context = ctx;
    setTimeout(() => { if (!playing && context.state === 'running') context.suspend().catch(() => {}); }, seconds * 1000 + 3500);
    emit();
  }

  function rewind() { barIndex = 0; eighth = 0; passes = 0; rubatoPhase = 0; drift = 0; }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      resumeOnVisible = playing;
      if (playing) stop(0.4);
    } else if (resumeOnVisible) {
      resumeOnVisible = false;
      start();
    }
  });
  addEventListener('pagehide', () => { resumeOnVisible = false; stop(0.1); });

  window.NAROA_SCORE = Object.freeze({
    get title() { return piece.title; },
    // Mes de la pieza que suena (0 = enero … 11 = diciembre) y los doce títulos.
    get month() { return PIECES.indexOf(piece); },
    titles: TITLES,
    // Partitura de un mes en solo lectura (copia), con las notas ya transportadas a como suenan.
    sheet(index) {
      const chosen = PIECES[((Math.round(Number(index)) % 12) + 12) % 12];
      const t = chosen.transpose;
      return chosen.bars.map(bar => ({ section: bar.section, lh: bar.lh.map(n => (n == null ? null : n + t)), rh: bar.rh.map(([at, midi, length]) => [at, midi + t, length]), brass: bar.brass ? bar.brass.map(n => n + t) : null, second: bar.second ? bar.second.map(n => (n == null ? null : n + t)) : null }));
    },
    bpm: BPM,
    start,
    stop() { resumeOnVisible = false; stop(); },
    toggle() { if (playing) { resumeOnVisible = false; stop(); return Promise.resolve(false); } return start(); },
    rewind,
    // Salta al primer compás de una sección ('A', 'B', 'Cierre'…).
    seek(section) {
      const index = piece.bars.findIndex(bar => bar.section === section);
      if (index < 0) return false;
      barIndex = index; eighth = 0; lastBrass = null;
      if (ctx && playing) nextTime = ctx.currentTime + 0.12;
      emit();
      return true;
    },
    setVolume(value) {
      volume = clamp(Number(value) || 0, 0, 1);
      try { localStorage.setItem(VOLUME_KEY, String(volume)); } catch {}
      if (playing && ctx && !silent) fade(volume, 0.15);
      emit();
    },
    // 0 = solo mano izquierda; 1 = pieza completa.
    setIntensity(value) { intensity = rest = presence = clamp(Number(value) || 0, 0, 1); emit(); },
    // El visitante se mueve: la mano derecha despierta hasta `level` y, sin noticias, vuelve sola al reposo.
    wake(level) {
      if (!playing || !ctx || silent) return;
      presence = clamp(Number(level) || 0, rest, 1);
      wakeStamp = ctx.currentTime;
    },
    // Giro del espacio con el scroll: de -1 (hacia atrás) a 1 (hacia delante).
    setTurn(value) {
      if (!playing || !ctx) return;
      turnGoal = silent ? 0 : clamp(Number(value) || 0, -1, 1);
      paceStamp = ctx.currentTime;
    },
    // Cambia de pieza (0 = enero … 11 = diciembre) y la empieza desde la entrada.
    setMonth(index) {
      const next = PIECES[((Math.round(Number(index)) % 12) + 12) % 12];
      if (!next || next === piece) return piece.title;
      piece = next; rewind(); lastBrass = null; singing = false;
      if (ctx) {
        plant();
        bus.gain.setTargetAtTime(BUS * (piece.level || 1), ctx.currentTime, 0.2);
        drums.gain.setTargetAtTime(piece.level || 1, ctx.currentTime, 0.2);
        if (playing) nextTime = ctx.currentTime + 0.12;
      }
      emit();
      return piece.title;
    },
    // Silencio contemplativo (p. ej. «Game Over»): el pulso sigue, las notas callan y la salida se funde a cero.
    setSilent(value) { const next = !!value; if (next !== silent && playing && ctx) fade(next ? 0 : volume, next ? 0.6 : 1.4); silent = next; if (silent) singing = false; emit(); },
    // Meta del pulso (1 = 96 pulsos por minuto). Hay que renovarla mientras dure el gesto:
    // sin noticias, el pulso vuelve solo al tempo base. Con el sonido apagado no hace nada.
    setPace(value) {
      if (!playing || !ctx) return;
      paceGoal = silent ? 1 : clamp(Number(value) || 1, PACE_MIN, PACE_MAX);
      paceStamp = ctx.currentTime;
    },
    // Toma de audio para la Story en vídeo: suena desde la sección A y se devuelve como MediaStream.
    async capture(seconds = 6) {
      const take = { stream: null, notesScheduled: Math.max(1, Math.floor(seconds / EIGHTH)), stop() {} };
      const wasPlaying = playing;
      if (!wasPlaying) {
        rewind(); barIndex = INTRO_BARS;
        if (!(await start())) return take;
      }
      let tap = null;
      if (typeof ctx.createMediaStreamDestination === 'function') {
        tap = ctx.createMediaStreamDestination();
        master.connect(tap);
        take.stream = tap.stream;
      }
      take.stop = () => {
        if (tap) { try { master.disconnect(tap); } catch {} }
        if (!wasPlaying) stop(0.3);
      };
      return take;
    },
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    get state() { return snapshot(); },
    get playing() { return playing; },
    // Acento de la corbata: comparte el ampli y el acorde de la banda sonora.
    tieAccent() {
      const bar = piece.bars[barIndex];
      if (!playing || silent || !volume || ctx?.state !== 'running' || bar.lh[0] == null) return;
      downstroke(bar, ctx.currentTime + 0.008, 0.42, 0.95, 0.88);
    },
    get analyser() { return analyser; }
  });
})();

/* Naroa — control de reproducción de la pieza del mes. */
(() => {
  'use strict';
  const score = window.NAROA_SCORE || null;
  const button = document.querySelector('[data-sound]');
  if (!button) return;
  const label = button.querySelector('[data-sound-action]');
  const playAction = button.getAttribute('aria-label');
  const status = document.querySelector('[data-sound-status]');
  const volumeInputs = document.querySelectorAll('[data-score-volume] input');
  const RESUME_KEY = 'naroa-score-on';
  const PREFERENCE_KEY = 'naroa-score-preference';
  let soundPreference = null;
  try { soundPreference = localStorage.getItem(PREFERENCE_KEY); } catch {}
  const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
  const TITLES = ['Urtarrila', 'Otsaila', 'Martxoa', 'Apirila', 'Maiatza', 'Ekaina', 'Uztaila', 'Abuztua', 'Iraila', 'Urria', 'Azaroa', 'Abendua'];
  // Sin motor (navegador sin Web Audio) el título sigue siendo el del mes.
  const month = () => (score ? score.month : new Date().getMonth());
  const title = () => (score ? score.title : TITLES[month()]);
  const monthName = () => MONTHS[month()];
  let busy = false, quiet = false, wanted = false, hasPlayed = false;
  let resume = null;
  let energy = 0, calm = 0, heading = 1, feltAt = 0, seenAt = 0, seenDistance = 0;
  let settledWork = null, crossingAt = -Infinity;
  // Para escuchar otra pieza sin esperar al mes: `?mes=1` … `?mes=12`. No hay selector en la web.
  try {
    const pick = Number(new URLSearchParams(location.search).get('mes'));
    if (score && pick >= 1 && pick <= 12) score.setMonth(pick - 1);
  } catch {}
  button.title = `Banda sonora: «${title()}»`;
  // El nombre de la pieza del mes en la cabecera: cuenta que la galería suena y que cambia cada mes.
  const monthTag = button.querySelector('[data-sound-month]');
  if (monthTag) { monthTag.textContent = title(); monthTag.hidden = false; }

  const remember = on => {
    try { if (on) sessionStorage.setItem(RESUME_KEY, '1'); else sessionStorage.removeItem(RESUME_KEY); } catch {}
  };
  function chooseSound(on) {
    soundPreference = on ? 'on' : 'off';
    try { localStorage.setItem(PREFERENCE_KEY, soundPreference); } catch {}
  }
  function cancelResume() {
    if (!resume) return;
    removeEventListener('click', resume, true);
    resume = null;
  }
  // El aviso solo aparece si el navegador bloquea el audio.
  function say(text) {
    if (!status) return;
    status.textContent = text;
    status.hidden = !text;
  }
  function paint() {
    const on = !!score && score.playing;
    const action = on ? 'Pausar música' : hasPlayed ? 'Reanudar música' : playAction;
    if (button.getAttribute('aria-label') !== action) {
      button.setAttribute('aria-label', action);
      if (label) label.textContent = action;
    }
    button.setAttribute('aria-busy', String(busy));
    button.disabled = busy;
    button.dataset.state = busy ? 'loading' : on ? 'playing' : 'off';
  }
  async function turnOn() {
    if (!score) { say('Este navegador no puede reproducir la banda sonora.'); return; }
    wanted = true;
    if (busy || score.playing) return;
    busy = true; paint();
    let ok = false;
    try { ok = await score.start(); } catch {}
    // Una entrada en silencio durante resume() tiene prioridad sobre el inicio pendiente.
    if (!wanted && ok) score.stop();
    if (wanted && ok) hasPlayed = true;
    busy = false;
    say(!wanted || ok ? '' : 'El navegador no ha permitido iniciar el sonido. Vuelve a intentarlo.');
    remember(wanted && ok);
    paint();
  }
  function turnOff() {
    wanted = false;
    if (score) score.stop();
    remember(false); say(''); paint();
  }
  button.addEventListener('click', () => {
    cancelResume();
    const on = !(busy || (score && score.playing));
    chooseSound(on);
    if (on) turnOn(); else turnOff();
  });
  // Se despacha de forma síncrona desde el clic de entrada: conserva el permiso de audio del gesto.
  document.addEventListener('naroa:enter-gallery', event => {
    const choice = event.detail?.sound;
    if (choice != null && typeof choice !== 'boolean') return;
    const on = choice == null ? soundPreference !== 'off' : choice;
    if (on && navigator.userActivation && !navigator.userActivation.isActive) return;
    cancelResume();
    chooseSound(on);
    if (on) turnOn(); else turnOff();
  });
  if (score) {
    const paintVolume = ({ volume }) => {
      const percent = String(Math.round(volume * 100));
      for (const input of volumeInputs) {
        if (input.value !== percent) input.value = percent;
      }
    };
    for (const input of volumeInputs) {
      input.disabled = false;
      input.addEventListener('input', () => score.setVolume(input.valueAsNumber / 100));
    }
    paintVolume(score.state);
    score.on(paintVolume);
    score.on(paint);
  }
  say('');
  paint();

  // Primer clic en cualquier página, también durante la ráfaga: captura en window antes de sus filtros.
  if (score && soundPreference !== 'off') {
    resume = event => {
      // Los clics de scripts no dan permiso para sonar ni consumen el primer clic del visitante.
      if (!event.isTrusted || navigator.userActivation && !navigator.userActivation.isActive) return;
      // La corbata solo acentúa la música que ya suena. El reproductor y las entradas gestionan su propio clic.
      if (event.target instanceof Element && event.target.closest('[data-sound], [data-enter-gallery], [data-score-volume], [data-tie-reveal]')) return;
      cancelResume();
      chooseSound(true);
      turnOn();
    };
    addEventListener('click', resume, true);
  }

  // El pulso sigue al scroll. `velocity` llega en alturas de pantalla por segundo.
  // Parado: tempo base. Paseo lento y sostenido: la pieza se serena. Scroll rápido: aprieta el paso.
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const ease = v => { const t = clamp(v, 0, 1); return t * t * (3 - 2 * t); };
  const strollOf = speed => ease((speed - 0.04) / 0.2) * (1 - ease((speed - 0.45) / 0.75));
  const rushOf = speed => ease((speed - 0.9) / 2.3);
  // Velocidad real del scroll: la distancia recorrida entre dos avisos, medida con el reloj. Así no depende
  // de los fotogramas por segundo del dispositivo; `velocity` solo vale si falta la distancia o el reloj no corre.
  function speedOf(state) {
    if (typeof state.distance !== 'number') return state.velocity;
    const now = performance.now(), gap = now - seenAt, travelled = state.distance - seenDistance;
    seenAt = now; seenDistance = state.distance;
    if (!(gap > 0)) return state.velocity;
    // El primer aviso tras una pausa solo fija el punto de partida.
    return gap > 250 ? 0 : travelled / (gap / 1000);
  }
  function feel(velocity, gallery) {
    if (!score || !score.playing) { energy = calm = 0; return; }
    const speed = Math.abs(velocity);
    // Un salto de golpe (enlace, tecla, índice: más de 40 pantallas por segundo) no es un gesto: no cuenta.
    if (!(speed <= 40)) return;
    const now = performance.now(), gap = now - feltAt;
    feltAt = now;
    if (gap > 400) energy = 0;
    if (gap > 1500) calm = 0;
    const dt = clamp(gap, 8, 50);
    // Media móvil de un cuarto de segundo: las muescas sueltas de una rueda de ratón se leen como
    // la velocidad media del gesto, no como una ráfaga de picos.
    energy += (Math.min(speed, 6) - energy) * (1 - Math.exp(-dt / 260));
    // La calma hay que ganársela: solo un paseo lento sostenido cerca de un segundo serena la pieza.
    // Así la cola de un gesto rápido o una muesca suelta de la rueda no la frenan.
    const stroll = strollOf(energy);
    calm += (stroll - calm) * (1 - Math.exp(-dt / (stroll > calm ? 800 : 220)));
    score.setPace(1 - (12 / 96) * calm + (20 / 96) * rushOf(energy));
    // El espacio gira hacia donde va el scroll, y la melodía despierta en cuanto hay movimiento.
    if (speed > 0.02) heading = Math.sign(velocity);
    score.setTurn(heading * ease(energy / 3));
    const openness = ease(energy / 2.5);
    if (energy > 0.06) score.wake(gallery ? 0.40 + 0.55 * openness : 0.6 + 0.4 * openness);
  }
  function arriveAtWork(state, velocity) {
    const now = performance.now(), speed = Math.abs(velocity);
    if (quiet || !score?.playing || state.mode === 'still' || speed > 40) crossingAt = -Infinity;
    else if (state.phase === 'transition' && speed > 0.08) crossingAt = now;
    if (state.phase !== 'hold' || !state.resting) return;
    const arrived = settledWork !== null && state.slug !== settledWork && now - crossingAt <= 1200;
    settledWork = state.slug;
    crossingAt = -Infinity;
    if (arrived) {
      // Una llegada conserva una frase ligera y devuelve pulso y espacio al reposo.
      score.wake(0.52);
      score.setPace(1);
      score.setTurn(0);
    }
  }

  window.NAROA_SOUND = Object.freeze({
    score,
    // La cámara informa de la obra en pantalla y de la velocidad del scroll.
    // «Game Over» exige silencio contemplativo; sin movimiento (`still`) el pulso no se inmuta.
    frame(state) {
      // Un aviso que solo trae velocidad (páginas sin obra en pantalla) no cambia el silencio.
      const next = state && typeof state.slug !== 'string' ? quiet : !!state && state.slug === 'game-over';
      if (next !== quiet) {
        quiet = next;
        if (score) score.setSilent(quiet);
      }
      if (!state || typeof state.velocity !== 'number') return;
      const velocity = state.mode === 'still' ? 0 : speedOf(state);
      if (state.mode !== 'still') feel(quiet ? 0 : velocity, state.gallery);
      if (state.gallery) arriveAtWork(state, velocity);
    },
    gameOver() {},
    getActiveMelodyInfo() { return { day: monthName(), name: title() }; },
    // Audio para la Story en vídeo; sin motor disponible devuelve una toma muda.
    async createStoryLoopStream(seconds = 6) {
      const take = score
        ? await score.capture(seconds)
        : { stream: null, notesScheduled: Math.max(1, Math.floor(seconds / 0.3125)), stop() {} };
      return { stream: take.stream, melodyName: title(), melodyDay: monthName(), notesScheduled: take.notesScheduled, stop: take.stop };
    }
  });
})();
