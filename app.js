import { SCENES, PALETTES, loopPhase, hexToRgb, createAsciiRenderer } from './ascii.js';
import { MOTION_SCENES, createMotionRenderer } from './motion.js';

/* ── state ──
   One small object, saved to localStorage and shared with the other window
   over a BroadcastChannel. Animation time needs no syncing: both windows read
   the same wall clock, so they always draw the same frame. */
const params = new URLSearchParams(location.search);
const isSecond = params.get('monitor') === '2';
const KEY = 'away_v7';
const ALL = [...SCENES.map(s => ({ ...s, kind: 'ascii' })), ...MOTION_SCENES.map(s => ({ ...s, kind: s.stage || 'motion' }))];
const DEFAULTS = { msg: 'Be right back', scene: 'grass', palette: 'meadow', paused: false, pausedAtMs: 0 };

const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, String(v)); } catch {} },
};

export function sanitize(raw) {
  const s = { ...DEFAULTS, ...(raw && typeof raw === 'object' ? raw : {}) };
  if (typeof s.msg !== 'string') s.msg = DEFAULTS.msg;
  s.msg = s.msg.slice(0, 140);
  if (!ALL.some(x => x.id === s.scene)) s.scene = DEFAULTS.scene;
  if (!PALETTES.some(x => x.id === s.palette)) s.palette = DEFAULTS.palette;
  s.paused = !!s.paused;
  s.pausedAtMs = Number.isFinite(+s.pausedAtMs) ? +s.pausedAtMs : 0;
  return s;
}
const sceneById = id => ALL.find(s => s.id === id);
const findScene = q => q && ALL.find(s => s.id === q || s.id === 'm-' + q || s.name.toLowerCase() === q.toLowerCase());

function load() {
  let raw = null;
  try { raw = JSON.parse(store.get(KEY, 'null')); } catch {}
  if (!raw) {
    // carry over the message and, when it still exists, the scene from earlier versions
    let prev = null; try { prev = JSON.parse(store.get('away_v6', 'null')); } catch {}
    raw = { msg: prev?.msg ?? store.get('away_msg', DEFAULTS.msg) };
    const old = findScene(store.get('away_scene_name', ''));
    if (old) raw.scene = old.id;
  }
  const s = sanitize(raw);
  const linked = findScene(params.get('scene'));
  if (linked) s.scene = linked.id;
  if (!raw.paused && matchMedia('(prefers-reduced-motion: reduce)').matches) { s.paused = true; s.pausedAtMs = 0; }
  return s;
}

let state = load();
const $ = id => document.getElementById(id);
const msg = $('msg'), input = $('msgInput'), panel = $('panel');

let bc = null;
try { bc = new BroadcastChannel('away_sync_v7'); } catch {}

function commit(patch, { broadcast = true } = {}) {
  state = sanitize({ ...state, ...patch });
  store.set(KEY, JSON.stringify(state));
  if (broadcast) bc?.postMessage({ type: 'state', state });
  apply();
}

/* ── two screens ──
   The two windows draw one wide world: the first window is its left part,
   the second its right part. Each tells the other its size. */
const size = { left: { w: innerWidth, h: innerHeight }, right: null };
if (isSecond) size.left = { w: +store.get('away_m1_width', innerWidth) || innerWidth, h: innerHeight };
let secondSeen = 0;
function world() {
  const left = isSecond ? size.left : { w: innerWidth, h: innerHeight };
  const right = isSecond ? { w: innerWidth, h: innerHeight } : (secondSeen ? size.right : null);
  return { w: left.w + (right?.w || 0), h: Math.max(left.h, right?.h || 0) };
}
const offset = () => isSecond ? size.left.w : 0;
function announce() {
  if (isSecond) bc?.postMessage({ type: 'hello-second', w: innerWidth, h: innerHeight });
  else { bc?.postMessage({ type: 'width', w: innerWidth, h: innerHeight }); store.set('away_m1_width', innerWidth); }
}

