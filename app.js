import { SCENES, PALETTES, PERIOD_S, loopPhase, createAsciiRenderer } from './ascii.js';

/* ── state ──
   One small object, saved to localStorage and shared with the other window
   over a BroadcastChannel. The background clock needs no syncing: both
   windows read the same wall clock, so they always draw the same frame. */
const params = new URLSearchParams(location.search);
const isSecond = params.get('monitor') === '2';
const KEY = 'away_v6';
const DEFAULTS = { msg: 'Be right back', scene: 'drift', palette: 'paper', paused: false, pausedAt: 0 };

const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, String(v)); } catch {} },
};

export function sanitize(raw) {
  const s = { ...DEFAULTS, ...(raw && typeof raw === 'object' ? raw : {}) };
  if (typeof s.msg !== 'string') s.msg = DEFAULTS.msg;
  s.msg = s.msg.slice(0, 140);
  if (!SCENES.some(x => x.id === s.scene)) s.scene = DEFAULTS.scene;
  if (!PALETTES.some(x => x.id === s.palette)) s.palette = DEFAULTS.palette;
  s.paused = !!s.paused;
  s.pausedAt = Number.isFinite(+s.pausedAt) ? ((+s.pausedAt % 1) + 1) % 1 : 0;
  return s;
}

function load() {
  let raw = null;
  try { raw = JSON.parse(store.get(KEY, 'null')); } catch {}
  if (!raw) raw = { msg: store.get('away_msg', DEFAULTS.msg) }; // keep the message from the old studio
  const s = sanitize(raw);
  const linked = SCENES.find(x => x.id === params.get('scene') || x.name === params.get('scene'));
  if (linked) s.scene = linked.id;
  if (!raw.paused && matchMedia('(prefers-reduced-motion: reduce)').matches) { s.paused = true; s.pausedAt = 0; }
  return s;
}

let state = load();
const $ = id => document.getElementById(id);
const msg = $('msg'), input = $('msgInput'), panel = $('panel');

let bc = null;
try { bc = new BroadcastChannel('away_sync_v6'); } catch {}

function commit(patch, { broadcast = true } = {}) {
  state = sanitize({ ...state, ...patch });
  store.set(KEY, JSON.stringify(state));
  if (broadcast) bc?.postMessage({ type: 'state', state });
  apply();
}

/* ── second screen geometry ──
   The second window draws the part of the world that sits to the right of
   the first, so it needs the first window's width. The first window needs
   to know a second one is alive so it can hand over the clock and mark. */
let leftWidth = +store.get('away_m1_width', innerWidth) || innerWidth;
let secondSeen = 0;
function announce() {
  bc?.postMessage(isSecond ? { type: 'hello-second' } : { type: 'width', w: innerWidth });
  if (!isSecond) store.set('away_m1_width', innerWidth);
}

if (bc) bc.onmessage = ({ data }) => {
  if (data.type === 'state') { state = sanitize(data.state); apply(); }
  else if (data.type === 'width' && isSecond) { leftWidth = data.w; renderer?.setOffset(leftWidth); }
  else if (data.type === 'hello-second' && !isSecond) {
    secondSeen = Date.now(); apply();
    bc.postMessage({ type: 'state', state }); announce();
  }
  else if (data.type === 'hello-first' && isSecond) announce();
};
if (isSecond) setInterval(() => bc?.postMessage({ type: 'hello-second' }), 3000);
else setInterval(() => { if (secondSeen && Date.now() - secondSeen > 8000) { secondSeen = 0; apply(); } }, 2000);

/* ── renderer ── */
let renderer = null;
try { renderer = createAsciiRenderer($('bg')); } catch (err) { console.warn('ASCII background unavailable', err); }
document.body.classList.toggle('no-gl', !renderer);
document.body.classList.toggle('second', isSecond);
if (renderer && isSecond) renderer.setOffset(leftWidth);
document.fonts?.load?.("15px 'DM Mono'").then(() => renderer?.rebuildAtlas()).catch(() => {});

