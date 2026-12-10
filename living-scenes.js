// Pure logic for the living image scenes: the scene list, loop time, the
// crop, the blade layout and the frame-rate guard. Nothing here touches the
// GPU, so it is tested in Node.
//
// Portions adapted from living-ascii (github.com/yusen-dev/living-ascii),
// Copyright (c) 2026 Yusen, MIT License.

export const LOOP_S = 12;
export const DENSITY_STEPS = [1, 0.7, 0.5];
export const MAX_BLADES = 400000;
export const DENSITY_KEY = 'away_living_density';
const DENSITY_TTL_MS = 12 * 3600 * 1000;
const TAU = Math.PI * 2;
// Blades per screen at 1080 px tall: living-ascii's 160,000 strands on a
// 1080x1772 frame, at the same size and spacing.
const BLADES_PER_ASPECT = 97517;

export const LIVING_SCENES = [{
  id: 'sunlit-grass', name: 'Sunlit Grass',
  img: '/living/sunlit-grass.webp', still: '/scenes/sunlit-grass.webp',
  wind: 'auto', light: 45, amp: 2, poolLift: 0.6, relightMax: 1.5,
  // colour grade toward the living-ascii reference: softer, yellower greens
  sat: 0.62, gamma: 0.84, warm: 0.07, shade: 0.75, contrast: 1.2,
  fixedPalette: { bg: '#07130d', text: '#f3f7e6' },
}, {
  id: 'seagrass', name: 'Seagrass',
  img: '/living/seagrass.webp', still: '/scenes/seagrass.webp',
  wind: 'auto', light: 90, amp: 1.2, poolLift: 0.25, relightMax: 1.2, glint: 0.25,
  contrast: 1.15, shade: 0.85,
  fixedPalette: { bg: '#041a1c', text: '#e9f6f1' },
}, {
  id: 'wheat-field', name: 'Wheat Field',
  img: '/living/wheat-field.webp', still: '/scenes/wheat-field.webp',
  wind: 'auto', light: 50, amp: 1.6, poolLift: 0.3, relightMax: 1.2, glint: 0.4,
  contrast: 1.2, shade: 0.85,
  fixedPalette: { bg: '#1a1106', text: '#fbf3df' },
}];

/** Loop position in [0, 1) for a time in seconds. */
export function livingPhase(timeS, loopS = LOOP_S) {
  const p = (timeS / loopS) % 1;
  return p < 0 ? p + 1 : p;
}

/** The largest centred window of the image with the world's shape. */
export function coverCrop(imgW, imgH, worldW, worldH) {
  const aspect = worldW > 0 && worldH > 0 ? worldW / worldH : imgW / imgH;
  let sw = imgW, sh = imgH;
  if (imgW / imgH > aspect) sw = Math.round(imgH * aspect);
  else sh = Math.round(imgW / aspect);
  return { sx: Math.round((imgW - sw) / 2), sy: Math.round((imgH - sh) / 2), sw, sh };
}

export const bladeScale = worldH => Math.max(1, worldH) / 1080;

export function bladeCount(worldW, worldH, density) {
  if (!(worldW > 0 && worldH > 0)) return 1;
  return Math.max(1, Math.min(MAX_BLADES, Math.round(density * BLADES_PER_ASPECT * worldW / worldH)));
}

// living-ascii's generator, so the same seed lays the same field
function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Every blade in the world, from a seed, so two windows lay the same field. */
export function layoutBlades(worldW, worldH, density, seed = 640) {
  const W = Math.max(1, worldW), H = Math.max(1, worldH);
  const rand = mulberry32(seed);
  const count = bladeCount(W, H, density);
  const scale = bladeScale(H);
  const root = new Float32Array(count * 2), param = new Float32Array(count * 4), depth = new Float32Array(count);
  // stratified jitter so coverage is even, overshooting the frame a little
  const cols = Math.ceil(Math.sqrt(count * (W / H))), rows = Math.ceil(count / cols);
  for (let i = 0; i < count; i++) {
    const cx = i % cols, cy = Math.floor(i / cols) % rows;
    root[i * 2] = -0.04 + ((cx + rand()) / cols) * 1.06;
    root[i * 2 + 1] = -0.03 + ((cy + rand()) / rows) * 1.05;
    param.set([(48 + 62 * rand()) * scale, (3.0 + 2.4 * rand()) * scale / Math.sqrt(density), rand() * TAU, (rand() - 0.5) * 0.6], i * 4);
    depth[i] = rand();
  }
  return { count, root, param, depth, maxLen: (48 + 62) * scale * 1.3 };
}

