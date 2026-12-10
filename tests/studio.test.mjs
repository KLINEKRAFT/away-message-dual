import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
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
    assert.equal(p.motion.length, 4);
  }
});

test('the old motion scenes are all back, each with shader source or a stage', () => {
  const ids = motion.MOTION_SCENES.map(s => s.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(ids.length, 16);
  for (const id of ['m-gradient-drift', 'm-aurora', 'm-silk-flow', 'm-contour-lines', 'm-halftone-mono']) assert.ok(ids.includes(id), id);
  for (const s of motion.MOTION_SCENES) {
    assert.match(s.id, /^m-[a-z-]+$/);
    if (s.stage) assert.ok(!s.fixedPalette, s.id);
    else assert.match(s.src, /void main/);
  }
});

test('opens without WebGL and builds the editor', () => {
  const a = app();
  try {
    assert.ok(a.doc.body.classList.contains('no-gl'));
    assert.equal(a.doc.querySelectorAll('#scenes [role=radio]').length, ascii.SCENES.length + living.LIVING_SCENES.length);
    assert.equal(a.doc.querySelectorAll('#motions [role=radio]').length, motion.MOTION_SCENES.length);
    assert.equal(a.doc.querySelectorAll('#palettes [role=radio]').length, ascii.PALETTES.length + 1);   // and Custom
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
    assert.equal(a.run('away.state.scene'), 'seagrass');
    key(a, '1');
    assert.equal(a.run('away.state.scene'), 'grass');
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
      { msg: 'Be right back', scene: 'grass', palette: 'meadow', paused: false, pausedAtMs: 0, anim: 'still', scroll: 'none', speed: 140, font: 'inter', size: 100, colors: null, saved: [] });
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
  const a = app({ url: 'https://away.test/?scene=Wheat%20Field', reduced: true });
  try {
    assert.equal(a.run('away.state.scene'), 'wheat-field');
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
    second.receive({ type: 'state', state: { msg: 'In a meeting', scene: 'seagrass', palette: 'forest' } });
    assert.equal(second.run('away.state.scene'), 'seagrass');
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

test('Sunlit Grass sits with the ASCII backgrounds, on key 2 and by link, with its own colours', () => {
  const a = app();
  try {
    assert.ok(a.doc.querySelector('#scenes [data-id=sunlit-grass]'));
    assert.ok(a.doc.getElementById('living'));
    key(a, '2');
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

test('a saved Sunlit Grass scene survives reload, and Halftone takes the palette', () => {
  const a = app({ seed: { away_v7: JSON.stringify({ scene: 'sunlit-grass' }) } });
  try {
    assert.equal(a.run('away.state.scene'), 'sunlit-grass');
    a.doc.querySelector('#motions [data-id=m-halftone-mono]').click();
    assert.equal(a.doc.documentElement.style.getPropertyValue('--bg'), ascii.PALETTES[0].bg);
    assert.equal(a.doc.getElementById('fixedNote').hidden, true);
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

test('Seagrass and Wheat Field sit on keys 3 and 4, by link, each with its own colours and preview', () => {
  const a = app();
  try {
    for (const [k, id, bg, text] of [['3', 'seagrass', '#041a1c', '#e9f6f1'], ['4', 'wheat-field', '#1a1106', '#fbf3df']]) {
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
    key(a, '2');
    assert.equal(a.run('away.state.scene'), 'sunlit-grass');
    key(a, '5');                                              // nothing on 5
    assert.equal(a.run('away.state.scene'), 'sunlit-grass');
  } finally { a.close(); }
  for (const id of ['seagrass', 'wheat-field']) {
    const linked = app({ url: `https://away.test/?scene=${id}` });
    try { assert.equal(linked.run('away.state.scene'), id); } finally { linked.close(); }
  }
});

test('the removed backgrounds are gone, and a saved or linked one falls back to Grass', () => {
  assert.deepEqual(ascii.SCENES.map(s => s.id), ['grass']);
  const ids = motion.MOTION_SCENES.map(s => s.id);
  for (const gone of ['m-grid-field', 'm-starfield', 'm-lava-lamp', 'm-bokeh-drift', 'm-tidal-bands', 'm-light-ribbons', 'm-dithered-saturn'])
    assert.ok(!ids.includes(gone), gone);
  assert.ok(!existsSync(new URL('../saturn-stage.js', import.meta.url)));
  assert.doesNotMatch(html, /saturn/i);
  assert.doesNotMatch(css, /saturn/i);
  for (const [seed, url] of [[{ away_v7: '{"scene":"m-lava-lamp"}' }, undefined], [{ away_v7: '{"scene":"tide"}' }, undefined], [{}, 'https://away.test/?scene=rain']]) {
    const a = app({ seed, url });
    try { assert.equal(a.run('away.state.scene'), 'grass'); } finally { a.close(); }
  }
  const a = app();
  try {
    assert.deepEqual([...a.doc.querySelectorAll('#scenes [role=radio]')].map(b => b.dataset.id), ['grass', 'sunlit-grass', 'seagrass', 'wheat-field']);
  } finally { a.close(); }
});

test('the editor says Color, not Colour', () => {
  assert.doesNotMatch(html, /colour/i);
  const a = app();
  try { assert.equal(a.doc.querySelector('#palettes').closest('section').querySelector('.lbl').textContent, 'Color'); } finally { a.close(); }
});

test('custom palettes are well formed for any five colors', () => {
  for (const colors of [['#155742', '#efe6d0', '#0b2a20', '#f5f1e6', '#05140f'], ['#ffffff', '#ffffff', '#ffffff', '#000000', '#ffffff'], ['#000000', '#000000', '#000000', '#ffffff', '#000000']]) {
    const p = ascii.customPalette(colors);
    assert.equal(p.id, 'custom');
    for (const c of [p.bg, p.accent, p.text, ...p.ramp, ...p.motion]) assert.match(c, /^#[0-9a-f]{6}$/);
    assert.equal(p.ramp.length, 4);
    assert.deepEqual(p.motion, [...colors.slice(0, 3), colors[4]]);
    assert.equal(p.text, colors[3]);
  }
});

test('Custom color starts from the current palette, and its pickers color the motions and text', () => {
  const a = app();
  try {
    const picker = () => a.doc.getElementById('customColors');
    assert.ok(a.doc.querySelector('#palettes [data-id=custom]'));
    assert.equal(picker().hidden, true);
    a.doc.querySelector('#motions [data-id=m-aurora]').click();
    a.doc.querySelector('#palettes [data-id=forest]').click();
    a.doc.querySelector('#palettes [data-id=custom]').click();
    const forest = ascii.PALETTES.find(p => p.id === 'forest');
    assert.equal(a.run('away.state.palette'), 'custom');
    assert.deepEqual([...a.run('away.state.colors')], [...forest.motion.slice(0, 3), forest.text, forest.motion[3]]);
    assert.equal(picker().hidden, false);
    const inputs = [...picker().querySelectorAll('input[type=color]')];
    assert.equal(inputs.length, 5);
    assert.equal(inputs[0].value, forest.motion[0]);
    inputs[0].value = '#155742'; inputs[0].dispatchEvent(new a.w.Event('input', { bubbles: true }));
    inputs[3].value = '#efe6d0'; inputs[3].dispatchEvent(new a.w.Event('input', { bubbles: true }));
    assert.equal(a.run('palette().motion[0]'), '#155742');
    assert.equal(a.doc.documentElement.style.getPropertyValue('--text'), '#efe6d0');
    assert.deepEqual([...a.sent.at(-1).state.colors], ['#155742', forest.motion[1], forest.motion[2], '#efe6d0', forest.motion[3]]);
    // the fifth picker is the background, for the motions and behind the message
    inputs[4].value = '#221133'; inputs[4].dispatchEvent(new a.w.Event('input', { bubbles: true }));
    assert.equal(a.run('palette().motion[3]'), '#221133');
    assert.equal(a.doc.documentElement.style.getPropertyValue('--bg'), '#221133');
    assert.match(inputs[4].parentElement.textContent, /Background/);
    // picks are kept when you leave Custom and come back
    a.doc.querySelector('#palettes [data-id=night]').click();
    assert.equal(picker().hidden, true);
    a.doc.querySelector('#palettes [data-id=custom]').click();
    assert.equal(a.run('away.state.colors[0]'), '#155742');
    // a background with its own colors ignores the custom ones, and says so
    key(a, '2');
    assert.equal(a.doc.documentElement.style.getPropertyValue('--text'), '#f3f7e6');
    assert.equal(a.doc.getElementById('fixedNote').hidden, false);
  } finally { a.close(); }
});

test('saved custom colors are checked, and a custom palette without colors gets some', () => {
  const a = app({ seed: { away_v7: '{"palette":"custom","colors":["red","#12","#000000","#ffffff"]}' } });
  try {
    const colors = [...a.run('away.state.colors')];
    assert.equal(colors.length, 5);
    for (const c of colors) assert.match(c, /^#[0-9a-f]{6}$/);
  } finally { a.close(); }
  const b = app({ seed: { away_v7: '{"palette":"custom","colors":["#ABCDEF","#000000","#111111","#ffffff"]}' } });
  // four colors from before the Background picker get a background made from the shadow
  try {
    const colors = [...b.run('away.state.colors')];
    assert.deepEqual(colors.slice(0, 4), ['#abcdef', '#000000', '#111111', '#ffffff']);
    assert.equal(colors[4], ascii.customPalette(['#abcdef', '#000000', '#111111', '#ffffff']).bg);
  } finally { b.close(); }
});

test('a custom palette can be saved by name, chosen again, edited and deleted', () => {
  const a = app();
  try {
    a.doc.querySelector('#palettes [data-id=custom]').click();
    const inputs = () => [...a.doc.querySelectorAll('#customColors input[type=color]')];
    inputs()[0].value = '#155742'; inputs()[0].dispatchEvent(new a.w.Event('input', { bubbles: true }));
    const name = a.doc.getElementById('paletteName');
    name.value = '  Klinekraft  ';
    a.doc.getElementById('savePalette').click();
    const saved = a.run('away.state.saved');
    assert.equal(saved.length, 1);
    assert.equal(saved[0].name, 'Klinekraft');
    assert.equal(saved[0].colors[0], '#155742');
    const id = saved[0].id;
    assert.equal(a.run('away.state.palette'), id);
    const chip = a.doc.querySelector(`#palettes [data-id="${id}"]`);
    assert.ok(chip, 'saved palette has a chip');
    assert.match(chip.textContent, /Klinekraft/);
    assert.equal(chip.getAttribute('aria-checked'), 'true');
    assert.equal(a.run('palette().motion[0]'), '#155742');
    // editing while it is chosen updates the saved palette
    inputs()[1].value = '#efe6d0'; inputs()[1].dispatchEvent(new a.w.Event('input', { bubbles: true }));
    assert.equal(a.run('away.state.saved[0].colors[1]'), '#efe6d0');
    // choose something else, then come back to it
    a.doc.querySelector('#palettes [data-id=night]').click();
    a.doc.querySelector(`#palettes [data-id="${id}"]`).click();
    assert.equal(a.run('palette().motion[1]'), '#efe6d0');
    // it syncs and survives a reload
    assert.equal(a.sent.at(-1).state.saved[0].name, 'Klinekraft');
    const b = app({ seed: { away_v7: a.w.localStorage.getItem('away_v7') } });
    try { assert.ok(b.doc.querySelector(`#palettes [data-id="${id}"]`)); } finally { b.close(); }
    // the other window rebuilds its chips when a palette arrives
    const c = app();
    try {
      c.receive({ type: 'state', state: JSON.parse(a.w.localStorage.getItem('away_v7')) });
      assert.ok(c.doc.querySelector(`#palettes [data-id="${id}"]`));
    } finally { c.close(); }
    // delete
    a.doc.getElementById('deletePalette').click();
    assert.equal(a.run('away.state.saved.length'), 0);
    assert.ok(!a.doc.querySelector(`#palettes [data-id="${id}"]`));
    assert.equal(a.run('away.state.palette'), 'custom');
  } finally { a.close(); }
});

test('saving needs a name, and saved palettes are checked and capped', () => {
  const a = app();
  try {
    a.doc.querySelector('#palettes [data-id=custom]').click();
    a.doc.getElementById('paletteName').value = '   ';
    a.doc.getElementById('savePalette').click();
    assert.equal(a.run('away.state.saved.length'), 0);
  } finally { a.close(); }
  const many = Array.from({ length: 20 }, (_, i) => ({ id: 'u-' + i, name: 'P' + i, colors: ['#000000', '#111111', '#222222', '#ffffff'] }));
  const junk = [{ id: 'meadow', name: 'Clash', colors: ['#000000', '#111111', '#222222', '#ffffff'] }, { id: 'u-x', name: 7, colors: [] }, null, 'nope'];
  const b = app({ seed: { away_v7: JSON.stringify({ saved: [...junk, ...many], palette: 'u-3' }) } });
  try {
    const saved = b.run('away.state.saved');
    assert.equal(saved.length, 12);
    for (const p of saved) { assert.match(p.id, /^u-/); assert.equal(typeof p.name, 'string'); assert.equal(p.colors.length, 5); }
    assert.equal(b.run('away.state.palette'), 'u-3');
  } finally { b.close(); }
  const c = app({ seed: { away_v7: JSON.stringify({ palette: 'u-gone' }) } });
  try { assert.equal(c.run('away.state.palette'), 'meadow'); } finally { c.close(); }
});

test('the new stages have canvases, and follow the color picker', () => {
  const a = app();
  try {
    for (const [id, kind] of [['m-dither-clouds', 'clouds'], ['m-fluted-glass', 'glass']]) {
      assert.ok(a.doc.getElementById(kind), `#${kind} canvas`);
      a.doc.querySelector(`#motions [data-id=${id}]`).click();
      assert.equal(a.doc.body.dataset.kind, kind);
      a.doc.querySelector('#palettes [data-id=forest]').click();
      assert.equal(a.doc.documentElement.style.getPropertyValue('--bg'), ascii.PALETTES.find(p => p.id === 'forest').bg);
      assert.equal(a.doc.getElementById('fixedNote').hidden, true);
    }
  } finally { a.close(); }
});

test('Fluted Glass takes a dropped-in image, shares it with the second screen, and can go back to colors', () => {
  const a = app();
  try {
    const box = a.doc.getElementById('glassImage');
    assert.equal(box.hidden, true);
    a.doc.querySelector('#motions [data-id=m-fluted-glass]').click();
    assert.equal(box.hidden, false);
    assert.equal(a.doc.getElementById('glassClear').hidden, true);
    const url = 'data:image/jpeg;base64,AAAA';
    a.run(`setGlassImage(${JSON.stringify(url)})`);
    assert.equal(a.w.localStorage.getItem('away_glass_image'), url);
    assert.ok(a.sent.some(m => m.type === 'glass-image' && m.data === url));
    assert.equal(a.run('glassImage'), url);
    assert.equal(a.doc.getElementById('glassClear').hidden, false);
    a.doc.getElementById('glassClear').click();
    assert.equal(a.w.localStorage.getItem('away_glass_image'), null);
    assert.equal(a.run('glassImage'), null);
    assert.ok(a.sent.some(m => m.type === 'glass-image' && m.data === null));
  } finally { a.close(); }
  const second = app({ url: 'https://away.test/?monitor=2', seed: { away_glass_image: 'data:image/png;base64,BBBB' } });
  try {
    assert.equal(second.run('glassImage'), 'data:image/png;base64,BBBB');
    second.receive({ type: 'glass-image', data: 'data:image/png;base64,CCCC' });
    assert.equal(second.run('glassImage'), 'data:image/png;base64,CCCC');
    second.receive({ type: 'glass-image', data: 'javascript:alert(1)' });
    assert.equal(second.run('glassImage'), 'data:image/png;base64,CCCC', 'only image data URLs are accepted');
  } finally { second.close(); }
});
