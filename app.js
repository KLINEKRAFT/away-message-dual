import { SCENES, PALETTES, loopPhase, hexToRgb, customPalette, paletteColors, createAsciiRenderer } from './ascii.js';
import { MOTION_SCENES, createMotionRenderer } from './motion.js';
import { LIVING_SCENES } from './living-scenes.js';

/* ── state ──
   One small object, saved to localStorage and shared with the other window
   over a BroadcastChannel. Animation time needs no syncing: both windows read
   the same wall clock, so they always draw the same frame. */
const params = new URLSearchParams(location.search);
const isSecond = params.get('monitor') === '2';
const KEY = 'away_v7';
const ALL = [...SCENES.map(s => ({ ...s, kind: 'ascii' })), ...LIVING_SCENES.map(s => ({ ...s, kind: 'living' })), ...MOTION_SCENES.map(s => ({ ...s, kind: s.stage || 'motion' }))];
const DEFAULTS = { msg: 'Be right back', scene: 'grass', palette: 'meadow', paused: false, pausedAtMs: 0,
  anim: 'still', scroll: 'none', speed: 140, font: 'inter', size: 100, colors: null, saved: [] };
const ANIMS = [['still', 'Still'], ['type', 'Type'], ['glitch', 'Glitch']];
const SCROLLS = [['none', 'None'], ['left', '← Left'], ['right', 'Right →']];
const MAX_SAVED = 12;
const FONTS = [['inter', 'Inter', "'Inter',sans-serif"], ['outfit', 'Outfit', "'Outfit',sans-serif"],
  ['dm-mono', 'DM Mono', "'DM Mono',monospace"], ['syne', 'Syne', "'Syne',sans-serif"]];

const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, String(v)); } catch {} },
};

export function sanitize(raw) {
  const s = { ...DEFAULTS, ...(raw && typeof raw === 'object' ? raw : {}) };
  if (typeof s.msg !== 'string') s.msg = DEFAULTS.msg;
  s.msg = s.msg.slice(0, 140);
  if (!ALL.some(x => x.id === s.scene)) s.scene = DEFAULTS.scene;
  // custom colors: main, highlight, shadow (for the motions), text, then background
  const seed = paletteColors(PALETTES[0]);
  const hex = c => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
  // colors kept before the Background picker have four: give them the background they showed
  const five = cs => cs.length === 4 ? [...cs, customPalette(cs).bg] : cs;
  s.colors = Array.isArray(s.colors) && (s.colors.length === 4 || s.colors.length === 5)
    ? five(s.colors.map((c, i) => hex(c) ? c.toLowerCase() : seed[i])) : null;
  // saved palettes: named custom colors, up to 12
  const seen = new Set();
  s.saved = (Array.isArray(s.saved) ? s.saved : []).filter(p => p && typeof p === 'object'
    && typeof p.id === 'string' && /^u-[a-z0-9-]{1,24}$/.test(p.id) && !seen.has(p.id) && seen.add(p.id)
    && typeof p.name === 'string' && p.name.trim()
    && Array.isArray(p.colors) && (p.colors.length === 4 || p.colors.length === 5) && p.colors.every(hex))
    .slice(0, MAX_SAVED).map(p => ({ id: p.id, name: p.name.trim().slice(0, 24), colors: five(p.colors.map(c => c.toLowerCase())) }));
  if (s.palette !== 'custom' && !PALETTES.some(x => x.id === s.palette) && !s.saved.some(x => x.id === s.palette)) s.palette = DEFAULTS.palette;
  if (s.palette === 'custom' && !s.colors) s.colors = seed;
  s.paused = !!s.paused;
  s.pausedAtMs = Number.isFinite(+s.pausedAtMs) ? +s.pausedAtMs : 0;
  if (!ANIMS.some(([id]) => id === s.anim)) s.anim = DEFAULTS.anim;
  if (!SCROLLS.some(([id]) => id === s.scroll)) s.scroll = DEFAULTS.scroll;
  if (!FONTS.some(([id]) => id === s.font)) s.font = DEFAULTS.font;
  s.speed = Number.isFinite(+s.speed) ? Math.min(400, Math.max(20, Math.round(+s.speed))) : DEFAULTS.speed;
  // text size, as a percent of the size that suits the screen
  s.size = Number.isFinite(+s.size) && s.size !== null && s.size !== '' ? Math.min(160, Math.max(60, Math.round(+s.size / 10) * 10)) : DEFAULTS.size;
  return s;
}
const sceneById = id => ALL.find(s => s.id === id);
// the top row of the editor, and the number keys: ASCII, then living images
const ROW = ALL.filter(s => s.kind === 'ascii' || s.kind === 'living');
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
    const anim = store.get('away_anim', ''), scroll = store.get('away_scroll', ''), font = store.get('away_font', '');
    if (anim === 'a-type' || anim === 'a-glitch') raw.anim = anim.slice(2);
    if (scroll === 'scroll-left' || scroll === 'scroll-right') raw.scroll = scroll.slice(7);
    const f = FONTS.find(([, name]) => name === font); if (f) raw.font = f[0];
    const sp = +store.get('away_speed', ''); if (sp) raw.speed = sp;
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
    if (first) { apply(); bc.postMessage({ type: 'state', state }); }
    announce();   // a reloaded second window must learn this window's height again
  }
  else if (data.type === 'hello-first' && isSecond) announce();
  else if (data.type === 'glass-image') setGlassImage(data.data, { broadcast: false });
};
if (isSecond) setInterval(announce, 3000);
else setInterval(() => { if (secondSeen && Date.now() - secondSeen > 8000) { secondSeen = 0; size.right = null; apply(); } }, 2000);

