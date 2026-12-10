// Dither Clouds: layered cumulus banks drifting through an ordered-dither print
// screen, recolored from the chosen palette.
//
// Adapted from dither-clouds (github.com/WallyMagill/dither-clouds):
//   MIT License
//   Copyright (c) 2026 Wally Magill
//   Permission is hereby granted, free of charge, to any person obtaining a copy
//   of this software and associated documentation files (the "Software"), to deal
//   in the Software without restriction, including without limitation the rights
//   to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
//   copies of the Software, and to permit persons to whom the Software is
//   furnished to do so, subject to the following conditions: The above copyright
//   notice and this permission notice shall be included in all copies or
//   substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS",
//   WITHOUT WARRANTY OF ANY KIND.
// Its simplex noise is Ashima Arts / Stefan Gustavson's (MIT).
//
// Changes here: the cloud field is worked out once per dot in a first pass
// rather than per pixel; the sky is framed by height so a second screen widens
// it; the five inks come from the chosen colors; pointer input is off.

import { bayer, cloudInks, linkProgram, FULLSCREEN_VERTEX, fitWorld } from './stage-utils.js';

// the original's "Silver Lining" look
const LOOK = { cell: 3, ditherStrength: .72, cloudScale: .48, coverage: .70, crownDetail: .68,
  speed: .24, contrastLow: .13, contrastHigh: .91, grain: .012, zoom: .94, offsetY: -.02 };

