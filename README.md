# Away

A quiet away message for when you step out (lunch, appointments, meetings) over a moving background that runs across one or two screens.

## Use

- Type on the screen, or press **M** to open the editor for quick messages, the background and color.
- **F** fullscreen · **C** or **Space** pause · **T** text animation · **S** scroll · **1–4** Grass and the image backgrounds · **Esc** closes the editor.
- **Text**: Still, Type or Glitch; scroll the message left or right as one line across both screens, with adjustable speed; font Inter, Outfit, DM Mono or Syne; and a size slider from 60% to 160%.
- **Open second screen** opens a window for your other monitor. The background continues across both screens: the message sits on the left one, and the clock and mark move to the right one. Messages and settings sync between the windows.
- Link straight to a background with `?scene=grass`, `?scene=sunlit-grass`, `?scene=seagrass`, `?scene=wheat-field` or `?scene=aurora`.

## Backgrounds

**Grass** (key 1): an ASCII field drawn in the style of [living-ascii](https://github.com/yusen-dev/living-ascii) output: tiny 5×7 cells, each holding a short stroke that follows the wind, with heavier strokes where the light is brighter. It takes the chosen colors and loops seamlessly every 24 seconds.

**Image backgrounds**: three photos brought to life with the living-ascii technique, live in the browser. Each photo is rebuilt as about 170,000 swaying blades, lit by a moving sun and drifting light pools, then drawn in 5×7 stroke glyphs at the screen's full pixel density. Each keeps its own colors (the color picker does not apply) and loops every 12 seconds. If the machine cannot keep up it lowers its own detail, to 70% and then 50%, and remembers that for the day.

- **Sunlit Grass** (key 2): a sunlit grass slope in a strong breeze, graded toward softer, yellower greens with deep shade to match a living-ascii render.
- **Seagrass** (key 3): an underwater seagrass meadow that sways slowly, like a current rather than wind, in cool blue-greens.
- **Wheat Field** (key 4): a golden wheat field at low sun, its flattened swirls rolling in a steady wind.

**Motion**: Gradient Drift, Soft Noise, Contour Lines, Mono Liquid, Liquid Chrome, Mesh Gradient, Aurora, Nebula, Silk Flow, Liquid Marble, Heat Haze, Topo Glow, Northern Veil and Halftone Mono, from the original Motion Studio. They react to the pointer and to clicks. Two newer ones: **Dither Clouds**, a slow bank of clouds drawn in ordered-dither dots and colored from your palette, and **Fluted Glass**, a ribbed glass pane whose ribs sway while the colors behind it drift.

**Fluted Glass picture**: with Fluted Glass chosen, press **Choose image** or drop a picture anywhere on the screen, and it shows through the glass, panning slowly. **Use colors instead** goes back to your palette. The picture is shrunk to 2560 px, kept after a reload and sent to the second screen.

**Color**: Meadow, Paper (Klinekraft green and cream), Forest, Night, Classic (the old studio colors), or **Custom**. Custom opens five pickers: Main, Highlight and Shadow color the motions and Grass, Text colors the message, and Background is the deep base under them all (the night sky in Aurora and Nebula, the dark in Liquid Chrome, the sky in Dither Clouds, the wash behind Fluted Glass). It starts from the colors on screen, and your picks are kept and synced to the second screen. Type a name and press **Save** to keep a palette: it gets its own chip next to the others (up to 12), the pickers edit it while it is chosen, and **Delete** removes it. Every motion, Halftone Mono included, takes all of its colors from the palette; palettes saved before the Background picker get a background made from their shadow.

## How it works

The ASCII scenes are drawn live in WebGL2 in two passes. The first pass works out a direction and a brightness for each cell; the second draws the stroke for each cell. Noise travels in a circle through 4D and every moving term repeats a whole number of times per loop, so the last frame flows straight into the first. Both windows read the same wall clock, so they always show the same frame without sending timing to each other.

The motion scenes are the original WebGL shaders, sampled across the combined width of both screens. Halftone Mono, Dither Clouds, Fluted Glass and the image backgrounds load only when chosen. Without WebGL the page shows a still or the plain color.

living-ascii itself is an offline tool: it takes a still image (grass, wheat, fur and so on) and renders it into an MP4 loop. Sunlit Grass is a live port of it: the same image analysis, blades, direction pass and stroke glyphs, run in the browser on a seeded layout so it fits any screen and can span two without a video file.

### Adding another image

Put the photo in `public/living/`, add an entry to `LIVING_SCENES` in `living-scenes.js` (name, image, light direction in degrees, colors), and add a still preview in `public/scenes/`. Optional settings tune the look: `amp` (sway), `poolLift` and `relightMax` (how bright the moving light gets), `glint` (the sparkle on blade tips, 0 to 1), and the color grade `sat`, `gamma`, `warm`, `shade` and `contrast`. A photo with pale flat areas or bright highlights needs `glint` and `poolLift` lowered, or white streaks flash through it. Photos with a clear direction to the texture, light and shade, and no single subject work best.

Credits: Sunlit Grass and the whole-number loop idea are adapted from [living-ascii](https://github.com/yusen-dev/living-ascii), Copyright (c) 2026 Yusen, MIT License. The looping 4D noise is adapted from Scrolltide's *Paper ASCII* shader. Dither Clouds is adapted from [dither-clouds](https://github.com/WallyMagill/dither-clouds), Copyright (c) 2026 Wally Magill, MIT License. Fluted Glass is adapted from [Paper Shaders](https://github.com/paper-design/shaders), Apache License 2.0.

## Run

Node 20.19+ or 22.12+. `npm ci`, `npm run dev`, `npm test`, `npm run build`. Vercel serves `dist`.
