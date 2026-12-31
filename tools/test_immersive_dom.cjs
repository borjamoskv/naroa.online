/* Exercise the generated site without requiring a browser or network access. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');
// dispatchEvent always clears isTrusted. JSDOM's own dispatcher is the only way to act as a real visitor.
const { fireAnEvent } = require('jsdom/lib/jsdom/living/helpers/events');
const { implForWrapper } = require('jsdom/lib/jsdom/living/generated/utils');
const trustedEvents = {
  wheel: require('jsdom/lib/jsdom/living/generated/WheelEvent'),
  keydown: require('jsdom/lib/jsdom/living/generated/KeyboardEvent'),
  touchend: require('jsdom/lib/jsdom/living/generated/TouchEvent'),
  pointerdown: require('jsdom/lib/jsdom/living/generated/MouseEvent'),
  pointerup: require('jsdom/lib/jsdom/living/generated/MouseEvent')
};
const trusted = (target, type, init = {}) => fireAnEvent(type, implForWrapper(target), trustedEvents[type], { bubbles: true, cancelable: true, ...init });
const args = process.argv.slice(2);
if (args.length && (args.length !== 2 || args[0] !== '--output' || !args[1])) {
  throw new Error('Uso: node tools/test_immersive_dom.cjs [--output carpeta]');
}
const output = args.length ? path.resolve(args[1]) : path.resolve(__dirname, '../.deploy');
const manifest = JSON.parse(fs.readFileSync(path.join(output, 'immersive/build-manifest.json')));
const errors = [];
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
// One original piece per month, titled with the Basque name of the month.
const MONTH_TITLES = ['Urtarrila', 'Otsaila', 'Martxoa', 'Apirila', 'Maiatza', 'Ekaina', 'Uztaila', 'Abuztua', 'Iraila', 'Urria', 'Azaroa', 'Abendua'];

// Still-gallery scenarios simulate a saved pause. Pass null to exercise a first visit.
function create(route = '/', reduce = false, viewport = { width: 1024, height: 768 }, audio = null, effects = reduce ? 'off' : null, storageDenied = false, blogFetch = null, settings = {}) {
  const file = path.join(output, route.split(/[?#]/, 1)[0], 'index.html');
  let time = 0, id = 0;
  const observers = [];
  const callbacks = new Map(), native = new VirtualConsole();
  native.on('jsdomError', error => {
    if (!error.message.includes('HTMLMediaElement.prototype.play') &&
        !error.message.includes('HTMLCanvasElement.prototype.getContext')) {
      errors.push(error.message);
    }
  });
  const dom = new JSDOM(fs.readFileSync(file, 'utf8'), {
    runScripts: 'outside-only', url: 'https://portfolio.test' + route, virtualConsole: native,
    beforeParse(w) {
      Object.defineProperty(w, 'innerWidth', { value: viewport.width, configurable: true });
      Object.defineProperty(w, 'innerHeight', { value: viewport.height, configurable: true });
      w.matchMedia = query => ({ matches: query === '(max-width: 760px)' ? viewport.width <= 760 : reduce, addEventListener() {} });
      if (effects) w.localStorage.setItem('naroa-effects', effects);
      if (settings.preference) w.localStorage.setItem('naroa-score-preference', settings.preference);
      if (settings.resume) w.sessionStorage.setItem('naroa-score-on', '1');
      if (storageDenied) Object.defineProperty(w, 'localStorage', { get() { throw new Error('Storage unavailable'); } });
      if (audio) {
        w.AudioContext = audio.Context; w.fetch = audio.fetch;
        w.performance.now = () => audio.now;
        w.setTimeout = audio.setTimeout; w.clearTimeout = audio.clearTimeout;
        Object.defineProperty(w.document, 'hidden', { value: false, configurable: true, writable: true });
      }
      if (blogFetch) { w.fetch = blogFetch; Object.defineProperty(w.document, 'hidden', { value: false, configurable: true, writable: true }); }
      w.requestAnimationFrame = callback => { const token = ++id; callbacks.set(token, callback); return token; };
      w.cancelAnimationFrame = token => callbacks.delete(token);
      w.IntersectionObserver = class {
        constructor(callback) { this.callback = callback; this.targets = new Set(); observers.push(this); }
        observe(target) { this.targets.add(target); }
        unobserve(target) { this.targets.delete(target); }
      };
      w.scrollTo = options => { w.scrollY = options.top; w.pageYOffset = options.top; w.dispatchEvent(new w.Event('scroll')); };
      w.HTMLMediaElement.prototype.play = async () => {};
      w.HTMLMediaElement.prototype.pause = () => {};
      w.HTMLMediaElement.prototype.load = () => {};
      Object.defineProperty(w.HTMLElement.prototype, 'inert', {
        get() { return this.hasAttribute('inert'); }, set(value) { this.toggleAttribute('inert', value); }
      });
      Object.defineProperty(w.HTMLImageElement.prototype, 'complete', { get: () => true });
      Object.defineProperty(w.HTMLImageElement.prototype, 'naturalWidth', { get: () => 1000 });
      Object.defineProperty(w.HTMLImageElement.prototype, 'naturalHeight', { get: () => 1000 });
      w.HTMLDialogElement.prototype.showModal = function () {
        this.returnFocus = w.document.activeElement; this.setAttribute('open', '');
        this.querySelector('button,input,a')?.focus();
      };
      w.HTMLDialogElement.prototype.close = function () {
        this.removeAttribute('open'); this.dispatchEvent(new w.Event('close')); this.returnFocus?.focus();
      };
      if (w.HTMLMediaElement) {
        w.HTMLMediaElement.prototype.play = () => Promise.resolve();
        w.HTMLMediaElement.prototype.pause = () => {};
        w.HTMLMediaElement.prototype.load = () => {};
      }
    }
  });
  const w = dom.window, document = w.document;
  const track = document.querySelector('.art-scroll'), stage = document.querySelector('[data-gallery]');
  const step = w.innerHeight * 1.1;
  if (track) {
    track.getBoundingClientRect = () => { const height = w.innerHeight * (1 + parseFloat(track.style.getPropertyValue('--journey-length') || '0') / 100); return { top: -w.scrollY, bottom: height - w.scrollY, height, width: viewport.width, left: 0, right: viewport.width }; };
    stage.getBoundingClientRect = () => ({ top: 0, bottom: w.innerHeight, height: w.innerHeight, width: viewport.width, left: 0, right: viewport.width });
  }
  const portraitTrack = document.querySelector('[data-portrait-scroll]');
  if (portraitTrack) {
    const height = w.innerHeight * (reduce ? 1 : 3.8 + Number(portraitTrack.style.getPropertyValue('--portrait-steps')) * 1.1);
    portraitTrack.getBoundingClientRect = () => ({ top: -w.scrollY, bottom: height - w.scrollY, height, width: w.innerWidth, left: 0, right: w.innerWidth });
    document.querySelector('[data-eye-portrait]').getBoundingClientRect = () => ({ top: 0, bottom: w.innerHeight, height: w.innerHeight, width: w.innerWidth, left: 0, right: w.innerWidth });
  }
  const scripts = Array.from(document.querySelectorAll('script[src]')).map(s => new URL(s.src).pathname);
  settings.beforeScripts?.(w);
  scripts.forEach(src => w.eval(fs.readFileSync(path.join(output, src), 'utf8')));
  const find = selector => document.querySelector(selector);
  const click = selector => { const el = find(selector); assert.ok(el, selector); el.focus(); el.click(); };
  function tick(ms = 16) {
    time += ms;
    const next = Array.from(callbacks.values());
    callbacks.clear();
    next.forEach(callback => callback(time));
  }
  async function flush() {
    await new Promise(resolve => setImmediate(resolve));
    let frames = 0;
    while (callbacks.size && frames++ < 250) {
      tick();
      await new Promise(resolve => setImmediate(resolve));
    }
    assert.ok(frames < 250, 'Animation must settle');
  }
  function wheel(deltaY, options = {}) {
    const event = new w.WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true, ...options });
    find('[data-gallery]').dispatchEvent(event); return event;
  }
  const key = value => document.dispatchEvent(new w.KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true }));
  const pool = stage ? w.NAROA_CATALOG.projects.filter(p => stage.dataset.subset !== 'Vaivenes' || p.series === 'Vaivenes') : [];
  const listed = stage ? Array.from(stage.querySelectorAll('.art-scene'), scene => scene.dataset.work) : [];
  const ordered = listed.length && listed.length < pool.length ? listed.map(slug => pool.find(p => p.slug === slug)).filter(Boolean) : pool;
  const journey = stage && ordered.length === (listed.length || pool.length) ? w.NAROA_JOURNEY.create(ordered, w.NAROA_CATALOG.journey) : null;
  const distance = index => journey.at(index) * w.innerHeight;
  return { dom, w, document, find, click, flush, tick, wheel, key, observers, step, journey, distance, scroll: index => w.scrollTo({top:distance(index)}) };
}

function checkArtworkPage(page, work) {
  const path = '/obra/' + work.slug + '/';
  const contact = new URL(page.find('#story-dialog .story-footer').href);
  assert.equal(contact.pathname, (page.document.documentElement.dataset.base || '') + '/contacto/');
  assert.equal(contact.searchParams.get('motivo'), 'obra');
  assert.equal(contact.searchParams.get('titulo'), work.title, 'Contact names the work on screen');
  assert.equal(page.find('[data-work-intro] p').textContent, work.story);
  assert.equal(page.find('[data-work-intro] dl').innerHTML, page.find('[data-facts]').innerHTML);
  for (const lang of ['es', 'en', 'eu', 'x-default']) {
    const target = (lang === 'es' || lang === 'x-default' ? '' : '/' + lang) + path;
    const alternate = page.find(`link[rel="alternate"][hreflang="${lang}"]`);
    assert.equal(alternate.href, 'https://naroagutierrezgil.com' + target);
    if (lang === 'x-default' || lang === page.document.documentElement.lang) continue;
    for (const selector of ['.lang-switch', '.lang-switch-menu']) {
      assert.equal(page.find(`${selector}[data-lang="${lang}"]`).pathname, target, 'Switching languages keeps the current work');
    }
  }
  return contact.pathname + contact.search;
}

// Mock only the browser audio/network boundary; exercise real click, camera and lifecycle code.
function audioBoundary() {
  const audio = { contexts: [], requests: [], oscillators: [], sources: [], denied: false, now: 0 };
  const timers = new Map(); let timerId = 0;
  audio.setTimeout = (callback, delay) => { const id = ++timerId; timers.set(id, { callback, at: audio.now + delay }); return id; };
  audio.clearTimeout = id => timers.delete(id);
  audio.advance = elapsed => {
    const end = audio.now + elapsed;
    for (let count = 0; count < 1000; count++) {
      const next = [...timers].filter(([, task]) => task.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) { audio.now = end; return; }
      audio.now = next[1].at; timers.delete(next[0]); next[1].callback();
    }
    assert.fail('Audio timers must settle without a polling loop');
  };
  // Parameters apply every scheduled value at once: the tests assert wiring and lifecycle, not envelopes.
  const parameter = value => ({ value,
    cancelScheduledValues() {},
    setValueAtTime(v) { this.value = v; },
    linearRampToValueAtTime(v) { this.value = v; },
    exponentialRampToValueAtTime(v) { this.value = v; },
    setTargetAtTime(v) { this.value = v; }
  });
  const node = (extra = {}) => ({ connect() {}, disconnect() {}, start() {}, stop() {}, ...extra });
  audio.Context = class {
    constructor() { this.state = 'suspended'; this.rooms = []; this.delays = []; this.panners = []; this.sampleRate = 24000; this.destination = node(); audio.contexts.push(this); }
    get currentTime() { return audio.now / 1000; }
    async resume() { if (audio.denied) throw Error('Playback denied'); this.state = 'running'; }
    async suspend() { this.state = 'suspended'; }
    async close() { this.state = 'closed'; }
    createPeriodicWave() { return {}; }
    createGain() { return node({ gain: parameter(1) }); }
    createBiquadFilter() { return node({ frequency: parameter(350), Q: parameter(1), gain: parameter(0) }); }
    createStereoPanner() { return node({ pan: parameter(0) }); }
    createPanner() { const panner = node({ positionX: parameter(0), positionY: parameter(0), positionZ: parameter(0) }); this.panners.push(panner); return panner; }
    createWaveShaper() { return node(); }
    createChannelSplitter() { return node(); }
    createAnalyser() { return node({ fftSize: 2048, frequencyBinCount: 1024 }); }
    createDelay() { const delay = node({ delayTime: parameter(0) }); this.delays.push(delay); return delay; }
    createDynamicsCompressor() { return node({ threshold: parameter(0), knee: parameter(0), ratio: parameter(0), attack: parameter(0), release: parameter(0) }); }
    createBuffer(channels, length, sampleRate) { const data = Array.from({ length: channels }, () => new Float32Array(length)); return { length, sampleRate, getChannelData: channel => data[channel] }; }
    createConvolver() { const room = node(); this.rooms.push(room); return room; }
    createOscillator() { const osc = node({ frequency: parameter(440), detune: parameter(0), setPeriodicWave() {} }); audio.oscillators.push(osc); return osc; }
    createBufferSource() { const source = node({ playbackRate: parameter(1) }); audio.sources.push(source); return source; }
  };
  audio.fetch = async src => { audio.requests.push(src); return { ok: true, arrayBuffer: async () => new ArrayBuffer(4) }; };
  return audio;
}

async function eyeMatch(ui, base, points) {
  ui.scroll(base + .5); await ui.flush();
  assert.equal(ui.find('[data-gallery]').dataset.transition, 'eyes');
  assert.equal(Number(ui.find(`[data-scene="${base + 1}"]`).style.opacity), .5);
  const width = ui.w.innerWidth + 20, height = ui.w.innerHeight + 20, cover = Math.max(width, height);
  points.forEach((point, offset) => {
    const scene = ui.find(`[data-scene="${base + offset}"]`), img = scene.querySelector('img');
    const pose = /translate3d\(([-\d.]+)px,([-\d.]+)px,0\) scale\(([\d.]+)\)/.exec(img.style.transform);
    assert.ok(pose, 'Eye transitions use a measurable image-space transform');
    const [, tx, ty, scale] = pose.map(Number);
    assert.ok(scale >= 2.6, 'The transition visibly moves into the eye');
    const focus = scene.style.getPropertyValue('--position').split(' ').map(v => parseFloat(v) / 100);
    const x = (width - cover) * focus[0] + point[0] * cover;
    const y = (height - cover) * focus[1] + point[1] * cover;
    assert.ok(Math.abs(-10 + tx + scale * x - ui.w.innerWidth * .5) < .03, 'Both pupils meet at the same horizontal viewport point');
    assert.ok(Math.abs(-10 + ty + scale * y - ui.w.innerHeight * .42) < .03, 'Both pupils meet at the same vertical viewport point');
  });
}

// Arm the same canvas as the inline script, but keep the first bitmap pending until we release it.
async function checkBurst(spec, width, limit, skip = false) {
  const requests = [];
  let release;
  const first = new Promise(resolve => { release = resolve; });
  const page = create('/', false, { width, height: 900 }, null, null, false, null, {
    beforeScripts(w) {
      w.document.documentElement.classList.add('burst-pending');
      w.HTMLCanvasElement.prototype.getContext = function () { return this.matches('.hero-burst') ? {} : null; };
      w.createImageBitmap = () => first;
      w.fetch = async (url, options) => {
        if (!spec.sheets.some(sheet => sheet.src === url)) return { ok: false };
        requests.push({ url, signal: options.signal });
        return { ok: true, blob: async () => ({}) };
      };
    }
  });
  assert.deepEqual(requests.map(r => r.url), [spec.sheets[0].src], 'Only the catalogue sheet starts before the first decode');
  if (skip) page.key('Shift');
  release({});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(requests.length, skip ? 1 : Math.min(limit, spec.sheets.length));
  assert.equal(new Set(requests.map(r => r.url)).size, requests.length);
  if (!skip) {
    assert.equal(page.w.sessionStorage.getItem('naroa-burst'), '1');
    page.key('Shift');
  } else {
    assert.equal(page.find('.hero-burst'), null, 'A late bitmap cannot restart a skipped burst');
  }
  assert.ok(requests.every(r => r.signal.aborted), 'Leaving the burst cancels pending requests');
  page.dom.window.close();
}

(async () => {
  const ui = create(); await ui.flush();
  const works = ui.w.NAROA_CATALOG.projects;
  assert.equal(works.length, manifest.projects);
  for (const slug of ['la-llorona', 'pablo', 'euskolander-no-hay-mas-que-uno', 'idoia-arkatz-bihotz', 'little-adi', 'lauralore', 'izei', 'the-love-boat', 'marian-de-miranda', 'can-dy-queen', 'el-hombre-que-susurraba-a-las-estrellas', 'olinga-a-la-naranja', 'i-got-you-babe', 'jose-manuel-ezquerra', 'billy-saw', 'out-por-los-pelos', 'lily-munster', 'denbora-nora-zoaz', 'la-famiglia', 'smile-and-the-world-smiles-back', 'luis-and-sis', 'de-color', 'el-reencuentro', 'papitxulo', 'starchild', 'las-rosalias']) {
    assert.equal(works.filter(p => p.slug === slug).length, 1, 'Every supplied artwork has one stable route');
  }
  assert.equal(works.find(p => p.slug === 'la-llorona').photos.length, 3);
  assert.ok(works.find(p => p.slug === 'la-llorona').materials.includes('sal rosa'));
  for (const slug of ['rosetta', 'dustin', 'pippilotta', 'roisin']) {
    const work = works.find(p => p.slug === slug);
    assert.equal(work.stage, 'obra'); assert.ok(work.photos.length >= 2, 'Completed works retain their process drawing');
  }
  const puzzle = create('/obra/saio-puzzle/'); await puzzle.flush();
  const puzzleIndex = works.findIndex(p => p.slug === 'saio-puzzle');
  const pieces = () => Array.from(puzzle.document.querySelectorAll('[data-puzzle-piece]'));
  assert.equal(pieces().length, 25);
  const assembled = pieces().map(p => p.getAttribute('transform'));
  puzzle.scroll(puzzleIndex + .39); await puzzle.flush();
  const scattered = pieces().map(p => p.getAttribute('transform'));
  assert.notDeepEqual(scattered, assembled, 'Native scroll mixes the pieces');
  assert.equal(puzzle.find('[data-gallery]').dataset.transition, 'puzzle');
  puzzle.scroll(puzzleIndex + .78); await puzzle.flush();
  assert.deepEqual(pieces().map(p => p.getAttribute('transform')), assembled, 'The pieces reassemble before leaving the work');
  assert.equal(puzzle.find('[data-art-title]').textContent, 'Saio Puzzle');
  puzzle.scroll(puzzleIndex + .39); await puzzle.flush();
  assert.deepEqual(pieces().map(p => p.getAttribute('transform')), scattered, 'Reverse scroll follows exactly the same piece paths');
  puzzle.scroll(puzzleIndex); await puzzle.flush();
  assert.deepEqual(pieces().map(p => p.getAttribute('transform')), assembled);
  assert.equal(puzzle.find('.puzzle-camera').style.visibility, 'inherit', 'Active puzzle SVG inherits scene visibility instead of forcing visible');
  puzzle.scroll(puzzleIndex + 2); await puzzle.flush();
  assert.equal(puzzle.find(`[data-scene="${puzzleIndex}"]`).style.visibility, 'hidden');
  assert.equal(puzzle.find('.puzzle-camera').style.visibility, '', 'Hiding the puzzle scene clears inline SVG visibility');
  assert.equal(puzzle.w.getComputedStyle(puzzle.find('.puzzle-camera')).visibility, 'hidden', 'Hidden puzzle scene hides its SVG');
  puzzle.scroll(puzzleIndex); await puzzle.flush();
  puzzle.click('[data-fit]'); assert.ok(puzzle.find('.is-puzzle').classList.contains('puzzle-still'));
  assert.equal(puzzle.find('.puzzle-camera').style.visibility, 'hidden', 'Fit mode hides the puzzle SVG while keeping the scene visible');
  puzzle.dom.window.close();
  const stillPuzzle = create('/obra/saio-puzzle/', true); await stillPuzzle.flush();
  assert.equal(stillPuzzle.document.querySelectorAll('[data-puzzle-piece]').length, 0, 'Reduced motion shows the intact photograph');
  stillPuzzle.dom.window.close();
  const llorona = create('/obra/la-llorona/'); await llorona.flush();
  llorona.click('[data-open-story]');
  assert.equal(llorona.find('[data-art-source]').hidden, true, 'An attachment without a public URL does not produce a fabricated source link');
  assert.ok(llorona.find('[data-facts]').textContent.includes('sal rosa'));
  llorona.dom.window.close();
  let full;
  ui.w.scrollTo({ top: .45 * ui.w.innerHeight }); await ui.flush();
  const surfaceStart = ui.find('[data-scene="0"] img').style.transform;
  ui.w.scrollTo({ top: .70 * ui.w.innerHeight }); await ui.flush();
  assert.equal(ui.find('[data-gallery]').dataset.transition, 'explore');
  assert.notEqual(ui.find('[data-scene="0"] img').style.transform, surfaceStart, 'The opening explores Marilyn vertically before entering the iris');
  ui.scroll(0); await ui.flush();
  assert.equal(ui.find('[data-art-title]').textContent, 'Marilyn Rocks');
  assert.ok(ui.find('[data-hero-threshold]'), 'Home route renders H1+H5 artist threshold overture');
  assert.ok(ui.document.querySelectorAll('.art-scene').length >= 12 && ui.document.querySelectorAll('.art-scene').length <= 20, 'The homepage opening is a short curated walk');
  assert.equal(ui.document.querySelector('.art-scene:last-child').dataset.work, 'game-over', 'The opening still ends on Game Over');
  assert.match(ui.find('.art-see-all').textContent, new RegExp(String(works.length)), 'The homepage links to the full catalogue');
  // Ráfaga de llegada (§7): el recuento sale de las hojas y, donde no se arma (aquí no corre el script en línea), el umbral recibe como siempre.
  const burst = ui.w.NAROA_CATALOG.burst;
  if (burst) {
    assert.equal(burst.count, burst.sheets.reduce((n, sheet) => n + sheet.count, 0), 'The arrival burst counts its own sheets');
    await checkBurst(burst, 1440, 3);
    await checkBurst(burst, 390, 2);
    await checkBurst(burst, 1440, 3, true);
  }
  assert.equal(ui.find('.hero-burst'), null, 'No arrival burst canvas unless the home armed it');
  assert.equal(/burst-(pending|on)/.test(ui.w.document.documentElement.className), false, 'The threshold is never left waiting for a burst that will not run');
  assert.equal(ui.find('[data-hero-threshold]').style.visibility, 'visible');
  assert.equal(Number(ui.find('[data-hero-threshold]').style.opacity), 1);
  assert.equal(ui.find('[data-threshold-plane]').style.transform, 'scale(1.0000)');
  assert.equal(ui.find('[data-threshold-wink]').style.opacity, '0');
  assert.match(ui.find('[data-threshold-wink] img').src, /-ojo\.webp$/, 'The welcome wink only downloads the eye');
  const mLipsOrigin = ui.find('[data-scene="0"] img').style.transformOrigin;
  assert.equal(mLipsOrigin, '50.4% 51.7%', 'Marilyn enters through her iconic lips');
  assert.ok(ui.find('[data-scene="0"] img').style.transform.includes('scale'), 'Marilyn camera unrolls smoothly from the lips');
  ui.w.scrollTo({ top: 0.09 * ui.w.innerHeight }); await ui.flush();
  assert.equal(ui.find('[data-threshold-wink]').style.opacity, '1', 'Naroa winks as the viewer crosses the monocle threshold');
  assert.notEqual(ui.find('[data-threshold-plane]').style.transform, 'scale(1.0000)', 'Monocle plane zooms exponentially into the lens');
  ui.click('[data-threshold-enter]'); await ui.flush();
  assert.equal(ui.find('[data-hero-threshold]').style.visibility, 'hidden', 'Clicking threshold CTA crosses into Marilyn Rocks');
  assert.equal(ui.find('[data-scene="0"] img').style.transform, 'scale(1.08000)', 'Marilyn reveals full portrait in reverse zoom-out');
  ui.scroll(0); await ui.flush();
  assert.ok(ui.document.querySelectorAll('.art-scene img[src]').length <= 3, 'Do not eagerly decode the complete catalogue');
  const originalTransform = ui.find('.art-scene img').style.transform;
  assert.equal(ui.wheel(100).defaultPrevented, false, 'Do not hijack native wheel scrolling');
  assert.equal(ui.wheel(-100, { ctrlKey: true }).defaultPrevented, false, 'Preserve browser zoom');
  // The app clears is-camera-moving on a real 180 ms timer; on slow CI the flush alone can outlast it.
  // Record the class while the scroll is processed instead of sampling it afterwards.
  let cameraTookFrame = false;
  const cameraWatch = new ui.w.MutationObserver(() => { if (ui.find('[data-gallery]').classList.contains('is-camera-moving')) cameraTookFrame = true; });
  cameraWatch.observe(ui.find('[data-gallery]'), { attributes: true, attributeFilter: ['class'] });
  ui.scroll(.28); await ui.flush();
  cameraWatch.disconnect();
  assert.notEqual(ui.find('.art-scene img').style.transform, originalTransform);
  assert.equal(ui.find('[data-art-title]').textContent, 'Marilyn Rocks');
  assert.equal(ui.find('[data-scene="1"]').style.visibility, 'visible');
  assert.equal(ui.find('[data-gallery]').dataset.transition, 'eyes');
  assert.equal(ui.find('[data-scene="1"]').style.maskImage, 'none');
  assert.equal(ui.find('[data-kinetic-title]').textContent, '', 'Floating kinetic titles are retired');
  assert.equal(ui.find('[data-art-copy]').style.opacity, '1', 'The reading layer remains available when the camera rests');
  assert.ok(Number(ui.find('[data-gallery]').style.getPropertyValue('--camera-veil')) <= .65, 'Caption attenuation never drops below 35% opacity');
  assert.ok(cameraTookFrame || ui.find('[data-gallery]').classList.contains('is-camera-moving'), 'Actual scrolling gives the camera the frame');
  const stoppedTransform = ui.find('.art-scene img').style.transform;
  const yAtStop = ui.w.scrollY;
  await wait(190); await ui.flush();
  assert.equal(ui.w.scrollY, yAtStop, 'Stopping the scroll must not jump to another work');
  assert.equal(ui.find('.art-scene img').style.transform, stoppedTransform, 'Stopping the scroll must not force another movement');
  assert.equal(ui.find('[data-gallery]').classList.contains('is-camera-moving'), false, 'Controls return automatically when scroll stops, including inside an iris');
  assert.equal(ui.find('[data-art-title]').textContent, 'Marilyn Rocks');
  await eyeMatch(ui, 0, [[.635,.392],[.683,.417]]);
  ui.scroll(.49); await ui.flush(); const before = ui.find('[data-art-copy]').style.transform;
  ui.scroll(.51); await ui.flush(); const after = ui.find('[data-art-copy]').style.transform;
  assert.equal(after, before, 'Changing titles does not displace the reading layer');
  ui.scroll(1); await ui.flush();
  assert.equal(ui.find('[data-art-title]').textContent, 'Rara Avis');
  assert.equal(ui.find('[data-kinetic-title]').textContent, '');
  assert.equal(ui.find('[data-art-copy]').style.opacity, '1');
  ui.scroll(1.28); await ui.flush();
  assert.equal(ui.find('[data-scene="2"]').style.maskImage, 'none');
  assert.ok(parseFloat(ui.find('[data-scene="2"]').style.transform.slice(12)) > 0, 'The next work enters from a full horizontal viewport');
  assert.equal(ui.find('[data-gallery]').dataset.transition, 'horizontal');
  assert.equal(ui.key('ArrowDown'), true, 'Vertical keyboard scrolling remains native throughout the gallery');
  assert.equal(ui.key('ArrowUp'), true);
  const heldPosition = ui.w.scrollY, heldPose = ui.find('[data-scene="1"] img').style.transform;
  ui.click('[data-open-menu]'); await ui.flush();
  assert.equal(ui.find('[data-open-menu]').getAttribute('aria-expanded'), 'true');
  assert.equal(ui.find('[data-menu-item][aria-current]').getAttribute('href'), '/obra/');
  assert.equal(ui.document.querySelectorAll('[data-menu-item]').length, 4, 'The menu has four sections: Obras, Naroa, Blog and Encargos');
  assert.deepEqual(Array.from(ui.document.querySelectorAll('[data-menu-item] .menu-name'), el => el.firstChild.textContent), ['Obras', 'Naroa', 'Blog', 'Encargos']);
  assert.equal(ui.find('[data-menu-preview-title]').textContent, 'Holy Wood: REtpLATOS & aMOREs');
  assert.equal(ui.find('[data-menu-reel]').hidden, false, 'Obras displays the 4-frame curated filmstrip');
  assert.equal(ui.document.querySelectorAll('[data-menu-reel] [data-reel-index]').length, 4);
  assert.match(ui.find('[data-menu-preview-meta]').textContent, /^Obras hechas en plato · \d+ obras$/, 'The Obras preview speaks of plate works');
  const obrasReel = JSON.parse(ui.find('[data-menu-item][href="/obra/"]').dataset.previewReel);
  const supportBySlug = new Map(works.map(p => [p.slug, p.support || '']));
  for (const frame of obrasReel) {
    const support = supportBySlug.get(frame.href.split('/')[2]);
    assert.match(support, /\bplatos?\b/i, `The Obras menu shows only plate works (${frame.title})`);
    assert.doesNotMatch(support, /pizarra/i, `Slate pieces are not plates (${frame.title})`);
  }
  ui.find('[data-menu-reel] [data-reel-index="1"]').click(); await ui.flush();
  assert.equal(ui.find('[data-menu-preview-title]').textContent, '13N', 'Selecting a filmstrip frame updates the main preview');
  assert.equal(ui.find('[data-menu-open-work]').getAttribute('href'), '/obra/13n/', 'Selecting a filmstrip frame syncs the direct entry link');
  assert.equal(ui.find('[data-menu-item][href="/series/vaivenes/"]'), null, 'Vaivenes lives inside Obras, not as its own menu section');
  assert.equal(ui.find('[data-menu-item][href="/trayectoria/"]'), null, 'Trayectoria lives inside Naroa, not as its own menu section');
  assert.ok(ui.find('#index-dialog a[href="/series/vaivenes/"]'), 'The works index still leads to the Vaivenes series');
  const artistMenu = ui.find('[data-menu-item][href="/sobre-mi/"]');
  artistMenu.dispatchEvent(new ui.w.Event('pointerenter')); await ui.flush();
  assert.equal(ui.find('[data-menu-reel]').hidden, true, 'Non-collection sections hide the filmstrip cleanly');
  assert.equal(ui.find('[data-menu-preview-title]').textContent, 'Naroa Gutiérrez Gil', 'Preview follows the requested menu item');
  assert.equal(ui.find('[data-menu-quote]').textContent, 'Me encontré a mí en los demás.', 'Handwritten quote updates per section');
  assert.equal(ui.find('[data-menu-picture]').dataset.portraitMode, 'true', 'Portrait mode avoids colliding with the physical naroa sign');
  assert.equal(ui.find('[data-menu-item][aria-current]').getAttribute('href'), '/obra/', 'A preview never changes the current location');
  ui.find('[data-menu-item][href="/retratos-por-encargo-bilbao/"]').focus(); await ui.flush();
  assert.equal(ui.find('[data-menu-preview-label]').textContent, 'Encargos', 'A shared photograph still updates the focused section label');
  assert.equal(ui.find('[data-menu-picture]').classList.contains('is-winking'), true, 'Encargos activates the complicit portrait wink');
  ui.find('#menu-dialog').dispatchEvent(new ui.w.KeyboardEvent('keydown', { key: '3', bubbles: true, cancelable: true })); await ui.flush();
  assert.equal(ui.find('[data-menu-preview-label]').textContent, 'Blog', 'Numeric shortcut 1-4 previews and focuses the corresponding section');
  assert.equal(ui.find('[data-menu-preview-meta]').textContent, 'Historias de obras, procesos y encuentros');
  assert.equal(ui.find('[data-menu-reel]').hidden, false, 'Blog renders its 4-frame curated filmstrip');
  assert.equal(ui.find('#menu-dialog').style.getPropertyValue('--menu-glow'), '#2d4dd8', 'Menu atmosphere glow adapts dynamically to the active section');
  ui.click('[data-menu-sound-credits]'); await ui.flush();
  assert.equal(ui.find('[data-menu-sound-drawer]').hidden, false, 'Sound credits drawer opens inline inside the menu dialog');
  ui.click('[data-close-sound-drawer]'); await ui.flush();
  assert.equal(ui.find('[data-menu-sound-drawer]').hidden, true, 'Sound credits drawer closes cleanly');
  assert.equal(ui.w.scrollY, heldPosition, 'Opening a panel preserves the exact scroll position');
  assert.equal(ui.find('[data-scene="1"] img').style.transform, heldPose, 'Opening a panel preserves the camera pose');
  ui.click('#menu-dialog [data-close-dialog]'); await ui.flush();
  assert.equal(ui.w.scrollY, heldPosition, 'Closing a panel does not snap to an artwork');
  assert.equal(ui.find('[data-open-menu]').getAttribute('aria-expanded'), 'false');
  const distantWrites = [];
  const distantObserver = new ui.w.MutationObserver(records => distantWrites.push(...records));
  distantObserver.observe(ui.find('.art-scene:last-child'), { attributes: true, attributeFilter: ['style'] });
  for (const fraction of [.01, .2, .5, .8, .99]) {
    ui.scroll(1 + fraction); await ui.flush();
    for (const index of [1, 2]) {
      const image = ui.find(`[data-scene="${index}"] img`);
      const pose = /translate3d\(([-\d.]+)%?,([-\d.]+)%?,0\) scale\(([\d.]+)\)/.exec(image.style.transform);
      assert.ok(pose);
      const [, x, y, scale] = pose.map(Number), margin = (scale - 1) * 50;
      assert.ok(Math.abs(x) <= margin && Math.abs(y) <= margin, 'Parallax stays inside its overscan throughout the reveal');
    }
    assert.ok(ui.document.querySelectorAll('.art-scene[style*="will-change: opacity"]').length <= 2, 'Only the visible pair receives compositor hints');
  }
  distantObserver.disconnect(); assert.equal(distantWrites.length, 0, 'Scrolling does not rewrite styles on distant artwork layers');
  full = create('/obra/marilyn-rocks/'); await full.flush();
  full.scroll(6.2); await full.flush();
  assert.equal(full.find('[data-art-title]').textContent, works[6].title, 'Fast native scrolling can traverse several works without a gesture lock');
  full.scroll(3.1); await full.flush();
  assert.equal(full.find('[data-art-title]').textContent, works[3].title, 'Reversing scroll follows the new position immediately');
  full.scroll(7.3); full.w.dispatchEvent(new full.w.Event('resize')); await full.flush();
  assert.equal(full.w.scrollY, full.distance(7.3), 'A resize with unchanged geometry must not jump back to the last decoded frame');
  await eyeMatch(full, 5, [[.583,.459],[.459,.347]]);
  await eyeMatch(full, 10, [[.469,.463],[.678,.439]]);
  await eyeMatch(full, 33, [[.2985,.4192],[.426,.383]]);
  ui.click('[data-select="0"]'); await ui.flush();
  assert.equal(ui.find('[data-hero-threshold]').style.visibility, 'visible', 'Selecting the first work returns to the welcome portrait');
  assert.equal(ui.find('.art-gallery-trigger').getAttribute('aria-label'), 'Entrar en la galería', 'Over the portrait the scene button is announced as entering the gallery');
  ui.click('[data-next]'); await ui.flush();
  assert.equal(ui.find('[data-hero-threshold]').style.visibility, 'hidden', 'From the welcome portrait «next» enters the first work instead of skipping it');
  assert.ok(ui.find('.art-gallery-trigger').getAttribute('aria-label').startsWith('Ver '), 'Past the portrait the scene button names the photographs again');
  full.scroll(0); await full.flush();
  for (let i = 0; i < works.length; i++) {
    if (i) { full.click('[data-next]'); await full.flush(); }
    assert.equal(full.find('[data-art-title]').textContent, works[i].title);
    assert.equal(full.w.location.pathname, '/obra/' + works[i].slug + '/');
    assert.ok(full.document.querySelectorAll('.art-scene img[src]').length <= 3, 'Release distant images after navigation');
    assert.equal(full.find(`[data-select="${i}"]`).hidden, false);
    full.click('[data-open-story]');
    assert.equal(full.find('#story-dialog').open, true);
    assert.equal(full.find('#story-title').textContent, works[i].title);
    assert.equal(full.find('[data-story]').textContent, works[i].story);
    checkArtworkPage(full, works[i]);
    assert.ok(decodeURIComponent(full.find('[data-art-email]').href).includes(works[i].title));
    full.click('#story-dialog [data-close-dialog]');
    assert.equal(full.find('#story-dialog').open, false);
  }
  assert.ok(ui.find('#story-remix-dialog'), 'Story remix dialog must exist in DOM');
  ui.click('[data-share-network="instagram"]');
  assert.equal(ui.find('#story-remix-dialog').open, true, 'Instagram button opens story remix dialog');
  assert.ok(ui.find('[data-remix-shuffle]'), 'Shuffle button exists');
  assert.ok(ui.find('[data-remix-share]'), 'Share button exists');
  assert.ok(ui.find('[data-remix-download]'), 'Download button exists');
  assert.ok(ui.find('[data-remix-link]')?.dataset.say, 'The Story dialog offers the artwork link for the link sticker, with its own confirmation text');
  assert.ok(ui.find('[data-remix-detail]') && !ui.find('[data-remix-detail]').hidden, 'The Story of a work lets the visitor pick another detail of the same piece');
  assert.equal(ui.find('[data-remix-title]').textContent, ui.find('[data-art-title]').textContent, 'The story dialog names the artwork it is about');
  assert.ok(ui.find('[data-remix-status]'), 'Story messages are shown inside the dialog, not in alerts');
  assert.equal(ui.document.querySelectorAll('#story-remix-dialog .remix-btn').length, 0, 'Story actions are a typographic list, not pill buttons');
  ui.click('#story-remix-dialog [data-close-dialog]');
  assert.equal(ui.find('#story-remix-dialog').open, false);
  ui.scroll(ui.journey.entries.length - 1); await ui.flush();
  assert.equal(ui.find('[data-next]').disabled, true);
  assert.equal(ui.wheel(100).defaultPrevented, false, 'Scrolling past the last work must leave the exhibition');
  assert.equal(ui.wheel(-100, { ctrlKey: true }).defaultPrevented, false, 'Preserve browser zoom');
  ui.click('[data-open-index]');
  const mcpLink = ui.find('link[rel="mcp"]');
  assert.ok(mcpLink, 'HTML head must contain a WebMCP <link rel="mcp">');
  assert.equal(mcpLink.getAttribute('href'), 'https://naroagutierrezgil.com/.well-known/mcp.json');
  const inDomMcp = ui.find('script#webmcp-schema');
  assert.ok(inDomMcp, 'HTML must contain in-DOM WebMCP schema script');
  const inDomMcpData = JSON.parse(inDomMcp.textContent);
  assert.equal(inDomMcpData.tools.length, 5, 'In-DOM WebMCP schema must declare 5 tools');
  assert.ok(ui.w.WebMCP, 'WebMCP runtime dispatcher must be attached to window');
  const searchResults = await ui.w.WebMCP.callTool('search_catalogue', { query: 'marilyn' });
  assert.equal(searchResults.length, 1, 'WebMCP search_catalogue must return matching artwork');
  assert.equal(searchResults[0].slug, 'marilyn-rocks');
  const artistProfile = await ui.w.WebMCP.callTool('get_artist_profile');
  assert.equal(artistProfile.name, 'Naroa Gutiérrez Gil');
  const commQuote = await ui.w.WebMCP.callTool('configure_commission_inquiry', { support: 'Pizarra natural rústica', motif: 'Retrato individual' });
  assert.ok(commQuote.whatsapp_url.includes('Pizarra'), 'WebMCP configure_commission_inquiry returns formatted whatsapp link');
  // Índice de obra (AGENTS.md §15): un enlace por obra, cuatro vistas y un rostro hecho con trozos de obras distintas.
  const obraIndex = ui.w.NAROA_INDEX;
  assert.ok(obraIndex, 'El índice de obra expone su estado');
  assert.equal(ui.document.querySelectorAll('#index-dialog .ix-w').length, works.length, 'El índice lleva un enlace por cada obra del catálogo');
  assert.equal(ui.find('#art-search'), null, 'El índice ya no tiene buscador');
  assert.equal(obraIndex.state().view, 'rostro', 'El índice abre con los rostros');
  // flush exige que el índice abierto deje de solicitar fotogramas al llegar a la meta.
  const indexPanel = ui.find('#index-dialog');
  for (const fraction of [.75, .25]) {
    const move = new ui.w.MouseEvent('pointermove', { clientX: ui.w.innerWidth * fraction, clientY: ui.w.innerHeight / 2 });
    Object.defineProperty(move, 'pointerType', { value: 'mouse' });
    indexPanel.dispatchEvent(move);
    await ui.flush();
    assert.ok(ui.find('#index-dialog .ix-face').style.transform.startsWith('translate3d(' + ((fraction - .5) * 10).toFixed(2) + 'px,'), 'El rostro se detiene y vuelve a seguir al ratón');
  }
  const layer = ui.find('#index-dialog .ix-capa[data-scroll]:not([data-scroll="0"])');
  const beforeScroll = layer.style.transform;
  indexPanel.scrollTop = 90;
  indexPanel.dispatchEvent(new ui.w.Event('scroll'));
  await ui.flush();
  assert.notEqual(layer.style.transform, beforeScroll, 'El scroll reactiva el fondo con el puntero quieto');
  const facePieces = obraIndex.state().faces.flat();
  assert.ok(facePieces.length >= 12, 'Un rostro se compone con trozos de la cara');
  assert.equal(new Set(facePieces.map(piece => piece[1])).size, facePieces.length, 'Cada trozo del rostro sale de una obra distinta');
  assert.equal(ui.document.querySelectorAll('#index-dialog .ix-p').length, facePieces.length, 'Cada trozo es un enlace a su obra');
  const firstPiece = ui.find('#index-dialog .ix-p'), pieceBefore = firstPiece.dataset.i;
  await obraIndex.swap(firstPiece);
  assert.notEqual(firstPiece.dataset.i, pieceBefore, 'Tocar un trozo lo cambia por el de otra obra');
  assert.equal(obraIndex.state().picked, Number(firstPiece.dataset.i), 'El trozo intercambiado queda elegido');
  assert.equal(ui.find('[data-ix-plate-open]').hidden, false, 'La cartela del trozo elegido deja abrir su obra');
  assert.equal(new Set([...ui.document.querySelectorAll('#index-dialog .ix-p')].map(piece => piece.dataset.i)).size, facePieces.length, 'El intercambio no repite una obra ya en pantalla');
  ui.click('[data-ix-view="mirada"]');
  assert.equal(ui.find('#index-dialog').dataset.ixView, 'mirada', 'El índice pasa a la pared de miradas');
  assert.equal(ui.find('[data-ix-list]').hidden, false, 'La pared de miradas es la lista de obras del propio HTML');
  assert.equal(ui.find('[data-ix-deal-line]').hidden, true, 'La pista de barajar solo sale con los rostros');
  ui.click('[data-ix-view="azar"]');
  const shuffledOrder = [...ui.document.querySelectorAll('#index-dialog .ix-t')].map(tile => tile.dataset.i);
  assert.equal(new Set(shuffledOrder).size, works.length, 'Al azar siguen estando todas las obras, una vez cada una');
  ui.click('[data-ix-view="vistazo"]');
  assert.deepEqual([...ui.document.querySelectorAll('#index-dialog .ix-t')].map(tile => tile.getAttribute('href')), [...ui.document.querySelectorAll('#index-dialog .ix-w')].map(link => link.getAttribute('href')), 'De un vistazo sigue el orden del recorrido, con todas las obras');
  ui.click('#index-dialog .ix-t[data-i="0"]'); await ui.flush();
  assert.equal(ui.find('#index-dialog').open, false, 'Elegir una obra cierra el índice');
  assert.equal(ui.find('#story-dialog .story-footer').pathname, '/retratos-por-encargo-bilbao/');
  assert.equal(ui.find('.lang-switch[data-lang="eu"]').pathname, '/eu' + ui.w.location.pathname);
  assert.equal(ui.find('[data-art-title]').textContent, 'Marilyn Rocks');
  assert.equal(ui.find('#work-gallery-dialog').open, true, 'La tarjeta abre la ficha de fotos');
  assert.equal(ui.document.querySelectorAll('.work-gallery-figure').length, works[0].photos.length);
  assert.ok(ui.find('[data-work-dissection]'), 'Work gallery dialog includes curatorial dissection deck');
  assert.ok(ui.find('[data-work-loupe]'), 'Work gallery plates include 3x pigment magnifying loupe');
  ui.click('[data-gallery-xray-toggle]');
  assert.equal(ui.find('#work-gallery-dialog').dataset.xrayActive, 'true', 'Work gallery toggles raking relief X-Ray light');
  ui.click('[data-gallery-xray-toggle]');
  ui.click('.work-gallery-header button'); await ui.flush();
  ui.click('[data-fit]'); assert.equal(ui.find('[data-gallery]').classList.contains('is-fit'), true);
  assert.ok(ui.find('[data-scene="0"] img').src.endsWith(works[0].photos[0].src));
  ui.click('[data-fit]');
  ui.click('[data-open-photos]');
  assert.equal(ui.find('#work-gallery-dialog').open, true);
  ui.click('.work-gallery-image');
  assert.equal(ui.find('#photos-dialog').open, true);
  assert.ok(ui.find('[data-photo-caption]').textContent.includes(`01 / ${String(works[0].photos.length).padStart(2, '0')}`));
  ui.click('[data-photo-next]');
  assert.ok(ui.find('[data-photo-caption]').textContent.includes(`02 / ${String(works[0].photos.length).padStart(2, '0')}`));
  ui.click('#photos-dialog [data-close-dialog]');
  ui.click('.work-gallery-header button'); await ui.flush();
  ui.click('[data-quiet]'); assert.equal(ui.document.body.classList.contains('is-quiet'), true);
  ui.key('ArrowRight'); await ui.flush(); assert.equal(ui.find('[data-art-title]').textContent, 'Rara Avis');
  ui.key('Escape'); assert.equal(ui.document.body.classList.contains('is-quiet'), false);
  // Deslizar el dedo de lado pasa de obra como ← y → (§7c.5); un gesto vertical o corto no.
  const swipeStage = async (dx, dy = 0) => {
    const target = ui.find('[data-gallery] .art-layers') || ui.find('[data-gallery]');
    const fire = (type, touches, changed) => {
      const event = new ui.w.Event(type, { bubbles: true });
      Object.defineProperty(event, 'touches', { value: touches });
      Object.defineProperty(event, 'changedTouches', { value: changed });
      target.dispatchEvent(event);
    };
    fire('touchstart', [{ clientX: 200, clientY: 400 }], [{ clientX: 200, clientY: 400 }]);
    fire('touchend', [], [{ clientX: 200 + dx, clientY: 400 + dy }]);
    await ui.flush();
  };
  const titleBeforeSwipe = ui.find('[data-art-title]').textContent;
  await swipeStage(-90); assert.notEqual(ui.find('[data-art-title]').textContent, titleBeforeSwipe, 'swipe left goes to the next work');
  await swipeStage(90); assert.equal(ui.find('[data-art-title]').textContent, titleBeforeSwipe, 'swipe right goes back to the previous work');
  await swipeStage(-30); assert.equal(ui.find('[data-art-title]').textContent, titleBeforeSwipe, 'a short swipe does not change work');
  await swipeStage(-90, 120); assert.equal(ui.find('[data-art-title]').textContent, titleBeforeSwipe, 'a vertical drag is left to native scroll');
  const roisinIdx = works.findIndex(p => p.slug === 'roisin');
  const roisinEntry = full.journey.entries[roisinIdx];
  full.w.scrollTo({ top: roisinEntry.start * full.w.innerHeight }); await full.flush();
  assert.equal(full.find('[data-art-title]').textContent, 'Róisín');
  const roisinScene = full.find(`[data-scene="${roisinIdx}"]`);
  const roisinBw = roisinScene.querySelector('.roisin-bw-layer');
  assert.ok(roisinBw, 'Róisín has an authentic B&W layer with pink lips');
  assert.equal(parseFloat(roisinBw.style.opacity), 1, 'Róisín starts in black and white with pink lips');
  full.w.scrollTo({ top: (roisinEntry.start + roisinEntry.hold + roisinEntry.explore * 0.5) * full.w.innerHeight }); await full.flush();
  const midOpacity = parseFloat(roisinBw.style.opacity);
  assert.ok(midOpacity < 0.95 && midOpacity > 0.05, 'Róisín transitions smoothly from B&W into color');
  full.w.scrollTo({ top: roisinEntry.transitionStart * full.w.innerHeight }); await full.flush();
  assert.equal(parseFloat(roisinBw.style.opacity), 0, 'Róisín blooms fully into full-color collage');
  const hugoIdx = works.findIndex(p => p.slug === 'hugo-box');
  const hugoEntry = full.journey.entries[hugoIdx];
  assert.equal(hugoEntry.mode, 'Z', 'Hugo Box transitions into James Rocks via zoom');
  full.w.scrollTo({ top: (hugoEntry.start + hugoEntry.hold * 0.5) * full.w.innerHeight }); await full.flush();
  const hugoScene = full.find(`[data-scene="${hugoIdx}"]`);
  const hugoImg = hugoScene.querySelector('img');
  assert.ok(hugoImg.style.transformOrigin.includes('47.8%'), 'Hugo Box zoom origin is centered on the pink metallic lens');
  full.dom.window.close();
  ui.dom.window.close();

  const mobile = create('/', false, { width: 390, height: 844 }); await mobile.flush();
  mobile.click('[data-open-menu]'); await mobile.flush();
  mobile.click('#menu-dialog [data-quiet]'); await mobile.flush();
  assert.equal(mobile.find('#menu-dialog').open, false);
  assert.ok(mobile.document.body.classList.contains('is-quiet'));
  mobile.click('[data-restore]'); await mobile.flush();
  assert.equal(mobile.document.activeElement, mobile.find('[data-open-menu]'));
  await eyeMatch(mobile, 0, [[.635,.392],[.683,.417]]); mobile.dom.window.close();

  const deepLink = create('/obra/amy-rocks/'); await deepLink.flush();
  assert.equal(deepLink.find('[data-art-title]').textContent, 'Amy Rocks');
  assert.ok(Math.abs(deepLink.w.scrollY - deepLink.distance(3)) < 1e-4, 'Direct artwork URLs start at the correct document position');
  deepLink.dom.window.close();

  for (const base of ['', '/en', '/eu']) {
    const page = create(base + '/obra/amy-rocks/', true); await page.flush();
    page.click('[data-next]'); await page.flush();
    const localWorks = page.w.NAROA_CATALOG.projects;
    const next = localWorks[localWorks.findIndex(p => p.slug === 'amy-rocks') + 1];
    const route = checkArtworkPage(page, next);
    page.dom.window.close();
    const note = create(route, true); await note.flush();
    assert.equal(note.find('[data-contact-note]').dataset.reason, 'obra');
    assert.equal(note.find('[data-contact-more]').value, next.title);
    for (const [channel, param] of [['wa', 'text'], ['mail', 'body']]) {
      const message = new URL(note.find(`[data-contact-${channel}]`).href).searchParams.get(param);
      assert.equal(message.split('\n').at(-1), next.title);
    }
    const more = note.find('[data-contact-more]');
    more.value += ' · nota personal';
    more.dispatchEvent(new note.w.Event('input', { bubbles: true }));
    more.dispatchEvent(new note.w.Event('change', { bubbles: true }));
    for (const link of note.document.querySelectorAll('a[data-lang]')) {
      assert.equal(link.search, '?motivo=obra&titulo=' + encodeURIComponent(next.title));
    }
    note.click('#ct-r-retrato');
    assert.equal(note.find('.lang-switch').search, '', 'Choosing another reason drops the work from language links');
    note.dom.window.close();
  }

  const series = create('/series/vaivenes/'); await series.flush();
  assert.equal(series.document.querySelectorAll('.art-scene').length, 8);
  series.click('[data-next]'); await series.flush();
  assert.equal(series.w.location.pathname, '/series/vaivenes/');
  assert.equal(series.find('.lang-switch[data-lang="en"]').pathname, '/en/series/vaivenes/');
  assert.equal(series.find('#story-dialog .story-footer').pathname, '/retratos-por-encargo-bilbao/');
  series.click('[data-open-menu]'); await series.flush();
  assert.equal(series.find('[data-menu-item][aria-current]').getAttribute('href'), '/obra/', 'Inside the Vaivenes series the menu marks Obras as current');
  series.dom.window.close();
  // The return reflection uses only time spent looking during this visit.
  {
    let now = 0, tick;
    const tour = create('/', false, undefined, null, null, false, null, {
      beforeScripts(w) {
        Object.defineProperty(w.document, 'hidden', { value: false, configurable: true });
        w.performance.now = () => now;
        const interval = w.setInterval.bind(w);
        w.setInterval = (fn, delay, ...args) => {
          if (delay === 500 && !tick) { tick = fn; return 0; }
          return interval(fn, delay, ...args);
        };
      }
    });
    await tour.flush();
    const reflection = () => tour.find('[data-hero-threshold]').style.getPropertyValue('--monocle-preview');
    const original = reflection(), first = tour.find('[data-scene="0"]').dataset.work;
    const go = async index => { tour.scroll(index); await tour.flush(); };
    const last = tour.journey.entries.length - 1;
    await go(last); await go(0);
    assert.equal(reflection(), original, 'A brief visit leaves the original reflection intact');
    let favourite;
    for (const index of [1, 2, 3]) {
      await go(index);
      if (index === 2) favourite = tour.find('.art-scene.is-current').dataset.work;
      for (let n = 0; n < (index === 2 ? 12 : 8); n++) { now += 500; tick(); }
    }
    await go(0);
    assert.equal(reflection(), original, 'Returning early preserves the first reflection');
    await go(last); await go(0);
    const work = tour.w.NAROA_CATALOG.projects.find(item => item.slug === favourite);
    const src = (work.cover || work.photos[0].src).replace(/-view\.webp$/, '-w640.webp');
    assert.ok(reflection().includes(src), 'The monocle reflects the longest viewed work after the finale');
    assert.equal(tour.find('[data-scene="0"]').dataset.work, first);
    tour.w.close();
  }

  const reduced = create('/', true); await reduced.flush();
  assert.equal(reduced.find('[data-hero-threshold]').style.visibility, 'visible', 'Without motion effects the artist portrait still welcomes the visitor');
  assert.equal(reduced.find('[data-threshold-plane]').style.transform, 'scale(1.0000)', 'The still portrait never zooms');
  assert.equal(reduced.find('[data-threshold-wink]').style.opacity, '0', 'The still portrait does not wink');
  assert.equal(reduced.find('[data-threshold-wink] img').hasAttribute('src'), false, 'A paused visit skips the eye download');
  reduced.click('.art-gallery-trigger'); await reduced.flush();
  assert.equal(reduced.find('#work-gallery-dialog').open, false, 'Tapping the welcome portrait enters the gallery instead of opening the sheet of a work not yet seen');
  assert.equal(reduced.find('[data-hero-threshold]').style.visibility, 'hidden', 'The still portrait gives way to the first work');
  reduced.click('.art-gallery-trigger'); await reduced.flush();
  assert.equal(reduced.find('#work-gallery-dialog').open, true, 'Past the portrait the same tap opens the work up close');
  reduced.click('.work-gallery-header button'); await reduced.flush();
  reduced.click('[data-next]'); await reduced.flush();
  assert.equal(reduced.find('[data-art-title]').textContent, 'Rara Avis');
  assert.equal(reduced.find('[data-scene="1"] img').style.transform, '');
  assert.equal(reduced.find('[data-kinetic-title]').textContent, '');
  assert.equal(reduced.find('[data-art-copy]').style.opacity, '1'); reduced.dom.window.close();

  const rotated = create('/', false, { width: 390, height: 844 }, null, 'off', false, null, {
    beforeScripts(w) { w.sessionStorage.setItem('naroa-toma', '0'); }
  });
  const portraitImage = rotated.find('.hero-threshold-portrait');
  const eyeMask = rotated.find('[data-threshold-wink]');
  assert.equal(parseFloat(portraitImage.style.width), 390);
  assert.equal(eyeMask.style.width, portraitImage.style.width);
  Object.defineProperty(rotated.w, 'innerWidth', { value: 1440 });
  rotated.w.dispatchEvent(new rotated.w.Event('resize'));
  assert.equal(portraitImage.style.width, '', 'The desktop frame releases the mobile width');
  assert.equal(eyeMask.style.width, '', 'The mask returns to the same desktop frame');
  assert.match(portraitImage.sizes, /100vw/);
  rotated.click('[data-effects]');
  assert.match(rotated.find('[data-threshold-wink] img').src, /-ojo\.webp$/, 'Enabling effects loads the eye');
  rotated.dom.window.close();

  const effectsUI = create('/', true, undefined, null, null); await effectsUI.flush();
  assert.equal(effectsUI.find('[data-effects]').textContent, 'Pausar efectos');
  assert.equal(effectsUI.find('[data-effects]').getAttribute('aria-pressed'), 'true');
  assert.equal(effectsUI.w.matchMedia('(prefers-reduced-motion: reduce)').matches, true, 'The visitor’s system preference is not modified');
  assert.equal(effectsUI.w.localStorage.getItem('naroa-effects'), null, 'The default is not recorded as a choice');
  assert.ok(effectsUI.document.documentElement.classList.contains('motion-opt-in'));
  effectsUI.scroll(1.5); await effectsUI.flush();
  assert.equal(effectsUI.find('[data-gallery]').dataset.transition, 'horizontal', 'The complete camera score starts by default even under system reduction');
  effectsUI.click('[data-effects]'); await effectsUI.flush();
  assert.equal(effectsUI.find('[data-gallery]').dataset.transition, 'still');
  assert.equal(effectsUI.w.localStorage.getItem('naroa-effects'), 'off');
  assert.equal(effectsUI.find('[data-effects]').textContent, 'Activar efectos');
  assert.equal(effectsUI.find('[data-effects]').getAttribute('aria-pressed'), 'false');
  effectsUI.click('[data-effects]'); await effectsUI.flush();
  assert.equal(effectsUI.w.localStorage.getItem('naroa-effects'), 'on');
  effectsUI.dom.window.close();
  const materials = create('/obra/geisha/');
  await materials.flush();
  const seam = materials.find('.art-material-seam');
  assert.equal(seam.getAttribute('aria-hidden'), 'true');
  const boughs = materials.find('.art-boughs');
  const geisha = materials.journey.entries.find(e => e.slug === 'geisha').index;
  const poses = () => [...boughs.children].map(node => node.getAttribute('transform'));
  materials.scroll(geisha + .46); await materials.flush();
  assert.equal(boughs.style.visibility, 'visible');
  assert.equal(seam.style.visibility, 'hidden');
  const branches = poses();
  assert.equal(branches.length, 2);
  assert.notEqual(branches[0], branches[1]);
  for (const node of boughs.children) {
    assert.equal(node.getAttribute('href'), '/assets/rama-kintsugi-v1.webp');
    assert.doesNotMatch(node.getAttribute('transform'), /NaN|Infinity/);
  }
  materials.scroll(geisha + 1); await materials.flush();
  assert.equal(boughs.style.visibility, 'hidden');
  materials.scroll(geisha + .46); await materials.flush();
  assert.deepEqual(poses(), branches);
  for (const [slug, texture] of [
    ['13n', 'veta'], ['el-gato-que-es-kutxa', 'puntada'], ['amy-rocks', 'puntada']
  ]) {
    const from = materials.journey.entries.find(e => e.slug === slug).index;
    materials.scroll(from + .5); await materials.flush();
    assert.equal(seam.style.visibility, 'visible', slug);
    assert.equal(seam.dataset.relief, texture === 'veta' ? 'wood' : 'thread', slug);
    const paths = () => [...seam.querySelectorAll('image')].filter(n => n.style.display !== 'none').map(n => {
      assert.equal(n.getAttribute('href'), '/assets/' + texture + '-v1.webp');
      return n.getAttribute('transform');
    });
    const relief = paths();
    assert.ok(relief.every(d => d && !/NaN|Infinity/.test(d)), slug);
    if (texture === 'veta') assert.equal(relief.length, 1);
    else assert.ok(new Set(relief).size > 1, 'Varias puntadas orientadas sobre el contorno');
    materials.scroll(from + 1); await materials.flush();
    assert.equal(seam.style.visibility, 'hidden', slug);
    materials.scroll(from + .5); await materials.flush();
    assert.deepEqual(paths(), relief, 'El mismo gesto reconstruye el mismo borde');
  }
  const woodZoom = materials.journey.entries.find(e => e.slug === 'mario-moreno').index;
  materials.scroll(woodZoom + .5); await materials.flush();
  assert.equal(seam.dataset.relief, 'rings');
  assert.equal(seam.style.visibility, 'visible');
  assert.ok(seam.querySelector('image[href="/assets/anillos-v1.webp"]'));
  const makeup = materials.find('.art-makeup');
  const pigment = () => [...makeup.querySelectorAll('path')].map(path => path.getAttribute('d'));
  for (const slug of ['marian-de-miranda','my-tiny-face','aaron','pajarraca-azul','flying-dragon','jose-manuel-ezquerra']) {
    const from = materials.journey.entries.find(e => e.slug === slug).index;
    materials.scroll(from + .5); await materials.flush();
    assert.equal(makeup.style.visibility, 'visible', slug);
    const dust = pigment();
    assert.equal(dust.length, 4);
    assert.ok(dust[0].startsWith('M'), 'Las motas proyectan sombra');
    assert.ok(dust.every(d => d && !/NaN|Infinity/.test(d)));
    materials.scroll(from + .54); await materials.flush();
    assert.notDeepEqual(pigment(), dust);
    assert.notEqual(pigment()[0], dust[0], 'La sombra se desplaza con el polvo');
    materials.scroll(from + 1); await materials.flush();
    assert.equal(makeup.style.visibility, 'hidden');
    materials.scroll(from + .5); await materials.flush();
    assert.deepEqual(pigment(), dust, 'El pigmento vuelve a la brocha al retroceder');
  }
  const chalk = materials.find('.art-chalk');
  const grains = () => [...chalk.querySelectorAll('path')].map(path => path.getAttribute('d'));
  for (const slug of ['entre-tantas-flores-de-dia', 'hugo-box', 'amor-en-conserva', 'el-gran-dakari']) {
    const from = materials.journey.entries.find(e => e.slug === slug).index;
    materials.scroll(from + .47); await materials.flush();
    assert.equal(chalk.style.visibility, 'visible', slug);
    const dust = grains();
    assert.equal(dust.length, 4);
    assert.ok(dust[0].startsWith('M'), 'Las motas proyectan sombra');
    assert.ok(dust.every(d => d && !/NaN|Infinity/.test(d)));
    materials.scroll(from + .5); await materials.flush();
    assert.notDeepEqual(grains(), dust);
    assert.notEqual(grains()[0], dust[0], 'La sombra se desplaza con el polvo');
    materials.scroll(from + 1); await materials.flush();
    assert.equal(chalk.style.visibility, 'hidden');
    materials.scroll(from + .47); await materials.flush();
    assert.deepEqual(grains(), dust, 'El polvo sigue el recorrido al retroceder');
  }
  const paper = materials.find('.art-tear');
  const strands = () => [...paper.querySelectorAll('path')].map(path => path.getAttribute('d'));
  for (const slug of ['el-gato-que-es-kutxa', 'red-red-wine']) {
    const from = materials.journey.entries.find(e => e.slug === slug).index;
    materials.scroll(from + .5); await materials.flush();
    assert.equal(paper.style.visibility, 'visible', slug);
    const shadow = paper.style.filter;
    assert.equal(shadow.match(/drop-shadow/g)?.length, 2, 'Contacto y proyección del papel');
    assert.ok(paper.querySelector('image[href="/assets/fibra-papel-v1.webp"]'));
    const fibers = strands();
    assert.equal(fibers.length, 3);
    assert.ok(fibers.every(d => d.includes('C') && !/NaN|Infinity/.test(d)));
    materials.scroll(from + .54); await materials.flush();
    assert.notDeepEqual(strands(), fibers);
    materials.scroll(from + .84); await materials.flush();
    assert.notEqual(paper.style.filter, shadow, 'La sombra se recoge al llegar');
    materials.scroll(from + 1); await materials.flush();
    assert.equal(paper.style.visibility, 'hidden');
    materials.scroll(from + .5); await materials.flush();
    assert.deepEqual(strands(), fibers, 'Las hebras se reúnen al retroceder');
    assert.equal(paper.style.filter, shadow);
  }
  materials.click('[data-effects]'); await materials.flush();
  assert.equal(paper.style.visibility, 'hidden');
  assert.equal(seam.style.visibility, 'hidden');
  materials.dom.window.close();
  const savedEffects = create('/obra/custom-jaio/', true, { width: 390, height: 844 }, null, 'on'); await savedEffects.flush();
  assert.equal(savedEffects.find('[data-effects]').textContent, 'Pausar efectos');
  savedEffects.scroll(20.5); await savedEffects.flush();
  assert.equal(savedEffects.find('[data-gallery]').dataset.transition, 'vertical', 'The choice persists on a direct artwork URL');
  savedEffects.dom.window.close();
  const savedPause = create('/', false, { width: 1024, height: 768 }, null, 'off'); await savedPause.flush();
  savedPause.scroll(.5); await savedPause.flush();
  assert.equal(savedPause.find('[data-gallery]').dataset.transition, 'still', 'An explicit pause also works without system reduction'); savedPause.dom.window.close();
  const privateEffects = create('/', true, { width: 1024, height: 768 }, null, null, true); await privateEffects.flush();
  privateEffects.scroll(.5); await privateEffects.flush();
  assert.equal(privateEffects.find('[data-gallery]').dataset.transition, 'eyes', 'Effects start on even when storage is unavailable');
  privateEffects.click('[data-effects]'); await privateEffects.flush();
  assert.equal(privateEffects.find('[data-gallery]').dataset.transition, 'still', 'Storage restrictions do not prevent pausing'); privateEffects.dom.window.close();
  const unchangedArtist = create('/sobre-mi/', true, { width: 1024, height: 768 }, null, 'on'); await unchangedArtist.flush();
  assert.equal(unchangedArtist.find('[data-effects]'), null);
  assert.equal(unchangedArtist.document.documentElement.classList.contains('motion-opt-in'), false, 'The gallery override does not alter the artist page'); unchangedArtist.dom.window.close();

  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const portrait = create('/sobre-mi/', false, viewport); await portrait.flush();
    const plane = portrait.find('[data-portrait-plane]'), wink = portrait.find('[data-portrait-wink]');
    const artwork = portrait.find('[data-portrait-artwork]'), artCopy = portrait.find('[data-portrait-work-copy]');
    const initial = plane.style.transform;
    const wheel = new portrait.w.WheelEvent('wheel', { deltaY: 150, bubbles: true, cancelable: true });
    portrait.find('[data-eye-portrait]').dispatchEvent(wheel);
    assert.equal(wheel.defaultPrevented, false, 'Artist portrait preserves native scrolling');
    const scrollPortrait = async progress => { portrait.w.scrollTo({ top: progress * viewport.height * 2.8 }); await portrait.flush(); };
    function readPose(element, point, iris) {
      const pose = /translate3d\(([-\d.]+)px,([-\d.]+)px,0\) scale\(([\d.]+)\)/.exec(element.style.transform);
      assert.ok(pose, 'The camera transform can be measured in image coordinates');
      const [, tx, ty, scale] = pose.map(Number), width = parseFloat(element.style.width), height = parseFloat(element.style.height);
      return { tx, ty, scale, x: parseFloat(element.style.left) + tx + scale * point[0] * width, y: parseFloat(element.style.top) + ty + scale * point[1] * height, iris: scale * iris * width };
    }
    await scrollPortrait(.09);
    assert.equal(Number(wink.getAttribute('opacity')), 1, 'First Naroa winks her left eye immediately as scroll begins');
    assert.ok(readPose(plane, [571 / 1248, 766 / 1966], .030).scale < 1.15, 'Portrait stays at full framing during the initial left-eye wink');
    await scrollPortrait(.23);
    assert.notEqual(plane.style.transform, initial, 'The portrait moves into its monocle eye');
    assert.equal(Number(wink.getAttribute('opacity')), 1, 'The existing photographic wink remains in the approach');
    assert.ok(readPose(plane, [571 / 1248, 766 / 1966], .030).scale < 1.15, 'Monocle zoom waits until the left-eye wink completes');
    assert.ok(Number(portrait.find('[data-portrait-monocle-glint]').getAttribute('opacity')) > 0.3, 'Optical monocle glint ignites to cue the monocle plunge');
    const closed = wink.getAttribute('opacity');
    let previousIris = 0;
    for (const progress of [.46, .51, .56]) {
      await scrollPortrait(progress);
      const source = readPose(plane, [571 / 1248, 766 / 1966], .030), target = readPose(artwork, [.683, .417], .025);
      assert.ok(source.scale > 5 && target.scale > 5, 'The camera travels inside both eyes');
      assert.ok(Math.abs(source.x - viewport.width * .5) < .03 && Math.abs(source.y - viewport.height * .46) < .03, 'Naroa pupil stays on the camera axis');
      assert.ok(Math.abs(source.x - target.x) < .03 && Math.abs(source.y - target.y) < .03, 'Both pupils coincide throughout the dissolve, including on mobile');
      assert.ok(Math.abs(source.iris - target.iris) < .03, 'Matched iris sizes prevent a jump between the two eyes');
      assert.ok(source.iris > Math.min(viewport.width, viewport.height) * 1.05, 'The camera reaches inside the iris rather than stopping at an eye close-up');
      assert.ok(source.iris > previousIris * 1.1, 'The same camera keeps advancing significantly throughout the dissolve');
      previousIris = source.iris;
      assert.equal(Number(wink.getAttribute('opacity')), 0, 'The eye reopens before the match');
    }
    // Measure the rendered camera, including on both sides of the blend boundaries.
    for (const progress of [.44, .51, .58]) {
      const distances = [];
      for (const delta of [-.001, 0, .001]) {
        await scrollPortrait(progress + delta);
        distances.push(Math.log(readPose(artwork, [.683, .417], .025).iris));
      }
      const before = distances[1] - distances[0], after = distances[2] - distances[1];
      assert.ok(before > 0 && after > 0, 'The camera does not stop or reverse at the eye handover');
      assert.ok(Math.abs(before - after) / Math.max(before, after) < .04, 'Camera velocity stays continuous across the eye handover');
    }
    await scrollPortrait(.64);
    const deepest = readPose(artwork, [.683, .417], .025);
    assert.ok(Math.abs(deepest.iris - Math.hypot(viewport.width, viewport.height) * 1.02) < .05, 'The deepest iris framing covers the frame with a 2% margin');
    await scrollPortrait(.65);
    const turning = readPose(artwork, [.683, .417], .025);
    assert.ok(turning.iris < deepest.iris && turning.iris > deepest.iris * .995, 'The camera eases gently into its outward movement');
    await scrollPortrait(.51);
    assert.equal(Number(artwork.style.opacity), .5, 'The eye match dissolves through both photographs');
    const matching = [plane.style.transform, artwork.style.transform];
    const stopped = artwork.style.transform; await wait(50); await portrait.flush();
    assert.equal(artwork.style.transform, stopped, 'The camera stops when native scroll stops');
    await scrollPortrait(.8);
    const opening = readPose(artwork, [.683, .417], .025);
    assert.ok(opening.scale > 1 && opening.scale < 8, 'The camera opens out of the artwork eye');
    await scrollPortrait(.96);
    const final = readPose(artwork, [.683, .417], .025);
    assert.equal(final.scale, 1);
    // El encuadre de reposo (cover, centrado; a .72 en móvil y a .42 en vertical) va en la traslación, no en left/top.
    const framing = { x: (viewport.width - parseFloat(artwork.style.width)) * (viewport.width <= 760 ? .72 : .5), y: (viewport.height - parseFloat(artwork.style.height)) * .42 };
    assert.ok(Math.abs(parseFloat(artwork.style.left) + final.tx - framing.x) < .001 && Math.abs(parseFloat(artwork.style.top) + final.ty - framing.y) < .001, 'The artwork finishes in its original full-screen framing');
    assert.equal(artwork.style.opacity, '1'); assert.equal(plane.style.visibility, 'hidden');
    assert.equal(artCopy.style.opacity, '1'); assert.equal(artCopy.inert, false);
    assert.equal(artCopy.querySelector('a').getAttribute('href'), '/obra/rara-avis/');
    assert.equal(portrait.w.location.pathname, '/sobre-mi/', 'The transition remains one continuous artist page');
    await scrollPortrait(.51);
    assert.deepEqual([plane.style.transform, artwork.style.transform], matching, 'Reversing scroll retraces the same camera path');
    const artImage = artwork.querySelector('img');
    Object.defineProperty(artImage, 'complete', { configurable: true, get: () => false });
    portrait.w.dispatchEvent(new portrait.w.Event('scroll')); await portrait.flush();
    assert.equal(artwork.style.opacity, '0', 'A slow artwork image cannot fade to an empty frame');
    assert.equal(plane.style.visibility, 'visible');
    Object.defineProperty(artImage, 'complete', { configurable: true, get: () => true });
    artImage.dispatchEvent(new portrait.w.Event('load')); await portrait.flush();
    assert.equal(artwork.style.opacity, '0.5');
    await scrollPortrait(.23); assert.equal(wink.getAttribute('opacity'), closed, 'The wink also reverses with scroll');
    portrait.click('[data-open-menu]'); assert.equal(portrait.find('#menu-dialog').open, true);
    portrait.click('#menu-dialog [data-close-dialog]');
    await scrollPortrait(0);
    assert.equal(plane.style.transform, initial, 'Returning to the beginning restores the full portrait');
    assert.equal(portrait.find('.page-hero-copy').style.opacity, '1');
    assert.equal(artCopy.inert, true, 'An invisible artwork link cannot receive keyboard focus');
    assert.equal(portrait.find('.hero-down').getAttribute('href'), '#contenido', 'The biography remains directly reachable');
    const scenes = Array.from(portrait.document.querySelectorAll('[data-portrait-scene]'));
    assert.equal(scenes.length, manifest.projects, 'The artist page continues through the complete catalogue');
    const travel = async position => { portrait.w.scrollTo({ top: viewport.height * (2.8 + position * 1.1) }); await portrait.flush(); };
    await scrollPortrait(.9999); const lastPortalFrame = [artwork.style.transform, artwork.style.opacity];
    await travel(0);
    assert.deepEqual([artwork.style.transform, artwork.style.opacity], lastPortalFrame, 'The portal and exhibition share exactly the same Rara Avis element and camera pose');
    const checkpoints = [
      [ .683, .417, .025 ], [ .635, .392, .030 ], [ .512, .424, .018 ],
      [ .583, .459, .028 ], [ .459, .347, .018 ], [ .469, .463, .020 ],
      [ .678, .439, .025 ], [ .420, .345, .025 ], [ .487, .406, .029 ]
    ];
    for (let i = 0; i < checkpoints.length - 1; i++) {
      let previousDiameter = 0;
      for (const fraction of [.46, .51, .56]) {
        await travel(i + fraction);
        const from = readPose(scenes[i], checkpoints[i], checkpoints[i][2]);
        const to = readPose(scenes[i + 1], checkpoints[i + 1], checkpoints[i + 1][2]);
        assert.ok(Math.abs(from.x - to.x) < .03 && Math.abs(from.y - to.y) < .03, 'Every eye pair shares its camera axis throughout the blend');
        assert.ok(Math.abs(from.iris - to.iris) < .03, 'Every eye pair shares its camera distance throughout the blend');
        assert.ok(to.iris > Math.min(viewport.width, viewport.height) * 1.05, 'Every eye match enters the iris deeply');
        assert.ok(to.iris > previousDiameter * 1.1, 'Every eye match keeps moving forward during the dissolve');
        previousDiameter = to.iris;
      }
      await travel(i + .51);
      assert.equal(portrait.find('[data-eye-portrait]').dataset.transition, 'eyes');
      assert.equal(Number(scenes[i + 1].style.opacity), .5, 'Eye dissolve ' + i);
      assert.equal(artCopy.style.opacity, '0', 'Captions leave the iris unobstructed during the camera pass');
      assert.equal(artCopy.inert, true, 'Hidden camera-pass controls cannot receive keyboard focus');
      const from = readPose(scenes[i], checkpoints[i], checkpoints[i][2]);
      const to = readPose(scenes[i + 1], checkpoints[i + 1], checkpoints[i + 1][2]);
      assert.ok(Math.abs(from.x - to.x) < .03 && Math.abs(from.y - to.y) < .03, 'Additional eye pairs keep their pupils together');
      assert.ok(Math.abs(from.iris - to.iris) < .03, 'Additional eye pairs keep matching iris diameters');
      const saved = scenes[i + 1].style.transform;
      await travel(i + .9); await travel(i + .51);
      assert.equal(scenes[i + 1].style.transform, saved, 'Each eye transition reverses along the same path');
    }
    await travel(8.5);
    assert.equal(portrait.find('[data-eye-portrait]').dataset.transition, 'depth', 'Works without a measured eye continue through a depth dissolve');
    assert.equal(Number(scenes[9].style.opacity), .5);
    const visited = new Set();
    for (let i = 0; i < scenes.length; i++) {
      await travel(i);
      const slug = scenes[i].dataset.work, work = portrait.w.NAROA_CATALOG.projects.find(p => p.slug === slug);
      assert.ok(work); visited.add(slug);
      assert.equal(portrait.find('[data-portrait-title]').textContent, work.title);
      assert.equal(portrait.find('[data-portrait-link]').getAttribute('href'), '/obra/' + slug + '/');
      assert.equal(scenes[i].style.visibility, 'visible');
      assert.equal(scenes[i].style.opacity, '1');
      assert.ok(portrait.document.querySelectorAll('[data-portrait-scene] img[src]').length <= 3, 'Continuation loads only the current photograph and its neighbours');
      assert.equal(portrait.w.location.pathname, '/sobre-mi/', 'No route navigation interrupts the exhibition');
    }
    assert.equal(visited.size, manifest.projects); assert.equal(portrait.find('[data-portrait-next]').disabled, true);
    assert.equal(portrait.find('[data-portrait-controls] a').getAttribute('href'), '#contenido', 'Biography remains available throughout the exhibition');
    await travel(0);
    assert.equal(portrait.find('[data-portrait-prev]').disabled, true);
    assert.equal(portrait.key('ArrowDown'), true, 'Vertical keyboard scrolling stays native');
    assert.ok(portrait.document.documentElement.classList.contains('portrait-scroll-native'), 'Biography and distant index jumps use direct native scrolling');
    portrait.click('[data-portrait-next]'); await portrait.flush();
    assert.equal(portrait.find('[data-eye-portrait]').dataset.work, 'marilyn-rocks');
    await travel(2.51); const positionBeforeDialog = portrait.w.scrollY;
    portrait.click('[data-open-menu]'); await portrait.flush();
    assert.equal(portrait.w.scrollY, positionBeforeDialog, 'Opening a menu does not snap a transition to an artwork');
    portrait.click('#menu-dialog [data-close-dialog]'); await portrait.flush();
    portrait.click('[data-open-index]'); portrait.click('#index-dialog .ix-w[data-work="amy-rocks"]'); await portrait.flush();
    assert.equal(portrait.find('[data-eye-portrait]').dataset.work, 'amy-rocks', 'Catalogue selections join the same continuous artist-page scroll');
    assert.equal(portrait.w.location.pathname, '/sobre-mi/');
    await travel(0); await scrollPortrait(0);
    assert.equal(plane.style.transform, initial, 'Scrolling back through the entire exhibition restores Naroa');
    portrait.dom.window.close();
  }
  const stillPortrait = create('/sobre-mi/', true); await stillPortrait.flush();
  stillPortrait.w.scrollTo({ top: 600 }); await stillPortrait.flush();
  assert.equal(stillPortrait.find('[data-portrait-plane]').style.transform, '');
  assert.equal(stillPortrait.find('[data-portrait-artwork]').style.transform, '');
  assert.equal(stillPortrait.find('[data-portrait-plane]').classList.contains('is-measured'), false);
  assert.equal(stillPortrait.find('[data-portrait-artwork]').style.visibility, 'hidden');
  assert.equal(Number(stillPortrait.find('[data-portrait-wink]').getAttribute('opacity')), 0);
  assert.equal(stillPortrait.find('.page-hero-copy').style.opacity, '1');
  stillPortrait.dom.window.close();

  {
    const firstAudio = audioBoundary(), entry = create('/', false, undefined, firstAudio);
    await entry.flush();
    assert.equal(entry.find('[data-hero-entry]').hidden, false, 'The welcome has a visible keyboard-accessible entrance');
    assert.ok([...entry.document.querySelectorAll('[data-effects]')].every(b => b.getAttribute('aria-pressed') === 'true'), 'Effects start active on a fresh visit');
    assert.equal(firstAudio.contexts.length, 0, 'The welcome never creates audio before entering');
    entry.click('[data-enter-sound="on"]'); await entry.flush();
    assert.equal(firstAudio.contexts.length, 1, 'Entering with music starts one synthesiser');
    assert.equal(entry.w.NAROA_SCORE.playing, true);
    assert.equal(entry.w.localStorage.getItem('naroa-score-preference'), 'on');
    assert.equal(entry.find('[data-hero-entry]').hidden, true, 'The entrance leaves the screen and tab order after entering');
    assert.equal(entry.document.activeElement, entry.find('.art-gallery-trigger'), 'Keyboard focus follows the visitor into the gallery');
    entry.click('[data-sound]'); firstAudio.advance(6000); entry.dom.window.close();

    const silentAudio = audioBoundary(), silentEntry = create('/', true, undefined, silentAudio);
    await silentEntry.flush(); silentEntry.click('[data-enter-sound="off"]'); await silentEntry.flush();
    assert.equal(silentAudio.contexts.length, 0, 'Entering in silence does not create an audio context');
    assert.equal(silentEntry.w.localStorage.getItem('naroa-score-preference'), 'off');
    silentEntry.scroll(0); await silentEntry.flush(); silentEntry.click('[data-threshold-enter]'); await silentEntry.flush();
    assert.equal(silentAudio.contexts.length, 0, 'A later portrait tap preserves an explicit silence');
    silentEntry.dom.window.close();

    const naturalAudio = audioBoundary(), naturalEntry = create('/', false, undefined, naturalAudio);
    await naturalEntry.flush(); naturalEntry.key('Enter'); await naturalEntry.flush();
    assert.equal(naturalEntry.w.NAROA_SCORE.playing, true, 'Enter on the welcome starts the first work with music');
    naturalEntry.click('[data-sound]'); naturalAudio.advance(6000); naturalEntry.dom.window.close();

    const savedAudio = audioBoundary(), savedSilent = create('/', false, undefined, savedAudio, null, false, null, { preference: 'off', resume: true });
    await savedSilent.flush();
    savedSilent.w.dispatchEvent(new savedSilent.w.Event('pointerup', { bubbles: true })); await savedSilent.flush();
    savedSilent.click('[data-threshold-enter]'); await savedSilent.flush();
    assert.equal(savedAudio.contexts.length, 0, 'A saved silence wins over stale session resumption on a new page');
    savedSilent.scroll(0); await savedSilent.flush(); savedSilent.click('[data-enter-sound="on"]'); await savedSilent.flush();
    assert.equal(savedSilent.w.NAROA_SCORE.playing, true, 'An explicit music entrance can replace the saved silence');
    savedSilent.click('[data-sound]'); savedAudio.advance(6000); savedSilent.dom.window.close();

    const resumeAudio = audioBoundary(), resumeSilent = create('/', false, undefined, resumeAudio, null, false, null, { preference: 'on', resume: true });
    await resumeSilent.flush();
    resumeSilent.find('[data-enter-sound="off"]').dispatchEvent(new resumeSilent.w.Event('pointerup', { bubbles: true }));
    resumeSilent.click('[data-enter-sound="off"]'); await resumeSilent.flush();
    assert.equal(resumeAudio.contexts.length, 0, 'The silence entrance cancels resumption before its click');
    resumeSilent.dom.window.close();
  }

  {
    const syntheticAudio = audioBoundary(), synthetic = create('/sobre-mi/', false, undefined, syntheticAudio);
    await synthetic.flush();
    synthetic.find('h1').click(); await synthetic.flush();
    assert.equal(syntheticAudio.contexts.length, 0, 'A scripted click cannot start music before a real visitor click');
    synthetic.dom.window.close();
  }

  const audio = audioBoundary(), music = create('/sobre-mi/', false, { width: 390, height: 844 }, audio);
  await music.flush();
  assert.equal(audio.contexts.length, 0, 'No audio context is created before a visitor gesture');
  assert.equal(audio.requests.length, 0, 'No sound files are downloaded before opt-in');
  const level = music.find('[data-score-volume] input');
  assert.equal(level.disabled, false);
  assert.equal(level.value, '80');
  level.value = '35';
  level.dispatchEvent(new music.w.Event('input', { bubbles: true }));
  assert.equal(music.w.NAROA_SCORE.state.volume, 0.35);
  assert.equal(music.w.localStorage.getItem('naroa-score-volume'), '0.35');
  assert.equal(audio.contexts.length, 0, 'Adjusting volume before entry does not start the soundtrack');
  assert.equal(music.find('[data-sound]').getAttribute('aria-label'), 'Reproducir música');
  assert.equal(music.find('[data-sound-status]').hidden, true, 'No sound card or notice is shown at rest');
  music.click('[data-sound]');
  assert.equal(music.find('[data-sound]').disabled, true, 'Starting cannot create duplicate sound engines');
  await music.flush();
  const ctx = audio.contexts[0];
  assert.equal(audio.contexts.length, 1); assert.equal(ctx.state, 'running');
  assert.equal(audio.requests.length, 0, 'The soundtrack is synthesised: it never downloads audio');
  assert.equal(music.find('[data-sound]').disabled, false);
  assert.equal(music.find('[data-sound]').getAttribute('aria-label'), 'Pausar música');
  assert.equal(music.find('[data-sound]').dataset.state, 'playing');
  assert.equal(music.find('[data-sound-status]').hidden, true, 'Playing shows no visual card');
  assert.equal(music.find('[data-sound-card]'), null, 'The analog sound card is gone');
  const score = music.w.NAROA_SCORE;
  assert.deepEqual([...score.titles], MONTH_TITLES, 'There are twelve pieces, one per month');
  assert.equal(score.title, MONTH_TITLES[new Date().getMonth()], 'The piece of the current month plays'); assert.equal(score.playing, true);
  assert.ok(ctx.panners.length === 14 && ctx.panners.every(panner => panner.panningModel === 'HRTF'), 'Four echoes, the arpeggio, the strings, two nature sources, the room tail from behind and four early reflections surround the listener in 3D');
  assert.ok(score.state.intensity < .35, 'By default the melody stays silent');
  assert.ok(audio.oscillators.length > 0, 'Starting schedules the first notes');
  assert.ok(ctx.rooms.length === 1 && ctx.delays.length === 9, 'The band runs through a room, five tape delays and four early reflections');
  const leftRoom = ctx.rooms[0].buffer.getChannelData(0), rightRoom = ctx.rooms[0].buffer.getChannelData(1);
  assert.ok(leftRoom.some((value, i) => value !== rightRoom[i]), 'The room has distinct stereo reflections');
  assert.equal(typeof music.w.NAROA_SOUND.frame, 'function', 'NAROA_SOUND.frame interface is exposed');
  music.w.NAROA_SOUND.frame({ slug: 'game-over' });
  assert.equal(score.state.silent, true, 'Game Over demands contemplative silence');
  music.w.NAROA_SOUND.frame({ slug: 'rockagipsy' });
  assert.equal(score.state.silent, false, 'Leaving Game Over lets the music return');
  music.w.scrollTo({ top: 400 }); await music.flush();
  assert.equal(score.playing, true, 'Scrolling does not interrupt the soundtrack');
  music.document.hidden = true; music.document.dispatchEvent(new music.w.Event('visibilitychange')); await music.flush();
  assert.equal(score.playing, false, 'Hiding the tab fades the music out');
  assert.equal(music.find('[data-sound]').getAttribute('aria-label'), 'Reanudar música');
  music.document.hidden = false; music.document.dispatchEvent(new music.w.Event('visibilitychange')); await music.flush();
  assert.equal(score.playing, true, 'Returning to the tab brings the music back');
  assert.ok(score.seek('B'), 'The pause check starts after the introduction');
  const pausedBar = score.state.bar;
  music.click('[data-sound]'); await music.flush();
  assert.equal(score.playing, false); assert.equal(music.find('[data-sound]').dataset.state, 'off');
  assert.equal(music.find('[data-sound]').getAttribute('aria-label'), 'Reanudar música');
  level.value = '50';
  level.dispatchEvent(new music.w.Event('input', { bubbles: true }));
  assert.equal(score.state.volume, 0.5);
  assert.equal(score.playing, false, 'Changing the volume respects manual pause');
  audio.advance(6000); await music.flush();
  assert.equal(ctx.state, 'suspended', 'The engine suspends after the fade-out');
  assert.equal(score.state.bar, pausedBar, 'Pausing stops the musical cursor');
  assert.equal(music.w.localStorage.getItem('naroa-score-preference'), 'off');
  music.document.hidden = true; music.document.dispatchEvent(new music.w.Event('visibilitychange'));
  music.document.hidden = false; music.document.dispatchEvent(new music.w.Event('visibilitychange')); await music.flush();
  assert.equal(score.playing, false, 'A visitor who stopped the music is not surprised by it later');
  music.click('[data-sound]'); await music.flush();
  assert.equal(audio.contexts.length, 1, 'Reactivation reuses the same engine');
  assert.equal(score.playing, true);
  assert.equal(score.state.bar, pausedBar, 'Resuming continues the same piece at the paused bar');
  assert.equal(music.find('[data-sound]').getAttribute('aria-label'), 'Pausar música');
  music.click('[data-sound]'); audio.advance(6000); music.dom.window.close();
  for (const [route, actions] of [
    ['/en/sobre-mi/', ['Play music', 'Pause music', 'Resume music']],
    ['/eu/sobre-mi/', ['Musika erreproduzitu', 'Musika pausatu', 'Musika berriz entzun']],
  ]) {
    const localizedAudio = audioBoundary();
    const localizedMusic = create(route, true, { width: 390, height: 844 }, localizedAudio);
    const control = localizedMusic.find('[data-sound]');
    for (const action of actions) {
      assert.equal(control.getAttribute('aria-label'), action, route);
      assert.equal(control.querySelector('[data-sound-action]').textContent, action, route);
      if (action !== actions[2]) {
        localizedMusic.click('[data-sound]');
        await localizedMusic.flush();
      }
    }
    localizedAudio.advance(6000);
    localizedMusic.dom.window.close();
  }
  const galleryAudio = audioBoundary();
  const reactiveGallery = create('/obra/rockagipsy/', false, { width: 1024, height: 768 }, galleryAudio); await reactiveGallery.flush();
  reactiveGallery.click('[data-sound]'); await reactiveGallery.flush();
  assert.equal(reactiveGallery.w.NAROA_SCORE.playing, true, 'The soundtrack plays over the artwork gallery');
  const ezquerraIndex = works.findIndex(w => w.slug === 'jose-manuel-ezquerra');
  reactiveGallery.scroll(ezquerraIndex); await reactiveGallery.flush();
  assert.equal(reactiveGallery.find('.art-stage').classList.contains('has-ezquerra-brake'), false, 'Navigation through Ezquerra is fluid with zero artificial locking');
  assert.equal(reactiveGallery.wheel(100).defaultPrevented, false, 'Forward wheel flows without artificial interruption');
  const robeIndex = works.findIndex(w => w.slug === 'entre-tantas-flores-de-dia');
  reactiveGallery.scroll(robeIndex); await reactiveGallery.flush();
  assert.equal(reactiveGallery.find('.art-stage').classList.contains('has-deltoya-pulse'), false, 'Robe maintains sober pictorial atmosphere without pop distortions or shout badges');
  assert.equal(reactiveGallery.w.NAROA_SCORE.state.silent, false);
  const gameOverIndex = works.findIndex(w => w.slug === 'game-over');
  if (gameOverIndex >= 0) {
    reactiveGallery.scroll(gameOverIndex); await reactiveGallery.flush();
    assert.equal(reactiveGallery.w.NAROA_SCORE.state.silent, true, 'Arriving at Game Over silences the soundtrack');
    // Huevo «CONTINUE?»: tres Enter echan la moneda. Es solo imagen: el silencio sigue intacto.
    const continueLink = () => reactiveGallery.find('.game-over-continue');
    reactiveGallery.key('Enter'); reactiveGallery.key('Enter');
    assert.equal(continueLink(), null, 'Two coins are not enough');
    reactiveGallery.key('Enter');
    assert.equal(continueLink().getAttribute('href'), 'https://github.com/borjamoskv', 'The third coin shows CONTINUE?');
    assert.equal(continueLink().target, '_blank');
    assert.equal(continueLink().rel, 'noopener noreferrer');
    assert.equal(continueLink().querySelector('[data-continue-count]').textContent, '9', 'The countdown starts at 9');
    galleryAudio.advance(1000);
    assert.equal(continueLink().querySelector('[data-continue-count]').textContent, '8');
    reactiveGallery.key('Enter');
    assert.equal(reactiveGallery.document.querySelectorAll('.game-over-continue').length, 1, 'More coins never stack a second link');
    assert.equal(reactiveGallery.w.NAROA_SCORE.state.silent, true, 'CONTINUE? never breaks the silence of Game Over');
    reactiveGallery.scroll(robeIndex); await reactiveGallery.flush();
    assert.equal(continueLink(), null, 'CONTINUE? leaves with the work');
    reactiveGallery.key('Enter'); reactiveGallery.key('Enter'); reactiveGallery.key('Enter');
    assert.equal(continueLink(), null, 'Coins only count on Game Over');
    reactiveGallery.scroll(gameOverIndex); await reactiveGallery.flush();
    reactiveGallery.find('[data-art-title]').click(); reactiveGallery.find('[data-art-title]').click(); reactiveGallery.find('[data-art-title]').click();
    assert.ok(continueLink(), 'Three taps on the title work as coins on touch screens');
    galleryAudio.advance(11000); await reactiveGallery.flush();
    assert.equal(continueLink(), null, 'When the countdown runs out the link goes and the loop returns to the origin');
    reactiveGallery.scroll(gameOverIndex); await reactiveGallery.flush();
    reactiveGallery.scroll(robeIndex); await reactiveGallery.flush();
    assert.equal(reactiveGallery.w.NAROA_SCORE.state.silent, false, 'Leaving Game Over restores it');
  }
  assert.equal(galleryAudio.requests.length, 0, 'No artwork triggers an audio download');
  reactiveGallery.click('[data-sound]'); galleryAudio.advance(6000); reactiveGallery.dom.window.close();
  // The soundtrack follows the visitor's scroll: a fast scroll hurries it, a slow stroll settles it, stillness returns it to 96.
  const paceAudio = audioBoundary(), paced = create('/obra/rockagipsy/', false, { width: 1024, height: 768 }, paceAudio); await paced.flush();
  const pacedScore = paced.w.NAROA_SCORE, pacedSound = paced.w.NAROA_SOUND;
  // Each step is 0.9 s of camera frames on the audio clock, then one real turn of the engine's own scheduler.
  const perform = async (audio, score, seconds, eachFrame = () => {}) => {
    for (let step = 0; step < seconds / .9; step++) {
      for (let f = 0; f < 56; f++) { audio.now += 16; eachFrame(); }
      await wait(70);
    }
    return score.state.tempo;
  };
  const trailAudio = audioBoundary(), trail = create('/obra/marilyn-rocks/', false, undefined, trailAudio);
  await trail.flush();
  trail.click('[data-sound]'); await trail.flush();
  const trailScore = trail.w.NAROA_SCORE, trailSound = trail.w.NAROA_SOUND;
  const galleryFrame = state => trailSound.frame({ gallery: true, mode: 'V', velocity: 0, ...state });
  galleryFrame({ slug: 'marilyn-rocks', phase: 'hold', resting: true });
  await perform(trailAudio, trailScore, 1.8, () => galleryFrame({ slug: 'rara-avis', phase: 'transition', velocity: .24 }));
  assert.ok(trailScore.state.intensity > .35 && trailScore.state.intensity < .46, 'A slow gallery passage leaves a light melody');
  galleryFrame({ slug: 'rara-avis', phase: 'hold', resting: true });
  await perform(trailAudio, trailScore, 1.8);
  assert.ok(trailScore.state.intensity >= .50 && trailScore.state.intensity <= .53, 'Arriving holds a light phrase briefly');
  await perform(trailAudio, trailScore, 7.2);
  assert.equal(trailScore.state.intensity, .31, 'The arrival phrase expires on its own');
  galleryFrame({ slug: 'rockagipsy', phase: 'hold', resting: true, velocity: 90 });
  await perform(trailAudio, trailScore, 1.8);
  assert.equal(trailScore.state.intensity, .31, 'A direct catalogue jump does not start an arrival phrase');
  trail.click('[data-sound]'); trailAudio.advance(6000); trail.dom.window.close();
  const report = state => () => pacedSound.frame(state);
  pacedSound.frame({ slug: 'rockagipsy', mode: 'V', velocity: 4 });
  assert.equal(paceAudio.contexts.length, 0, 'Scrolling with the sound off creates no audio');
  paced.click('[data-sound]'); await paced.flush();
  assert.equal(pacedScore.bpm, 96); assert.equal(pacedScore.state.tempo, 96, 'The piece starts at its base tempo');
  // Every month has its own complete piece; switching restarts from its opening bars and keeps playing.
  for (let month = 0; month < 12; month++) {
    assert.equal(pacedScore.setMonth(month), MONTH_TITLES[month]);
    const opening = pacedScore.state, notesSoFar = paceAudio.oscillators.length;
    assert.ok(opening.title === MONTH_TITLES[month] && opening.month === month && opening.bars === 37 && opening.section === 'Entrada', MONTH_TITLES[month] + ' is a complete piece');
    await perform(paceAudio, pacedScore, .9);
    assert.ok(paceAudio.oscillators.length > notesSoFar, MONTH_TITLES[month] + ' schedules its own notes');
  }
  assert.equal(paced.w.NAROA_SOUND.getActiveMelodyInfo().name, 'Abendua', 'The menu names the piece that is playing');
  // The written music: playable ranges, real cadences and a decorated return.
  for (let month = 0; month < 12; month++) {
    const sheet = pacedScore.sheet(month), name = MONTH_TITLES[month];
    const melody = sheet.flatMap(bar => bar.rh.map(note => note[1])), bass = sheet.flatMap(bar => bar.lh.filter(n => n != null));
    assert.ok(melody.every(Number.isInteger) && bass.every(Number.isInteger), name + ' only writes real keys');
    assert.ok(Math.min(...melody) >= 60 && Math.max(...melody) <= 84 && Math.min(...bass) >= 31, name + ' stays in a singing range over a bass that is not mud');
    sheet.forEach(bar => bar.rh.forEach(([at, , length], i) => {
      assert.ok(at >= 0 && at + length <= 8 && (!bar.rh[i + 1] || bar.rh[i + 1][0] >= at + length), name + ' keeps every note inside its bar and the hand never overlaps itself');
    }));
    // Second voice, heard with a fast scroll: under long notes of the bridge and the return, a third or a fourth
    // below the melody, never rubbing a semitone against the left hand's chord.
    const voiced = sheet.filter(bar => bar.second);
    assert.ok(voiced.some(bar => bar.section === 'B') && voiced.some(bar => bar.section === 'A · regreso') && voiced.every(bar => bar.section === 'B' || bar.section === 'A · regreso'), name + ' adds a second voice only to the bridge and the return');
    voiced.forEach(bar => {
      const chord = new Set(bar.lh.slice(0, 7).filter(n => n != null).map(n => n % 12));
      bar.second.forEach((under, i) => {
        if (under == null) return;
        const gap = bar.rh[i][1] - under;
        assert.ok(gap >= 3 && gap <= 5, name + ' sings its second voice a third or a fourth below');
        const pc = under % 12;
        assert.ok(chord.has(pc) || ![...chord].some(tone => (pc - tone + 12) % 12 === 1 || (tone - pc + 12) % 12 === 1), name + ' second voice never rubs the chord');
      });
    });
    if (month !== 3) {
      const count = section => sheet.filter(bar => bar.section === section).reduce((sum, bar) => sum + bar.rh.length, 0);
      assert.ok(count('A · regreso') > count('A'), name + ' decorates its melody when the theme returns');
    }
  }
  // No month is written in minor any more: the three that were open on a major chord and close on a real dominant.
  [[0, 'A flat', 0, 7], [9, 'B', 3, 10], [10, 'G', 11, 6]].forEach(([month, key, third, leading]) => {
    const verse = pacedScore.sheet(month).filter(bar => bar.section === 'A');
    assert.ok(verse[0].lh.some(n => n != null && n % 12 === third), MONTH_TITLES[month] + ' opens on a major chord (' + key + ' major)');
    assert.ok(verse[7].lh.some(n => n != null && n % 12 === leading), MONTH_TITLES[month] + ' (' + key + ' major) closes its phrase on a dominant with a leading tone');
  });
  pacedScore.setMonth(3);
  assert.equal(pacedScore.state.intensity, .31, 'At rest the right hand sleeps');
  const echoAt = paceAudio.contexts[0].panners[0].positionX.value;
  assert.equal(await perform(paceAudio, pacedScore, 2.7), 96, 'Without scrolling the tempo stays at 96');
  const hurried = await perform(paceAudio, pacedScore, .9, report({ slug: 'rockagipsy', mode: 'V', velocity: 4 }));
  assert.ok(hurried > 96 && hurried < 110, 'A fast scroll speeds the piece up gradually, never in one jump');
  const fast = await perform(paceAudio, pacedScore, 4.5, report({ slug: 'rockagipsy', mode: 'V', velocity: -4 }));
  assert.ok(fast > 110 && fast <= 116, 'A sustained fast scroll, in either direction, reaches at most 116 beats per minute');
  assert.ok(pacedScore.state.intensity >= .35, 'Movement wakes the melody of the month');
  assert.notEqual(paceAudio.contexts[0].panners[0].positionX.value, echoAt, 'The echoes turn around the listener with the scroll');
  const slow = await perform(paceAudio, pacedScore, 9, report({ slug: 'rockagipsy', mode: 'V', velocity: .3 }));
  assert.ok(slow >= 84 && slow < 90, 'A slow, sustained stroll calms the piece down to no less than 84');
  assert.equal(await perform(paceAudio, pacedScore, 9), 96, 'When the scroll stops the tempo returns to 96 by itself');
  await perform(paceAudio, pacedScore, 4.5);
  assert.equal(pacedScore.state.intensity, .31, 'In stillness the melody retires and only the accompaniment remains');
  assert.equal(await perform(paceAudio, pacedScore, 2.7, report({ slug: 'rockagipsy', mode: 'V', velocity: 90 })), 96, 'A jump across the catalogue is not a gesture');
  assert.equal(await perform(paceAudio, pacedScore, 2.7, report({ slug: 'rockagipsy', mode: 'still', velocity: 4 })), 96, 'Without motion effects the tempo never reacts');
  await perform(paceAudio, pacedScore, 1.8, report({ slug: 'rockagipsy', mode: 'V', velocity: 4 }));
  pacedSound.frame({ slug: 'game-over', mode: 'V', velocity: 4 });
  assert.equal(pacedScore.state.silent, true);
  await perform(paceAudio, pacedScore, 1.8, report({ slug: 'game-over', mode: 'V', velocity: 4 }));
  const notesBeforeSilence = paceAudio.oscillators.length;
  assert.equal(await perform(paceAudio, pacedScore, 7.2, report({ slug: 'game-over', mode: 'V', velocity: 4 })), 96, 'Game Over rests at the base tempo however fast the scroll');
  assert.equal(paceAudio.oscillators.length, notesBeforeSilence, 'Game Over stays silent while the visitor scrolls');
  assert.equal(pacedScore.state.intensity, .31, 'Game Over never wakes the melody');
  pacedSound.frame({ mode: 'page', velocity: 0 });
  assert.equal(pacedScore.state.silent, true, 'A speed-only report does not break the silence');
  pacedSound.frame({ slug: 'rockagipsy', mode: 'V', velocity: 0 });
  assert.equal(pacedScore.state.silent, false);
  // The gallery camera reports its own speed: drive real scroll frames by hand to sample the music mid-gesture.
  const drive = (ui, audio, speed) => {
    const frames = [], native = ui.w.requestAnimationFrame; let top = ui.w.scrollY, clock = 1e6;
    ui.w.requestAnimationFrame = callback => frames.push(callback);
    return {
      frame() { top += ui.w.innerHeight * speed * .016; clock += 16; ui.w.scrollTo({ top }); frames.splice(0).forEach(callback => callback(clock)); },
      async release() { ui.w.requestAnimationFrame = native; frames.splice(0).forEach(callback => native(callback)); await ui.flush(); }
    };
  };
  const rush = drive(paced, paceAudio, 3.4);
  assert.ok(await perform(paceAudio, pacedScore, 2.7, rush.frame) > 100, 'Scrolling fast through the gallery hurries the soundtrack');
  await rush.release();
  assert.equal(await perform(paceAudio, pacedScore, 9), 96, 'Once the camera rests the soundtrack is back at 96');
  paced.click('[data-sound]'); await paced.flush();
  const restingNotes = paceAudio.oscillators.length;
  await perform(paceAudio, pacedScore, 1.8, report({ slug: 'rockagipsy', mode: 'V', velocity: 4 }));
  assert.equal(paceAudio.oscillators.length, restingNotes, 'With the sound off, scrolling schedules nothing');
  assert.equal(paceAudio.contexts.length, 1); paceAudio.advance(6000); paced.dom.window.close();
  const strollAudio = audioBoundary(), strolled = create('/sobre-mi/', false, { width: 1024, height: 768 }, strollAudio); await strolled.flush();
  strolled.click('[data-sound]'); await strolled.flush();
  const stroll = drive(strolled, strollAudio, .3);
  assert.ok(await perform(strollAudio, strolled.w.NAROA_SCORE, 5.4, stroll.frame) < 93, 'Strolling slowly down an editorial page calms the soundtrack');
  await stroll.release();
  strolled.click('[data-sound]'); strollAudio.advance(6000); strolled.dom.window.close();
  const calmAudio = audioBoundary(), calm = create('/obra/rockagipsy/', true, { width: 1024, height: 768 }, calmAudio); await calm.flush();
  calm.click('[data-sound]'); await calm.flush();
  const calmRush = drive(calm, calmAudio, 3.4);
  assert.equal(await perform(calmAudio, calm.w.NAROA_SCORE, 2.7, calmRush.frame), 96, 'With reduced motion a fast scroll leaves the tempo untouched');
  await calmRush.release();
  calm.click('[data-sound]'); calmAudio.advance(6000); calm.dom.window.close();
  const denied = audioBoundary(); denied.denied = true;
  const deniedMusic = create('/', true, { width: 1024, height: 768 }, denied); await deniedMusic.flush();
  deniedMusic.click('[data-sound]'); await deniedMusic.flush();
  assert.equal(deniedMusic.find('[data-sound]').getAttribute('aria-label'), 'Reproducir música');
  assert.equal(deniedMusic.find('[data-sound]').disabled, false);
  assert.equal(deniedMusic.find('[data-sound-status]').hidden, false, 'Blocked playback explains itself in plain text');
  assert.equal(denied.requests.length, 0, 'Blocked playback does not start downloading audio');
  denied.denied = false; deniedMusic.click('[data-sound]'); await deniedMusic.flush();
  assert.equal(deniedMusic.find('[data-sound]').getAttribute('aria-label'), 'Pausar música', 'Blocked playback can be retried, including with reduced motion');
  assert.equal(deniedMusic.find('[data-sound-status]').hidden, true);
  deniedMusic.click('[data-sound]'); denied.advance(6000); deniedMusic.dom.window.close();

  {
    // Blog sincronizado: una entrada nueva entra la primera; las tarjetas revisadas no se reescriben.
    const blog = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../classic/data/blog.json'), 'utf8'));
    const calls = [];
    const known = blog.posts.map(post => ({ ID: post.id, date: `${post.date}T10:00:00+02:00`, title: post.title, URL: post.url, excerpt: '<p>Extracto automático que no debe sustituir al texto elegido [&hellip;]</p>' }));
    const fresh = { ID: 999999, date: '2031-01-02T00:30:00+01:00', title: 'Entrada &#8220;nueva&#8221;', URL: 'https://naroagutierrez.wordpress.com/2031/01/02/entrada-nueva/', excerpt: '<p>Texto  nuevo [&hellip;]</p>', featured_image: 'https://example.com/wp-content/uploads/ajena.jpg' };
    const blogFetch = async url => { calls.push(url); return { ok: true, json: async () => ({ found: blog.total + 1, posts: [...known.slice(0, 5), fresh] }) }; };
    const synced = create('/cuaderno/', false, undefined, null, null, false, blogFetch); await synced.flush(); await synced.flush();
    const cards = Array.from(synced.document.querySelectorAll('[data-notebook-entry]'));
    assert.equal(calls.length, 1, 'The blog is checked once on load');
    assert.equal(calls[0], blog.api);
    assert.deepEqual(cards.map(card => Number(card.dataset.postId)), [999999, ...blog.posts.slice(0, 5).map(post => post.id)], 'A new post enters first and the grid keeps six cards');
    assert.equal(cards[0].querySelector('h3').textContent, 'Entrada “nueva” ↗');
    assert.equal(cards[0].querySelector('time').getAttribute('datetime'), '2031-01-02');
    assert.equal(cards[0].querySelector('time').textContent, '2 de enero de 2031', 'The date is the one written in the blog, not shifted to UTC');
    assert.equal(cards[0].querySelector('.notebook-summary').textContent, 'Texto nuevo…');
    assert.equal(cards[0].querySelector('img'), null, 'Images from other hosts are never inserted');
    assert.equal(cards[1].querySelector('.notebook-summary').textContent, blog.posts[0].summary, 'Curated summaries survive the sync');
    assert.ok(cards[1].querySelector('.notebook-photo img').getAttribute('src').startsWith('/immersive/media/'), 'Curated cards keep their local poster');
    assert.equal(synced.document.querySelectorAll('[data-notebook-latest]').length, 1);
    assert.equal(cards[0].querySelector('.eyebrow').firstChild, synced.find('[data-notebook-latest]'), 'The "latest post" label moves to the new first card');
    const syncedEncounters = new Set(JSON.parse(fs.readFileSync(path.resolve(__dirname, '../classic/data/exhibitions.json'), 'utf8')).exhibitions.map(item => String(item.id)));
    assert.equal(synced.find('[data-notebook-status]').dataset.state, 'new');
    assert.equal(synced.find('[data-notebook-status-text]').textContent, `1 entrada nueva · ${blog.total + 1} entradas · la última, del 2 de enero de 2031`);
    const displaced = blog.posts[5], displacedYear = synced.find('[data-notebook-years] .notebook-year');
    assert.equal(synced.document.querySelector(`[data-notebook-entry][data-post-id="${displaced.id}"]`), null);
    assert.equal(displacedYear.querySelector('.notebook-year-number').textContent, displaced.date.slice(0, 4), 'The post that leaves the grid joins the archive under its year');
    assert.equal(displacedYear.querySelector('li a').getAttribute('href'), displaced.url);
    assert.equal(displacedYear.querySelector('li a').textContent, `${displaced.title} ↗`);
    assert.equal(displacedYear.querySelector('li .notebook-encounter')?.getAttribute('href') || null, syncedEncounters.has(String(displaced.id)) ? `/trayectoria/#encuentro-${displaced.id}` : null, 'In the archive the post keeps its link to Trayectoria');
    assert.equal(displacedYear.querySelector('li time').getAttribute('datetime'), displaced.date);
    assert.equal(displacedYear.querySelector('.notebook-year-count').textContent, '1 entrada');
    assert.equal(synced.document.querySelectorAll('.notebook-year li a:not(.notebook-encounter)').length, blog.archive.length + 1);
    synced.document.dispatchEvent(new synced.w.Event('visibilitychange')); await synced.flush();
    assert.equal(calls.length, 1, 'Coming back to the tab does not query the blog again right away');
    synced.dom.window.close();
  }

  for (const route of ['/sobre-mi/', '/trayectoria/', '/cuaderno/', '/retratos-por-encargo-bilbao/']) {
    const page = create(route); await page.flush(); page.click('[data-open-menu]'); await page.flush();
    assert.equal(page.find('#menu-dialog').open, true);
    assert.equal(page.find('[data-menu-item][aria-current]').getAttribute('href'), route === '/trayectoria/' ? '/sobre-mi/' : route, 'The menu identifies the current editorial section (Trayectoria belongs to Naroa)');
    page.click('#menu-dialog [data-close-dialog]');
    const reveals = Array.from(page.document.querySelectorAll('.motion-reveal'));
    assert.ok(reveals.length, 'Editorial content participates in viewport reveals');
    page.observers.forEach(observer => observer.callback(Array.from(observer.targets, target => ({ target, isIntersecting: true }))));
    assert.ok(reveals.every(el => el.classList.contains('is-revealed')), 'Visible editorial content is revealed');
    const sharedPages = []; page.w.open = url => { sharedPages.push(decodeURIComponent(url)); return null; };
    page.click('.site-footer [data-share-network="x"]');
    assert.ok(sharedPages.length === 1 && sharedPages[0].includes('url=https://portfolio.test' + route + '&') && !sharedPages[0].includes('/obra/'), 'An editorial page shares itself, never a stray artwork');
    assert.ok(sharedPages[0].endsWith('Naroa Gutiérrez Gil'), 'A shared page keeps the artist name in its text');
    if (route === '/sobre-mi/') {
      assert.ok(page.find('[data-kintsugi-editorial]'), 'Sobre mí includes Kintsugi editorial scroll container');
      assert.ok(page.find('.kintsugi-seam-svg'), 'Sobre mí injects SVG golden Kintsugi seam');
      assert.equal(page.document.querySelectorAll('[data-hand-margin]').length, 4, 'Sobre mí includes 4 first-person handwritten margin notes');
      assert.equal(page.document.querySelectorAll('.kintsugi-shard--top').length, 4, 'Sobre mí splits chapters into upper tectonic shards');
      assert.equal(page.document.querySelectorAll('.kintsugi-shard--bottom').length, 4, 'Sobre mí splits chapters into lower tectonic shards');
      assert.equal(page.document.querySelectorAll('.kintsugi-chasm-crack').length, 4, 'Sobre mí injects liquid gold SVG cracks inside every chasm');
      assert.ok(page.find('[data-reverse-portrait]'), 'Sobre mí includes Reverse Portrait diagnostic section');
      assert.ok(page.w.NAROA_ABOUT_SCROLL, 'NAROA_ABOUT_SCROLL API exposed on window');
      const scrollState = page.w.NAROA_ABOUT_SCROLL.triggerSampleScroll(1400);
      assert.equal(scrollState.backend, 'kintsugi-tectonic-fracture-v8', 'Sobre mí uses V8 tectonic fracture + golden suture scroll backend');
      assert.equal(scrollState.fractureStates.espejo, 'sutured', 'Scrolling past chapter sutures the tectonic fracture with liquid gold');
      assert.ok(scrollState.dwellChapters.espejo >= 12, 'Reverse portrait tracks chapter dwell telemetry');
      assert.ok(page.find('[data-gaze-work]').textContent.includes('Rara Avis'), 'Reverse portrait updates mirror artwork from scroll dwell');
      assert.ok(page.find('[data-gaze-summary]').textContent.startsWith('«Gracias por brindarme reflejo') && page.find('[data-gaze-detail]').textContent.startsWith('«Esbozar una sonrisa'), 'The reverse portrait never overwrites the words of Naroa');
      assert.equal(page.find('[data-gaze-reading]').textContent, 'Donde más te has detenido: «La propia mirada».', 'The reading names the chapter the visitor dwelt on');
      assert.ok(!page.find('[data-gaze-metrics]').hidden && !page.find('[data-gaze-cta]').hidden, 'A measured reading reveals its notes and its commission link');
      assert.ok(page.find('[data-gaze-element]').textContent.includes('Pastel Conté'), 'The mirror artwork shows its catalogued technique, not an invented one');
      assert.ok(page.find('.artist-brief h2') && page.find('.artist-brief .artist-facts a[href="/trayectoria/"]'), 'Sobre mí opens by saying in prose and facts who Naroa is');
      assert.ok(page.find('.artist-closing a[href="/retratos-por-encargo-bilbao/"]') && page.find('.artist-closing a[href^="mailto:"]'), 'Sobre mí closes with a way to commission and to write');
      const noteSources = Array.from(page.document.querySelectorAll('.kintsugi-chasm-spark'), el => el.textContent);
      assert.ok(noteSources.length === 4 && noteSources.every(text => /· 20\d\d$/.test(text)), 'Every handwritten note names the blog entry and year it comes from');
      assert.ok(!page.find('main').textContent.includes('Mandar el arte a paseo'), 'No quotation that the blog does not contain');
      assert.equal(page.find('.site-nav nav>a[aria-current="page"]').getAttribute('href'), '/sobre-mi/', 'The visible navigation marks the current page');
    }
    if (route === '/trayectoria/') { page.click('[data-year="2026"]'); assert.equal(page.document.querySelectorAll('[data-exhibition-year]:not([hidden])').length, 3);
      assert.equal(page.document.querySelectorAll('[data-timeline-year]:not([hidden])').length, 1, 'Only the year marker with visible entries remains');
      assert.equal(page.document.querySelectorAll('[data-exhibition-year]:not([data-wall])').length, 0, 'Every encounter names its background wall');
      const cromoSlugs = Array.from(page.document.querySelectorAll('.timeline-cromo[data-cromo-slug]'), el => el.dataset.cromoSlug);
      assert.equal(new Set(cromoSlugs).size, cromoSlugs.length, 'No artwork is repeated across encounters');
      assert.equal(page.document.querySelectorAll('.career-wall [data-wall-layer].is-on').length, 1, 'Exactly one wall texture is shown at a time');
      assert.equal(page.find('[data-wall-year]').textContent, '2026', 'The giant background year follows the encounter on screen');
      assert.equal(page.find('.career-wall').getAttribute('aria-hidden'), 'true', 'The parallax wall is decorative');
      page.click('[data-career-kind="group"]');
      assert.equal(page.document.querySelectorAll('[data-exhibition-year]:not([hidden])').length, 2, 'Year and kind filters combine');
      assert.equal(page.find('[data-career-kind="group"]').getAttribute('aria-pressed'), 'true');
      page.click('[data-year="all"]');
      assert.equal(page.document.querySelectorAll('[data-exhibition-kind="group"]:not([hidden])').length, 7, 'Kind filter alone lists every group show');
      assert.equal(page.document.querySelectorAll('[data-exhibition-kind="solo"]:not([hidden])').length, 0);
      page.click('[data-career-kind="all"]');
      assert.equal(page.document.querySelectorAll('[data-exhibition-year]:not([hidden])').length, page.document.querySelectorAll('[data-exhibition-year]').length); }
    if (route === '/cuaderno/') {
      const blog = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../classic/data/blog.json'), 'utf8'));
      assert.equal(page.document.querySelectorAll('.notebook-posts article').length, 6);
      assert.deepEqual(Array.from(page.document.querySelectorAll('[data-notebook-entry]'), card => Number(card.dataset.postId)), blog.posts.map(post => post.id), 'Blog cards follow blog.json order');
      assert.equal(page.document.querySelectorAll('.notebook-year li a:not(.notebook-encounter)').length, blog.archive.length, 'The archive links every older post');
      assert.equal(page.document.querySelectorAll('.notebook-year[open]').length, 1, 'Only the most recent archive year starts open');
      assert.ok(page.find('[data-notebook-status-text]').textContent.startsWith(`${blog.total} entradas desde `), 'The status line counts the whole blog');
      assert.equal(page.find('[data-notebook-status]').dataset.state, undefined, 'Without network the status stays as built');
      assert.equal(page.find('[data-notebook-latest]').closest('[data-notebook-entry]'), page.find('[data-notebook-entry]'), 'The "latest post" label sits on the first card');
      // Blog → Trayectoria: cada entrada con encuentro lo enlaza, y el ancla existe en la otra página.
      const encounters = new Set(JSON.parse(fs.readFileSync(path.resolve(__dirname, '../classic/data/exhibitions.json'), 'utf8')).exhibitions.map(item => String(item.id)));
      const linked = [...blog.posts, ...blog.archive].filter(post => encounters.has(String(post.id)));
      assert.ok(linked.length >= 10, 'Most encounters in Trayectoria come from a blog post');
      assert.deepEqual(Array.from(page.document.querySelectorAll('.notebook-posts .notebook-encounter,.notebook-year .notebook-encounter'), link => link.getAttribute('href')), linked.map(post => `/trayectoria/#encuentro-${post.id}`), 'Posts with an encounter link to it in Trayectoria');
      const careerHtml = fs.readFileSync(path.join(output, 'trayectoria/index.html'), 'utf8');
      linked.forEach(post => assert.ok(careerHtml.includes(`id="encuentro-${post.id}"`), `Trayectoria has an anchor for encounter ${post.id}`));
      // Prensa: una tarjeta por nota de prensa.json, de la más reciente a la más antigua, con el titular del medio sin traducir y el enlace a su fuente.
      const press = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../classic/data/prensa.json'), 'utf8')).notes;
      const pressCards = Array.from(page.document.querySelectorAll('#prensa [data-press-note]'));
      assert.ok(press.length >= 1 && pressCards.length === press.length, 'Every press note has its card');
      // Primero lo que la prensa contó y después el índice de agendas, cada parte de la más reciente a la más antigua.
      const newest = notes => [...notes].sort((a, b) => b.date.localeCompare(a.date)).map(note => `prensa-${note.id}`);
      assert.deepEqual(pressCards.map(card => card.id), [...newest(press.filter(note => note.kind !== 'agenda')), ...newest(press.filter(note => note.kind === 'agenda'))], 'Press pieces first, then the listings, each from newest to oldest');
      assert.equal(page.document.querySelectorAll('#prensa .press-piece').length, press.filter(note => note.kind !== 'agenda').length, 'What the press wrote goes in clippings');
      pressCards.forEach(card => { const link = card.querySelector('a.text-link'); assert.ok(link.getAttribute('aria-label').startsWith(card.classList.contains('press-piece') ? link.textContent.replace(/ ↗$/, '') : 'Leer'), `${card.id}: the accessible name starts with what is visible`); });
      press.forEach(note => {
        const card = page.document.getElementById(`prensa-${note.id}`);
        assert.equal(card.querySelector('h3').textContent, note.title, `${note.id} keeps the outlet's headline`);
        assert.equal(card.querySelector('h3').getAttribute('translate'), 'no', 'Headlines are not translated');
        assert.equal(card.querySelector('h3').getAttribute('lang'), note.lang || 'es', `${note.id} says which language its headline is in`);
        if (note.date_kind === 'event') assert.equal(card.querySelector('time').getAttribute('datetime'), note.date.slice(0, 7), `${note.id} gives only the month when the date is the show's`);
        assert.ok(/^https:\/\//.test(note.url) && card.querySelector('a.text-link').getAttribute('href') === note.url, `${note.id} links to its source`);
        assert.equal(card.querySelector('.notebook-encounter')?.getAttribute('href') || null, encounters.has(String(note.encounter)) ? `/trayectoria/#encuentro-${note.encounter}` : null, `${note.id} links to its encounter when there is one`);
        if (encounters.has(String(note.encounter))) assert.ok(careerHtml.includes(`id="encuentro-${note.encounter}"`), `Trayectoria has an anchor for encounter ${note.encounter}`);
      });
      // Buscador del archivo: todas las palabras, sin tildes ni mayúsculas; al borrar, todo vuelve a su sitio.
      const search = page.find('[data-notebook-search-input]'), searchCount = page.find('[data-notebook-search-count]');
      const fold = text => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
      const type = value => { search.value = value; search.dispatchEvent(new page.w.Event('input', { bubbles: true })); };
      const shownItems = () => Array.from(page.document.querySelectorAll('.notebook-year li')).filter(item => !item.hidden && !item.closest('.notebook-year').hidden);
      assert.equal(page.find('[data-notebook-search]').hidden, false, 'The archive search appears once the script can run it');
      const expected = blog.archive.filter(post => ['walking', 'gallery', '2016'].every(word => fold(`${post.title} ${post.date}`).includes(word)));
      assert.ok(expected.length >= 2 && expected.length < blog.archive.length);
      type('  WALKING gallery 2016 ');
      assert.deepEqual(shownItems().map(item => item.querySelector('a').getAttribute('href')), expected.map(post => post.url), 'Search keeps only the posts with every word');
      assert.equal(searchCount.textContent, `${expected.length} de ${blog.archive.length} entradas`);
      assert.deepEqual(Array.from(page.document.querySelectorAll('.notebook-year:not([hidden])'), year => year.querySelector('.notebook-year-number').textContent), ['2016']);
      assert.ok(page.find('.notebook-year:not([hidden])').open, 'Years with results open while searching');
      type('colectiva');
      assert.ok(page.document.querySelectorAll('.notebook-year[open]:not([hidden])').length > 1, 'Several years can be open during a search');
      assert.ok(shownItems().every(item => fold(item.textContent).includes('colectiva')));
      assert.ok(shownItems().some(item => /Colectiva/.test(item.textContent)), 'Search ignores case');
      type('exposicion');
      assert.ok(shownItems().some(item => /Exposición/.test(item.textContent)), 'Search ignores accents');
      type('zzzz');
      assert.equal(shownItems().length, 0); assert.equal(searchCount.textContent, 'Ninguna entrada con esas palabras');
      search.dispatchEvent(new page.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      assert.equal(search.value, ''); assert.equal(searchCount.textContent, '');
      assert.equal(shownItems().length, blog.archive.length, 'Clearing the search restores the whole archive');
      assert.equal(page.document.querySelectorAll('.notebook-year[open]').length, 1, 'and the single open year');
      assert.equal(page.document.querySelectorAll('.notebook-year[name="notebook-archive"]').length, page.document.querySelectorAll('.notebook-year').length);
    }
    if (route === '/retratos-por-encargo-bilbao/') {
      assert.equal(page.document.querySelectorAll('.commission-example').length, 4, 'Commissions landing displays 4 monumental artworks');
      assert.equal(page.document.querySelectorAll('.commission-detail-pip').length, 4, 'Every commission artwork has a macro detail PIP');
      assert.ok(page.find('.commission-horizontal-progress'), 'Commissions includes horizontal progress bar');
      assert.ok(page.find('.closing a[href^="https://wa.me/"]'), 'Commissions landing includes direct WhatsApp CTA');
      assert.ok(page.w.NAROA_COMMISSION_HORIZONTAL, 'NAROA_COMMISSION_HORIZONTAL horizontal parallax engine exposed on window');
      assert.equal(page.document.querySelectorAll('[data-commission-actor]').length, 5, 'Commissions mounts 5 real photographic cutout actors across the horizontal bridges');
      const b0 = page.w.NAROA_COMMISSION_HORIZONTAL.scrollToProgress(0.125);
      assert.equal(b0.activeBridge, 'jaio-amy', 'First horizontal bridge activates Custom Jaio -> Amy Rocks button transition');
      assert.ok(Number(page.find('[data-commission-actor="jaio-button"]').style.opacity) > 0.8, 'Jaio sewn red button cutout is visible mid-flight');
      page.w.NAROA_COMMISSION_HORIZONTAL.scrollToProgress(0.0);
      const b0Vaiven = page.w.NAROA_COMMISSION_HORIZONTAL.scrollToProgress(0.125);
      assert.equal(b0Vaiven.bridgeCounts['jaio-amy'], 2, 'Scrolling back and forth across Custom Jaio -> Amy Rocks increments vaivén counter');
      const b1 = page.w.NAROA_COMMISSION_HORIZONTAL.scrollToProgress(0.375);
      assert.equal(b1.activeBridge, 'amy-amor', 'Second horizontal bridge activates Amy Rocks -> Amor en Conserva paper roses transition');
      assert.ok(Number(page.find('[data-commission-actor="amor-purple-rose"]').style.opacity) > 0.8, 'Purple paper rose cutout floats across Amy -> Amor bridge');
      assert.ok(Number(page.find('[data-commission-actor="amor-red-rose"]').style.opacity) > 0.7, 'Crimson paper rose cutout floats across Amy -> Amor bridge');
      const b2 = page.w.NAROA_COMMISSION_HORIZONTAL.scrollToProgress(0.625);
      assert.equal(b2.activeBridge, 'amor-rara', 'Third horizontal bridge activates Amor en Conserva -> Rara Avis white Calla lily transition');
      assert.ok(Number(page.find('[data-commission-actor="amor-calla"]').style.opacity) > 0.8, 'White Calla lily cutout arcs toward Rara Avis');
      const b3 = page.w.NAROA_COMMISSION_HORIZONTAL.scrollToProgress(0.875);
      assert.equal(b3.activeBridge, 'rara-closing', 'Fourth horizontal bridge activates Rara Avis -> Closing iridescent peacock feather transition');
      assert.ok(Number(page.find('[data-commission-actor="rara-peacock"]').style.opacity) > 0.8, 'Iridescent peacock feather cutout floats into closing stage');
      const hParallax = page.w.NAROA_COMMISSION_HORIZONTAL.scrollToProgress(0.5);
      assert.equal(hParallax.backend, 'substep-horizontal-parallax-v1', 'Commissions uses substep horizontal parallax backend');
      assert.ok(hParallax.translateX < 0, 'Scrolling advances horizontal parallax track');
      assert.equal(hParallax.hasDetailPips, 4, 'Telemetry reports 4 detail pips active in horizontal parallax');
      assert.equal(hParallax.cutoutActors, 5, 'Telemetry reports 5 real photographic cutout actors');
      assert.equal(hParallax.dots, 5, 'Horizontal progress dock includes 5 dots covering 4 works + closing stage');
      assert.equal(page.document.querySelectorAll('.commission-support-tag').length, 4, 'Every commission showcase card displays its tactile material badge');
      assert.equal(page.document.querySelectorAll('.commission-seed-btn[data-pick-support]').length, 4, 'Every commission showcase card includes a direct material-seed CTA to #configurador');
      assert.ok(page.find('#cfg-preview').textContent.includes('Aún no sé en qué soporte') && !/tela vaquera/.test(page.find('#cfg-preview').textContent), 'The draft starts without a material the visitor did not choose');
      page.click('.commission-seed-btn[data-pick-support="Pizarra natural rústica"]');
      assert.equal(page.w.NAROA_COMMISSION.getState().selectedSupport, 'Pizarra natural rústica', 'Clicking showcase material seed button pre-selects support in #configurador');
      assert.ok(page.find('#cfg-swatch-cutout').getAttribute('src').includes('commission-amor-red-rose.webp'), 'Order card swatch updates to match selected support');
      assert.equal(page.document.querySelectorAll('.enc-sentence [data-cfg-cycle]').length, 3, 'The commission sentence exposes three tappable words (who, material, timing)');
      assert.equal(page.find('[data-cfg-cycle="support"]').textContent, 'pizarra natural', 'The sentence word follows a material picked from the showcase');
      page.click('[data-cfg-cycle="support"]');
      assert.equal(page.w.NAROA_COMMISSION.getState().selectedSupport, 'Caja personalizada u objeto', 'Tapping the material word advances to the next support');
      assert.equal(page.find('[data-cfg-cycle="support"]').textContent, 'una lata de conserva', 'The tapped word is rewritten inside the sentence');
      assert.ok(page.find('#cfg-motif').options.length >= 9 && page.find('#cfg-support').options.length >= 10 && page.find('#cfg-timing').options.length >= 5, 'Each word of the sentence offers a generous set of options');
      for (let i = 0; i < page.find('#cfg-timing').options.length; i++) page.click('[data-cfg-cycle="timing"]');
      assert.equal(page.w.NAROA_COMMISSION.getState().selectedTiming, '', 'Tapping past the last option wraps back to the open date');
      page.find('[data-cfg-cycle="timing"]').dispatchEvent(new page.w.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
      assert.equal(page.w.NAROA_COMMISSION.getState().selectedTiming, 'Navidad o Reyes', 'The left arrow walks the options backwards');
      assert.ok(page.find('.enc-hint').textContent.includes(`${page.find('#cfg-timing').options.length} de ${page.find('#cfg-timing').options.length}`), 'The hint says where you are among the options');
      page.find('[data-cfg-cycle="timing"]').dispatchEvent(new page.w.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
      for (const support of ['Lienzo', 'Plato de madera', 'Caja de madera', 'Rodaja de árbol', 'Un objeto tuyo']) {
        assert.ok(Array.from(page.find('#cfg-support').options).some(option => option.value === support), `${support} can be chosen as a support`);
      }
      page.find('[data-cfg-cycle="motif"]').dispatchEvent(new page.w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      assert.equal(page.w.NAROA_COMMISSION.getState().selectedMotif, 'Pareja o familia', 'Sentence words respond to the keyboard');
      const shownSentence = sentence => { const clone = sentence.cloneNode(true); clone.querySelectorAll('[hidden]').forEach(node => node.remove()); return clone.textContent.replace(/\s+/g, ' ').trim(); };
      assert.ok(page.find('#cfg-preview').textContent.startsWith(shownSentence(page.find('.enc-sentence'))) && page.find('#cfg-preview').textContent.includes('una lata de conserva') && page.find('#cfg-preview').textContent.includes('de mi pareja o mi familia'), 'The WhatsApp draft is the sentence on screen, word for word');
      assert.ok(!page.find('#cfg-preview').textContent.includes('tela vaquera'), 'A chosen material replaces the unanswered one');
      assert.ok(!/Costuras Vivas|con plazo|Pareja o familia|Caja personalizada/.test(page.find('#cfg-preview').textContent), 'The draft carries no form labels the visitor never read');
      page.w.NAROA_COMMISSION.setNote('Canción de Robe y entradas del concierto');
      assert.ok(page.find('#cfg-preview').textContent.includes('Canción de Robe y entradas del concierto'), 'Personal story note is interpolated live into the handwritten order preview');
      assert.ok(decodeURIComponent(page.find('#cfg-whatsapp-btn').getAttribute('href')).includes('Canción de Robe'), 'Personal story note is encoded into the WhatsApp CTA URL');
      assert.ok(page.find('[data-atelier-mobile-cta]'), 'Sticky mobile commission CTA bar is mounted in DOM');
      page.click('#cfg-copy-btn');
      await page.flush();
      assert.ok(page.w.NAROA_COMMISSION.getState().lastCopiedMessage.startsWith('Naroa, quiero un retrato') && page.w.NAROA_COMMISSION.getState().lastCopiedMessage.includes('Canción de Robe y entradas del concierto.'), 'Copy button captures the sentence and the note');
      assert.equal(new URL(page.find('#cfg-email-btn').href).searchParams.get('subject'), 'Encargo de retrato', 'The email subject comes from the HTML, not from a script literal');
      assert.ok(page.w.NAROA_ATTRIBUTION, 'First-party attribution telemetry exposed on window');
      assert.ok(page.w.WebMCP, 'WebMCP interface exposed on window');
      const catalogResults = await page.w.WebMCP.callTool('search_catalogue', { query: 'pizarra' });
      assert.ok(catalogResults.length > 0, 'WebMCP search_catalogue returns matches');
      const amyDetails = await page.w.WebMCP.callTool('get_artwork_details', { slug: 'amy-rocks' });
      assert.equal(amyDetails.slug, 'amy-rocks', 'WebMCP get_artwork_details returns target artwork');
      const configInquiry = await page.w.WebMCP.callTool('configure_commission_inquiry', { support: 'Pizarra natural rústica', motif: 'Retrato individual', note: 'Boda en Getxo' });
      assert.ok(configInquiry.whatsapp_url.includes('wa.me'), 'WebMCP configure_commission_inquiry generates valid WhatsApp URL');
      assert.equal(configInquiry.note, 'Boda en Getxo', 'WebMCP configure_commission_inquiry preserves custom note');
      const faqReply = await page.w.WebMCP.callTool('answer_commission_faq', { topic: 'precios' });
      assert.ok(faqReply.answer.includes('Presupuesto cerrado'), 'WebMCP answer_commission_faq resolves pricing intent in O(1)');
      const artistProfile = await page.w.WebMCP.callTool('get_artist_profile');
      assert.equal(artistProfile.name, 'Naroa Gutiérrez Gil', 'WebMCP get_artist_profile returns artist name');
      assert.equal(artistProfile.entity_id, 'https://naroagutierrezgil.com/#artist', 'WebMCP get_artist_profile returns canonical entity ID');
      assert.equal(artistProfile.studio_id, 'https://naroagutierrezgil.com/#studio', 'WebMCP get_artist_profile returns canonical studio ID');
      assert.ok(page.find('[data-fluid-canvas]'), 'Navier-Stokes FBO fluid canvas is mounted');
      assert.ok(page.w.NAROA_FLUID, 'NAROA_FLUID Eulerian solver API is exposed on window');
      page.w.NAROA_FLUID.pulseCenter();
      const fluidTelemetry = page.w.NAROA_FLUID.getState();
      assert.equal(fluidTelemetry.backend, 'eulerian-fbo-pingpong', 'Fluid engine uses Eulerian FBO Ping-Pong backend');
      assert.ok(fluidTelemetry.splatCount >= 2, 'Fluid splat impulses increment splatCount');
      assert.ok(fluidTelemetry.kineticEnergy > 0, 'Fluid splat injects positive kinetic energy and vorticity');

      assert.ok(page.find('[data-portal-canvas]'), 'Secondary RenderTarget Portal Scrollytelling canvas is mounted');
      assert.ok(page.w.NAROA_SPLINE_PORTAL, 'NAROA_SPLINE_PORTAL 3D Catmull-Rom spline rig API is exposed on window');
      page.w.NAROA_SPLINE_PORTAL.pushWheel(180, 0);
      await page.flush();
      const splineTelemetry = page.w.NAROA_SPLINE_PORTAL.getState();
      assert.equal(splineTelemetry.backend, 'catmull-rom-3d-portal-fbo', 'Spline portal engine uses Catmull-Rom 3D + Portal FBO backend');
      assert.equal(splineTelemetry.waypointCount, works.length, 'Catmull-Rom 3D spline covers all resonance chambers');
      assert.ok(splineTelemetry.u > 0, 'Wheel impulse advances camera rig along the 3D Catmull-Rom spline');
      const midPose = page.w.NAROA_SPLINE_PORTAL.evaluateAt(0.015);
      assert.ok(typeof midPose.axisInversion === 'number' && typeof midPose.portalAperture === 'number', 'Spline evaluation computes axis inversion and portal aperture');
      assert.ok(page.find('[data-liquid-lens]'), 'Liquid Glass IOR refractive lens is mounted');
      assert.ok(page.w.NAROA_LIQUID_LENS, 'NAROA_LIQUID_LENS API exposed on window');
    }
    page.dom.window.close();
  }

  // Verificar #9 Iluminación Táctil Especular (V1 BRDF) + V2 Fonógrafo de Pizarra + V3 Stencil Wall + V5 Audio-Vinyl Loop 6s + Giro Atómico 720º en El Armigo Atómico (Obra 25/85)
  {
    const armigoPage = create('/obra/el-armigo-atomico/', false, { width: 1280, height: 800 }, null, 'on');
    await armigoPage.flush();
    assert.ok(armigoPage.w.NAROA_RELIEF, 'NAROA_RELIEF 2.5D normal-mapped specular lighting API exposed');
    armigoPage.w.NAROA_RELIEF.update(0.75, 0.25, 0.9);
    const relief = armigoPage.w.NAROA_RELIEF.getState();
    assert.equal(relief.x, 75, 'Tactile relief updates specular X coordinate');
    assert.equal(relief.backend, 'micro-facet-brdf-v1', 'V1 Relief uses Micro-Facet BRDF backend');
    assert.ok(relief.micaGlint > 0 && relief.goldBrdf > 0, 'V1 BRDF computes non-zero mica glint and gold leaf specular terms');

    assert.ok(armigoPage.w.NAROA_PHONOGRAPH, 'V2 NAROA_PHONOGRAPH tactile slate sonification API exposed');
    const phono = armigoPage.w.NAROA_PHONOGRAPH.sampleAt(0.62, 0.38, 'Pizarra');
    assert.equal(phono.backend, 'slate-phonograph-dsp-v1', 'V2 Phonograph uses slate-phonograph-dsp-v1 backend');
    assert.ok(phono.roughness > 0 && phono.luminance > 0 && phono.sampleCount >= 1, 'V2 Phonograph samples micro-topography roughness and luminance');


    assert.ok(armigoPage.find('[data-remix-video-loop]'), 'V5 Story 9:16 Audio-Vinyl Loop 6s button mounted in DOM');
    assert.ok(armigoPage.w.NAROA_STORY_LOOP, 'V5 NAROA_STORY_LOOP API exposed');
    const loopResult = await armigoPage.w.NAROA_STORY_LOOP.record('el-armigo-atomico', 1200);
    assert.equal(loopResult.backend, 'canvas-capture-mediastream-v1', 'V5 Story Loop uses canvas-capture-mediastream-v1 backend');
    assert.equal(loopResult.lastRecordedSlug, 'el-armigo-atomico', 'V5 Story Loop records target artwork slug');
    assert.ok(loopResult.framesRendered >= 12 && loopResult.notesScheduled >= 3 && MONTH_TITLES.includes(loopResult.melodyName), 'V5 Story Loop renders orbital macro frames and takes an excerpt of the soundtrack');

    assert.ok(armigoPage.find('[data-journey-cue]').textContent.includes('720°'), 'El Armigo Atómico displays 720° atomic spin cue');
    const armigoScene = armigoPage.find('.art-scene[data-work="el-armigo-atomico"]');
    assert.ok(armigoScene.classList.contains('is-armigo-spinning'), 'El Armigo Atómico triggers 720° spin on arrival');

    assert.ok(armigoPage.w.NAROA_KINETICS, 'NAROA_KINETICS telemetry API exposed');
    const kinInit = armigoPage.w.NAROA_KINETICS.getState();
    assert.equal(kinInit.backend, 'c5-substep-inertial-kinetics-v6', 'Kinetics uses C5 substep inertial kinetics v6 backend');
    assert.equal(kinInit.scrollFeel, 'critically-damped-substep-v6', 'Critically-damped 2nd-order velocity blending v6 is active');
    assert.equal(kinInit.substepScroll, true, 'Substep scroll is active');
    assert.equal(kinInit.holdOpticalBreath, true, 'Continuous optical breath during viewing hold is active');
    assert.equal(kinInit.zeroScrollLock, true, 'Zero scroll hijacking lock is enforced');
    assert.equal(kinInit.microPan25D, true, '2.5D micro-pan is active on gallery');
    assert.equal(kinInit.springPan2ndOrder, true, '2nd-order spring-damped pointer micro-inertia is active');
    assert.equal(kinInit.velocityDepthCoupling, true, 'Optical velocity depth coupling is active');
    assert.equal(kinInit.differentialLayerParallax, true, 'Multi-layer differential parallax is active');
    assert.equal(kinInit.fluidScrollCoupling, true, 'Scroll-to-Navier-Stokes fluid vorticity coupling is active');
    assert.equal(kinInit.secondOrderMagnet, true, '2nd-order dt-invariant magnetic spring-damper is active');
    assert.equal(kinInit.secondOrderSpline, true, '2nd-order dt-invariant Catmull-Rom 3D spline rig is active');
    assert.equal(kinInit.secondOrderLens, true, '2nd-order dt-invariant Liquid Glass IOR lens is active');
    assert.equal(armigoPage.find('[data-gallery]').style.getPropertyValue('--velocity-depth'), '0px', '--velocity-depth converges to 0px at rest');
    assert.equal(armigoPage.find('[data-gallery]').style.getPropertyValue('--velocity-tilt-x'), '0deg', '--velocity-tilt-x converges to 0deg at rest');
    assert.equal(kinInit.gyroPan3D, true, '3D gyroscopic tilt is active on gallery');
    assert.equal(kinInit.indexGaussianWave, true, 'Gaussian proximity wave is active on vertical index spine');
    assert.ok(kinInit.magneticCount >= 6, 'Magnetic spring-damper controls registered');
    const activeIndexBtn = armigoPage.find('[data-select][aria-pressed="true"]');
    assert.equal(Number(activeIndexBtn.style.getPropertyValue('--index-proximity')), 1, 'Active index button has peak Gaussian proximity wave');
    armigoPage.find('[data-gallery]').dispatchEvent(new armigoPage.w.MouseEvent('pointermove', { bubbles: true, clientX: 220, clientY: 160 }));
    await armigoPage.flush();
    const kinPan = armigoPage.w.NAROA_KINETICS.getState();
    assert.ok(Math.abs(kinPan.panX) > 1 && Math.abs(kinPan.panY) > 1, '2.5D micro-pan suspends artwork in response to resting pointer');
    assert.ok(Math.abs(kinPan.panRx) > 0.2 && Math.abs(kinPan.panRy) > 0.2, '3D perspective tilt rotates artwork plane at rest');
    const splatsBeforeScroll = armigoPage.w.NAROA_FLUID.getState().splatCount;
    armigoPage.scroll(25.55);
    await armigoPage.flush();
    assert.ok(armigoPage.w.NAROA_FLUID.getState().splatCount > splatsBeforeScroll, 'Camera scroll momentum injects laminar vorticity splats into NAROA_FLUID');
    assert.equal(armigoPage.find('[data-gallery]').style.getPropertyValue('--velocity-depth'), '0px', '--velocity-depth returns to 0px after scroll settles');
    const originY = armigoPage.w.scrollY;
    const kinetics = () => armigoPage.w.NAROA_KINETICS.getState();
    for (const hz of [60, 120, 144]) {
      armigoPage.w.scrollTo({ top: originY + 360 });
      for (let i = 0; i < hz / 12; i++) armigoPage.tick(1000 / hz);
      assert.ok(kinetics().scrollVelocity > 0, `Avance a ${hz} Hz`);
      armigoPage.w.scrollTo({ top: originY });
      armigoPage.tick(1000 / hz);
      assert.ok(kinetics().scrollVelocity < 0, `Primer fotograma de vuelta a ${hz} Hz`);
      await armigoPage.flush();
      assert.equal(kinetics().scrollVelocity, 0);
    }
    armigoPage.dom.window.close();

    const julioPage = create('/obra/julio-iglesias-como-un-reloj-suizo/', false, { width: 1280, height: 800 }, null, 'on');
    await julioPage.flush();
    const julioRig = julioPage.find('.art-scene[data-work="julio-iglesias-como-un-reloj-suizo"] [data-julio-rig]');
    assert.ok(julioRig, 'Julio Iglesias mounts SVG articulated puppet rig');
    const julioArm = julioRig.querySelector('[data-julio-arm]');
    assert.ok(julioArm && julioArm.getAttribute('transform')?.includes('1022 1317'), 'Julio Iglesias articulated arm pivots around elbow rivet (1022, 1317)');
    julioPage.dom.window.close();

    const portalAudio = audioBoundary();
    const portalEncargos = create('/retratos-por-encargo-bilbao/', false, { width: 1280, height: 800 }, portalAudio);
    await portalEncargos.flush();
    portalEncargos.click('[data-sound]'); await portalEncargos.flush();
    assert.equal(portalEncargos.w.NAROA_SCORE.playing, true, 'The same soundtrack plays on editorial pages');
    assert.equal(portalAudio.requests.length, 0, 'Editorial pages download no audio either');
    portalEncargos.click('[data-sound]'); portalAudio.advance(6000);
    portalEncargos.dom.window.close();
  }
  {
    // Miradas por permanencia: 2,5 s con el scroll parado en una obra con varias fotos cambian la imagen.
    const clock = audioBoundary(), home = create('/', false, { width: 1024, height: 768 }, clock);
    await home.flush();
    const hero = home.find('[data-scene="0"] img').getAttribute('src');
    clock.advance(9000); await home.flush();
    assert.equal(home.find('[data-scene="0"] img').getAttribute('src'), hero, 'The opening portrait never rotates');
    assert.equal(home.find('.art-dwell-ticks').hidden, true, 'The opening portrait carries no photo marks');
    home.dom.window.close();
    const lingerClock = audioBoundary(), lingered = create('/obra/marilyn-rocks/', false, { width: 1024, height: 768 }, lingerClock);
    await lingered.flush();
    const shown = index => lingered.find(`[data-scene="${index}"] img`).getAttribute('src');
    const stem = photo => photo.src.replace(/-view\.webp$/, '-w');
    const ticks = () => lingered.find('.art-dwell-ticks');
    const idle = async ms => { lingerClock.advance(ms); await lingered.flush(); };
    const plain = (p, i) => i > 0 && !p.interaction && p.slug !== 'can-dy-queen' && p.photos[0].src === p.cover;
    const many = works.findIndex((p, i) => plain(p, i) && p.photos.length === 3);
    const single = works.findIndex((p, i) => plain(p, i) && p.photos.length === 1);
    assert.ok(many > 0 && single > 0, 'The catalogue has both multi-photo and single-photo works to linger on');
    lingered.scroll(many); await lingered.flush();
    const cover = shown(many);
    assert.ok(cover.includes(stem(works[many].photos[0])), 'A work opens on its main photograph');
    assert.equal(ticks().hidden, false);
    assert.equal(ticks().children.length, 3, 'One mark per photograph');
    await idle(2499);
    assert.equal(shown(many), cover, 'Nothing changes before 2.5 s of stillness');
    await idle(1);
    assert.ok(shown(many).includes(stem(works[many].photos[1])), 'After 2.5 s the scene shows the next photograph of the same work');
    assert.equal(ticks().children[1].classList.contains('is-on'), true, 'The marks follow the photograph on screen');
    assert.ok(lingered.find(`[data-scene="${many}"] img`).alt.includes(works[many].photos[1].caption), 'The description follows the photograph');
    assert.ok(lingered.document.querySelectorAll('.art-scene img[src]').length <= 3, 'Lingering adds no decoded image to the stage');
    assert.equal(lingered.find('[data-art-title]').textContent, works[many].title);
    await idle(3399);
    assert.ok(shown(many).includes(stem(works[many].photos[1])), 'Each photograph stays for its fade plus another 2.5 s');
    await idle(1);
    assert.ok(shown(many).includes(stem(works[many].photos[2])), 'It keeps rotating while the visitor stays');
    await idle(3400);
    assert.equal(shown(many), cover, 'After the last photograph it returns to the first');
    await idle(3400);
    assert.ok(shown(many).includes(stem(works[many].photos[1])));
    lingered.w.scrollTo({ top: lingered.distance(many) + 40 }); await lingered.flush();
    assert.equal(shown(many), cover, 'Moving the scroll brings the main photograph back');
    assert.equal(ticks().children[0].classList.contains('is-on'), true);
    await idle(2499);
    assert.equal(shown(many), cover, 'Moving restarts the 2.5 s count');
    await idle(1);
    assert.ok(shown(many).includes(stem(works[many].photos[1])));
    lingered.click('[data-open-story]'); await idle(9000);
    assert.ok(shown(many).includes(stem(works[many].photos[1])), 'An open dialog freezes the rotation');
    lingered.click('#story-dialog [data-close-dialog]'); await idle(2500);
    assert.ok(shown(many).includes(stem(works[many].photos[2])), 'Closing the dialog resumes it');
    lingered.click('[data-quiet]'); await lingered.flush();
    assert.equal(shown(many), cover, '"Solo obra" shows the main photograph');
    await idle(9000);
    assert.equal(shown(many), cover, '"Solo obra" stays still');
    lingered.click('[data-restore]'); await idle(2500);
    assert.ok(shown(many).includes(stem(works[many].photos[1])), 'Leaving "Solo obra" resumes the rotation');
    lingered.scroll(many + 1); await lingered.flush();
    assert.equal(shown(many), cover, 'The work left behind is back on its main photograph');
    assert.ok(shown(many + 1).includes(stem(works[many + 1].photos.find(photo => photo.src === works[many + 1].cover))), 'The next work starts on its main photograph');
    lingered.scroll(single); await lingered.flush();
    const only = shown(single);
    await idle(9000);
    assert.equal(shown(single), only, 'A work with a single photograph never changes');
    assert.equal(ticks().hidden, true, 'A single photograph needs no marks');
    const finale = works.findIndex(p => p.slug === 'game-over');
    assert.ok(works[finale].photos.length > 1);
    lingered.scroll(finale); await lingered.flush();
    const blackout = shown(finale);
    assert.equal(ticks().hidden, true, 'Game Over carries no photo marks');
    await idle(2500);
    assert.equal(shown(finale), blackout, 'Game Over stays still');
    lingered.dom.window.close();
    const stillClock = audioBoundary(), stilled = create('/', true, { width: 1024, height: 768 }, stillClock);
    await stilled.flush(); stilled.scroll(many); await stilled.flush();
    const stillCover = stilled.find(`[data-scene="${many}"] img`).getAttribute('src');
    stillClock.advance(9000); await stilled.flush();
    assert.equal(stilled.find(`[data-scene="${many}"] img`).getAttribute('src'), stillCover, 'Reduced motion never changes the photograph by itself');
    assert.equal(stilled.find('.art-dwell-ticks').hidden, true);
    stilled.dom.window.close();
    // Enlace directo: la obra abierta rota igual, sin que el visitante haya tocado el scroll.
    const directClock = audioBoundary(), direct = create(`/obra/${works[many].slug}/`, false, { width: 1024, height: 768 }, directClock);
    await direct.flush();
    const directShown = () => direct.find(`[data-scene="${many}"] img`).getAttribute('src');
    const directCover = directShown();
    assert.equal(direct.find('[data-art-title]').textContent, works[many].title);
    assert.equal(direct.find('.art-dwell-ticks').hidden, false, 'A direct link shows the photo marks at once');
    directClock.advance(2499); await direct.flush();
    assert.equal(directShown(), directCover, 'A direct link also waits 2.5 s');
    directClock.advance(1); await direct.flush();
    assert.ok(directShown().includes(stem(works[many].photos[1])), 'A direct link rotates without any scroll');
    direct.dom.window.close();
  }
  {
    // Encargos: el scroll vertical lleva la pista en horizontal también con «reducir movimiento».
    const calmCommissions = create('/retratos-por-encargo-bilbao/', true, { width: 1280, height: 800 });
    await calmCommissions.flush();
    const calmTrack = calmCommissions.find('[data-horizontal-track]');
    assert.equal(calmCommissions.w.NAROA_COMMISSION_HORIZONTAL.scrollToProgress(0).translateX, 0);
    const calmHalf = calmCommissions.w.NAROA_COMMISSION_HORIZONTAL.scrollToProgress(0.5);
    assert.ok(calmHalf.translateX < 0, 'Reduced motion still turns vertical scroll into horizontal travel');
    assert.equal(calmTrack.style.getPropertyValue('--hx'), `${calmHalf.translateX.toFixed(2)}px`, 'The track follows the scroll without inertia');
    assert.ok(Array.from(calmCommissions.document.querySelectorAll('[data-parallax-card]')).every(card => Number(card.style.getPropertyValue('--parallax-x')) === 0), 'Reduced motion carries no parallax layers');
    assert.equal(calmCommissions.w.NAROA_COMMISSION_HORIZONTAL.scrollToProgress(1).activeCardIndex, 4, 'The closing card is reachable by scrolling alone');
    calmCommissions.dom.window.close();
  }
  {
    // Galería limpia: la ficha y las acciones de vista esperan plegadas tras un único «+».
    const tidy = create('/'); await tidy.flush();
    const more = tidy.find('[data-more]'), tidyStage = tidy.find('[data-gallery]'), actions = tidy.find('#art-actions');
    assert.ok(more && actions, 'The gallery mounts one "+" toggle for the artwork options');
    assert.equal(more.getAttribute('aria-expanded'), 'false', 'The options start folded');
    assert.equal(more.getAttribute('aria-controls'), 'art-actions');
    assert.equal(tidyStage.classList.contains('is-more-open'), false);
    for (const selector of ['[data-open-story]', '[data-effects]', '[data-open-photos]', '[data-ouroboros]']) {
      assert.ok(actions.querySelector(selector), `${selector} lives behind the "+"`);
    }
    assert.ok(tidyStage.querySelector('.art-controls > [data-fit]'), 'The full image control stays next to the arrows');
    assert.ok(tidy.find('.art-more-row').previousElementSibling.matches('[data-art-copy]'), 'The "+" sits right under the title');
    tidy.click('[data-more]');
    assert.equal(more.getAttribute('aria-expanded'), 'true');
    assert.equal(tidyStage.classList.contains('is-more-open'), true, 'One click unfolds the options');
    tidy.click('[data-open-story]');
    assert.equal(tidy.find('#story-dialog').open, true, 'The artwork sheet still opens from the unfolded options');
    tidy.click('#story-dialog [data-close-dialog]');
    assert.equal(tidyStage.classList.contains('is-more-open'), true, 'Opening the sheet keeps the options in place for the returning focus');
    tidy.scroll(3); await tidy.flush();
    assert.equal(more.getAttribute('aria-expanded'), 'false', 'Moving on folds the options again');
    assert.equal(tidyStage.classList.contains('is-more-open'), false);
    tidy.click('[data-more]');
    more.dispatchEvent(new tidy.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    assert.equal(tidyStage.classList.contains('is-more-open'), false, 'Escape folds the options');
    tidy.dom.window.close();

    // Un toque no deja el foco visible. La interfaz debe esperar a que se cierre «Más».
    const clock = audioBoundary();
    const touch = create('/obra/amy-rocks/', false, { width: 390, height: 844 }, clock);
    await touch.flush();
    touch.find('[data-more]').click();
    clock.advance(4000);
    assert.ok(!touch.document.body.classList.contains('is-contemplating'), 'Open actions stay readable after inactivity');
    touch.find('[data-more]').click();
    clock.advance(4000);
    assert.ok(touch.document.body.classList.contains('is-contemplating'), 'The controls recede again after closing the actions');
    touch.dom.window.close();
  }
  {
    // Contacto (§10): la nota compone el mensaje con el motivo rodeado y lo escrito; de la página no sale nada.
    const contact = create('/contacto/', false, { width: 1280, height: 800 }); await contact.flush();
    const note = contact.find('[data-contact-note]'), more = contact.find('#ct-more');
    const waText = page => decodeURIComponent(page.find('[data-contact-wa]').getAttribute('href').split('?text=')[1]);
    const mailHref = () => contact.find('[data-contact-mail]').getAttribute('href');
    const pick = key => { const input = contact.find(`#ct-r-${key}`); input.checked = true; input.dispatchEvent(new contact.w.Event('change', { bubbles: true })); };
    const shownHints = () => Array.from(contact.document.querySelectorAll('.ct-hint.is-on'), hint => hint.dataset.contactHint);
    assert.equal(contact.document.querySelector('main form'), null, 'The note is not a form: nothing is posted from the page');
    assert.equal(contact.document.querySelectorAll('.contact-channel, .contact-shade').length, 0, 'The boxed channels and the veil over the artwork are gone');
    assert.equal(contact.document.querySelectorAll('input[name="ct-reason"]').length, 4, 'Four reasons to circle');
    assert.ok(contact.document.querySelectorAll('.ct-reason .ct-loop path[pathLength="1"]').length === 4, 'Each reason carries its own marker loop');
    assert.equal(note.dataset.reason, 'retrato');
    assert.equal(waText(contact), 'Hola, Naroa:\nTe escribo por un retrato por encargo.', 'The default message greets and names the first reason');
    assert.ok(mailHref().startsWith(`mailto:encargos@naroagutierrezgil.com?subject=${encodeURIComponent('Retrato por encargo')}&body=`));
    assert.deepEqual(shownHints(), ['retrato']);
    assert.equal(more.placeholder, contact.find('#ct-h-retrato').textContent, 'The blank line suggests what helps to tell');
    assert.equal(contact.find('#ct-r-retrato').getAttribute('aria-describedby'), 'ct-h-retrato', 'The same tip describes the option to assistive technology');
    pick('obra');
    assert.equal(note.dataset.reason, 'obra');
    assert.ok(note.classList.contains('is-touched'));
    assert.equal(waText(contact), 'Hola, Naroa:\nTe escribo por una obra tuya que he visto.');
    assert.equal(more.placeholder, 'Cuál es: con el título basta…');
    assert.deepEqual(shownHints(), ['obra']);
    more.value = '  «Game Over», la de la pizarra.\n¿Sigue disponible?  '; more.dispatchEvent(new contact.w.Event('input', { bubbles: true }));
    assert.equal(waText(contact), 'Hola, Naroa:\nTe escribo por una obra tuya que he visto.\n«Game Over», la de la pizarra.\n¿Sigue disponible?', 'What the visitor writes follows the reason');
    assert.ok(mailHref().includes(`subject=${encodeURIComponent('Consulta sobre una obra')}&body=${encodeURIComponent('Hola, Naroa:\r\nTe escribo por una obra tuya que he visto.\r\n«Game Over»')}`), 'The mail carries the subject of the reason and CRLF line breaks');
    pick('otra');
    assert.equal(waText(contact), 'Hola, Naroa:\n«Game Over», la de la pizarra.\n¿Sigue disponible?', '"Something else" adds no sentence of its own');
    assert.deepEqual(shownHints(), []);
    assert.equal(contact.w.NAROA_CONTACT.getMessage(), waText(contact));
    let copied = null;
    Object.defineProperty(contact.w.navigator, 'clipboard', { value: { writeText: async text => { copied = text; } }, configurable: true });
    contact.click('[data-contact-copy]'); await contact.flush();
    assert.equal(copied, contact.w.NAROA_CONTACT.getMessage(), 'Copy takes the whole message');
    assert.equal(contact.find('[data-contact-copy] span').textContent, 'Copiado ✓');
    assert.equal(contact.find('[data-contact-status]').textContent, 'Copiado ✓', 'The copy is announced');
    contact.click('[data-contact-copy-address]'); await contact.flush();
    assert.equal(copied, 'encargos@naroagutierrezgil.com', 'The address can be copied without a mail client');
    assert.ok(note.closest('[data-fluid-quiet]'), 'Cursor smoke stays off the paper');
    // Las vías directas: una frase con seis enlaces y, debajo, las direcciones a la vista.
    const words = Array.from(contact.document.querySelectorAll('.ct-say a[data-contact-way]'));
    assert.deepEqual(words.map(word => word.dataset.contactWay), ['whatsapp', 'correo', 'telefono', 'instagram', 'facebook', 'blog'], 'The sentence names six direct ways');
    assert.equal(contact.find('.ct-say').textContent, 'También por WhatsApp, por correo, por teléfono, en Instagram, en Facebook o en su blog.');
    assert.equal(contact.find('.ct-say [data-contact-way="correo"]').getAttribute('href'), 'mailto:encargos@naroagutierrezgil.com');
    assert.equal(contact.find('.ct-say [data-contact-way="telefono"]').getAttribute('href'), 'tel:+34636060609');
    assert.ok(Array.from(contact.document.querySelectorAll('.ct-ways a[target="_blank"]')).every(link => link.rel === 'noopener noreferrer'));
    assert.deepEqual(Array.from(contact.document.querySelectorAll('.ct-address-value'), value => value.textContent), ['+34 636 060 609', 'encargos@naroagutierrezgil.com', '@naroa_art', 'Naroa Artista Plástica', 'naroagutierrez.wordpress.com'], 'Every address can be read without opening anything');
    words[2].dispatchEvent(new contact.w.Event('pointerenter'));
    assert.deepEqual(Array.from(contact.document.querySelectorAll('.ct-address.is-lit'), address => address.dataset.contactAddress), ['whatsapp telefono'], 'A word of the sentence lights its address');
    contact.find('[data-contact-address="correo"]').dispatchEvent(new contact.w.Event('pointerenter'));
    assert.deepEqual(Array.from(contact.document.querySelectorAll('.ct-say a.is-lit'), word => word.dataset.contactWay), ['correo'], 'And an address lights its word');
    contact.find('[data-contact-address="correo"]').dispatchEvent(new contact.w.Event('pointerleave'));
    assert.equal(contact.document.querySelectorAll('.is-lit').length, 0);
    const card = fs.readFileSync(path.join(output, contact.find('.ct-card').getAttribute('href')), 'utf8');
    assert.ok(card.startsWith('BEGIN:VCARD\r\n') && card.includes('\r\nFN:Naroa Gutiérrez Gil\r\n') && card.includes('\r\nTEL;TYPE=CELL,VOICE:+34636060609\r\n') && card.includes('\r\nEMAIL;TYPE=INTERNET:encargos@naroagutierrezgil.com\r\n') && card.trimEnd().endsWith('END:VCARD'), 'The contact card carries the same data as the page');
    const contactPoint = JSON.parse(contact.find('#page-schema').textContent).mainEntity.contactPoint;
    assert.equal(contactPoint.email, 'encargos@naroagutierrezgil.com', 'Search engines get the same address the note writes to');
    assert.equal(contactPoint.telephone, '+34636060609');
    assert.equal(contact.find('.ct-mirror-quote').textContent, '«piensa bien y acertarás»');
    contact.dom.window.close();
    // En cada idioma el mensaje se compone con los textos de su página, y la inscripción de la obra queda en español.
    for (const [lang, expected] of [['en', 'Hello, Naroa,\nI’m writing about a commissioned portrait.'], ['eu', 'Kaixo, Naroa:\nEnkarguzko erretratu bati buruz idazten dizut.']]) {
      const local = create(`/${lang}/contacto/`, false, { width: 1280, height: 800 }); await local.flush();
      assert.equal(waText(local), expected, `The note writes in ${lang}`);
      assert.equal(local.find('.ct-mirror-quote').textContent, '«piensa bien y acertarás»');
      assert.notEqual(local.find('.ct-mirror-meta').textContent, 'Escrito a mano en un espejo de Rara Avis');
      assert.equal(local.document.querySelectorAll('.ct-say a[data-contact-way]').length, 6, 'The translated sentence keeps its six links');
      assert.ok(!local.find('.ct-say').textContent.startsWith('También'), 'The sentence is translated');
      local.dom.window.close();
    }
  }
  // A scroll that stops halfway through a pass finishes it (AGENTS.md §7c.5). The clock is the test's, so a slow machine changes nothing.
  {
    const clock = audioBoundary(), rest = create('/obra/marilyn-rocks/', false, undefined, clock); await rest.flush();
    const body = rest.document.body, unit = rest.w.innerHeight;
    const pass = rest.journey.entries.find(entry => entry.mode === 'V'), puzzle = rest.journey.entries.find(entry => entry.mode === 'P');
    const leaving = Math.floor(pass.transitionStart * unit), arriving = Math.ceil(pass.end * unit);
    const turnWheel = init => trusted(rest.find('[data-gallery]'), 'wheel', { deltaY: 100, ...init });
    const pause = async ms => { clock.advance(ms); await rest.flush(); };
    // Every case starts at rest on a work, with any earlier gesture long expired.
    const stopAt = async (progress, gesture = turnWheel, entry = pass) => {
      rest.scroll(entry.index); await rest.flush(); await pause(5000);
      gesture(); rest.scroll(entry.index + progress); await rest.flush();
      return rest.w.scrollY;
    };

    let stopped = await stopAt(.3); await pause(419);
    assert.equal(rest.w.scrollY, stopped, 'A brief stop does not move the scroll');
    await pause(1);
    assert.equal(rest.w.scrollY, leaving, 'Before the middle, the pass returns to the work that was leaving');
    await pause(2000);
    assert.equal(rest.w.scrollY, leaving, 'A finished pass stays where it landed');
    await stopAt(.7); await pause(420);
    assert.equal(rest.w.scrollY, arriving, 'After the middle, the pass finishes on the arriving work');
    for (const [type, target, init] of [['keydown', body, { key: 'PageDown' }], ['touchend', rest.find('[data-gallery]'), {}]]) {
      await stopAt(.3, () => trusted(target, type, init)); await pause(420);
      assert.equal(rest.w.scrollY, leaving, `A real ${type} also counts as a gesture`);
    }
    await stopAt(.3, () => { turnWheel(); clock.advance(3500); }); await pause(420);
    assert.equal(rest.w.scrollY, leaving, 'A gesture counts for four seconds');

    const untouched = async (message, ...stop) => { const y = await stopAt(...stop); await pause(2000); assert.equal(rest.w.scrollY, y, message); };
    await untouched('A scroll without a gesture is left alone', .3, () => {});
    await untouched('A simulated wheel is not a gesture', .3, () => rest.wheel(100));
    await untouched('Browser zoom is not a gesture', .3, () => turnWheel({ ctrlKey: true }));
    await untouched('An old gesture has expired', .3, () => { turnWheel(); clock.advance(3700); });
    await untouched('A pass that has barely begun is left alone', .03);
    await untouched('A pass about to finish is left alone', .97);
    await untouched('The puzzle can be left half done', .3, turnWheel, puzzle);

    stopped = await stopAt(.3, () => { turnWheel(); trusted(body, 'pointerdown'); }); await pause(420);
    assert.equal(rest.w.scrollY, stopped, 'Nothing moves while the pointer is held');
    await pause(5000);
    trusted(body, 'pointerup'); await pause(420);
    assert.equal(rest.w.scrollY, leaving, 'Releasing the pointer lets the pass finish');

    stopped = await stopAt(.3); rest.find('dialog').showModal(); await pause(2000); rest.find('dialog').close();
    assert.equal(rest.w.scrollY, stopped, 'An open dialog holds the scroll');
    stopped = await stopAt(.3); body.classList.add('is-lens'); await pause(2000); body.classList.remove('is-lens');
    assert.equal(rest.w.scrollY, stopped, 'The lens holds the scroll');
    // Last on purpose: it leaves the gallery on its way to another work.
    await untouched('The gallery\'s own navigation keeps its destination', .3, () => { turnWheel(); rest.click('[data-next]'); });
    rest.dom.window.close();

    const stillClock = audioBoundary(), still = create('/obra/marilyn-rocks/', true, undefined, stillClock); await still.flush();
    trusted(still.find('[data-gallery]'), 'wheel', { deltaY: 100 }); still.scroll(pass.index + .3); await still.flush();
    const stillY = still.w.scrollY; stillClock.advance(2000); await still.flush();
    assert.equal(still.w.scrollY, stillY, 'Without motion effects the scroll is never moved'); still.dom.window.close();
  }
  // El pase de cámara completo va al final: su peso hacía saltar el temporizador de asentamiento del scroll.
  full = create('/obra/marilyn-rocks/'); await full.flush();
  assert.equal(full.journey.entries.length, manifest.projects);
  assert.deepEqual(Array.from(ui.w.NAROA_CATALOG.journey.scenes, e => e.mode).join(' '), 'E H V Z H E V Z H Z E V H V H Z V H Z P V H Z V H Z V H Z V H V Z E Z H V Z H Z Z V Z H Z V H Z V Z H Z V Z H V H V H Z V H Z V Z H Z V Z H V Z H V Z H V Z H V H Z Z V Z F');
  function checkAxes(entries) {
    const axes = entries.filter(e => e.mode === 'H' || e.mode === 'V');
    axes.forEach((e, i) => {
      assert.equal(e.mode, i % 2 ? 'V' : 'H', e.slug);
      assert.equal(e.direction, 1, 'La escalera avanza a la derecha y hacia abajo');
    });
  }
  checkAxes(full.journey.entries);
  checkAxes(series.journey.entries);
  const cameraScore = full.w.NAROA_CATALOG.journey;
  for (const hero of works) {
    checkAxes(full.w.NAROA_JOURNEY.create([hero, ...works.filter(w => w !== hero)], cameraScore).entries);
  }
  const modes = { E: 'eyes', H: 'horizontal', V: 'vertical', Z: 'zoom', P: 'puzzle' };
  for (let index = 0; index < works.length; index++) {
    const entry = full.journey.entries[index];
    const quick = ['out-por-los-pelos', 'lily-munster', 'herman-munster', 'eddie-munster'].includes(entry.slug);
    assert.equal(entry.hold, quick ? .05 : index ? .25 : .45, entry.slug);
    assert.equal(entry.duration, quick ? .30 : cameraScore.durations[entry.mode] / 100, entry.slug);
    if (index) assert.ok(Math.abs(entry.start - full.journey.entries[index - 1].end) < 1e-8, 'Camera sections join with no scroll gap');
    if (index > 0) {
      full.w.scrollTo({ top: (entry.start + entry.hold * .25) * full.w.innerHeight }); await full.flush();
      const image = full.find(`[data-scene="${index}"] img`), fixedPose = image.style.transform;
      full.w.scrollTo({ top: (entry.start + entry.hold * .75) * full.w.innerHeight }); await full.flush();
      assert.equal(image.style.transform, fixedPose, 'Scrolling during the viewing pause leaves the camera fixed');
    } else {
      full.w.scrollTo({ top: 0.38 * full.w.innerHeight }); await full.flush();
      const image = full.find(`[data-scene="${index}"] img`), fixedPose = image.style.transform;
      full.w.scrollTo({ top: 0.44 * full.w.innerHeight }); await full.flush();
      assert.equal(image.style.transform, fixedPose, 'Scrolling during the post-threshold pause leaves Marilyn fixed');
    }
    assert.equal(full.find('[data-art-title]').textContent, works[index].title);
    if (index === works.length - 1) continue;
    full.scroll(index + .3); await full.flush();
    assert.equal(full.find('[data-gallery]').dataset.transition, modes[entry.mode]);
    const before = full.find(`[data-scene="${index}"]`).style.cssText;
    full.scroll(index + .7); await full.flush(); full.scroll(index + .3); await full.flush();
    assert.equal(full.find(`[data-scene="${index}"]`).style.cssText, before, 'Every camera pass reverses along the same path');
    const isTinCan = ['amor-en-conserva', 'dar-la-lata', 'enlatadas'].includes(entry.slug);
    if (isTinCan) {
      // La lata se pela en su sitio y descubre la obra siguiente, que ya espera debajo: no hay hueco entre las dos.
      const outgoing = full.find(`[data-scene="${index}"]`), incomingScene = full.find(`[data-scene="${index + 1}"]`);
      assert.match(outgoing.style.transform, /^translate3d\(0px, ?0px, ?0(px)?\)$/, 'The tin peels in place instead of sliding away');
      assert.match(incomingScene.style.transform, /^translate3d\(0px, ?0px, ?0(px)?\)$/, 'The next work waits underneath the peeling tin');
      assert.match(outgoing.style.clipPath, /^inset\(0(px)? 0(px)? [\d.]+% 0(px)?/, 'The tin is cut away from the bottom');
    } else if (['beatriz-de-pandora','13n','olinga-a-la-naranja','la-pensadora','geisha','la-famiglia'].includes(entry.slug)) {
      const current = full.find(`[data-scene="${index}"]`), next = full.find(`[data-scene="${index + 1}"]`);
      assert.equal(current.style.transform, 'none', entry.slug);
      assert.equal(next.style.transform, 'none', entry.slug);
      assert.match(next.style.clipPath, /^polygon\(/, entry.slug);
      assert.equal(full.find(entry.slug === 'geisha' ? '.art-boughs' : '.art-material-seam').style.visibility, 'visible', entry.slug);
    } else if ((entry.mode === 'H' || entry.mode === 'V') && entry.slug !== 'rockagipsy' && entry.slug !== 'ajenjo-cam' && entry.slug !== 'i-got-you-babe') {
      const translation = scene => /translate3d\(([-\d.]+)px,([-\d.]+)px,0\)/.exec(scene.style.transform).slice(1).map(Number);
      const outgoing = full.find(`[data-scene="${index}"]`), incomingScene = full.find(`[data-scene="${index + 1}"]`);
      const from = translation(outgoing), to = translation(incomingScene);
      const axis = entry.mode === 'H' ? 0 : 1, size = axis ? full.w.innerHeight : full.w.innerWidth;
      assert.ok(to[axis] > 0 && from[axis] <= 0, entry.slug + ' entra desde la derecha o desde abajo');
      assert.ok(to[1 - axis] === 0 && from[1 - axis] === 0, 'Un solo eje por peldaño');
      const munster = new Set(['lily-munster', 'herman-munster', 'eddie-munster', 'abuelo-munster']);
      const nextWork = works[index + 1];
      const isPaperTear = nextWork?.category === 'collage'
        && !/mica|brillantina|dorad|kintsugi/i.test(`${nextWork.technique || ''} ${nextWork.support || ''}`)
        && !(entry.slug === 'james-rocks' && nextWork.slug === 'mario-moreno')
        && !(entry.slug === 'custom-jaio' && nextWork.slug === '13n')
        && !(entry.slug === 'rara-avis' && nextWork.slug === 'amor-en-conserva')
        && !(munster.has(entry.slug) && munster.has(nextWork.slug))
        && entry.slug !== 'el-armigo-atomico' && nextWork.slug !== 'el-armigo-atomico'
        && nextWork.slug !== 'entre-tantas-flores-de-dia';
      if (isPaperTear) {
        const dir = entry.mode === 'H' ? entry.direction : 1;
        assert.match(incomingScene.style.clipPath, /^polygon\(/, 'Collage work enters with a torn-paper polygon clip');
        assert.ok(from[axis] * dir <= 0 && to[axis] * dir >= 0, 'Outgoing panel never uncovers the opposite viewport edge');
        assert.ok(size - Math.abs(to[axis] - from[axis]) >= .07 * .784 * size, 'Outgoing panel overlaps behind the torn-paper edge by at least the tear amplitude');
      } else {
        assert.ok(Math.abs(Math.abs(to[axis] - from[axis]) - size) < .002, 'Full-screen panels meet exactly without an uncovered seam');
      }
    } else if (entry.slug === 'rockagipsy') {
      const rockaScene = full.find(`[data-scene="${index}"]`);
      assert.ok(rockaScene.style.transform.includes('rotate('), 'RockaGipsy tilts and falls laterally to reveal Hugo Box');
    } else if (entry.slug === 'ajenjo-cam') {
      const nextImg = full.find(`[data-scene="${index + 1}"] img`);
      assert.ok(nextImg.style.filter.includes('brightness(') && nextImg.style.filter.includes('saturate('), 'Ajenjo Cam snaps a photo and chemically develops Beatriz de Pandora');
      assert.ok(parseFloat(full.find('[data-gallery]').style.getPropertyValue('--camera-flash')) > 0, 'Ajenjo Cam emits a camera flash during transition');
    }
    if (entry.slug === 'entre-tantas-flores-de-dia') {
      const stickman = full.find('[data-stickman]');
      const runner = full.find('[data-stick-runner]');
      assert.ok(stickman && runner, 'White stickman runway and runner elements are present in DOM');
      assert.ok(stickman.classList.contains('is-running'), 'Stickman runs during Flores to Johnny transition');
      assert.ok(!stickman.hasAttribute('hidden'), 'Stickman is visible during the black void transition');
      assert.ok(runner.style.transform.includes('translate3d('), 'Stickman runner translates horizontally across the black void');
      assert.ok(full.find('[data-stick-scarf]')?.getAttribute('d')?.startsWith('M'), 'Stickman scarf waves dynamically during sprint');
    }
    if (entry.slug === 'beatriz-de-pandora') {
      const stickman = full.find('[data-stickman]');
      const kutxaBox = full.find('[data-stick-kutxa]');
      assert.ok(stickman && kutxaBox && !kutxaBox.hasAttribute('hidden'), 'Kutxa box is revealed during Beatriz de Pandora -> El Gato que es Kutxa transition');
      assert.ok(stickman.classList.contains('is-kutxa-jump'), 'Stickman activates the If-It-Fits-I-Sits kutxa box dive');
      assert.ok(full.find('[data-kutxa-lid]')?.getAttribute('transform')?.includes('rotate('), 'Kutxa wooden box lid articulates during the dive');
    }
    if (entry.slug === 'la-pensadora') {
      const kissStage = full.find('[data-kiss-stage]');
      assert.ok(kissStage && !kissStage.hasAttribute('hidden'), 'La Pensadora activates the collage lip-cutout kiss stage toward Freddie');
      assert.ok(kissStage.classList.contains('is-kissing'), 'Kiss stage has active kissing class');
      const volleyAfterBackAndForth = Number(kissStage.dataset.kissVolley);
      assert.ok(volleyAfterBackAndForth >= 2, 'Scrolling back and forth in La Pensadora -> Baroque Farrokh multiplies the number of lip cutouts launched');
      const activeKisses = full.document.querySelectorAll('[data-kiss-cutout].is-active');
      assert.equal(activeKisses.length, volleyAfterBackAndForth, 'Active lip-cutout elements match the back-and-forth volley multiplier');
    }
    if (entry.slug === 'pippilotta') {
      const monkeyStage = full.find('[data-monkey-stage]');
      const monkeyEl = full.find('[data-pippi-monkey]');
      const stringEls = full.document.querySelectorAll('[data-guitar-string]');
      assert.ok(monkeyStage && !monkeyStage.hasAttribute('hidden'), 'Pippilotta activates Mr. Nilsson monkey leap stage toward Rosetta');
      assert.ok(monkeyStage.classList.contains('is-leaping'), 'Monkey stage has active leaping class');
      assert.ok(monkeyEl && monkeyEl.classList.contains('is-active'), 'Pippi monkey cutout is active and leaping');
      assert.equal(stringEls.length, 6, 'Rosetta guitar stage renders 6 vibrating rainbow strings');
      assert.ok(stringEls[0].getAttribute('d')?.startsWith('M '), 'Rosetta rainbow guitar strings bend via quadratic Bezier wave during strum');
      assert.ok(Number(monkeyStage.dataset.monkeyStrums) >= 2, 'Scrolling back and forth in Pippilotta -> Rosetta increments the guitar strum counter');
    }
    if (entry.slug === 'cantinflowers') {
      const cantinRig = full.find(`[data-scene="${index}"] [data-cantinflowers-rig]`);
      assert.ok(cantinRig, 'Cantinflowers renders the reactive cigarette ember and smoke SVG rig');
      assert.ok(Number(cantinRig.dataset.dragProgress) > 0, 'Cantinflowers tracks scroll drag progress for the cigarette puff');
      assert.ok(Number(cantinRig.dataset.emberGlow) > 0, 'Cantinflowers cigarette ember glows during scroll drag');
      assert.ok(Number(cantinRig.dataset.puffCount) >= 2, 'Scrolling back and forth on Cantinflowers increments the puff counter');

      const kintsugiBtn = full.find('[data-kintsugi-toggle]');
      assert.ok(kintsugiBtn && !kintsugiBtn.hidden, 'Cantinflowers reveals the Rasgado Kintsugi toggle button');
      const kintsugiDialog = full.find('#kintsugi-dialog');
      assert.ok(kintsugiDialog, 'Cantinflowers mounts the Rasgado Kintsugi dual-state scraper dialog');
      kintsugiBtn.click();
      assert.equal(kintsugiDialog.open, true, 'Clicking Rasgado Kintsugi opens the dual-state split dialog');
      const kintsugiHandle = full.find('[data-kintsugi-handle]');
      assert.ok(kintsugiHandle, 'Kintsugi scraper provides accessible gold fracture handle');
      assert.equal(kintsugiHandle.getAttribute('aria-valuenow'), '50', 'Kintsugi scraper defaults to 50% split');
      kintsugiHandle.dispatchEvent(new full.w.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      assert.equal(kintsugiHandle.getAttribute('aria-valuenow'), '55', 'ArrowRight steps Kintsugi split to 55%');
      kintsugiDialog.close();
      assert.equal(kintsugiDialog.open, false, 'Closing dialog hides the Kintsugi scraper');
    }
    if (entry.slug === 'lauralore') {
      const lauraScene = full.find(`[data-scene="${index}"]`);
      assert.ok(Number(lauraScene.dataset.vaivenCount) >= 2, 'Scrolling back and forth on LauraLore increments the vaivén counter');
      assert.ok(Number(lauraScene.dataset.vaivenZoom) > 1.68, 'Each LauraLore vaivén increases the progressive zoom into the eguzkilore');
    }
  }
  full.w.scrollTo({ top: full.distance(20) - .4 }); await full.flush();
  assert.equal(full.find('[data-gallery]').dataset.transition, 'hold', 'Native pixel rounding preserves the viewing pause at a direct-link boundary');
  assert.equal(full.find('[data-art-title]').textContent, 'Custom Jaio');
  full.dom.window.close();
  assert.equal(manifest.projects, works.length); assert.deepEqual(errors, []);
  console.log(`PASS: ${works.length} variable camera scores, fixed viewing pauses, full-viewport vertical and horizontal seams, deterministic reverse motion, three deep iris passes, zoom and puzzle chapters; all ${works.length} artwork flows, 3 gallery eye pairs, kinetic titles, native scroll, free inertia, half-finished passes that settle, direct links, 3-image loading bound, search/filters, details/photos, quiet mode, reduced motion, Vaivenes, editorial reveals, responsive Naroa-to-Rara Avis pupil/iris alignment, photographic wink, cinematic deep-iris camera with continuous forward velocity across the blend, eased outward turn, reversible reveal, image-load guard, seamless continuation through all ${works.length} works, 8 additional deep eye matches embedded catalogue navigation, opt-in reactive sound fragments, speed and direction response, bounded voices, silence at rest and safe audio lifecycle.`);
// Salida inmediata: las ventanas JSDOM que quedan abiertas tras un fallo mantienen vivo el proceso
// y un test fallido dejaba ./deploy.sh colgado con el cerrojo de deploy cogido.
})().catch(error => { console.error(error); process.exit(1); });
