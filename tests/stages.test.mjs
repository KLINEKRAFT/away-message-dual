import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import * as S from '../stage-utils.js';
import * as motion from '../motion.js';

test('Bayer matrices hold every threshold once, inside 0..1', () => {
  for (const n of [4, 8]) {
    const m = S.bayer(n);
    assert.equal(m.length, n * n);
    const sorted = [...m].sort((a, b) => a - b);
    sorted.forEach((v, i) => assert.ok(Math.abs(v - (i + .5) / (n * n)) < 1e-9, `${n}: ${v}`));
  }
  // the classic 2x2 order: 0 2 / 3 1
  assert.deepEqual(S.bayer(2).map(v => v * 4 - .5), [0, 2, 3, 1]);
});

test('cloud inks run from shadow through main to highlight', () => {
  const stops = S.cloudInks(['#155742', '#efe6d0', '#0b2a20']);
  assert.equal(stops.length, 5);
  assert.deepEqual(stops[0], S.rgb('#0b2a20'));
  assert.deepEqual(stops[2], S.rgb('#155742'));
  assert.deepEqual(stops[4], S.rgb('#efe6d0'));
  for (const s of stops) for (const v of s) assert.ok(v >= 0 && v <= 1);
});

test('an image covers the world without stretching', () => {
  // a square image on a 2:1 world is cropped top and bottom
  assert.deepEqual(S.coverScale(1, 2), [1, .5]);
  // a 3:1 panorama on a 16:9 world is cropped at the sides
  const [sx, sy] = S.coverScale(3, 16 / 9);
  assert.ok(Math.abs(sx - (16 / 9) / 3) < 1e-9); assert.equal(sy, 1);
});

test('Dither Clouds and Fluted Glass are stage scenes that take the chosen colors', () => {
  const by = id => motion.MOTION_SCENES.find(s => s.id === id);
  for (const [id, stage] of [['m-dither-clouds', 'clouds'], ['m-fluted-glass', 'glass']]) {
    const s = by(id);
    assert.ok(s, id);
    assert.equal(s.stage, stage);
    assert.ok(!s.fixedPalette, `${id} should follow the color picker`);
    assert.ok(existsSync(new URL(`../public/scenes/${id.slice(2)}.webp`, import.meta.url)), `${id} still`);
    assert.ok(existsSync(new URL(`../${stage === 'clouds' ? 'dither-clouds' : 'fluted-glass'}-stage.js`, import.meta.url)));
  }
});

test('the ported shaders keep their licenses', () => {
  const clouds = readFileSync(new URL('../dither-clouds-stage.js', import.meta.url), 'utf8');
  const glass = readFileSync(new URL('../fluted-glass-stage.js', import.meta.url), 'utf8');
  assert.match(clouds, /MIT License/); assert.match(clouds, /Wally Magill/);
  assert.match(glass, /Apache License/); assert.match(glass, /paper-design/i);
});

test('cloud inks always run dark sky to bright crown, whatever order the palette lists them', () => {
  // Paper lists cream as its main color: the clouds must still be the bright end
  const lum = c => .2126 * c[0] + .7152 * c[1] + .0722 * c[2];
  const stops = S.cloudInks(['#e6dfcf', '#3a9a74', '#155742']);
  for (let i = 1; i < stops.length; i++) assert.ok(lum(stops[i]) >= lum(stops[i - 1]), `stop ${i}`);
  assert.deepEqual(stops[4], S.rgb('#e6dfcf'));
});
