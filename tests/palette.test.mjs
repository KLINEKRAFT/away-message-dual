import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as ascii from '../ascii.js';
import * as motion from '../motion.js';
import * as S from '../stage-utils.js';

const HEX = /^#[0-9a-f]{6}$/;
const lum = c => .2126 * c[0] + .7152 * c[1] + .0722 * c[2];

test('every preset gives the motions four colors: main, highlight, shadow and background', () => {
  for (const p of ascii.PALETTES) {
    assert.equal(p.motion.length, 4, p.id);
    for (const c of p.motion) assert.match(c, HEX);
  }
});

test('a custom palette takes its background from the fifth pick, or derives one from the shadow', () => {
  const five = ascii.customPalette(['#155742', '#efe6d0', '#0b2a20', '#f5f1e6', '#221133']);
  assert.deepEqual(five.motion, ['#155742', '#efe6d0', '#0b2a20', '#221133']);
  assert.equal(five.bg, '#221133');
  const four = ascii.customPalette(['#155742', '#efe6d0', '#0b2a20', '#f5f1e6']);
  assert.equal(four.motion.length, 4);
  assert.equal(four.motion[3], four.bg);
  assert.match(four.bg, HEX);
});

test('presets seed all five custom pickers, in picker order', () => {
  const forest = ascii.PALETTES.find(p => p.id === 'forest');
  assert.deepEqual(ascii.paletteColors(forest), [...forest.motion.slice(0, 3), forest.text, forest.motion[3]]);
  assert.deepEqual(ascii.paletteColors(ascii.customPalette(['#000001', '#000002', '#000003', '#000004', '#000005'])),
    ['#000001', '#000002', '#000003', '#000004', '#000005']);
});

test('no motion shader keeps colors of its own: each one takes the background from the palette', () => {
  for (const s of motion.MOTION_SCENES) {
    if (!s.src) continue;
    assert.match(s.src, /u_bg/, `${s.name} uses the background`);
    // literal colors such as vec3(.02,.025,.06) or a white vec3(1.) would ignore the palette
    assert.doesNotMatch(s.src, /vec3\(\s*[\d.]+\s*(,\s*[\d.]+\s*){0,2}\)/, `${s.name} has a fixed color`);
  }
});

test('Halftone Mono follows the palette: paper from the light colors, ink from the dark', () => {
  const ht = motion.MOTION_SCENES.find(s => s.id === 'm-halftone-mono');
  assert.ok(!ht.fixedPalette);
  const inks = S.halftoneInks(['#5f8f3a', '#d8ec8a', '#0d2216', '#030a06']);
  assert.equal(inks.length, 5);
  assert.deepEqual(inks[0], S.rgb('#d8ec8a'));        // paper: lightest
  assert.deepEqual(inks[2], S.rgb('#030a06'));        // ink: darkest
  assert.ok(lum(inks[1]) <= lum(inks[0]) && lum(inks[3]) >= lum(inks[2]));
  const src = readFileSync(new URL('../halftone-stage.js', import.meta.url), 'utf8');
  assert.match(src, /u_pal/);
});

test('Dither Clouds paints its sky in the background color when there is one', () => {
  const stops = S.cloudInks(['#5f8f3a', '#d8ec8a', '#0d2216', '#030a06']);
  assert.equal(stops.length, 5);
  assert.deepEqual(stops[0], S.rgb('#030a06'));
  assert.deepEqual(stops[4], S.rgb('#d8ec8a'));
  for (let i = 1; i < 5; i++) assert.ok(lum(stops[i]) >= lum(stops[i - 1]), `stop ${i}`);
});

test('Fluted Glass sits on the background color', () => {
  const src = readFileSync(new URL('../fluted-glass-stage.js', import.meta.url), 'utf8');
  assert.match(src, /uBack/);
});
