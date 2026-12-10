import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import * as L from '../living-scenes.js';

test('living scene list and loop time', () => {
  const s = L.LIVING_SCENES.find(x => x.id === 'sunlit-grass');
  assert.equal(s.name, 'Sunlit Grass');
  assert.deepEqual(s.fixedPalette, { bg: '#07130d', text: '#f3f7e6' });
  assert.equal(L.livingPhase(0), 0);
  assert.equal(L.livingPhase(12), 0);
  assert.ok(Math.abs(L.livingPhase(3) - .25) < 1e-9);
  // the app wraps time at 3600 s; the phase must not jump there
  assert.ok(Math.abs(L.livingPhase(3599.999) - 1) < 1e-3 || L.livingPhase(3599.999) < 1e-3);
  assert.equal(L.livingPhase(3600 % 3600), 0);
  assert.ok(L.livingPhase(-1) >= 0 && L.livingPhase(-1) < 1);
});

test('cover crop keeps the centre for one and two screens', () => {
  const one = L.coverCrop(1672, 941, 1920, 1080);
  assert.equal(one.sw, 1672);
  assert.ok(Math.abs(one.sh - 941) <= 1 && one.sx === 0 && one.sy <= 1);
  const two = L.coverCrop(1672, 941, 3840, 1080);
  assert.equal(two.sw, 1672);
  assert.ok(Math.abs(two.sh - 1672 * 1080 / 3840) <= 1);
  assert.ok(Math.abs(two.sy - (941 - two.sh) / 2) <= 1);
  const tall = L.coverCrop(1672, 941, 1080, 1920);
  assert.equal(tall.sh, 941);
  assert.ok(Math.abs(tall.sx - (1672 - tall.sw) / 2) <= 1);
});

test('blade count follows shape, is capped and never zero', () => {
  assert.equal(L.bladeCount(1920, 1080, 1), Math.round(97517 * 1920 / 1080));
  assert.equal(L.bladeCount(3840, 2160, 1), L.bladeCount(1920, 1080, 1));
  assert.equal(L.bladeCount(10240, 1440, 1), L.MAX_BLADES);
  assert.ok(L.bladeCount(300, 200, .5) >= 1);
  assert.ok(L.bladeCount(0, 0, 1) >= 1);
  assert.equal(L.bladeScale(1080), 1);
});

test('blade layout is deterministic and a window is a slice of the world', () => {
  const a = L.layoutBlades(3000, 1080, .5), b = L.layoutBlades(3000, 1080, .5);
  assert.deepEqual(a.root, b.root);
  assert.equal(a.root.length, a.count * 2);
  assert.equal(a.param.length, a.count * 4);
  const left = L.sliceBlades(a, 3000, 0, 1920), right = L.sliceBlades(a, 3000, 1920, 3000);
  assert.ok(left.count < a.count && right.count < a.count);
  assert.ok(left.count + right.count >= a.count);               // margins overlap at the join
  for (let i = 0; i < right.count; i++) assert.ok(right.root[i * 2] * 3000 >= 1920 - a.maxLen);
  // a blade kept by both windows is the same blade
  const key = (l, i) => `${l.root[i * 2]},${l.root[i * 2 + 1]},${l.param[i * 4]}`;
  const inLeft = new Set(Array.from({ length: left.count }, (_, i) => key(left, i)));
  let shared = 0;
  for (let i = 0; i < right.count; i++) if (inLeft.has(key(right, i))) shared++;
  assert.ok(shared > 0);
});

test('density steps down only, and the guard ignores long gaps', () => {
  assert.equal(L.nextDensity(1), .7);
  assert.equal(L.nextDensity(.7), .5);
  assert.equal(L.nextDensity(.5), .5);
  const slow = L.createFrameGuard();
  let fired = false;
  for (let t = 0; t <= 5000; t += 100) fired = slow.sample(t) || fired;
  assert.ok(fired);
  const fast = L.createFrameGuard();
  for (let t = 0; t <= 5000; t += 34) assert.equal(fast.sample(t), false);
  // asleep for a minute between ordinary frames
  const nap = L.createFrameGuard();
  let t = 0, napFired = false;
  for (let i = 0; i < 60; i++) napFired = nap.sample(t += 34) || napFired;
  t += 60000;
  for (let i = 0; i < 120; i++) napFired = nap.sample(t += 34) || napFired;
  assert.equal(napFired, false);
});

