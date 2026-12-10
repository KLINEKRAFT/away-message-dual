# Seagrass and Wheat Field Scenes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add two more living image backgrounds to Away, Seagrass and Wheat Field, next to Sunlit Grass, each tuned to look like its own photo.

**Architecture:** The living image scene shipped in #9 already takes a list of scenes (`LIVING_SCENES` in `living-scenes.js`) and one renderer (`living-stage.js`). This plan adds two entries, one new per-scene light control the two photos need, a clean hand-over when switching between image scenes, and per-scene tuning. No new modules.

**Tech Stack:** Vanilla ES modules, Vite 7, three 0.187.0, WebGL2, `node --test` with jsdom.

**Spec:** There is no separate spec. This plan extends `docs/superpowers/plans/2026-12-10-living-image-scene.md` (the scene's original plan) and the README section "Adding another image". Where this plan is silent, the shipped behaviour of Sunlit Grass is the rule.

**Branch:** `claude/seagrass-wheat-scenes`. Already on it: the two photos, two provisional previews, and this plan. Nothing in the code references them yet.

## What is already on the branch

| File | What it is |
|---|---|
| `public/living/seagrass.webp` | Underwater seagrass photo, 2560x1440, 874 KB |
| `public/living/wheat-field.webp` | Golden wheat field photo, 2560x1440, 1.4 MB |
| `public/scenes/seagrass.webp` | Provisional preview, 1280x720, rendered at loop start with the starting values below |
| `public/scenes/wheat-field.webp` | Provisional preview, same |

The original PNGs (5440x3060, about 45 MB each) are not in the repo and must not be added.

## Measured facts to work from

Taken from the photos and from a first render of each through the shipped renderer (headless Chrome, 1280x720, starting values below).

| | Seagrass | Wheat Field | Sunlit Grass (for scale) |
|---|---|---|---|
| Texture direction (`analyseImage().dominant`) | 22.9 deg | 32.5 deg | 41.0 deg |
| Direction clarity (`coherence`) | 0.17 | 0.26 | 0.55 |
| Photo mean colour, R G B | 0.13, 0.33, 0.24 | 0.49, 0.37, 0.20 | |
| Photo mean brightness | 0.28 | 0.38 | |
| Photo pixels brighter than 0.9 | 0.02% | 0.00% | 3.4% |
| Render, brighter than 0.9, at 0 / 3 / 6 / 9 s | 0.27 / **1.22** / 0.14 / 0.12% | 0.00 / **0.54** / 0.00 / 0.00% | |

Two findings drive the plan:

1. **A white streak flashes near the top centre at 3 s into the loop in both scenes.** Lowering `poolLift` (0.6 to 0.25) and `relightMax` (1.5 to 1.2) barely moved it (1.57% to 1.22%, 0.50% to 0.54%). It comes from the glint and gust-sheen terms in the blade fragment shader (the two `c +=` lines after `float glint = ...`), which no scene setting reaches today. Task 2 adds that setting.
2. **Both photos have a weaker single direction than Sunlit Grass.** The blades wander more. That suits seagrass. For wheat, check by eye that the lodged swirl in the middle still reads.

## Global Constraints

- Scene ids `seagrass` and `wheat-field`; names `Seagrass` and `Wheat Field`; links `?scene=seagrass` and `?scene=wheat-field`; keys **7** and **8** (Sunlit Grass stays on 6).
- Scene colours: Seagrass `bg #041a1c`, `text #e9f6f1`. Wheat Field `bg #1a1106`, `text #fbf3df`.
- Starting values, to be tuned in Task 4: Seagrass `wind: 'auto', light: 90, amp: 1.2, poolLift: 0.25, relightMax: 1.2`. Wheat Field `wind: 'auto', light: 50, amp: 1.6, poolLift: 0.3, relightMax: 1.2`. Colour grade fields (`sat`, `gamma`, `warm`, `shade`, `contrast`) start unset, which is neutral.
- Sunlit Grass must not change: its entry keeps every current value and its rendered output stays identical.
- Loop length, cell size, density steps, two-screen behaviour and the message fade are as shipped.
- three stays at 0.187.0. No new dependencies. No emojis in code, copy or commit messages.
- `npm test` and `npm run build` pass after every task.

## Review Focus

1. **Switching between two image scenes.** Press 6, 7, 8 in quick succession. Expect the last one chosen, never an earlier photo arriving late, and never the previous scene's picture sitting on screen under the new scene's name. Owned by Task 3.
2. **Slow image load.** The wheat photo is 1.4 MB. Expect the new scene's still preview until its first frame is ready, not a blank or the old picture. Owned by Task 3.
3. **Sunlit Grass regression.** Any shader change must leave it pixel-identical. Owned by Task 2.
4. **Bright photo behind the message.** Wheat is the brightest scene and its text is light. Expect "Be right back" to stay readable at every point in the loop. Owned by Task 4.
5. **Second screen on a different image scene for a moment.** State syncs over the channel; expect both windows to end on the same scene with the join lined up. Owned by Task 4, two-window check.

## Rendering stills (used by Tasks 2, 3 and 4)

Run `npm run dev`. In a browser at 1280x720 with device scale 1, set before load:

```js
localStorage.setItem('away_v7', JSON.stringify({ scene: '<id>', msg: ' ', paused: true, pausedAtMs: <ms> }));
```

Wait for `#living[data-ready=true]`, hide everything else (`body *{visibility:hidden} #living{visibility:visible}`), and screenshot. `pausedAtMs` of 0, 3000, 6000 and 9000 gives four evenly spaced points in the 12 s loop. On a machine without a GPU, headless Chrome works with `--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader` at about 11 s per still.

"Brighter than 0.9" means the share of pixels whose luma `0.2126 R + 0.7152 G + 0.0722 B` exceeds 0.9 on a 0 to 1 scale.

---

### Task 1: Register the two scenes

**Files:**
- Modify: `living-scenes.js`, `tests/living.test.mjs`, `tests/studio.test.mjs`

**Interfaces:**
- Produces: `LIVING_SCENES` with three entries in the order `sunlit-grass`, `seagrass`, `wheat-field`. New entries use the same fields as the first, with the ids, names, colours and starting values from Global Constraints, `img: '/living/<id>.webp'`, `still: '/scenes/<id>.webp'`.

- [ ] **Step 1: Write the failing tests**

In `tests/living.test.mjs`, add (and add `import { existsSync } from 'node:fs';`):

```js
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
```

Replace the two tests named `Sunlit Grass highlight controls stay within their ranges` and `Sunlit Grass colour grade and sway stay within their ranges` with one that loops over every scene:

```js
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
  }
  // Sunlit Grass is pinned: this plan must not retune it
  const g = L.LIVING_SCENES[0];
  assert.deepEqual([g.light, g.amp, g.poolLift, g.relightMax, g.sat, g.gamma, g.warm, g.shade, g.contrast], [45, 2, 0.6, 1.5, 0.62, 0.84, 0.07, 0.75, 1.2]);
});
```

In `tests/studio.test.mjs`, add:

```js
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
```

- [ ] **Step 2: Run to verify they fail**

Run: `npm test`
Expected: the three new tests FAIL (only one scene registered); everything else passes

- [ ] **Step 3: Add the two entries to `LIVING_SCENES`** in `living-scenes.js` with the values from Global Constraints. Change nothing else in the file.

- [ ] **Step 4: Run to verify they pass**

Run: `npm test && npm run build`
Expected: all pass

- [ ] **Step 5: Commit**

```bash
git add living-scenes.js tests/living.test.mjs tests/studio.test.mjs
git commit -m "Register the Seagrass and Wheat Field image scenes"
```

---

### Task 2: A per-scene glint control

**Files:**
- Modify: `living-stage.js`, `living-scenes.js`, `tests/living.test.mjs`

**Interfaces:**
- Produces: optional scene field `glint: number` in `[0, 1]`, default `1`. It scales both the glint term and the gust-sheen term in the blade fragment shader through a new uniform `uGlint`, set per frame beside `uPoolLift`.

- [ ] **Step 1: Capture the Sunlit Grass baseline** before touching the shader: four stills of `sunlit-grass` at 0, 3000, 6000, 9000 ms (see "Rendering stills"). Keep them outside the repo.

- [ ] **Step 2: Write the failing test** in `tests/living.test.mjs`, inside the loop of `every image scene keeps its light, grade and sway within range`:

```js
    assert.ok((s.glint ?? 1) >= 0 && (s.glint ?? 1) <= 1, `${s.id} glint`);
```

and after the loop:

```js
  assert.equal(L.LIVING_SCENES[0].glint ?? 1, 1);             // Sunlit Grass keeps full glint
  assert.ok(L.LIVING_SCENES.find(s => s.id === 'seagrass').glint < 1);
  assert.ok(L.LIVING_SCENES.find(s => s.id === 'wheat-field').glint < 1);
```

- [ ] **Step 3: Run to verify it fails**

Run: `npm test`
Expected: FAIL on the seagrass `glint < 1` assertion

- [ ] **Step 4: Implement**

Add `uniform float uGlint;` to the blade shader's uniforms, multiply both `c +=` lines that follow `float glint = ...` by `uGlint`, add `uGlint: { value: 1 }` to the uniforms object, and set it per frame from `extra.scene.glint ?? 1`. Give Seagrass and Wheat Field `glint: 0.4` as a starting value. Do not add the field to Sunlit Grass.

- [ ] **Step 5: Verify**

Run: `npm test && npm run build`
Expected: all pass

Re-render the four Sunlit Grass stills and compare each with its baseline.
Expected: identical (PSNR infinite, or above 60 dB if the browser's readback differs by a rounding step).

Render `seagrass` and `wheat-field` at 3000 ms.
Expected: the white streak near the top centre is visibly reduced against the provisional numbers (1.22% and 0.54% brighter than 0.9).

- [ ] **Step 6: Commit**

```bash
git add living-stage.js living-scenes.js tests/living.test.mjs
git commit -m "Living scenes: per-scene glint control"
```

---

### Task 3: Clean hand-over between image scenes

**Files:**
- Modify: `living-stage.js`

**Interfaces:**
- Consumes: `extra.scene` as today.
- Produces: no new exports. Behaviour: when the scene id changes, `canvas.dataset.ready` becomes `'false'` until the new scene's first frame is drawn, so the new scene's still preview shows meanwhile (the page already shows `#still` under the canvas for this kind). The image-failure warning names the scene (`${scene.name} is showing its still preview`) instead of the fixed text "Sunlit Grass".

Today `dataset.ready` is only ever set to `'true'`, so after a switch the old picture stays on screen until the new image has loaded and been analysed.

- [ ] **Step 1: Reproduce.** With the dev server throttled to "Slow 4G" (or the image request delayed by 3 s), choose Sunlit Grass, wait for it to draw, then press 8.
Expected before the fix: the grass picture stays under the wheat scene's colours until the wheat image arrives.

- [ ] **Step 2: Implement** the reset in the branch of `ensureImage` that detects a new scene id, and free the previous image's texture and maps when the new ones replace them. Change the warning text.

- [ ] **Step 3: Verify the hand-over.** Repeat step 1.
Expected: the wheat still preview shows at once, then the live scene replaces it; no frame of grass after the key press.

- [ ] **Step 4: Verify the race.** Press 7 then 8 within half a second on a throttled connection.
Expected: Wheat Field ends on screen; the seagrass image, arriving late, is discarded.

- [ ] **Step 5: Verify nothing leaks.** Switch 6, 7, 8 ten times round, then read `renderer.info.memory` (expose it temporarily or use the browser's GPU memory view).
Expected: texture and geometry counts after ten rounds equal the counts after one.

- [ ] **Step 6: Run tests and build, then commit**

Run: `npm test && npm run build`
Expected: all pass

```bash
git add living-stage.js
git commit -m "Living scenes: show the new preview while switching images, name the scene in warnings"
```

---

### Task 4: Tune each scene

**Files:**
- Modify: `living-scenes.js` (values of the two new entries only)

**Interfaces:**
- Produces: final `light`, `amp`, `poolLift`, `relightMax`, `glint` and, where needed, `sat`, `gamma`, `warm`, `shade`, `contrast` for `seagrass` and `wheat-field`.

Tune one scene at a time. For each, render stills at 0, 3000, 6000 and 9000 ms after every change and stop when every line below holds.

**Seagrass targets**
- [ ] Brighter than 0.9: at or below 0.3% in all four stills (now 1.22% at 3000 ms).
- [ ] Colour stays cool: in each still's mean colour, green is highest and blue is above red (photo: 0.13, 0.33, 0.24). Do not warm it; `warm` at or below 0.
- [ ] Mean brightness between 0.24 and 0.36 (photo 0.28, first render 0.34).
- [ ] Motion reads as a slow current, not wind: `amp` between 1.0 and 1.4. Compare stills 0 and 6000: blades have clearly moved, none folded back on itself.
- [ ] The pale water at the top of the frame does not turn into a flat white band at any of the four points.

**Wheat Field targets**
- [ ] Brighter than 0.9: at or below 0.3% in all four stills (now 0.54% at 3000 ms).
- [ ] Colour stays golden: red above green above blue in each still's mean colour (photo: 0.49, 0.37, 0.20), and no green cast in the shadows.
- [ ] Mean brightness between 0.34 and 0.44 (photo 0.38, first renders 0.38 to 0.42).
- [ ] `light` points where the low sun comes from in the photo. Start at 50 and try 30 and 70; keep the one where the lit crests in the render match the lit crests in the photo.
- [ ] The flattened swirl in the middle of the photo is still recognisable.

**Both scenes**
- [ ] Loop seam: frames at 11900, 0 and 100 ms, and at 6000 and 6100 ms. PSNR of 11900 to 0 is no more than 1 dB below the lower of the two ordinary steps.
- [ ] Message: with `msg` set to `Be right back`, the text is readable at all four points. Wheat is the one to watch.
- [ ] Two windows: `/?scene=<id>` at 1920x1080 and `/?scene=<id>&monitor=2` at 1600x900, same `pausedAtMs`, `localStorage.away_m1_width = 1920`. The picture continues across the join.

- [ ] **Write the final values** into the two entries and run `npm test && npm run build`. Expected: all pass (the range test from Task 1 guards the values).

- [ ] **Commit**

```bash
git add living-scenes.js
git commit -m "Tune Seagrass and Wheat Field"
```

---

### Task 5: Final previews and README

**Files:**
- Modify: `public/scenes/seagrass.webp`, `public/scenes/wheat-field.webp`, `README.md`

- [ ] **Step 1: Regenerate both previews** from the tuned scenes at 0 ms, 1280x720, WebP quality about 82, replacing the provisional files.

- [ ] **Step 2: Update the README**
  - Use: keys become `1–8`; add `?scene=seagrass` and `?scene=wheat-field` to the link line.
  - Backgrounds: turn the Sunlit Grass paragraph into an "Image backgrounds" paragraph covering all three, one sentence each on what the photo is and how it moves.
  - "Adding another image": add `glint` to the list of settings, and say that a photo with pale flat areas or bright highlights needs `glint` and `poolLift` lowered.
  - Credits stay as they are.

- [ ] **Step 3: Final check**

Run: `npm test && npm run build`
Expected: all pass; `dist/` still has one separate chunk for `living-stage`

- [ ] **Step 4: Commit and open the pull request**

```bash
git add public/scenes/seagrass.webp public/scenes/wheat-field.webp README.md
git commit -m "Seagrass and Wheat Field: final previews and README"
```

Open a pull request from `claude/seagrass-wheat-scenes` to `main` titled "Seagrass and Wheat Field image backgrounds". Attach the four tuned stills of each scene and the before/after numbers for "brighter than 0.9".

## Open item for Colin

Frame rate on the Mac mini with each new scene, on one screen and on two. The blade count is the same as Sunlit Grass, so it should behave the same; `localStorage.away_living_density` shows whether the guard stepped down.
