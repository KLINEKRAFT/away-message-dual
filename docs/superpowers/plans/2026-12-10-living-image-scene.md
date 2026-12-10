# Living Image Scene Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a "Sunlit Grass" background to Away that renders Colin's image with the living-ascii technique, live, across one or two screens.

**Architecture:** A new lazily loaded stage (`living-stage.js`, three.js) ported from living-ascii: image analysis, an instanced blade pass, a direction pass, and a 5x7 glyph pass. All logic that does not need a GPU (scene list, loop time, crop, blade layout, frame guard, image analysis, glyph atlas) lives in three small pure modules that are unit-tested in Node. Each window draws its own slice of one wide world from a seeded layout, so two screens agree without talking to each other.

**Tech Stack:** Vanilla ES modules, Vite 7, three 0.187.0, WebGL2, `node --test` with jsdom.

**Spec:** `docs/superpowers/specs/2026-12-10-living-image-scene-design.md`

**Reference source:** living-ascii at `github.com/yusen-dev/living-ascii` (MIT), files `src/maps.js`, `src/field.js`, `src/ascii.js`, `src/font5x7.js`, `src/post.js`. Port from these; do not re-derive.

**Branch:** `living-image-scene`, delivered as a pull request.

## Global Constraints

- Scene id `sunlit-grass`, name `Sunlit Grass`, link `?scene=sunlit-grass`, key `6`.
- Loop length `LOOP_S = 12` seconds. Phase is a pure function of the `time` the app passes to stages (`(nowMs() / 1000) % 3600`).
- Cells are 5x7 CSS pixels, anchored to the world's top-left corner.
- Internal resolution is one pixel per CSS pixel; the canvas is scaled with `image-rendering: pixelated`. `pixelRatio` passed by the app is ignored.
- Blade count: `round(density * 97517 * worldW / worldH)`, capped at 400,000. Blade scale: `worldH / 1080`.
- Density steps `[1, 0.7, 0.5]`; step down only, never up within a session, shared between windows through `localStorage` key `away_living_density` and forgotten after 12 hours.
- Scene colours: `bg #07130d`, `text #f3f7e6`. The palette picker does not apply.
- No change to the behaviour of existing ASCII or Motion scenes. `npm test` stays green after every task.
- three stays at 0.187.0. No new runtime dependencies.
- Ported files carry: `Portions adapted from living-ascii, Copyright (c) yusen-dev, MIT License` (copy the exact copyright line from the upstream `LICENSE`).
- No emojis in code, copy or commit messages.

## Review Focus

1. **Second window shorter or taller than the first.** World height is the larger of the two; each window shows rows from the top. Expect cells and blades to line up at the join and the image not to stretch. Check: Task 6 step 3, repeated with a taller second window.
2. **Tab hidden or machine asleep, then back.** A long gap between draws must not count as slowness. Expect no density step-down. Test: Task 1 frame-guard gap case.
3. **Very wide or very small worlds** (dual ultrawide, a 300 px popup, zero-size during window creation). Expect a capped blade count, at least one blade, no exception. Test: Task 1 `bladeCount` cases.
4. **Image missing, or WebGL2 absent.** Expect the still preview, never a blank screen. Test: Task 4 jsdom case; Task 5 manual check with the image path broken.
5. **Storage blocked (private window).** Density sharing must fail quietly and the scene still run at density 1. Test: Task 1 `readDensity` / `writeDensity` with a throwing store.

---

### Task 1: Pure scene logic

**Files:**
- Create: `living-scenes.js`
- Test: `tests/living.test.mjs`