/* ── renderers ── */
document.body.classList.toggle('second', isSecond);
let ascii = null, motion = null;
try { ascii = createAsciiRenderer($('bg')); } catch (err) { console.warn('ASCII backgrounds unavailable', err); }
try { motion = createMotionRenderer($('motion')); } catch (err) { console.warn('Motion backgrounds unavailable', err); }

const stages = { halftone: { make: 'createHalftoneStage' }, clouds: { make: 'createCloudsStage' }, glass: { make: 'createGlassStage' }, living: { make: 'createLivingStage' } };
const loaders = { halftone: () => import('./halftone-stage.js'), clouds: () => import('./dither-clouds-stage.js'), glass: () => import('./fluted-glass-stage.js'), living: () => import('./living-stage.js') };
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

const nowMs = () => state.paused ? state.pausedAtMs : Date.now();
let lastDraw = 0, lost = false, stagePending = false;
function frame(now) {
  requestAnimationFrame(frame);
  if (lost || document.hidden) return;
  if (state.paused && lastDraw && !stagePending) return;     // a paused frame is drawn once
  if (now - lastDraw < 1000 / 30) return;    // slow motion, 30 fps is plenty
  lastDraw = now;
  pointer.x += (pointer.tx - pointer.x) * .08; pointer.y += (pointer.ty - pointer.y) * .08;
  const scene = sceneById(state.scene), pal = palette(), t = (nowMs() / 1000) % 3600;
  stagePending = false;
  if (scene.kind === 'ascii') ascii?.render(loopPhase(nowMs()));
  else if (scene.kind === 'motion') motion?.render(scene, {
    t, world: world(), offset: offset(), dpr: Math.min(devicePixelRatio || 1, 1.5),
    mouse: [pointer.x, pointer.y], click: [click[0], click[1], Math.min(now / 1000 - click[2], 8)],
    colors: pal.motion.map(hexToRgb),
  });
  else {
    const s = stage(scene.kind);
    const ratio = Math.min(secondSeen || isSecond ? 1 : devicePixelRatio || 1, 2);
    // a stage still loading (or rebuilding) has not drawn yet: keep asking, even when paused
    // (a stage that failed for good shows its still preview: nothing to wait for)
    stagePending = !stages[scene.kind].failed && (!s || s.draw(t, world(), offset(), ratio, state.paused, { scene, colors: pal.motion, image: glassImage }) === false);
  }
}
requestAnimationFrame(frame);
const redraw = () => { lastDraw = 0; };
for (const id of ['bg', 'motion']) {
  $(id).addEventListener('webglcontextlost', e => { e.preventDefault(); lost = true; });
  $(id).addEventListener('webglcontextrestored', () => location.reload());
}
function layout() { ascii?.resize(); ascii?.setOffset(offset()); redraw(); }
addEventListener('resize', () => { fit(); layout(); announce(); });

/* ── apply state to the page ── */
const savedPalette = () => state.saved.find(p => p.id === state.palette);
function palette() {
  if (state.palette === 'custom') return customPalette(state.colors);
  const own = savedPalette();
  return own ? { ...customPalette(own.colors), id: own.id, name: own.name } : PALETTES.find(p => p.id === state.palette);
}

