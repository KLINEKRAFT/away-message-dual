// The living image scenes: a photo rebuilt as swaying blades of grass and
// drawn in 5x7 stroke glyphs, live, across one or two screens.
//
// Portions adapted from living-ascii (github.com/yusen-dev/living-ascii),
// Copyright (c) 2026 Yusen, MIT License.

/** Returns null without WebGL2. */
export function createLivingStage(canvas) {
  if (!canvas.getContext('webgl2')) return null;
  return { draw() {}, dispose() {} };
}