/** The blades one window can see: roots within a blade's reach of [x0, x1]. */
export function sliceBlades(layout, worldW, x0, x1) {
  const lo = x0 - layout.maxLen, hi = x1 + layout.maxLen;
  const keep = [];
  for (let i = 0; i < layout.count; i++) {
    const x = layout.root[i * 2] * worldW;
    if (x >= lo && x <= hi) keep.push(i);
  }
  const n = keep.length;
  const root = new Float32Array(n * 2), param = new Float32Array(n * 4), depth = new Float32Array(n);
  keep.forEach((i, j) => {
    root.set(layout.root.subarray(i * 2, i * 2 + 2), j * 2);
    param.set(layout.param.subarray(i * 4, i * 4 + 4), j * 4);
    depth[j] = layout.depth[i];
  });
  return { count: n, root, param, depth, maxLen: layout.maxLen };
}

export function nextDensity(d) {
  const i = DENSITY_STEPS.indexOf(d);
  return DENSITY_STEPS[Math.min(DENSITY_STEPS.length - 1, i < 0 ? 0 : i + 1)];
}

/**
 * Watches frame intervals. Returns true once when, over a full window, the
 * median interval is over budget: the median, so one stall among ordinary
 * frames is not slowness. A gap longer than gapMs (a sleeping machine, a tab
 * hidden for a while) is dropped and the window starts again.
 */
// The app draws at most every 1000/30 ms, so a healthy 60 Hz screen lands on
// 33 or 50 ms and a 30 Hz one on 67 ms: only a median above 80 ms is slow.
export function createFrameGuard({ budgetMs = 80, windowMs = 4000, gapMs = 10000 } = {}) {
  let last = null, sum = 0, ivs = [];
  const reset = () => { last = null; sum = 0; ivs = []; };
  return {
    reset,
    sample(nowMs) {
      if (last === null) { last = nowMs; return false; }
      const iv = nowMs - last;
      last = nowMs;
      if (iv > gapMs || iv < 0) { sum = 0; ivs = []; return false; }
      sum += iv; ivs.push(iv);
      if (sum < windowMs) return false;
      const sorted = ivs.sort((a, b) => a - b);
      const slow = sorted[sorted.length >> 1] > budgetMs;
      sum = 0; ivs = [];
      return slow;
    },
  };
}

/** A hidden tab draws nothing; its long first interval back is not slowness. */
export function resetOnHide(guard, page) {
  const onChange = () => guard.reset();
  page.addEventListener('visibilitychange', onChange);
  return () => page.removeEventListener('visibilitychange', onChange);
}

/** Density shared between windows; anything odd, old or unreadable is 1. */
export function readDensity(store, nowMs = Date.now()) {
  try {
    const m = /^([\d.]+)@(\d+)$/.exec(store.getItem(DENSITY_KEY) || '');
    if (!m) return 1;
    const d = +m[1], at = +m[2];
    if (!DENSITY_STEPS.includes(d) || nowMs - at > DENSITY_TTL_MS) return 1;
    return d;
  } catch { return 1; }
}

export function writeDensity(store, d, nowMs = Date.now()) {
  try { store.setItem(DENSITY_KEY, `${d}@${Math.round(nowMs)}`); } catch {}
}

export const worldKey = (world, sceneId, density) => `${world.w}x${world.h}:${sceneId}:${density}`;