test('density sharing survives a blocked or corrupt store', () => {
  const throwing = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  assert.equal(L.readDensity(throwing), 1);
  assert.doesNotThrow(() => L.writeDensity(throwing, .7));
  const m = new Map(), store = { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
  assert.equal(L.readDensity(store), 1);
  L.writeDensity(store, .7, 1000);
  assert.equal(L.readDensity(store, 2000), .7);
  assert.equal(L.readDensity(store, 1000 + 13 * 3600 * 1000), 1);   // a new day starts at full detail
  m.set(L.DENSITY_KEY, 'banana');
  assert.equal(L.readDensity(store), 1);
  assert.notEqual(L.worldKey({ w: 1920, h: 1080 }, 'sunlit-grass', 1), L.worldKey({ w: 3840, h: 1080 }, 'sunlit-grass', 1));
});

import { analyseImage } from '../living-maps.js';

const synth = (w, h, f) => {
  const px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = Math.round(127 + 120 * f(x, y)), i = (y * w + x) * 4;
    px[i] = px[i + 1] = px[i + 2] = v; px[i + 3] = 255;
  }
  return px;
};

test('image analysis finds which way the texture runs', () => {
  const w = 160, h = 90;
  // constant along lines that rise to the right on screen
  const diag = analyseImage(synth(w, h, (x, y) => Math.sin((x + y) * .9)), w, h);
  assert.ok(Math.abs(diag.dominant - Math.PI / 4) < .15);
  assert.ok(diag.coherence > .5);
  assert.equal(diag.data.length, w * h * 4);
  // vertical stripes: blades stand upright
  const up = analyseImage(synth(w, h, x => Math.sin(x * .9)), w, h);
  assert.ok(Math.abs(up.dominant - Math.PI / 2) < 1e-6);
  // flat image: no direction, and no NaN anywhere
  const flat = analyseImage(synth(w, h, () => 0), w, h);
  assert.ok(flat.coherence < .05);
  assert.ok(Number.isFinite(flat.dominant));
  assert.ok(flat.data.every(Number.isFinite));
  assert.equal(Math.max(...flat.tint), 1);
});

import * as G from '../living-glyphs.js';

test('glyph atlas has 10 ramp glyphs and 32 strokes of even weight', () => {
  const a = G.buildGlyphAtlas();
  assert.equal(a.count, 42);
  assert.equal(a.strokes, 10);
  assert.equal(a.width, 42 * 5);
  assert.equal(a.height, 7);
  assert.equal(a.data.length, a.width * a.height * 4);
  assert.equal(a.covers[0], 0);                                   // the space
  const lit = i => Math.round(a.covers[i] * 35);
  for (let w = 0; w < 4; w++) {
    for (let b = 1; b < 8; b++) assert.ok(Math.abs(lit(10 + w * 8 + b) - G.WEIGHT_TARGETS[w]) <= 2, `weight ${w} angle ${b}`);
    assert.ok(lit(10 + w * 8) > 0);                               // horizontal may fall short of the target, never empty
  }
  const mean = w => [0, 1, 2, 3, 4, 5, 6, 7].reduce((s, b) => s + a.covers[10 + w * 8 + b], 0) / 8;
  assert.ok(mean(0) < mean(1) && mean(1) < mean(2) && mean(2) < mean(3));
  // strokes never touch the cell's last column, so neighbours do not join
  for (let g = 10; g < 42; g++) for (let y = 0; y < 7; y++) assert.equal(a.data[(y * a.width + g * 5 + 4) * 4], 0);
});

test('the guard steps down a very slow machine, but not for one hitch', () => {
  // a machine drawing one frame every 2.5 s is slow, not asleep
  const crawl = L.createFrameGuard();
  let fired = false;
  for (let t = 0; t <= 20000; t += 2500) fired = crawl.sample(t) || fired;
  assert.ok(fired);
  // one 3.5 s stall among ordinary frames is not slowness
  const hitch = L.createFrameGuard();
  let t = 0, hitchFired = false;
  for (let i = 0; i < 40; i++) hitchFired = hitch.sample(t += 34) || hitchFired;
  hitchFired = hitch.sample(t += 3500) || hitchFired;
  for (let i = 0; i < 200; i++) hitchFired = hitch.sample(t += 34) || hitchFired;
  assert.equal(hitchFired, false);
});



