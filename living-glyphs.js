// The 5x7 glyphs the living image scenes draw with: a density ramp for cells
// with no clear direction, then stroke glyphs at 8 angles x 4 weights. Each
// weight lights about the same number of pixels at every angle, so turning
// strands change direction without flickering in brightness.
//
// Portions adapted from living-ascii (github.com/yusen-dev/living-ascii),
// Copyright (c) 2026 Yusen, MIT License.

export const CELL_W = 5, CELL_H = 7;
export const BINS = 8;
export const RAMP = ' .:-+=o*#@';
export const WEIGHT_TARGETS = [3, 6, 10, 14];
// [half length, lit pixels out of the 4x6 box], light to heavy
const WEIGHTS = [[1.6, 3], [3.6, 6], [3.6, 10], [3.6, 14]];

// Hand-drawn bitmap glyphs, rows top-down; the last column and bottom row are
// blank as letter spacing.
const G = {
  ' ': ['.....', '.....', '.....', '.....', '.....', '.....', '.....'],
  '.': ['.....', '.....', '.....', '.....', '.....', '..#..', '.....'],
  ':': ['.....', '.....', '..#..', '.....', '.....', '..#..', '.....'],
  '-': ['.....', '.....', '.....', '.###.', '.....', '.....', '.....'],
  '+': ['.....', '.....', '..#..', '.###.', '..#..', '.....', '.....'],
  '=': ['.....', '.....', '.###.', '.....', '.###.', '.....', '.....'],
  'o': ['.....', '.....', '..##.', '.#..#', '.#..#', '..##.', '.....'],
  '*': ['.....', '..#..', '#.#.#', '.###.', '#.#.#', '..#..', '.....'],
  '#': ['.....', '.#.#.', '#####', '.#.#.', '#####', '.#.#.', '.....'],
  '@': ['..##.', '.#..#', '.#.##', '.#.##', '.#...', '..###', '.....'],
};

// Strokes stay inside a 4x6 box (last column and bottom row left blank), so
// neighbouring glyphs never join into long lines.
function strokeGlyph(theta, halfLen, halfThick) {
  const rows = [];
  const dx = Math.cos(theta), dy = Math.sin(theta);
  // centred on a pixel (col 1, row 3), so a one-pixel line stays one pixel wide
  const cx = 1.5, cy = 3.5;
  for (let y = 0; y < CELL_H; y++) {
    let row = '';
    for (let x = 0; x < CELL_W; x++) {
      let hit = 0;
      for (let sy = 0; sy < 4; sy++) for (let sx = 0; sx < 4; sx++) {
        if (x === CELL_W - 1 || y === 0) continue;
        const px = x + (sx + 0.5) / 4 - cx, py = y + (sy + 0.5) / 4 - cy;
        const along = px * dx + py * dy, across = Math.abs(-px * dy + py * dx);
        if (across <= halfThick && Math.abs(along) <= halfLen) hit++;
      }
      row += hit >= 5 ? '#' : '.';
    }
    rows.push(row); // row 0 is the bottom: theta is measured with y up
  }
  return rows;
}

const litCount = rows => rows.join('').split('#').length - 1;

// the stroke that lights closest to `target` pixels while still reading as a
// line (never thicker than half its length)
function fitStroke(theta, halfLen, target) {
  let best = null, bestCost = Infinity;
  for (let hl = 0.8; hl <= 4.6; hl += 0.1) for (let ht = 0.2; ht <= hl * 0.5; ht += 0.05) {
    const g = strokeGlyph(theta, hl, ht);
    const cost = Math.abs(litCount(g) - target) * 10 + Math.abs(hl - halfLen) + ht * 0.1;
    if (cost < bestCost) { best = g; bestCost = cost; }
  }
  return best;
}

/** One strip of glyphs, RGBA, rows bottom-up: ramp first, then strokes weight-major. */
export function buildGlyphAtlas() {
  const glyphs = [];
  for (const ch of RAMP) glyphs.push(G[ch].slice().reverse());
  for (let w = 0; w < WEIGHTS.length; w++) for (let b = 0; b < BINS; b++) glyphs.push(fitStroke((b / BINS) * Math.PI, ...WEIGHTS[w]));
  const covers = glyphs.map(g => litCount(g) / (CELL_W * CELL_H));
  const width = CELL_W * glyphs.length;
  const data = new Uint8Array(width * CELL_H * 4);
  glyphs.forEach((g, gi) => {
    for (let y = 0; y < CELL_H; y++) for (let x = 0; x < CELL_W; x++) {
      if (g[y][x] !== '#') continue;
      const o = (y * width + gi * CELL_W + x) * 4;
      data[o] = data[o + 1] = data[o + 2] = data[o + 3] = 255;
    }
  });
  return { data, width, height: CELL_H, count: glyphs.length, strokes: RAMP.length, covers };
}