const FIELD = `#version 300 es
precision highp float;
out vec4 fragColor;
uniform vec2 uWorld;      // world size in dots
uniform float uTime;
uniform float uCloudScale, uCoverage, uCrownDetail, uZoom;
uniform vec2 uOffset;
vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);

  vec3 i  = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);

  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);

  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;

  i = mod289(i);
  vec4 p = permute(permute(permute(
             i.z + vec4(0.0, i1.z, i2.z, 1.0))
           + i.y + vec4(0.0, i1.y, i2.y, 1.0))
           + i.x + vec4(0.0, i1.x, i2.x, 1.0));

  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;

  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);

  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);

  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);

  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);

  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));

  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;

  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);

  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;

  vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}

// Billow noise. Taking the absolute value folds the field at every zero
// crossing, so smooth waves become rounded, outward-bulging lobes. That fold is
// the whole difference between a cumulus puff and a fluid swirl: plain fbm
// curves inward and outward equally, which reads as flow, while |noise| is
// convex almost everywhere, which reads as billowing mass. Normalised by the
// amplitude sum so the result is a predictable 0..1 density.
float billow(vec3 p) {
  float sum = 0.0;
  float amp = 0.5;
  float freq = 1.0;
  float norm = 0.0;
  for (int i = 0; i < 4; i++) {
    sum += amp * abs(snoise(p * freq));
    norm += amp;
    freq *= 2.0;   // lacunarity
    amp  *= 0.5;   // gain
  }
  return sum / norm;
}

// One cloud bank: a deck that fills downward from a scalloped top silhouette.
//
// Two things here are the whole difference between a sky and a noise field.
//
// First, the bank TRANSLATES. Its x coordinate is offset by drift * t and no
// time term is ever fed into the noise itself. Time on the noise z axis morphs the
// field in place, which is exactly what reads as flowing liquid — the shapes
// churn instead of travelling. Sampling a fixed field at a moving offset makes
// each bank a rigid body that crosses the frame and keeps its shape.
//
// Second, the silhouette is billow (|noise|), whose lobes are convex, so the
// top edge scallops into cauliflower bumps the way a cumulus crown does.
float cloudBank(vec2 uv, float baseline, float thick, float scale, float lift,
                float seed, float drift, float t, out float shade) {
  // Rigid horizontal translation. Nothing below depends on t.
  float x = (uv.x - drift * t) * scale + seed;

  // Billow directly drives the silhouette: its folded lobes are the strongest
  // visual cue that these are cumulus crowns rather than smooth fog ribbons.
  float top = baseline + lift * billow(vec3(x, seed * 1.7, 0.0));

  // A band of finite depth, NOT an infinite fill below the silhouette. Filling
  // downward forever means only the topmost bank's edge is ever visible and
  // every bank behind it is hidden, so the whole stack collapses into a single
  // horizon line. The bottom follows the scalloped top and fades out.
  float bottom = top - thick;
  float cov = smoothstep(top, top - 0.085, uv.y)
            * smoothstep(bottom, bottom + 0.16, uv.y);

  // Break the band into discrete puffs so sky, and the banks behind, show
  // through the gaps instead of it reading as a continuous stripe. This has to
  // bite hard: a gentle threshold leaves the nearest bank an unbroken sheet
  // that hides every bank behind it, and the lower half of the frame goes flat.
  // uCoverage 0 dissolves the banks entirely, 1 closes them into unbroken
  // decks. Mapping it onto the threshold's lower edge (the band width is fixed)
  // keeps the gap softness constant while the amount of sky changes.
  float holes = snoise(vec3(x * 1.25, uv.y * scale * 1.15, seed * 3.0));
  float gapEdge = mix(0.60, -1.10, uCoverage);
  cov *= smoothstep(gapEdge, gapEdge + 0.86, holes);

  // Self-shadowing. Cumulus are bright along their sunlit crowns and fall into
  // their own shadow underneath; without the gradient the banks read as flat
  // paper cutouts stacked on each other.
  float depthIn = clamp((top - uv.y) * 4.0, 0.0, 1.0);

  // Internal puff structure, from billow so the lobes inside a bank are convex
  // too — this is what keeps a filled region from reading as flat paper. It
  // needs real contrast: a subtle version leaves the foreground a blank sheet
  // no matter how good the silhouette above it is.
  // Frequency matters more than amplitude here. At the near bank's scale a 1.4x
  // multiplier works out to under three features across the whole frame — near
  // enough to constant that the foreground renders as a blank sheet no matter
  // how strong the contrast is.
  float volume = billow(vec3(x * 1.85, uv.y * scale * 1.7, seed * 5.0));
  float detail = billow(vec3(x * 5.2, uv.y * scale * 4.8, seed * 7.0));
  shade = mix(0.94, 0.36, depthIn) * (0.62 + 0.50 * volume + 0.26 * detail);
  // Preserve printable information in both crown and belly. Saturating this
  // to 1 is what turned the near bank into a flat cream slab.
  shade = clamp(shade, 0.12, 0.94);

  return clamp(cov, 0.0, 1.0);
}

// Cloud density in 0..1, high where cloud is.
//
float cloudDensity(vec2 uv, float t) {
  vec2 p = uv;

  // Open sky behind everything. It must stay DARK across the whole frame: sky
  // is the palette's navy end and cloud is its cream end, so the contrast
  // between them is the entire image. Giving this the brighten-toward-the-
  // horizon gradient of a real daytime photo puts bright sky behind bright
  // cloud in the lower frame, and both saturate to cream — the flat foreground.
  float lum = mix(0.20, 0.05, smoothstep(-0.28, 0.42, p.y));

  float n = uCloudScale;
  float d = uCrownDetail * 2.0;
  float shade;
  float cov;

  // Painter's algorithm, FAR to NEAR. This is a picture with depth, not a
  // single field: each bank is composited over what is already behind it, so
  // nearer clouds genuinely occlude farther ones.
  //
  // Every cue moves together with depth. Farther banks sit HIGHER on screen,
  // have SMALLER features (larger scale multiplier), drift SLOWER (parallax),
  // and blend further toward the sky colour (aerial haze). Break any one of
  // those and the stack flattens back into a texture.
  // Baselines are tuned to the visible uv.y range, which is only about +/-0.27
  // on a landscape viewport because uv is aspect-corrected by the LONG axis.
  // Spacing them wider than that pushes the far bank off the top and lets the
  // near bank fill the whole lower frame as one flat slab.
  cov = cloudBank(p,  0.19, 0.20, 7.30 * n, 0.09 * d, 11.3, 0.025, t, shade);
  lum = mix(lum, mix(lum, shade, 0.42), cov);

  cov = cloudBank(p,  0.11, 0.22, 5.10 * n, 0.11 * d, 27.9, 0.045, t, shade);
  lum = mix(lum, mix(lum, shade, 0.56), cov);

  cov = cloudBank(p,  0.03, 0.24, 3.70 * n, 0.13 * d, 41.2, 0.070, t, shade);
  lum = mix(lum, mix(lum, shade, 0.70), cov);

  cov = cloudBank(p, -0.05, 0.26, 2.60 * n, 0.15 * d, 58.6, 0.100, t, shade);
  lum = mix(lum, mix(lum, shade, 0.82), cov);

  cov = cloudBank(p, -0.13, 0.28, 1.90 * n, 0.17 * d, 73.1, 0.135, t, shade);
  lum = mix(lum, mix(lum, shade, 0.92), cov);

  cov = cloudBank(p, -0.21, 0.30, 1.35 * n, 0.20 * d, 92.4, 0.175, t, shade);
  lum = mix(lum, shade, cov);

  return clamp(lum, 0.0, 1.0);
}

void main(){
  vec2 cell = floor(gl_FragCoord.xy) + .5;
  // framed by height as a 16:9 screen, so a second screen widens the sky
  vec2 uv = (cell - .5 * uWorld) / (uWorld.y * 1.7777778);
  uv = uv / uZoom - uOffset;
  float v = clamp(1. - cloudDensity(uv, uTime), 0., 1.);
  // 16 bits across two channels, so the dither has fine steps to work with
  float hi = floor(v * 255.) / 255.;
  fragColor = vec4(hi, fract(v * 255.), 0., 1.);
}`;