function fit() {
  msg.style.removeProperty('--size');
  const max = innerHeight * .62;
  let px = parseFloat(getComputedStyle(msg).fontSize) || 120;
  while (msg.scrollHeight > max && px > 28) { px -= 4; msg.style.setProperty('--size', px + 'px'); }
}

function apply() {
  const scene = sceneById(state.scene), pal = palette();
  // Sunlit Grass, Seagrass and Wheat Field bring their own background and text colors
  const own = scene.fixedPalette, fixed = !!own;
  const root = document.documentElement.style;
  root.setProperty('--bg', fixed ? own.bg : pal.bg);
  root.setProperty('--text', fixed ? own.text : pal.text);
  root.setProperty('--accent', pal.accent);
  document.body.dataset.palette = pal.id;
  document.body.dataset.kind = scene.kind;
  document.body.classList.toggle('has-second', !isSecond && !!secondSeen);
  document.body.classList.toggle('no-gl', scene.kind === 'ascii' ? !ascii : scene.kind === 'motion' ? !motion : !!stages[scene.kind]?.failed);
  document.body.style.setProperty('--still', scene.still ? `url(${scene.still})` : 'none');
  $('fixedNote').hidden = !fixed;
  $('glassImage').hidden = scene.stage !== 'glass';
  $('glassClear').hidden = !glassImage;

  const font = FONTS.find(([id]) => id === state.font);
  document.body.dataset.font = font[0];
  root.setProperty('--msg-font', font[2]);
  document.body.dataset.anim = state.anim;
  document.body.dataset.scroll = state.scroll;
  $('speedRow').hidden = state.scroll === 'none';
  $('speed').value = state.speed; $('speedVal').textContent = state.speed;
  root.setProperty('--scale', String(state.size / 100));
  $('textSize').value = state.size; $('textSizeVal').textContent = state.size + '%';
  if (msg.textContent !== state.msg && document.activeElement !== msg) msg.textContent = state.msg;
  if (input.value !== state.msg && document.activeElement !== input) input.value = state.msg;
  fit();
  buildTicker();

  ascii?.setPalette(pal);

  $('pauseBtn').firstChild.textContent = state.paused ? 'Play ' : 'Pause ';
  for (const b of document.querySelectorAll('#scenes [role=radio], #motions [role=radio]')) b.setAttribute('aria-checked', b.dataset.id === state.scene);
  buildSaved();
  for (const b of document.querySelectorAll('#palettes [role=radio]')) b.setAttribute('aria-checked', b.dataset.id === state.palette);
  const mine = savedPalette(), picks = mine ? mine.colors : state.colors;
  $('customColors').hidden = !mine && state.palette !== 'custom';
  $('saveRow').hidden = !!mine;
  $('deletePalette').hidden = !mine;
  if (mine) $('deletePalette').textContent = `Delete ${mine.name}`;
  if (picks) $('customColors').querySelectorAll('input[type=color]').forEach((el, i) => { if (document.activeElement !== el) el.value = picks[i]; });
  $('customDot').style.background = `linear-gradient(135deg,${pal.ramp[3]} 0 50%,${pal.bg} 50%)`;
  for (const [box, key] of [['anims', 'anim'], ['scrolls', 'scroll'], ['fonts', 'font']])
    for (const b of $(box).children) b.setAttribute('aria-checked', b.dataset.id === state[key]);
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
  if (ROW.includes(s)) b.querySelector('.name').dataset.key = i + 1;
  if (s.still) b.querySelector('.thumb').style.backgroundImage = `url(${s.still})`;
  b.onclick = () => commit({ scene: s.id });
  return b;
}
$('scenes').append(...ROW.map(tile));
$('motions').append(...ALL.filter(s => !ROW.includes(s)).map(tile));
const swatch = (id, name, onclick) => {
  const b = document.createElement('button');
  b.type = 'button'; b.setAttribute('role', 'radio'); b.dataset.id = id;
  b.innerHTML = `<i class="dot" aria-hidden="true"></i>`;
  b.append(name);
  b.onclick = onclick;
  return b;
};
$('palettes').append(...PALETTES.map(p => {
  const b = swatch(p.id, p.name, () => commit({ palette: p.id }));
  b.querySelector('.dot').style.background = `linear-gradient(135deg,${p.ramp[3]} 0 50%,${p.bg} 50%)`;
  return b;
}));
// Custom starts from the colors on screen, and keeps your picks after that
const custom = swatch('custom', 'Custom', () => {
  if (state.palette === 'custom') return;
  const p = palette();
  commit({ palette: 'custom', colors: state.colors || paletteColors(p) });
});
custom.querySelector('.dot').id = 'customDot';
$('palettes').append(custom);
// the pickers edit Custom, or the saved palette that is chosen
$('customColors').querySelectorAll('input[type=color]').forEach((el, i) => el.addEventListener('input', () => {
  const own = savedPalette();
  const colors = [...(own ? own.colors : state.colors)]; colors[i] = el.value;
  if (own) commit({ saved: state.saved.map(p => p === own ? { ...p, colors } : p) });
  else commit({ colors });
}));
let savedKey = null;
function buildSaved() {
  const key = JSON.stringify(state.saved);
  if (key === savedKey) return;
  savedKey = key;
  for (const b of $('palettes').querySelectorAll('[data-saved]')) b.remove();
  for (const p of state.saved) {
    const b = swatch(p.id, p.name, () => commit({ palette: p.id }));
    b.dataset.saved = '';
    const pal = customPalette(p.colors);
    b.querySelector('.dot').style.background = `linear-gradient(135deg,${pal.ramp[3]} 0 50%,${pal.bg} 50%)`;
    $('palettes').insertBefore(b, custom);
  }
}
function savePalette() {
  const field = $('paletteName'), name = field.value.trim().slice(0, 24);
  if (!name) { field.focus(); toast('Name the palette first'); return; }
  if (state.saved.length >= MAX_SAVED) { toast(`Up to ${MAX_SAVED} saved palettes`); return; }
  const id = 'u-' + Date.now().toString(36);
  commit({ saved: [...state.saved, { id, name, colors: [...state.colors] }], palette: id });
  field.value = '';
  toast(`Saved ${name}`);
}
$('savePalette').onclick = savePalette;
$('paletteName').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); savePalette(); } });
$('deletePalette').onclick = () => {
  const own = savedPalette();
  if (!own) return;
  commit({ saved: state.saved.filter(p => p !== own), palette: 'custom', colors: [...own.colors] });
  toast(`Deleted ${own.name}`);
};