if (bc) bc.onmessage = ({ data }) => {
  if (data.type === 'state') { state = sanitize(data.state); apply(); }
  else if (data.type === 'width' && isSecond) { size.left = { w: data.w, h: data.h || innerHeight }; layout(); }
  else if (data.type === 'hello-second' && !isSecond) {
    const first = !secondSeen;
    secondSeen = Date.now(); size.right = { w: data.w || 0, h: data.h || 0 };
    if (first) { apply(); bc.postMessage({ type: 'state', state }); announce(); }
  }
  else if (data.type === 'hello-first' && isSecond) announce();
};
if (isSecond) setInterval(announce, 3000);
else setInterval(() => { if (secondSeen && Date.now() - secondSeen > 8000) { secondSeen = 0; size.right = null; apply(); } }, 2000);

/* ── renderers ── */
document.body.classList.toggle('second', isSecond);
let ascii = null, motion = null;
try { ascii = createAsciiRenderer($('bg')); } catch (err) { console.warn('ASCII backgrounds unavailable', err); }
try { motion = createMotionRenderer($('motion')); } catch (err) { console.warn('Motion backgrounds unavailable', err); }

const stages = { halftone: { make: 'createHalftoneStage' }, saturn: { make: 'createSaturnStage' } };
const loaders = { halftone: () => import('./halftone-stage.js'), saturn: () => import('./saturn-stage.js') };
function stage(kind) {
  const s = stages[kind];
  if (!s.promise) s.promise = loaders[kind]().then(m => { s.api = m[s.make]($(kind)); if (!s.api) throw new Error('WebGL2 unavailable'); })
    .catch(err => { s.failed = true; console.warn(kind, 'is showing its still preview', err); apply(); });
  return s.api;
}
addEventListener('pagehide', e => { if (!e.persisted) for (const s of Object.values(stages)) s.api?.dispose(); });

const pointer = { x: .5, y: .5, tx: .5, ty: .5 }, click = [.5, .5, -99];
addEventListener('pointermove', e => { const w = world(); pointer.tx = (e.clientX + offset()) / w.w; pointer.ty = 1 - e.clientY / w.h; });
addEventListener('pointerdown', e => {
  if (e.target.closest('#panel,#dock,#msg')) return;
  const w = world(); click[0] = (e.clientX + offset()) / w.w; click[1] = 1 - e.clientY / w.h; click[2] = performance.now() / 1000;
});

function holeRect() {
  if (isSecond || !msg.textContent.trim()) return null;
  const r = msg.getBoundingClientRect();
  return r.width ? [r.left - 12, r.top - 8, r.right + 12, r.bottom + 8] : null;
}

const nowMs = () => state.paused ? state.pausedAtMs : Date.now();
let lastDraw = 0, lost = false;
function frame(now) {
  requestAnimationFrame(frame);
  if (lost || document.hidden) return;
  if (state.paused && lastDraw) return;     // a paused frame is drawn once
  if (now - lastDraw < 1000 / 30) return;    // slow motion, 30 fps is plenty
  lastDraw = now;
  pointer.x += (pointer.tx - pointer.x) * .08; pointer.y += (pointer.ty - pointer.y) * .08;
  const scene = sceneById(state.scene), pal = palette(), t = (nowMs() / 1000) % 3600;
  if (scene.kind === 'ascii') ascii?.render(loopPhase(nowMs()));
  else if (scene.kind === 'motion') motion?.render(scene, {
    t, world: world(), offset: offset(), dpr: Math.min(devicePixelRatio || 1, 1.5),
    mouse: [pointer.x, pointer.y], click: [click[0], click[1], Math.min(now / 1000 - click[2], 8)],
    colors: pal.motion.map(hexToRgb),
  });
  else {
    const s = stage(scene.kind);
    const ratio = Math.min(secondSeen || isSecond ? 1 : devicePixelRatio || 1, 2);
    if (s) s.draw(t, world(), offset(), ratio, state.paused);
  }
}
requestAnimationFrame(frame);
const redraw = () => { lastDraw = 0; };
for (const id of ['bg', 'motion']) {
  $(id).addEventListener('webglcontextlost', e => { e.preventDefault(); lost = true; });
  $(id).addEventListener('webglcontextrestored', () => location.reload());
}
function layout() { ascii?.resize(); ascii?.setOffset(offset()); ascii?.setHole(holeRect()); redraw(); }
addEventListener('resize', () => { fit(); layout(); announce(); });

