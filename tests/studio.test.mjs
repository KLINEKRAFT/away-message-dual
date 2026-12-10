import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';
import * as ascii from '../ascii.js';
import * as motion from '../motion.js';
import * as living from '../living-scenes.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const source = readFileSync(new URL('../app.js', import.meta.url), 'utf8')
  .replace(/^import .*?;\n/gm, '')
  .replace(/^export function/gm, 'function');

function app({ seed = {}, url = 'https://away.test/', reduced = false, before } = {}) {
  const dom = new JSDOM(html, { url, runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window, sent = [], channels = [];
  w.HTMLCanvasElement.prototype.getContext = () => null;
  w.matchMedia = () => ({ matches: reduced });
  w.BroadcastChannel = class { constructor() { channels.push(this); } postMessage(m) { sent.push(m); } close() {} };
  for (const [k, v] of Object.entries(seed)) w.localStorage.setItem(k, v);
  before?.(w);
  const ctx = dom.getInternalVMContext();
  Object.assign(ctx, ascii, motion, living);
  new vm.Script(source, { filename: 'app.js' }).runInContext(ctx);
  const receive = data => channels[0].onmessage({ data });
  return { w, doc: w.document, sent, receive, run: c => vm.runInContext(c, ctx), close: () => w.close() };
}
const key = (a, k) => a.w.dispatchEvent(new a.w.KeyboardEvent('keydown', { key: k, bubbles: true }));

test('every scene and palette loops on the shared wall clock', () => {
  assert.equal(ascii.loopPhase(0), 0);
  assert.equal(ascii.loopPhase(ascii.PERIOD_S * 1000), 0);
  assert.ok(Math.abs(ascii.loopPhase(ascii.PERIOD_S * 250) - .25) < 1e-9);
  assert.ok(ascii.loopPhase(-1000) >= 0);
  assert.equal(new Set(ascii.SCENES.map(s => s.id)).size, ascii.SCENES.length);
  for (const p of ascii.PALETTES) {
    for (const c of [p.bg, p.accent, p.text, ...p.ramp, ...p.motion]) assert.match(c, /^#[0-9a-f]{6}$/);
    assert.equal(p.ramp.length, 4);
    assert.equal(p.motion.length, 3);
  }
});

test('the old motion scenes are all back, each with shader source or a stage', () => {
  const ids = motion.MOTION_SCENES.map(s => s.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(ids.length, 21);
  for (const id of ['m-gradient-drift', 'm-aurora', 'm-silk-flow', 'm-light-ribbons', 'm-halftone-mono', 'm-dithered-saturn']) assert.ok(ids.includes(id), id);
  for (const s of motion.MOTION_SCENES) {
    assert.match(s.id, /^m-[a-z-]+$/);
    if (s.stage) assert.ok(s.fixedPalette);
    else assert.match(s.src, /void main/);
  }
});

test('opens without WebGL and builds the editor', () => {
  const a = app();
  try {
    assert.ok(a.doc.body.classList.contains('no-gl'));
    assert.equal(a.doc.querySelectorAll('#scenes [role=radio]').length, ascii.SCENES.length + living.LIVING_SCENES.length);
    assert.equal(a.doc.querySelectorAll('#motions [role=radio]').length, motion.MOTION_SCENES.length);
    assert.equal(a.doc.querySelectorAll('#palettes [role=radio]').length, ascii.PALETTES.length);
    assert.equal(a.doc.querySelector('#scenes [aria-checked=true]').dataset.id, 'grass');
    assert.ok(a.doc.getElementById('clock').textContent);
    key(a, 'm');
    assert.ok(a.doc.body.classList.contains('open'));
    assert.equal(a.doc.getElementById('panel').inert, false);
  } finally { a.close(); }
});

test('message edits save, broadcast and survive reload', () => {
  const a = app();
  try {
    const input = a.doc.getElementById('msgInput');
    input.value = 'At an appointment\nBack at 2';
    input.dispatchEvent(new a.w.Event('input', { bubbles: true }));
    assert.equal(a.doc.getElementById('msg').textContent, 'At an appointment\nBack at 2');
    assert.equal(a.sent.at(-1).state.msg, 'At an appointment\nBack at 2');
    const saved = a.w.localStorage.getItem('away_v7');
    a.close();
    const b = app({ seed: { away_v7: saved } });
    try { assert.equal(b.doc.getElementById('msg').textContent, 'At an appointment\nBack at 2'); } finally { b.close(); }
  } finally { a.close(); }
});

test('quick messages, scene keys and palettes update state', () => {
  const a = app();
  try {
    a.doc.querySelector('#quick button').click();
    assert.equal(a.run('away.state.msg'), 'Out to lunch');
    key(a, '3');
    assert.equal(a.run('away.state.scene'), 'contour');
    a.doc.querySelector('#palettes [data-id=night]').click();
    assert.equal(a.doc.body.dataset.palette, 'night');
    assert.equal(a.doc.documentElement.style.getPropertyValue('--bg'), ascii.PALETTES.find(p => p.id === 'night').bg);
    a.doc.querySelector('#motions [data-id=m-aurora]').click();
    assert.equal(a.doc.body.dataset.kind, 'motion');
    key(a, 'c');
    assert.equal(a.run('away.state.paused'), true);
    assert.ok(a.run('away.state.pausedAtMs') > 0);
  } finally { a.close(); }
});

test('bad saved state is repaired and the old studio message is kept', () => {
  const a = app({ seed: { away_v7: '{"scene":"bokeh","palette":"neon","msg":42,"pausedAtMs":"x"}' } });
  try {
    assert.deepEqual(
      JSON.parse(JSON.stringify(a.run('away.state'))),
      { msg: 'Be right back', scene: 'grass', palette: 'meadow', paused: false, pausedAtMs: 0, anim: 'still', scroll: 'none', speed: 140, font: 'inter', size: 100 });
  } finally { a.close(); }
  const b = app({ seed: { away_msg: 'Gone for coffee', away_scene_name: 'Silk Flow' } });
  try {
    assert.equal(b.run('away.state.msg'), 'Gone for coffee');
    assert.equal(b.run('away.state.scene'), 'm-silk-flow');
  } finally { b.close(); }
  const c = app({ seed: { away_v6: '{"msg":"Back at 3","scene":"drift"}' } });
  try { assert.equal(c.run('away.state.msg'), 'Back at 3'); } finally { c.close(); }
});

test('a scene link wins over the saved scene, and reduced motion starts paused', () => {
  const a = app({ url: 'https://away.test/?scene=Rain', reduced: true });
  try {
    assert.equal(a.run('away.state.scene'), 'rain');
    assert.equal(a.run('away.state.paused'), true);
  } finally { a.close(); }
  const b = app({ url: 'https://away.test/?scene=aurora' });
  try { assert.equal(b.run('away.state.scene'), 'm-aurora'); } finally { b.close(); }
});

test('second screen follows state and hides the message; first hands over clock and mark', () => {
  const second = app({ url: 'https://away.test/?monitor=2' });
  try {
    assert.ok(second.doc.body.classList.contains('second'));
    assert.ok(second.sent.some(m => m.type === 'hello-second'));
    second.receive({ type: 'state', state: { msg: 'In a meeting', scene: 'tide', palette: 'forest' } });
    assert.equal(second.run('away.state.scene'), 'tide');
    assert.equal(second.doc.body.dataset.palette, 'forest');
  } finally { second.close(); }
  const first = app();
  try {
    first.receive({ type: 'hello-second' });
    assert.ok(first.doc.body.classList.contains('has-second'));
    assert.ok(first.sent.some(m => m.type === 'width'));
  } finally { first.close(); }
});

test('text animation, scroll and font choices save and sync; Cormorant is gone', () => {
  const a = app();
  try {
    const ids = box => [...a.doc.querySelectorAll(`#${box} [role=radio]`)].map(b => b.dataset.id);
    assert.deepEqual(ids('anims'), ['still', 'type', 'glitch']);
    assert.deepEqual(ids('scrolls'), ['none', 'left', 'right']);
    assert.deepEqual(ids('fonts'), ['inter', 'outfit', 'dm-mono', 'syne']);
    assert.ok(!/cormorant/i.test(a.doc.documentElement.outerHTML));
    a.doc.querySelector('#anims [data-id=glitch]').click();
    a.doc.querySelector('#scrolls [data-id=left]').click();
    a.doc.querySelector('#fonts [data-id=syne]').click();
    assert.equal(a.doc.body.dataset.anim, 'glitch');
    assert.equal(a.doc.body.dataset.scroll, 'left');
    assert.equal(a.doc.body.dataset.font, 'syne');
    assert.equal(a.doc.getElementById('speedRow').hidden, false);
    assert.ok(a.doc.querySelectorAll('#track .item').length >= 3);
    const last = a.sent.at(-1).state;
    assert.equal(last.anim, 'glitch'); assert.equal(last.scroll, 'left'); assert.equal(last.font, 'syne');
    key(a, 't');
    assert.equal(a.run('away.state.anim'), 'still');
  } finally { a.close(); }
  const b = app({ seed: { away_v7: '{"anim":"wave","scroll":"up","font":"cormorant","speed":9999}' } });
  try {
    const s = b.run('away.state');
    assert.equal(s.anim, 'still'); assert.equal(s.scroll, 'none'); assert.equal(s.font, 'inter'); assert.equal(s.speed, 400);
  } finally { b.close(); }
  const c = app({ seed: { away_anim: 'a-type', away_scroll: 'scroll-right', away_font: 'Cormorant', away_speed: '200' } });
  try {
    const s = c.run('away.state');
    assert.equal(s.anim, 'type'); assert.equal(s.scroll, 'right'); assert.equal(s.font, 'inter'); assert.equal(s.speed, 200);
  } finally { c.close(); }
});

test('Sunlit Grass sits with the ASCII backgrounds, on key 6 and by link, with its own colours', () => {
  const a = app();
  try {
    assert.ok(a.doc.querySelector('#scenes [data-id=sunlit-grass]'));
    assert.ok(a.doc.getElementById('living'));
    key(a, '6');
    assert.equal(a.run('away.state.scene'), 'sunlit-grass');
    assert.equal(a.doc.body.dataset.kind, 'living');
    assert.equal(a.doc.documentElement.style.getPropertyValue('--bg'), '#07130d');
    assert.equal(a.doc.documentElement.style.getPropertyValue('--text'), '#f3f7e6');
    assert.equal(a.doc.getElementById('fixedNote').hidden, false);
    assert.match(a.doc.body.style.getPropertyValue('--still'), /scenes\/sunlit-grass\.webp/);
    a.doc.querySelector('#palettes [data-id=night]').click();     // the picker must not recolour it
    assert.equal(a.doc.documentElement.style.getPropertyValue('--bg'), '#07130d');
    key(a, '1');
    assert.equal(a.run('away.state.scene'), 'grass');
    assert.equal(a.doc.getElementById('fixedNote').hidden, true);
  } finally { a.close(); }
  const linked = app({ url: 'https://away.test/?scene=sunlit-grass' });
  try { assert.equal(linked.run('away.state.scene'), 'sunlit-grass'); } finally { linked.close(); }
});

test('a saved Sunlit Grass scene survives reload, and Halftone keeps its cream and ink', () => {
  const a = app({ seed: { away_v7: JSON.stringify({ scene: 'sunlit-grass' }) } });
  try {
    assert.equal(a.run('away.state.scene'), 'sunlit-grass');
    a.doc.querySelector('#motions [data-id=m-halftone-mono]').click();
    assert.equal(a.doc.documentElement.style.getPropertyValue('--bg'), '#f2f0ea');
  } finally { a.close(); }
});

test('the first window tells the second its size every time the second says hello', () => {
  const a = app();
  try {
    a.receive({ type: 'hello-second', w: 1920, h: 1080 });
    a.sent.length = 0;
    a.receive({ type: 'hello-second', w: 1920, h: 1080 });
    assert.ok(a.sent.some(m => m.type === 'width'), 'a reloaded second window never learns the first height');
  } finally { a.close(); }
});

test('a paused background whose stage failed is drawn once, not every frame', async () => {
  const a = app({ seed: { away_v7: JSON.stringify({ scene: 'm-halftone-mono', paused: true, pausedAtMs: 1 }) } });
  try {
    a.run(`stages.halftone.failed = true; stages.halftone.promise = Promise.resolve();`);
    await new Promise(r => setTimeout(r, 300));
    assert.equal(a.run('sceneById(away.state.scene).kind'), 'halftone');
    assert.equal(a.run('stagePending'), false);
  } finally { a.close(); }
});

const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8');

test('the message has no shadow behind it', () => {
  assert.doesNotMatch(css, /text-shadow/);
});

test('Type writes at a readable pace and holds the whole message', () => {
  const a = app({ seed: { away_v7: JSON.stringify({ msg: 'Be right back', anim: 'type' }) } });
  try {
    const at = ms => a.run(`textAt('Be right back', ${ms})`);
    assert.ok(at(1000).replace('_', '').length <= 8, `one second in shows "${at(1000)}"`);
    const whole = [];
    for (let ms = 0; ms < 30000; ms += 100) whole.push(at(ms) === 'Be right back');
    assert.ok(whole.filter(Boolean).length * 100 >= 5000, 'the whole message shows for at least 5 s');
  } finally { a.close(); }
});

test('scrolling copies keep a clear gap and are measured again once a font loads', () => {
  const gap = /#track \.item\{[^}]*padding-right:([\d.]+)em/.exec(css);
  assert.ok(gap && +gap[1] >= 1.2, 'gap between copies');
  let fonts;
  const a = app({ seed: { away_v7: JSON.stringify({ msg: 'Be right back', scroll: 'left' }) },
    before: w => { fonts = new w.EventTarget(); Object.defineProperty(w.document, 'fonts', { value: fonts }); } });
  try {
    const first = a.doc.querySelector('#track .item');
    fonts.dispatchEvent(new a.w.Event('loadingdone'));
    assert.notEqual(a.doc.querySelector('#track .item'), first);
  } finally { a.close(); }
});

test('text size is a saved, synced setting with sensible limits', () => {
  const a = app({ seed: { away_v7: JSON.stringify({ size: 999 }) } });
  try {
    assert.equal(a.run('away.state.size'), 160);
    const input = a.doc.getElementById('textSize');
    input.value = '80'; input.dispatchEvent(new a.w.Event('input'));
    assert.equal(a.run('away.state.size'), 80);
    assert.equal(a.doc.documentElement.style.getPropertyValue('--scale'), '0.8');
    assert.ok(a.sent.some(m => m.type === 'state' && m.state.size === 80));
    assert.equal(JSON.parse(a.w.localStorage.getItem('away_v7')).size, 80);
  } finally { a.close(); }
  const b = app({ seed: { away_v7: '{}' } });
  try { assert.equal(b.run('away.state.size'), 100); } finally { b.close(); }
});

test('the ASCII backgrounds no longer darken a box behind the message', () => {
  const a = app();
  try {
    a.doc.getElementById('msg').getBoundingClientRect = () => ({ left: 10, top: 10, right: 500, bottom: 100, width: 490, height: 90 });
    a.run(`ascii = { resize() {}, setOffset() {}, setHole(h) { globalThis.lastHole = h; } }; layout();`);
    assert.ok(a.run('globalThis.lastHole') == null);
  } finally { a.close(); }
});

test('Seagrass and Wheat Field sit on keys 7 and 8, by link, each with its own colours and preview', () => {
  const a = app();
  try {
    for (const [k, id, bg, text] of [['7', 'seagrass', '#041a1c', '#e9f6f1'], ['8', 'wheat-field', '#1a1106', '#fbf3df']]) {
      assert.ok(a.doc.querySelector(`#scenes [data-id=${id}]`), id);
      key(a, k);
      assert.equal(a.run('away.state.scene'), id);
      assert.equal(a.doc.body.dataset.kind, 'living');
      assert.equal(a.doc.documentElement.style.getPropertyValue('--bg'), bg);
      assert.equal(a.doc.documentElement.style.getPropertyValue('--text'), text);
      assert.match(a.doc.body.style.getPropertyValue('--still'), new RegExp(`scenes/${id}\\.webp`));
      a.doc.querySelector('#palettes [data-id=night]').click();
      assert.equal(a.doc.documentElement.style.getPropertyValue('--bg'), bg);
    }
    key(a, '6');
    assert.equal(a.run('away.state.scene'), 'sunlit-grass');
    key(a, '9');                                              // nothing on 9
    assert.equal(a.run('away.state.scene'), 'sunlit-grass');
  } finally { a.close(); }
  for (const id of ['seagrass', 'wheat-field']) {
    const linked = app({ url: `https://away.test/?scene=${id}` });
    try { assert.equal(linked.run('away.state.scene'), id); } finally { linked.close(); }
  }
});