**Interfaces:**
- Produces:
  - `LOOP_S = 12`, `DENSITY_STEPS = [1, 0.7, 0.5]`, `MAX_BLADES = 400000`, `DENSITY_KEY = 'away_living_density'`
  - `LIVING_SCENES: Array<{ id, name, img, still, wind: 'auto' | number, light: number, amp: number, poolLift: number, relightMax: number, fixedPalette: { bg, text } }>` with one entry: `{ id: 'sunlit-grass', name: 'Sunlit Grass', img: '/living/sunlit-grass.webp', still: '/scenes/sunlit-grass.webp', wind: 'auto', light: 130, amp: 1, poolLift: 1, relightMax: 2, fixedPalette: { bg: '#07130d', text: '#f3f7e6' } }`
  - `livingPhase(timeS: number, loopS = LOOP_S): number` in `[0, 1)`
  - `coverCrop(imgW, imgH, worldW, worldH): { sx, sy, sw, sh }` largest centred window of the image with the world's aspect ratio
  - `bladeScale(worldH): number`
  - `bladeCount(worldW, worldH, density): number`
  - `layoutBlades(worldW, worldH, density, seed = 640): { count, root: Float32Array, param: Float32Array, depth: Float32Array, maxLen: number }` (`root` is uv pairs over the world, y up; `param` is length px, width px, phase, curl; `maxLen` is the longest possible drawn blade in px)
  - `sliceBlades(layout, worldW, x0, x1): layout` keeping blades whose root x in px lies in `[x0 - maxLen, x1 + maxLen]`, order preserved
  - `nextDensity(d): number`
  - `createFrameGuard({ budgetMs = 45, windowMs = 4000, gapMs = 250 } = {}): { sample(nowMs): boolean, reset(): void }` returning `true` once when the mean interval over a full window exceeds the budget
  - `readDensity(store, nowMs = Date.now()): number`, `writeDensity(store, d, nowMs = Date.now()): void`. Stored as `"<density>@<ms>"`. Never throw; unknown values, and values older than 12 hours, read as `1`, so a step-down lasts for a working session and not forever.
  - `worldKey(world: { w, h }, sceneId, density): string`

- [ ] **Step 1: Write the failing tests** in `tests/living.test.mjs`

```js
import test from 'node:test';
import assert from 'node:assert/strict';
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
  for (let t = 0; t <= 5000; t += 60) fired = slow.sample(t) || fired;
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
```

- [ ] **Step 2: Run to verify it fails**

Run: `node --test tests/living.test.mjs`
Expected: FAIL, cannot find module `../living-scenes.js`

- [ ] **Step 3: Implement `living-scenes.js`**

No imports. `coverCrop` returns integers. `layoutBlades` ports `strandGeometry` and `mulberry32` from upstream `src/field.js` exactly (same seed, same order of `rand()` calls, same stratified jitter and overshoot), with two changes: `scale = bladeScale(worldH)` and `count = bladeCount(...)`. `maxLen = (48 + 62) * scale * 1.3`. The guard keeps a running window of intervals, drops any interval above `gapMs` and resets the window when it sees one.

- [ ] **Step 4: Run to verify it passes**

Run: `node --test tests/living.test.mjs`
Expected: 6 tests pass

- [ ] **Step 5: Commit**

```bash
git add living-scenes.js tests/living.test.mjs
git commit -m "Add pure scene logic for the living image scene"
```

---

### Task 2: Image analysis

**Files:**
- Create: `living-maps.js`
- Test: `tests/living.test.mjs` (append)

**Interfaces:**
- Produces:
  - `MAP_WIDTH = 640`
  - `analyseImage(rgba: Uint8ClampedArray, w: number, h: number): { data: Uint8Array, w, h, dominant: number, coherence: number, tint: [number, number, number] }`. Input rows are top-down as `getImageData` gives them; `data` is RGBA, rows bottom-up, R broad height, G clump height, B and A the doubled-angle direction vector packed to 0..255. `dominant` is radians with y up, pointing rightward.

- [ ] **Step 1: Write the failing tests**

```js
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
```

- [ ] **Step 2: Run to verify it fails**

Run: `node --test tests/living.test.mjs`
Expected: FAIL, cannot find module `../living-maps.js`

- [ ] **Step 3: Implement `analyseImage` in `living-maps.js`**

Port `blur`, `normalise` and the body of `deriveMaps` from upstream `src/maps.js`, taking pixels as an argument instead of drawing to a canvas, and returning the packed array instead of a `THREE.DataTexture`. No imports. Keep the blur sigmas (14, 3.5, 1.0, tensor 4) and the near-vertical rule as upstream.

- [ ] **Step 4: Run to verify it passes**

Run: `node --test tests/living.test.mjs`
Expected: 7 tests pass

- [ ] **Step 5: Commit**

```bash
git add living-maps.js tests/living.test.mjs
git commit -m "Add image analysis for the living image scene"
```

---

### Task 3: Glyph atlas

**Files:**
- Create: `living-glyphs.js`
- Test: `tests/living.test.mjs` (append)

**Interfaces:**
- Produces:
  - `CELL_W = 5`, `CELL_H = 7`, `BINS = 8`, `RAMP = ' .:-+=o*#@'`, `WEIGHT_TARGETS = [3, 6, 10, 14]`
  - `buildGlyphAtlas(): { data: Uint8Array, width: number, height: number, count: number, strokes: number, covers: number[] }`. One strip of glyphs, RGBA, rows bottom-up; ramp glyphs first, then stroke glyphs ordered weight-major, angle-minor. `strokes` is the index of the first stroke glyph. `covers[i]` is the lit fraction of glyph `i`.