const DRAW = `#version 300 es
precision highp float;
precision highp int;
out vec4 fragColor;
uniform sampler2D uField;
uniform float uCell, uDitherStrength, uContrastLow, uContrastHigh, uGrain;
uniform vec3 uInks[5];
uniform float uBayer[64];
const float TONE_HEADROOM = .07;
float hash12(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453123);}
void main(){
  ivec2 c = ivec2(gl_FragCoord.xy / uCell);
  vec2 f = texelFetch(uField, c, 0).rg;
  float v = f.r + f.g / 255.;
  v = smoothstep(uContrastLow, uContrastHigh, v);
  v = mix(TONE_HEADROOM, 1. - TONE_HEADROOM, v);
  // the original's first ink is its cloud color; ours run dark to light
  v = 1. - v;
  float scaled = v * 4.;
  float lower = floor(scaled), frac = scaled - lower;
  // the dot grid is fixed to the screen while the sky moves under it
  ivec2 b = ivec2(mod(gl_FragCoord.xy / uCell, 8.));
  float threshold = .5 + (uBayer[b.y * 8 + b.x] - .5) * uDitherStrength;
  int idx = clamp(int(lower) + (frac < threshold ? 0 : 1), 0, 4);
  vec3 color = uInks[idx] + (hash12(vec2(c) + .5) - .5) * uGrain;
  fragColor = vec4(clamp(color, 0., 1.), 1.);
}`;

export function createCloudsStage(canvas) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  if (!gl) return null;
  let field, draw, vao, tex, fbo, lost = false, disposed = false, grid = [0, 0];
  const BAYER = new Float32Array(bayer(8));

  function init() {
    field = linkProgram(gl, FULLSCREEN_VERTEX, FIELD, ['uWorld', 'uTime', 'uCloudScale', 'uCoverage', 'uCrownDetail', 'uZoom', 'uOffset']);
    draw = linkProgram(gl, FULLSCREEN_VERTEX, DRAW, ['uField', 'uCell', 'uDitherStrength', 'uContrastLow', 'uContrastHigh', 'uGrain', 'uInks', 'uBayer']);
    vao = gl.createVertexArray();
    tex = gl.createTexture(); fbo = gl.createFramebuffer(); grid = [0, 0];
  }
  init();

  const onLost = e => { e.preventDefault(); lost = true; canvas.dataset.ready = 'false'; };
  const onRestored = () => { try { init(); lost = false; } catch (err) { console.warn('Dither Clouds could not recover', err); } };
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);

  return {
    draw(time, world, offset, pixelRatio, paused, extra = {}) {
      if (lost || disposed) return;
      const { w, h } = fitWorld(gl, canvas, world, offset, Math.min(pixelRatio, 1.5));
      const cols = Math.ceil(w / LOOK.cell), rows = Math.ceil(h / LOOK.cell);
      if (cols !== grid[0] || rows !== grid[1]) {
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, cols, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
        grid = [cols, rows];
      }
      gl.bindVertexArray(vao);

      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.viewport(0, 0, cols, rows);
      gl.useProgram(field.program);
      const u = field.uniforms;
      gl.uniform2f(u.uWorld, cols, rows);
      gl.uniform1f(u.uTime, time * LOOK.speed);
      gl.uniform1f(u.uCloudScale, LOOK.cloudScale);
      gl.uniform1f(u.uCoverage, LOOK.coverage);
      gl.uniform1f(u.uCrownDetail, LOOK.crownDetail);
      gl.uniform1f(u.uZoom, LOOK.zoom);
      gl.uniform2f(u.uOffset, 0, LOOK.offsetY);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, w, h);
      gl.useProgram(draw.program);
      const d = draw.uniforms;
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(d.uField, 0);
      gl.uniform1f(d.uCell, LOOK.cell);
      gl.uniform1f(d.uDitherStrength, LOOK.ditherStrength);
      gl.uniform1f(d.uContrastLow, LOOK.contrastLow);
      gl.uniform1f(d.uContrastHigh, LOOK.contrastHigh);
      gl.uniform1f(d.uGrain, LOOK.grain);
      gl.uniform3fv(d.uInks, cloudInks(extra.colors || ['#5f8f3a', '#d8ec8a', '#0d2216', '#030a06']).flat());
      gl.uniform1fv(d.uBayer, BAYER);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      canvas.dataset.ready = 'true';
    },
    dispose() {
      disposed = true;
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      gl.deleteProgram(field.program); gl.deleteProgram(draw.program);
      gl.deleteTexture(tex); gl.deleteFramebuffer(fbo); gl.deleteVertexArray(vao);
    },
  };
}