/* ── apply state to the page ── */
const FIXED = { bg: '#f2f0ea', text: '#151515' };
const palette = () => PALETTES.find(p => p.id === state.palette);

function fit() {
  msg.style.removeProperty('--size');
  const max = innerHeight * .62;
  let px = parseFloat(getComputedStyle(msg).fontSize) || 120;
  while (msg.scrollHeight > max && px > 28) { px -= 4; msg.style.setProperty('--size', px + 'px'); }
}

function apply() {
  const scene = sceneById(state.scene), pal = palette();
  const fixed = !!scene.fixedPalette;
  const root = document.documentElement.style;
  root.setProperty('--bg', fixed ? FIXED.bg : pal.bg);
  root.setProperty('--text', fixed ? FIXED.text : pal.text);
  root.setProperty('--accent', pal.accent);
  document.body.dataset.palette = pal.id;
  document.body.dataset.kind = scene.kind;
  document.body.classList.toggle('has-second', !isSecond && !!secondSeen);
  document.body.classList.toggle('no-gl', scene.kind === 'ascii' ? !ascii : scene.kind === 'motion' ? !motion : !!stages[scene.kind]?.failed);
  document.body.style.setProperty('--still', scene.still ? `url(${scene.still})` : 'none');
  $('fixedNote').hidden = !fixed;

  if (msg.textContent !== state.msg && document.activeElement !== msg) msg.textContent = state.msg;
  if (input.value !== state.msg && document.activeElement !== input) input.value = state.msg;
  fit();

  if (scene.kind === 'ascii') ascii?.setScene(SCENES.findIndex(s => s.id === state.scene));
  ascii?.setPalette(pal);
  ascii?.setHole(holeRect());

  $('pauseBtn').firstChild.textContent = state.paused ? 'Play ' : 'Pause ';
  for (const b of document.querySelectorAll('#scenes [role=radio], #motions [role=radio]')) b.setAttribute('aria-checked', b.dataset.id === state.scene);
  for (const b of document.querySelectorAll('#palettes [role=radio]')) b.setAttribute('aria-checked', b.dataset.id === state.palette);
  if (document.body.classList.contains('open')) makeThumbs();
  redraw();
}

/* ── editor ── */
for (const s of ALL) if (s.stage) s.still = `/scenes/${s.id.slice(2)}.webp`;
function tile(s, i) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'tile'; b.setAttribute('role', 'radio'); b.dataset.id = s.id;
  b.innerHTML = `<span class="thumb" aria-hidden="true"><canvas width="192" height="120"></canvas></span><span class="name"></span>`;
  b.querySelector('.name').textContent = s.name;
  if (s.kind === 'ascii') b.querySelector('.name').dataset.key = i + 1;
  if (s.still) b.querySelector('.thumb').style.backgroundImage = `url(${s.still})`;
  b.onclick = () => commit({ scene: s.id });
  return b;
}
$('scenes').append(...ALL.filter(s => s.kind === 'ascii').map(tile));
$('motions').append(...ALL.filter(s => s.kind !== 'ascii').map(tile));
$('palettes').append(...PALETTES.map(p => {
  const b = document.createElement('button');
  b.type = 'button'; b.setAttribute('role', 'radio'); b.dataset.id = p.id;
  b.innerHTML = `<i class="dot" aria-hidden="true"></i>`;
  b.querySelector('.dot').style.background = `linear-gradient(135deg,${p.ramp[3]} 0 50%,${p.bg} 50%)`;
  b.append(p.name);
  b.onclick = () => commit({ palette: p.id });
  return b;
}));

/* Thumbnails are drawn once per palette with short-lived renderers, one scene
   per frame so opening the editor never stalls the display. */
