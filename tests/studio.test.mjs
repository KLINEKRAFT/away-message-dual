import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';
import * as ascii from '../ascii.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const source = readFileSync(new URL('../app.js', import.meta.url), 'utf8')
  .replace(/^import .*?;\n/m, '')
  .replace(/^export function/gm, 'function');

function app({ seed = {}, url = 'https://away.test/', reduced = false } = {}) {
  const dom = new JSDOM(html, { url, runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window, sent = [], channels = [];
  w.HTMLCanvasElement.prototype.getContext = () => null;
  w.matchMedia = () => ({ matches: reduced });
  w.BroadcastChannel = class { constructor() { channels.push(this); } postMessage(m) { sent.push(m); } close() {} };
  for (const [k, v] of Object.entries(seed)) w.localStorage.setItem(k, v);
  const ctx = dom.getInternalVMContext();
  Object.assign(ctx, ascii);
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
  for (const p of ascii.PALETTES) for (const c of [p.bg, p.ink, p.accent, p.text]) assert.match(c, /^#[0-9a-f]{6}$/);
});

test('opens without WebGL and builds the editor', () => {
  const a = app();
  try {
    assert.ok(a.doc.body.classList.contains('no-gl'));
    assert.equal(a.doc.querySelectorAll('#scenes [role=radio]').length, ascii.SCENES.length);
    assert.equal(a.doc.querySelectorAll('#palettes [role=radio]').length, ascii.PALETTES.length);
    assert.equal(a.doc.querySelector('#scenes [aria-checked=true]').dataset.id, 'drift');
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
    const saved = a.w.localStorage.getItem('away_v6');
    a.close();
    const b = app({ seed: { away_v6: saved } });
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
    assert.equal(a.doc.documentElement.style.getPropertyValue('--bg'), '#0e1110');
    key(a, 'c');
    assert.equal(a.run('away.state.paused'), true);
  } finally { a.close(); }
});

test('bad saved state is repaired and the old studio message is kept', () => {
  const a = app({ seed: { away_v6: '{"scene":"bokeh","palette":"neon","msg":42,"pausedAt":"x"}' } });
  try {
    assert.deepEqual(
      JSON.parse(JSON.stringify(a.run('away.state'))),
      { msg: 'Be right back', scene: 'drift', palette: 'paper', paused: false, pausedAt: 0 });
  } finally { a.close(); }
  const b = app({ seed: { away_msg: 'Gone for coffee' } });
  try { assert.equal(b.run('away.state.msg'), 'Gone for coffee'); } finally { b.close(); }
});

test('a scene link wins over the saved scene, and reduced motion starts paused', () => {
  const a = app({ url: 'https://away.test/?scene=Rain', reduced: true });
  try {
    assert.equal(a.run('away.state.scene'), 'rain');
    assert.equal(a.run('away.state.paused'), true);
  } finally { a.close(); }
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