test('the guard keeps full detail on a healthy 60 Hz or 30 Hz screen behind the 30 fps gate', () => {
  // the app draws only when 1000/30 ms have passed; rAF timestamps jitter a little
  let seed = 7;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (const hz of [59.94, 60, 60.02, 30]) {
    const guard = L.createFrameGuard();
    let last = 0, fired = false;
    for (let i = 1; i < hz * 60; i++) {
      const now = Math.round((i * 1000 / hz + (rand() - .5)) * 10) / 10;
      if (now - last < 1000 / 30) continue;
      last = now;
      fired = guard.sample(now) || fired;
    }
    assert.equal(fired, false, `${hz} Hz stepped down`);
  }
});

test('a tab hidden for a few seconds is not counted as slowness', () => {
  const guard = L.createFrameGuard();
  const page = new EventTarget();
  const stop = L.resetOnHide(guard, page);
  let t = 0, fired = guard.sample(t);
  fired = guard.sample(t += 33) || fired;
  page.dispatchEvent(new Event('visibilitychange'));
  fired = guard.sample(t += 5000) || fired;
  for (let i = 0; i < 200; i++) fired = guard.sample(t += 34) || fired;
  assert.equal(fired, false);
  stop();
});

test('three image scenes, each with its files and colours', () => {
  assert.deepEqual(L.LIVING_SCENES.map(s => s.id), ['sunlit-grass', 'seagrass', 'wheat-field']);
  assert.deepEqual(L.LIVING_SCENES.map(s => s.name), ['Sunlit Grass', 'Seagrass', 'Wheat Field']);
  for (const s of L.LIVING_SCENES) {
    assert.equal(s.img, `/living/${s.id}.webp`);
    assert.equal(s.still, `/scenes/${s.id}.webp`);
    assert.ok(existsSync(new URL('../public' + s.img, import.meta.url)), s.img);
    assert.ok(existsSync(new URL('../public' + s.still, import.meta.url)), s.still);
    assert.match(s.fixedPalette.bg, /^#[0-9a-f]{6}$/);
    assert.match(s.fixedPalette.text, /^#[0-9a-f]{6}$/);
  }
  const by = id => L.LIVING_SCENES.find(s => s.id === id);
  assert.deepEqual(by('seagrass').fixedPalette, { bg: '#041a1c', text: '#e9f6f1' });
  assert.deepEqual(by('wheat-field').fixedPalette, { bg: '#1a1106', text: '#fbf3df' });
});

test('every image scene keeps its light, grade and sway within range', () => {
  for (const s of L.LIVING_SCENES) {
    assert.ok(s.poolLift > 0 && s.poolLift <= 1, `${s.id} poolLift`);
    assert.ok(s.relightMax >= 1 && s.relightMax <= 2, `${s.id} relightMax`);
    assert.ok(s.light >= 0 && s.light < 360, `${s.id} light`);
    assert.ok(s.amp >= 0.8 && s.amp <= 2.5, `${s.id} amp`);
    assert.ok((s.sat ?? 0.97) > 0.4 && (s.sat ?? 0.97) <= 1.2, `${s.id} sat`);
    assert.ok((s.gamma ?? 1) >= 0.6 && (s.gamma ?? 1) <= 1.2, `${s.id} gamma`);
    assert.ok((s.warm ?? 0) >= -0.3 && (s.warm ?? 0) <= 0.3, `${s.id} warm`);
    assert.ok((s.shade ?? 1) >= 0.5 && (s.shade ?? 1) <= 1, `${s.id} shade`);
    assert.ok((s.contrast ?? 1) >= 1 && (s.contrast ?? 1) <= 1.6, `${s.id} contrast`);
    assert.ok((s.glint ?? 1) >= 0 && (s.glint ?? 1) <= 1, `${s.id} glint`);
  }
  assert.equal(L.LIVING_SCENES[0].glint ?? 1, 1);             // Sunlit Grass keeps full glint
  assert.ok(L.LIVING_SCENES.find(s => s.id === 'seagrass').glint < 1);
  assert.ok(L.LIVING_SCENES.find(s => s.id === 'wheat-field').glint < 1);
  // Sunlit Grass is pinned: this plan must not retune it
  const g = L.LIVING_SCENES[0];
  assert.deepEqual([g.light, g.amp, g.poolLift, g.relightMax, g.sat, g.gamma, g.warm, g.shade, g.contrast], [45, 2, 0.6, 1.5, 0.62, 0.84, 0.07, 0.75, 1.2]);
});