let thumbsFor = '', thumbJob = 0;
function makeThumbs() {
  const pal = palette();
  if (thumbsFor === pal.id) return;
  thumbsFor = pal.id;
  const job = ++thumbJob;
  const host = $('thumbHost');
  host.innerHTML = '<canvas></canvas><canvas></canvas>';
  const [ca, cm] = host.children;
  let ta = null, tm = null;
  try { ta = createAsciiRenderer(ca); ta?.setPalette(pal); } catch {}
  try { tm = createMotionRenderer(cm); } catch {}
  const queue = ALL.filter(s => !s.still);
  const done = () => { for (const r of [ta, tm]) r?.gl.getExtension('WEBGL_lose_context')?.loseContext(); host.innerHTML = ''; };
  const step = () => {
    if (job !== thumbJob) return done();
    const s = queue.shift();
    if (!s) return done();
    const out = document.querySelector(`[data-id="${s.id}"] canvas`)?.getContext('2d');
    if (out && s.kind === 'ascii' && ta) { ta.setScene(SCENES.findIndex(x => x.id === s.id)); ta.render(.15); out.drawImage(ca, 0, 0, 192, 120); }
    if (out && s.kind === 'motion' && tm?.render(s, { t: 40, world: { w: 192, h: 120 }, offset: 0, dpr: 1, colors: pal.motion.map(hexToRgb) })) out.drawImage(cm, 0, 0, 192, 120);
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

const setMessage = text => commit({ msg: text });
input.addEventListener('input', () => setMessage(input.value));
msg.addEventListener('input', () => setMessage(msg.innerText.replace(/\n$/, '')));
msg.addEventListener('blur', () => apply());
msg.addEventListener('keydown', e => { if (e.key === 'Escape') msg.blur(); });
for (const b of document.querySelectorAll('#quick button')) b.onclick = () => setMessage(b.textContent);

function togglePanel(open = !document.body.classList.contains('open')) {
  document.body.classList.toggle('open', open);
  panel.inert = !open;
  $('editBtn').setAttribute('aria-expanded', open);
  if (open) { input.focus({ preventScroll: true }); makeThumbs(); }
}
function togglePause() {
  commit(state.paused ? { paused: false } : { paused: true, pausedAtMs: Date.now() });
  toast(state.paused ? 'Paused' : 'Playing');
}
function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen?.();
  else document.documentElement.requestFullscreen?.().catch(() => {});
}
$('editBtn').onclick = () => togglePanel();
$('closeBtn').onclick = () => togglePanel(false);
$('pauseBtn').onclick = togglePause;
$('fullBtn').onclick = toggleFullscreen;
$('secondBtn').onclick = () => {
  const url = new URL(location.href); url.searchParams.set('monitor', '2');
  const w = window.open(url, 'away_second', `popup,width=${innerWidth},height=${innerHeight},left=${screenX + innerWidth}`);
  toast(w ? 'Second screen opened' : 'Allow pop-ups to open a second screen');
};

addEventListener('keydown', e => {
  if (e.key === 'Escape' && document.body.classList.contains('open')) { togglePanel(false); return; }
  if (e.target.closest?.('input,textarea,[contenteditable]') || e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  const scene = /^[1-9]$/.test(k) && SCENES[+k - 1];
  if (k === 'm') togglePanel();
  else if (k === 'f') toggleFullscreen();
  else if (k === 'c' || k === ' ') togglePause();
  else if (scene) commit({ scene: scene.id });
  else return;
  e.preventDefault();
  wake();
});

/* ── clock, toast, idle ── */
function tick() { $('clock').textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); }
tick(); setInterval(tick, 1000 * 10);

let toastT;
function toast(text) {
  const t = $('toast'); t.textContent = text; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 1600);
}

let idleT;
function wake() {
  document.body.classList.remove('idle');
  clearTimeout(idleT);
  idleT = setTimeout(() => document.body.classList.add('idle'), 3000);
}
addEventListener('pointermove', wake); addEventListener('pointerdown', wake);

apply(); layout(); wake(); announce();
if (!isSecond) bc?.postMessage({ type: 'hello-first' });
document.fonts?.ready?.then(() => { fit(); layout(); });

// for tests and the console
Object.assign(window, { away: { get state() { return state; }, commit, sanitize, scenes: ALL } });