const chip = (id, label, patch) => {
  const b = document.createElement('button');
  b.type = 'button'; b.setAttribute('role', 'radio'); b.dataset.id = id; b.textContent = label;
  b.onclick = () => commit(patch);
  return b;
};
$('anims').append(...ANIMS.map(([id, label]) => chip(id, label, { anim: id })));
$('scrolls').append(...SCROLLS.map(([id, label]) => chip(id, label, { scroll: id })));
$('fonts').append(...FONTS.map(([id, label, family]) => { const b = chip(id, label, { font: id }); b.style.fontFamily = family; return b; }));
$('speed').addEventListener('input', e => commit({ speed: +e.target.value }));
$('textSize').addEventListener('input', e => commit({ size: +e.target.value }));

/* ── Fluted Glass picture ──
   Kept apart from the state so the state stays small: a downscaled JPEG in
   localStorage, sent once to the other window when it changes. */
const GLASS_KEY = 'away_glass_image';
const isImageData = v => typeof v === 'string' && /^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(v);
let glassImage = isImageData(store.get(GLASS_KEY, null)) ? store.get(GLASS_KEY, null) : null;
function setGlassImage(data, { broadcast = true } = {}) {
  if (data !== null && !isImageData(data)) return;
  glassImage = data;
  try { data ? localStorage.setItem(GLASS_KEY, data) : localStorage.removeItem(GLASS_KEY); }
  catch { if (broadcast) toast('That picture is too large to keep after a reload'); }
  if (broadcast) bc?.postMessage({ type: 'glass-image', data });
  apply();
}
async function useGlassFile(file) {
  if (!file || !/^image\//.test(file.type)) return;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 2560 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    setGlassImage(c.toDataURL('image/jpeg', .85));
    const glass = ALL.find(x => x.stage === 'glass');
    if (state.scene !== glass.id) commit({ scene: glass.id });
    toast('Picture set behind the glass');
  } catch (err) { console.warn(err); toast('Could not read that picture'); }
}
$('glassFile').addEventListener('change', e => { useGlassFile(e.target.files[0]); e.target.value = ''; });
$('glassClear').onclick = () => { setGlassImage(null); toast('Glass shows your colors'); };
addEventListener('dragover', e => { if ([...(e.dataTransfer?.items || [])].some(i => i.type.startsWith('image/'))) { e.preventDefault(); document.body.classList.add('dropping'); } });
addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('dropping'); });
addEventListener('drop', e => {
  document.body.classList.remove('dropping');
  const file = [...(e.dataTransfer?.files || [])].find(f => f.type.startsWith('image/'));
  if (file) { e.preventDefault(); useGlassFile(file); }
});