function holeRect() {
  if (isSecond || !msg.textContent.trim()) return null;
  const r = msg.getBoundingClientRect();
  return r.width ? [r.left - 12, r.top - 8, r.right + 12, r.bottom + 8] : null;
}

const progress = () => state.paused ? state.pausedAt : loopPhase(Date.now());
let lastDraw = 0, glLost = false;
function frame(now) {
  requestAnimationFrame(frame);
  if (!renderer || glLost || document.hidden) return;
  if (state.paused && lastDraw) return;      // a paused frame is drawn once
  if (now - lastDraw < 1000 / 30) return;     // slow motion, 30 fps is plenty
  lastDraw = now;
  renderer.render(progress());
}
requestAnimationFrame(frame);
const redraw = () => { lastDraw = 0; };
$('bg').addEventListener('webglcontextlost', e => { e.preventDefault(); glLost = true; });
$('bg').addEventListener('webglcontextrestored', () => location.reload());
addEventListener('resize', () => { renderer?.resize(); renderer?.setHole(holeRect()); fit(); announce(); redraw(); });

/* ── apply state to the page ── */
function fit() {
  msg.style.removeProperty('--size');
  const max = innerHeight * .62;
  let size = parseFloat(getComputedStyle(msg).fontSize) || 120;
  while (msg.scrollHeight > max && size > 28) { size -= 4; msg.style.setProperty('--size', size + 'px'); }
}

function apply() {
  const pal = PALETTES.find(p => p.id === state.palette);
  const root = document.documentElement.style;
  root.setProperty('--bg', pal.bg); root.setProperty('--ink', pal.ink);
  root.setProperty('--text', pal.text); root.setProperty('--accent', pal.accent);
  document.body.dataset.palette = pal.id;
  document.body.classList.toggle('has-second', !isSecond && !!secondSeen);
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', pal.bg);

  if (msg.textContent !== state.msg && document.activeElement !== msg) msg.textContent = state.msg;
  if (input.value !== state.msg && document.activeElement !== input) input.value = state.msg;
  fit();

  renderer?.setScene(SCENES.findIndex(s => s.id === state.scene));
  renderer?.setPalette(pal);
  renderer?.setHole(holeRect());

  $('pauseBtn').firstChild.textContent = state.paused ? 'play ' : 'pause ';
  for (const b of document.querySelectorAll('#scenes [role=radio]')) b.setAttribute('aria-checked', b.dataset.id === state.scene);
  for (const b of document.querySelectorAll('#palettes [role=radio]')) b.setAttribute('aria-checked', b.dataset.id === state.palette);
  redraw();
}

/* ── editor ── */
$('scenes').append(...SCENES.map((s, i) => {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'tile'; b.setAttribute('role', 'radio'); b.dataset.id = s.id;
  b.innerHTML = `<pre aria-hidden="true"></pre><span></span>`;
  b.querySelector('pre').textContent = s.preview;
  b.querySelector('span').textContent = `${i + 1}  ${s.name}`;
  b.onclick = () => commit({ scene: s.id });
  return b;
}));
$('palettes').append(...PALETTES.map(p => {
  const b = document.createElement('button');
  b.type = 'button'; b.setAttribute('role', 'radio'); b.dataset.id = p.id;
  b.innerHTML = `<i class="dot" aria-hidden="true"></i>`;
  b.querySelector('.dot').style.background = `linear-gradient(135deg,${p.bg} 50%,${p.ink} 50%)`;
  b.append(p.name);
  b.onclick = () => commit({ palette: p.id });
  return b;
}));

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
  if (open) input.focus({ preventScroll: true });
}
function togglePause() {
  commit(state.paused ? { paused: false } : { paused: true, pausedAt: progress() });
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

apply(); wake(); announce();
if (!isSecond) bc?.postMessage({ type: 'hello-first' });
document.fonts?.ready?.then(() => { fit(); renderer?.setHole(holeRect()); redraw(); });

// for tests and the console
Object.assign(window, { away: { get state() { return state; }, commit, sanitize, PERIOD_S } });