- [ ] **Step 1: Write the failing tests**

```js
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
```

- [ ] **Step 2: Run to verify it fails**

Run: `node --test tests/living.test.mjs`
Expected: FAIL, cannot find module `../living-glyphs.js`

- [ ] **Step 3: Implement `living-glyphs.js`**

Port the glyph table from upstream `src/font5x7.js` and `strokeGlyph`, `fitStroke`, `buildAtlas` from `src/ascii.js`, returning plain arrays instead of a `THREE.DataTexture`. No imports. If a non-horizontal angle misses its target by more than 2, the port is wrong; do not widen the tolerance.

- [ ] **Step 4: Run to verify it passes**

Run: `node --test tests/living.test.mjs`
Expected: 8 tests pass

- [ ] **Step 5: Commit**

```bash
git add living-glyphs.js tests/living.test.mjs
git commit -m "Add the stroke glyph atlas for the living image scene"
```

---

### Task 4: App wiring, assets and fallback

**Files:**
- Create: `living-stage.js` (the factory only; the renderer arrives in Task 5)
- Create: `public/living/sunlit-grass.webp` (Colin's source image, 1672x941, WebP quality 90)
- Create: `public/scenes/sunlit-grass.webp` (still preview, 1280 px wide, from the mock frame for now)
- Modify: `app.js`, `index.html`, `style.css`
- Test: `tests/studio.test.mjs`

**Interfaces:**
- Consumes: `LIVING_SCENES` from Task 1.
- Produces:
  - `createLivingStage(canvas): null | { draw(time, world, offset, pixelRatio, paused, extra), dispose() }` where `extra = { scene, hole }`, `scene` is the `LIVING_SCENES` entry and `hole` is `[x0, y0, x1, y1]` in this window's CSS pixels or `null`. Returns `null` when `canvas.getContext('webgl2')` is unavailable.
  - App scene kind `'living'`; `app.js` passes every stage a sixth argument `{ scene, hole: holeRect() }`.
  - `#living` canvas; `body[data-kind=living]`.

- [ ] **Step 1: Write the failing tests** in `tests/studio.test.mjs`

Add `import * as living from '../living-scenes.js';`, include `living` in the `Object.assign(ctx, ...)` call, and update the existing editor assertion to `ascii.SCENES.length + living.LIVING_SCENES.length`. Then add:

```js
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
```

- [ ] **Step 2: Run to verify they fail**

Run: `npm test`
Expected: the two new tests FAIL (no `sunlit-grass` tile); the editor-count test FAILS until the app lists the scene

- [ ] **Step 3: Wire the scene into the app**

- `app.js`: import `LIVING_SCENES`; add them to `ALL` after the ASCII scenes with `kind: 'living'`; register `stages.living = { make: 'createLivingStage' }` and `loaders.living = () => import('./living-stage.js')`; pass `{ scene, hole: holeRect() }` as the sixth argument to `s.draw(...)`; in `apply()` take fixed colours from `scene.fixedPalette` when it is an object and from `FIXED` when it is `true`; put `ascii` and `living` kinds together in the `#scenes` row with key labels by position; make the number keys index that same list.
- `index.html`: add `<canvas id="living" aria-hidden="true"></canvas>` after `#saturn`; reword `#fixedNote` to `This background keeps its own colours.`
- `style.css`: give `#living` the positioning of `#saturn` without the background colour, `image-rendering: pixelated`, shown when `body[data-kind=living] #living[data-ready=true]`; add `[data-kind=living]` to the rule that shows `#still`.
- `living-stage.js`: licence header, `createLivingStage` that returns `null` without WebGL2 and otherwise an object whose `draw` and `dispose` do nothing yet.
- Assets: convert the source image and the preview with `cwebp` or `sharp`; do not commit the PNG.

- [ ] **Step 4: Run to verify everything passes**

Run: `npm test && npm run build`
Expected: all tests pass; build succeeds and `dist/` contains a separate chunk for `living-stage`

- [ ] **Step 5: Check the fallback in a browser**

Run: `npm run dev`, open `http://localhost:4173/?scene=sunlit-grass`
Expected: the still preview fills the screen, the message is readable in `#f3f7e6`, the tile shows in the ASCII row labelled 6, no console errors

- [ ] **Step 6: Commit**

```bash
git add app.js index.html style.css living-stage.js public/living public/scenes/sunlit-grass.webp tests/studio.test.mjs
git commit -m "Wire the Sunlit Grass scene into the app with a still fallback"
```

---

### Task 5: The renderer, one window

**Files:**
- Modify: `living-stage.js`

**Interfaces:**
- Consumes: `livingPhase`, `coverCrop`, `layoutBlades`, `sliceBlades`, `worldKey` (Task 1); `analyseImage`, `MAP_WIDTH` (Task 2); `buildGlyphAtlas`, `CELL_W`, `CELL_H`, `BINS`, `RAMP` (Task 3); the `draw` contract (Task 4).
- Produces: a working `draw(time, world, offset, pixelRatio, paused, extra)`:
  - sizes the canvas to this window (`innerWidth` x `innerHeight` CSS px, same number of internal px), sets `canvas.dataset.ready = 'true'` after the first drawn frame
  - renders the world rectangle `[offset, offset + innerWidth] x [0, innerHeight]`, measured from the world's top-left
  - rebuilds crop, maps and blades when `worldKey(...)` changes, at most once per 300 ms, keeping the last frame on screen meanwhile
  - `dispose()` frees geometry, materials, textures, render targets and the renderer

- [ ] **Step 1: Port the renderer**

From upstream, without re-deriving: `COMMON`, `STRAND_VS`, `STRAND_FS`, `DIR_FS`, `GROUND_FS`, `QUAD_VS` and `buildField` from `src/field.js`; the 4x MSAA half-float scene target and direction target from `src/post.js`; the reduce and draw passes of `AsciiStrokes` from `src/ascii.js`. Changes from upstream, and only these:

1. Blade attributes come from `sliceBlades(layoutBlades(world.w, world.h, density), world.w, offset, offset + innerWidth)`.
2. `uRes` is the world size. A `uOrigin` uniform (this window's top-left in world px, y measured down) is applied where the vertex shader maps positions to clip space and wherever a fragment shader uses `gl_FragCoord`, so every shader works in world coordinates.
3. The cell grid is anchored to the world's top-left: a pixel's cell is `floor(worldPx / cell)` with y measured down.
4. The image is drawn to a `MAP_WIDTH`-wide canvas using `coverCrop`, read with `getImageData`, and passed to `analyseImage`; the returned array becomes a `THREE.DataTexture` (linear filter). The cropped image is the colour texture.
5. Phase is `livingPhase(time)`. When `paused`, draw once per call as the app asks.
6. `wind: 'auto'` uses `dominant`; `light`, `amp` come from the scene entry.
7. The film grain and the flow output are dropped; the vignette stays and is computed in world coordinates.

- [ ] **Step 2: Render stills and compare with the mock**

Run `npm run dev`. In headless Chrome with SwiftShader (`--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader`), at 1920x1080, seed `localStorage.away_v7 = {"scene":"sunlit-grass","msg":"","paused":true,"pausedAtMs":<ms>}` for `pausedAtMs` of 0, 3000, 6000 and 9000, and screenshot each.
Expected: four stills that read as the source image in stroke glyphs, matching the mock's look (`living-ascii-mock-1920x1080.png`); glyphs crisp at 100%; blades visibly in different poses between stills; no console errors; `#living` has `data-ready="true"`.

- [ ] **Step 3: Check the loop seam**

Capture frames at `pausedAtMs` of 11900, 0, 100 and 6000, 6100. Compute PSNR of (11900 -> 0) and of (0 -> 100), (6000 -> 6100).
Expected: seam PSNR is no more than 1 dB below the lower of the two ordinary steps.

- [ ] **Step 4: Check the image-missing case**

Temporarily point the scene's `img` at a missing file and reload.
Expected: the still preview shows, one console warning, no exception. Restore the path.

- [ ] **Step 5: Run tests and build**

Run: `npm test && npm run build`
Expected: all pass

- [ ] **Step 6: Commit**

```bash
git add living-stage.js
git commit -m "Render the living image scene: blades, direction pass and stroke glyphs"
```

---

### Task 6: Two screens, message fade and the density guard

**Files:**
- Modify: `living-stage.js`

**Interfaces:**
- Consumes: `createFrameGuard`, `nextDensity`, `readDensity`, `writeDensity`, `DENSITY_KEY` (Task 1); `extra.hole` and `extra.scene.fixedPalette.bg` (Task 4).
- Produces: no new exports.

- [ ] **Step 1: Fade cells behind the message**

In the glyph draw pass, add the rounded-box falloff from `ascii.js` (`sdBox`, `u_hole`, `u_holeOn`, 40 px radius, 170 px feather, mixing toward 10% of the picture over the scene's `bg`), fed from `extra.hole`. The hole is in this window's CSS px; convert to world px with the window origin.

- [ ] **Step 2: Add the density guard and sharing**

On each undisturbed draw call `guard.sample(performance.now())`. When it returns `true`, set density to `nextDensity(density)`, `writeDensity(localStorage, density)`, reset the guard and let the `worldKey` change trigger the rebuild. On creation read the density with `readDensity`. Listen for `storage` events on `DENSITY_KEY` and adopt a lower value from the other window. Do not sample while paused or during the frame after a rebuild.

- [ ] **Step 3: Check two windows**

Open two headless pages in one browser context: `/?scene=sunlit-grass` at 1920x1080 and `/?scene=sunlit-grass&monitor=2` at 1600x900, both paused at the same `pausedAtMs`, with `localStorage.away_m1_width = 1920`. Screenshot both and place them side by side, tops aligned.
Expected: the picture continues across the join; the cell grid lines up (no half cell at the seam); the right window shows the right-hand part of the crop; blades crossing the join match on both sides. Repeat with the second window at 1920x1200 (taller than the first).

- [ ] **Step 4: Check the message fade and the guard**

With `msg` set to `Be right back`, screenshot: strokes behind the text are faded and the text is readable. With SwiftShader (far below 30 fps) leave the page running unpaused for 15 seconds.
Expected: `localStorage.away_living_density` starts with `0.7`, then `0.5`, and stays at `0.5`; the picture rebuilds each time without a blank frame.

- [ ] **Step 5: Run tests and build, then commit**

Run: `npm test && npm run build`
Expected: all pass

```bash
git add living-stage.js
git commit -m "Living image scene: span two screens, fade behind the message, guard the frame rate"
```

---

### Task 7: Highlights, preview and README

**Files:**
- Modify: `living-stage.js`, `living-scenes.js` (values only), `public/scenes/sunlit-grass.webp`, `README.md`, `tests/living.test.mjs`

**Interfaces:**
- Consumes: `poolLift`, `relightMax`, `light` from the scene entry.
- Produces: final values for those three fields.

- [ ] **Step 1: Add the two highlight controls**

In the blade fragment shader, `poolTint` becomes `mix(vec3(1.0), poolTint(sun), uPoolLift)` on its warm side only, and the upper clamp in `relight` becomes `uRelightMax`. With `poolLift: 1` and `relightMax: 2` the output must be identical to Task 5.

- [ ] **Step 2: Tune by measurement**

Render stills at phases 0, .25, .5, .75 at 1920x1080. For each, measure the share of pixels with luma above 0.9. Baseline: the source image has 3.4%; the mock at default settings had 7.9% at phase .25. Lower `poolLift` and `relightMax`, and set `light` to the direction the highlights face in the image, until every still is at or below 4.5% while the light pools are still visibly drifting between stills.
Expected: four stills at or below 4.5%; the chosen values written into `LIVING_SCENES`.

- [ ] **Step 3: Pin the values**

Add to `tests/living.test.mjs`:

```js
test('Sunlit Grass highlight controls stay within their ranges', () => {
  const s = L.LIVING_SCENES[0];
  assert.ok(s.poolLift > 0 && s.poolLift <= 1);
  assert.ok(s.relightMax >= 1 && s.relightMax <= 2);
  assert.ok(s.light >= 0 && s.light < 360);
});
```

- [ ] **Step 4: Regenerate the still preview** from the tuned phase-0 frame, 1280 px wide, WebP.

- [ ] **Step 5: Update the README**

Add Sunlit Grass under Backgrounds (what it is, that it keeps the image's colours, 12 s loop, that it lowers its own detail if the machine cannot keep up); change `1-5` to `1-6` in Use; add `?scene=sunlit-grass`; replace the paragraph saying the app does not run living-ascii with one saying the Sunlit Grass scene is a live port of it; extend Credits; add a short "Adding another image" note (one file in `public/living/`, one entry in `LIVING_SCENES`, one still in `public/scenes/`).

- [ ] **Step 6: Final check and commit**

Run: `npm test && npm run build`
Expected: all pass

```bash
git add living-stage.js living-scenes.js public/scenes/sunlit-grass.webp README.md tests/living.test.mjs
git commit -m "Living image scene: tame highlights, final preview, README"
```

---

## After the last task

- Push the branch and open a pull request describing the scene, with the four tuned stills and the two-window join attached.
- Open item for Colin, not checkable from a machine without a GPU: frame rate on the Mac mini, on one screen and on two. If it steps down to 0.7 or 0.5 on its own, that is the guard working, and the value shows in `localStorage.away_living_density`.
- Worth a look on two screens: the image is cropped to the combined shape of both screens, so with a second screen each one shows half of a wide strip of the picture, enlarged.
