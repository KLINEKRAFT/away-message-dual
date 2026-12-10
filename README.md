# Away

A quiet away message for when you step out — lunch, appointments, meetings — over a slow ASCII background that loops seamlessly and runs across one or two screens.

## Use

- Type on the screen, or press **M** to open the editor for quick messages, the background and colour.
- **F** fullscreen · **C** or **Space** pause · **1–5** backgrounds · **Esc** closes the editor.
- **Open second screen** opens a window for your other monitor. The background continues across both screens: the message sits on the left one, and the clock and mark move to the right one. Messages and settings sync between the windows.
- Link straight to a background with `?scene=contour`.

## Backgrounds

Drift, Meadow, Contour, Tide and Rain, in Paper, Forest or Night.

Each is drawn live in WebGL2 in two passes. The first pass computes one value per character cell, so the noise runs once per cell instead of once per pixel. The second pass draws a glyph for each cell from a DM Mono atlas. Every moving term repeats a whole number of times in a 40-second loop, so the last frame flows straight into the first. Both windows read the same wall clock, so they always show the same frame without sending timing to each other. Characters behind the message fade away so it stays readable. Without WebGL2 the page shows the plain colour.

Credits: the whole-number loop idea comes from [living-ascii](https://github.com/yusen-dev/living-ascii) (MIT). The looping 4D noise is adapted from Scrolltide's *Paper ASCII* shader.

## Run

Node 20.19+ or 22.12+. `npm ci`, `npm run dev`, `npm test`, `npm run build`. Vercel serves `dist`.