/* ── text motion ──
   Type, Glitch and the scrolling ticker all read the shared wall clock, so
   both windows show the same letters at the same place. */
const GLITCH = '!<>-_\\/[]{}=+*^?#~';
function textAt(text, ms) {
  if (state.paused || state.anim === 'still' || !text) return text;
  if (state.anim === 'type') {
    // type at 150 ms a letter, hold 7 s, erase quickly, then a moment blank
    const n = text.length, TYPE = 150, HOLD = 7000, ERASE = 45, BLANK = 1000;
    const t = ms % (n * TYPE + HOLD + n * ERASE + BLANK);
    if (t < n * TYPE) return text.slice(0, Math.floor(t / TYPE) + 1) + '_';
    if (t < n * TYPE + HOLD) return text;
    const e = t - n * TYPE - HOLD;
    return e < n * ERASE ? text.slice(0, n - 1 - Math.floor(e / ERASE)) + '_' : '_';
  }
  const i = Math.floor((ms % 4200) / 52);   // glitch: scramble, then settle left to right
  if (i > text.length) return text;
  return [...text].map((c, j) => j < i || c === ' ' || c === '\n' ? c : GLITCH[Math.floor(Math.random() * GLITCH.length)]).join('');
}

let cycleW = 0;
function buildTicker() {
  const track = $('track');
  track.textContent = '';
  cycleW = 0;
  if (state.scroll === 'none') return;
  const text = state.msg.replace(/\s*\n\s*/g, ' ').trim() || ' ';
  const probe = document.createElement('span');
  probe.className = 'item'; probe.textContent = text;
  track.append(probe);
  cycleW = Math.max(40, probe.getBoundingClientRect().width);
  probe.style.width = cycleW + 'px';
  const n = Math.ceil(innerWidth / cycleW) + 2;
  for (let i = 1; i < n; i++) track.append(probe.cloneNode(true));
}
let lastText = '';
function textFrame() {
  requestAnimationFrame(textFrame);
  if (document.hidden) return;
  const ms = nowMs(), scrolling = state.scroll !== 'none';
  const base = scrolling ? state.msg.replace(/\s*\n\s*/g, ' ').trim() : state.msg;
  const shown = textAt(base, ms);
  if (scrolling) {
    if (!cycleW) buildTicker();
    const travel = ms / 1000 * state.speed * (state.scroll === 'left' ? 1 : -1) + offset();
    $('track').style.transform = `translate3d(${-(((travel % cycleW) + cycleW) % cycleW)}px,0,0)`;
    if (shown !== lastText) for (const el of $('track').children) el.textContent = shown;
  } else if (document.activeElement !== msg && shown !== lastText) msg.textContent = shown;
  lastText = shown;
}
requestAnimationFrame(textFrame);
// a font that finishes loading changes the text's width: measure again
document.fonts?.addEventListener?.('loadingdone', () => { fit(); if (state.scroll !== 'none') buildTicker(); });
msg.addEventListener('focus', () => { msg.textContent = state.msg; lastText = state.msg; });

/* Thumbnails are drawn once per palette with short-lived renderers, one scene
   per frame so opening the editor never stalls the display. */
let thumbsFor = '', thumbJob = 0;
function makeThumbs() {
  const pal = palette();
  if (thumbsFor === pal.id + pal.motion.join('')) return;
  thumbsFor = pal.id + pal.motion.join('');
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
    if (out && s.kind === 'ascii' && ta) { ta.render(.15); out.drawImage(ca, 0, 0, 192, 120); }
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
  const scene = /^[1-9]$/.test(k) && ROW[+k - 1];
  if (k === 'm') togglePanel();
  else if (k === 'f') toggleFullscreen();
  else if (k === 'c' || k === ' ') togglePause();
  else if (k === 't') commit({ anim: ANIMS[(ANIMS.findIndex(([id]) => id === state.anim) + 1) % ANIMS.length][0] });
  else if (k === 's') commit({ scroll: SCROLLS[(SCROLLS.findIndex(([id]) => id === state.scroll) + 1) % SCROLLS.length][0] });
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
