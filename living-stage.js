// The living image scenes: a photo rebuilt as swaying blades of grass and
// drawn in 5x7 stroke glyphs, live, across one or two screens.
//
// Each window draws its own slice of one wide world. The blade layout comes
// from a seed and the image crop from the world's shape, so two windows agree
// without talking to each other. Every shader works in world pixels: uShift is
// this window's bottom-left corner in the world (y up), uView its size.
//
// Portions adapted from living-ascii (github.com/yusen-dev/living-ascii),
// Copyright (c) 2026 Yusen, MIT License.
import * as THREE from 'three';
import { livingPhase, coverCrop, layoutBlades, sliceBlades, worldKey, createFrameGuard, resetOnHide, nextDensity, readDensity, writeDensity, DENSITY_KEY } from './living-scenes.js';
import { analyseImage, MAP_WIDTH } from './living-maps.js';
import { buildGlyphAtlas, CELL_W, CELL_H, BINS, RAMP } from './living-glyphs.js';

const SEG = 7;                       // segments per blade
const REBUILD_MS = 300;
const rad = deg => deg * Math.PI / 180;

const COMMON = /* glsl */`
  uniform sampler2D tImg, tMap;
  uniform vec2 uRes, uWind, uShift, uView;
  uniform vec3 uSheen;
  uniform float uT, uLight, uAmp, uPoolLift, uRelightMax, uShade, uGlint;
  const float TAU = 6.28318530718;

  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  // value noise repeating every per lattice cells (per must be whole numbers),
  // so shifting it by whole periods over one loop brings it back to the start.
  float pnoise(vec2 p, vec2 per) {
    vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(mod(i, per)), hash(mod(i + vec2(1, 0), per)), u.x),
               mix(hash(mod(i + vec2(0, 1), per)), hash(mod(i + vec2(1, 1), per)), u.x), u.y);
  }
  float pfbm(vec2 p, vec2 per) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < 4; i++) { s += a * pnoise(p, per); p *= 2.0; per *= 2.0; a *= 0.5; }
    return s / 0.9375;
  }
  vec3 toLin(vec3 c) { return pow(max(c, 0.0), vec3(2.2)); }
  vec2 isoOf(vec2 uv) { return vec2(uv.x * uRes.x / uRes.y, uv.y); }
  vec2 windFrame(vec2 q) { return vec2(dot(q, uWind), dot(q, vec2(-uWind.y, uWind.x))); }

  // the sun swings around the light already in the image
  vec3 sunDir() {
    float az = uLight + 0.7 * sin(TAU * uT) + 0.15 * sin(TAU * 2.0 * uT + 1.3);
    float el = 0.8 + 0.25 * sin(TAU * uT + 2.1);
    return normalize(vec3(cos(az), sin(az), el));
  }
  // warm light breaking through drifting cloud gaps, cool shade elsewhere
  float sunPool(vec2 rq) { return smoothstep(0.32, 0.72, pfbm(rq * 1.3 + vec2(0.0, 5.1) - vec2(2.0 * uT, 0.0), vec2(2.0, 1000.0))); }
  // uPoolLift scales only the warm side, so lowering it tames highlights, not shade
  vec3 poolTint(float sun) { return mix(vec3(0.74, 0.84, 0.72) * uShade, mix(vec3(1.0), vec3(1.25, 1.2, 0.98), uPoolLift), sun); }
  // relight the hills: normals from the ridge and clump heights, compared
  // with how the image was lit to begin with
  float relight(vec2 uv) {
    vec2 px = 5.0 / uRes;
    vec4 l = texture(tMap, uv - vec2(px.x, 0.0)), r = texture(tMap, uv + vec2(px.x, 0.0));
    vec4 d = texture(tMap, uv - vec2(0.0, px.y)), u = texture(tMap, uv + vec2(0.0, px.y));
    vec3 N = normalize(vec3((l.r - r.r) * 7.0 + (l.g - r.g) * 2.5, (d.r - u.r) * 7.0 + (d.g - u.g) * 2.5, 1.0));
    vec3 L0 = normalize(vec3(cos(uLight), sin(uLight), 0.75));
    return clamp((0.3 + max(dot(N, sunDir()), 0.0)) / (0.3 + max(dot(N, L0), 0.0)), 0.5, uRelightMax);
  }`;

// fragment shaders only: where this pixel sits in the world, as uv
const WORLD_UV = 'vec2 worldUv() { return (gl_FragCoord.xy + uShift) / uRes; }';

const STRAND_VS = /* glsl */`
  ${COMMON}
  attribute vec2 aStrand;  // x: side (-1 | 1), y: segment index 0..SEG
  attribute vec2 aRoot;    // root, in world uv
  attribute vec4 aParam;   // length px, width px, own phase, rest curl
  attribute float aDepth;
  varying vec2 vRestUv;
  varying vec2 vDir;
  varying float vS, vSide, vGust;
  const int SEG = ${SEG};

  void main() {
    vec4 m = texture(tMap, aRoot);
    vec2 q = isoOf(aRoot), rq = windFrame(q);

    // texture direction, signed downwind; where the image has no clear
    // direction, blades follow the wind with a little scatter
    vec2 sv = m.ba * 2.0 - 1.0;
    float th = 0.5 * atan(sv.y, sv.x);
    vec2 d = vec2(cos(th), sin(th));
    if (dot(d, uWind) < 0.0) d = -d;
    float windAng = atan(uWind.y, uWind.x);
    float combed = length(sv) > 1e-4 ? atan(d.y, d.x) : windAng;
    float base = mix(windAng + (fract(aParam.z * 0.731) - 0.5) * 0.9, combed, smoothstep(0.04, 0.3, length(sv)));

    // one heading field turns whole regions together
    float sub = pfbm(rq * 2.2 - vec2(8.0 * uT, 0.0), vec2(4.0, 1000.0)) * 2.0 - 1.0;
    float lean = 0.3 * sin(TAU * uT);
    float gust = smoothstep(0.25, 0.9, (0.5 + 0.5 * sin(TAU * 1.6 * rq.x - TAU * 3.0 * uT))
                 * (0.5 + 0.9 * pfbm(rq * 4.0 - vec2(8.0 * uT, 0.0), vec2(8.0, 1000.0))));
    float amp = (1.05 + 0.6 * gust) * uAmp;
    float own = 0.12 * sin(TAU * 6.0 * uT + aParam.z) + 0.06 * sin(TAU * 9.0 * uT + aParam.z * 1.7);
    float L = aParam.x * (0.8 + 0.5 * m.g), W = aParam.y;

    int seg = int(aStrand.y + 0.5);
    float sHere = aStrand.y / float(SEG);
    vec2 pos = aRoot * uRes, rest = pos;
    float angHere = base, restHere = base;
    for (int i = 0; i <= SEG; i++) {
      float s = i == seg ? sHere : (float(i) + 0.5) / float(SEG);
      // the tip lags the root, so each turn whips up the blade
      float wave = sin(TAU * (1.25 * rq.x + 0.3 * rq.y) - TAU * 3.0 * (uT - 0.03 * s) + 2.0 * sub);
      float heading = 0.62 * wave + 0.38 * sub + lean;
      float bend = clamp(heading * amp + own, -1.45, 1.45) * pow(s, 1.1);
      float ra = base + aParam.w * s;
      if (i == seg) { angHere = ra + bend; restHere = ra; break; }
      pos += vec2(cos(ra + bend), sin(ra + bend)) * L / float(SEG);
      rest += vec2(cos(ra), sin(ra)) * L / float(SEG);
    }
    vec2 dir = vec2(cos(angHere), sin(angHere)), rdir = vec2(cos(restHere), sin(restHere));
    float side = 0.5 * W * (1.0 - 0.85 * sHere) * aStrand.x;
    pos += vec2(-dir.y, dir.x) * side;
    rest += vec2(-rdir.y, rdir.x) * side;

    vRestUv = rest / uRes;
    vDir = dir; vS = sHere; vSide = aStrand.x; vGust = gust;
    float z = 0.9 - 0.85 * (0.65 * m.g + 0.35 * aDepth);
    gl_Position = vec4((pos - uShift) / uView * 2.0 - 1.0, z, 1.0);
  }`;

const STRAND_FS = /* glsl */`
  ${COMMON}
  ${WORLD_UV}
  varying vec2 vRestUv;
  varying vec2 vDir;
  varying float vS, vSide, vGust;
  void main() {
    float s = clamp(vS, 0.0, 1.0);
    vec3 c = toLin(texture(tImg, vRestUv).rgb);
    c *= mix(0.72, 1.18, pow(s, 0.6)) * (1.0 - 0.22 * vSide * vSide);
    float sun = sunPool(windFrame(isoOf(worldUv())));
    c *= mix(1.0, relight(vRestUv), 0.7) * poolTint(sun);
    vec3 T = normalize(vec3(vDir, 0.55));
    vec3 H = normalize(sunDir() + vec3(0.0, 0.0, 1.0));
    float th = dot(T, H);
    float glint = pow(sqrt(max(0.0, 1.0 - th * th)), 70.0) * smoothstep(0.2, 1.0, s);
    vec3 lightCol = vec3(1.0, 0.94, 0.7) * (0.35 + 0.65 * sun);
    c += lightCol * glint * (0.25 + 0.6 * vGust) * (0.3 + dot(c, vec3(2.0))) * uGlint;
    c += uSheen * vGust * sun * s * 0.6 * uGlint;
    gl_FragColor = vec4(c, 1.0);
  }`;

// each blade writes its heading as a doubled-angle vector, weighted to the tip
const DIR_FS = /* glsl */`
  varying vec2 vDir;
  varying float vS;
  void main() {
    float w = 0.4 + clamp(vS, 0.0, 1.0);
    gl_FragColor = vec4(vec2(vDir.x * vDir.x - vDir.y * vDir.y, 2.0 * vDir.x * vDir.y) * w, w, 1.0);
  }`;

// the darker undergrowth that shows through the gaps between blades
const GROUND_FS = /* glsl */`
  ${COMMON}
  ${WORLD_UV}
  void main() {
    vec2 uv = worldUv();
    vec3 c = toLin(textureLod(tImg, uv, 1.5).rgb) * 0.62;
    c *= poolTint(sunPool(windFrame(isoOf(uv))));
    gl_FragColor = vec4(c, 1.0);
  }`;

const QUAD_VS = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.999, 1.0); }';

// Cells are anchored to the world's top-left. uCell0 is the first cell column
// this window touches; rows count down from the world's top.
const REDUCE_FS = /* glsl */`
  uniform sampler2D tColor, tDir; uniform vec2 uView, uCell, uGrid; uniform float uOffset, uCell0;
  void main() {
    float col = floor(gl_FragCoord.x), row = uGrid.y - 1.0 - floor(gl_FragCoord.y);
    float x0 = (uCell0 + col) * uCell.x - uOffset, y0 = row * uCell.y;
    vec3 sum = vec3(0.0), mx = vec3(0.0), dir = vec3(0.0);
    for (int y = 0; y < ${CELL_H}; y++) for (int x = 0; x < ${CELL_W}; x++) {
      vec2 uv = vec2(x0 + float(x) + 0.5, uView.y - (y0 + float(y) + 0.5)) / uView;
      vec3 c = clamp(texture2D(tColor, uv).rgb, 0.0, 16.0);
      sum += c; mx = max(mx, c);
      dir += texture2D(tDir, uv).rgb;
    }
    float coh = dir.z > 1e-4 ? length(dir.xy) / dir.z : 0.0;
    float cover = dir.z / ${(CELL_W * CELL_H).toFixed(1)};
    float theta = dir.z > 1e-4 ? mod(0.5 * atan(dir.y, dir.x), 3.14159265) : 0.0;
    float bin = mod(floor(theta / (3.14159265 / ${BINS}.0) + 0.5), ${BINS}.0);
    gl_FragColor = vec4(mix(sum / ${(CELL_W * CELL_H).toFixed(1)}, mx, 0.3), bin + 0.9 * clamp(coh * smoothstep(0.15, 0.6, cover), 0.0, 1.0));
  }`;

const DRAW_FS = /* glsl */`
  uniform sampler2D tCells, tAtlas; uniform vec2 uCell, uGrid, uRes, uView;
  uniform float uOffset, uCell0, uCount, uStrokes, uSat, uGlyphBoost, uHighlightBoost, uLift, uGamma, uWarm, uContrast;
  uniform float uCover[${RAMP.length + BINS * 4}];
  float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
  void main() {
    // world position, y measured down from the world's top
    vec2 wp = vec2(gl_FragCoord.x + uOffset, uView.y - gl_FragCoord.y);
    vec2 cell = floor(wp / uCell);
    vec2 local = vec2(fract(wp.x / uCell.x), 1.0 - fract(wp.y / uCell.y));
    vec2 slot = vec2(cell.x - uCell0, uGrid.y - 1.0 - cell.y);
    vec4 texel = texture2D(tCells, (slot + 0.5) / uGrid);
    vec3 c = pow(max(texel.rgb, 0.0), vec3(uGamma / 2.2));
    c = clamp(mix(vec3(luma(c)), c, 1.2) * 1.06, 0.0, 1.0);
    c = mix(vec3(luma(c)), c, uSat);
    c = clamp((c - 0.42) * uContrast + 0.42, 0.0, 1.0);
    c = clamp(c * vec3(1.0 + uWarm, 1.0, 1.0 - 0.5 * uWarm), 0.0, 1.0);
    float l = luma(c);
    float bin = floor(texel.a);
    float conf = fract(texel.a) / 0.9;
    float v = smoothstep(0.0, 0.8, l);
    float idx;
    if (conf > 0.3 && v > 0.03) {
      float weight = v < 0.12 ? 0.0 : v < 0.35 ? 1.0 : v < 0.65 ? 2.0 : 3.0;
      idx = uStrokes + weight * ${BINS}.0 + bin;
    } else {
      idx = clamp(floor(pow(v, 1.3) * ${RAMP.length}.0), 0.0, ${RAMP.length - 1}.0);
    }
    float m = texture2D(tAtlas, vec2((idx + local.x) / uCount, local.y)).r;
    float f = uCover[int(idx + 0.5)];
    float target = l * uLift * (0.82 + 0.17 * smoothstep(0.15, 0.7, l));
    float mx = max(c.r, max(c.g, c.b));
    vec3 hue = c / max(mx, 1e-4);
    float boost = mix(uGlyphBoost, uHighlightBoost, smoothstep(0.2, 0.7, l));
    float gv = min(min(1.0, mx * boost), target / max(f * max(luma(hue), 1e-4), 1e-4));
    vec3 ink = hue * gv;
    float shoulder = smoothstep(0.75, 1.0, gv);
    ink = mix(ink, vec3(luma(ink)) * vec3(1.04, 1.0, 0.82), 0.35 * shoulder);
    float lg = luma(ink);
    float b = f < 0.999 ? clamp((target - f * lg) / ((1.0 - f) * max(l, 1e-4)), 0.0, 1.0 / max(mx, 1e-4)) : 0.0;
    vec3 col = m > 0.5 ? ink : c * b;
    // vignette over the whole world, not each window
    vec2 vg = (vec2(wp.x, uRes.y - wp.y) / uRes - 0.5) * vec2(1.15, 0.85);
    col *= 1.0 - 0.22 * pow(clamp(dot(vg, vg) * 2.4, 0.0, 1.0), 1.6);
    gl_FragColor = vec4(col, 1.0);
  }`;

function bladeGeometry(slice) {
  const base = [];
  for (let i = 0; i <= SEG; i++) base.push(-1, i, 1, i);
  const index = [];
  for (let i = 0; i < SEG; i++) { const a = i * 2; index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const geo = new THREE.InstancedBufferGeometry();
  geo.setIndex(index);
  geo.setAttribute('aStrand', new THREE.Float32BufferAttribute(base, 2));
  geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array((SEG + 1) * 2 * 3), 3));
  geo.setAttribute('aRoot', new THREE.InstancedBufferAttribute(slice.root, 2));
  geo.setAttribute('aParam', new THREE.InstancedBufferAttribute(slice.param, 4));
  geo.setAttribute('aDepth', new THREE.InstancedBufferAttribute(slice.depth, 1));
  geo.instanceCount = slice.count;
  return geo;
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`could not load ${url}`));
    img.src = url;
  });
}

/** Returns null without WebGL2. */
export function createLivingStage(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
  if (!gl) return null;
  const renderer = new THREE.WebGLRenderer({ canvas, context: gl, antialias: false });
  renderer.setPixelRatio(1);
  renderer.autoClear = false;

  const atlasData = buildGlyphAtlas();
  const atlas = new THREE.DataTexture(atlasData.data, atlasData.width, atlasData.height, THREE.RGBAFormat);
  atlas.minFilter = atlas.magFilter = THREE.NearestFilter;
  atlas.needsUpdate = true;

  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const uniforms = {
    tImg: { value: null }, tMap: { value: null },
    uRes: { value: new THREE.Vector2(1, 1) }, uShift: { value: new THREE.Vector2() }, uView: { value: new THREE.Vector2(1, 1) },
    uT: { value: 0 }, uWind: { value: new THREE.Vector2(1, 0) }, uLight: { value: 0 }, uAmp: { value: 1 },
    uSheen: { value: new THREE.Vector3() }, uPoolLift: { value: 1 }, uRelightMax: { value: 2 }, uShade: { value: 1 }, uGlint: { value: 1 },
  };
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms, vertexShader: QUAD_VS, fragmentShader: GROUND_FS, depthWrite: false }));
  ground.renderOrder = -1;
  ground.frustumCulled = false;
  const colorMat = new THREE.ShaderMaterial({ uniforms, vertexShader: STRAND_VS, fragmentShader: STRAND_FS, side: THREE.DoubleSide });
  const dirMat = new THREE.ShaderMaterial({ uniforms, vertexShader: STRAND_VS, fragmentShader: DIR_FS, side: THREE.DoubleSide });
  const blades = new THREE.Mesh(new THREE.InstancedBufferGeometry(), colorMat);
  blades.frustumCulled = false;
  const field = new THREE.Scene();
  field.add(ground, blades);

  const cellU = {
    tColor: { value: null }, tDir: { value: null }, tCells: { value: null }, tAtlas: { value: atlas },
    uView: uniforms.uView, uRes: uniforms.uRes, uCell: { value: new THREE.Vector2(CELL_W, CELL_H) },
    uGrid: { value: new THREE.Vector2(1, 1) }, uOffset: { value: 0 }, uCell0: { value: 0 },
    uCount: { value: atlasData.count }, uStrokes: { value: atlasData.strokes }, uCover: { value: atlasData.covers },
    uSat: { value: 0.97 }, uGamma: { value: 1 }, uWarm: { value: 0 }, uContrast: { value: 1 }, uGlyphBoost: { value: 2.0 }, uHighlightBoost: { value: 1.3 }, uLift: { value: 1.0 },

  };
  const reduceMat = new THREE.ShaderMaterial({ uniforms: cellU, vertexShader: QUAD_VS, fragmentShader: REDUCE_FS, depthTest: false, depthWrite: false });
  const drawMat = new THREE.ShaderMaterial({ uniforms: cellU, vertexShader: QUAD_VS, fragmentShader: DRAW_FS, depthTest: false, depthWrite: false });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), reduceMat);
  quad.frustumCulled = false;
  const quadScene = new THREE.Scene();
  quadScene.add(quad);

  let rt = null, dirRT = null, cellRT = null;
  let sceneId = '', image = null, imageFailed = false, loading = null;
  let key = '', lastBuild = -Infinity, density = 1, view = { w: 0, h: 0 };
  let photo = null, maps = null, disposed = false;

  // Detail steps down (never up) when frames run slow; the step is shared with
  // the other window through storage and forgotten after a working day.
  let store = null;
  try { store = localStorage; } catch {}
  density = readDensity(store);
  const guard = createFrameGuard();
  let skipSample = true;
  const onStorage = e => {
    if (e.key !== DENSITY_KEY) return;
    const d = readDensity(store);
    if (d < density) density = d;
  };
  addEventListener('storage', onStorage);
  const stopHideWatch = resetOnHide(guard, document);

  function ensureImage(scene) {
    if (sceneId !== scene.id) {
      // a new scene: hide the old picture so the new still preview shows
      // until the new scene's first frame is drawn
      sceneId = scene.id; image = null; imageFailed = false; loading = null; key = '';
      canvas.dataset.ready = 'false';
    }
    if (image || imageFailed || loading) return;
    // an image arriving (or failing) after the scene changed again is ignored
    loading = loadImage(scene.img).then(img => { if (sceneId === scene.id) image = img; })
      .catch(err => {
        if (sceneId !== scene.id) return;
        imageFailed = true;
        console.warn(`${scene.name} is showing its still preview:`, err.message);
      });
  }

  // w, h in device pixels; the canvas still covers the window in CSS pixels
  function sizeTargets(w, h, cssW, cssH) {
    if (view.w === w && view.h === h) return;
    view = { w, h };
    renderer.setSize(w, h, false);
    canvas.style.width = cssW + 'px';
    canvas.style.height = cssH + 'px';
    rt?.dispose(); dirRT?.dispose();
    // fewer samples at high density, where edges are already fine
    rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: w > innerWidth * 1.4 ? 2 : 4 });
    dirRT = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType });
    uniforms.uView.value.set(w, h);
  }

  function build(world, offset, scene) {
    // crop the photo to the world's shape; the colour texture is the crop
    const crop = coverCrop(image.naturalWidth, image.naturalHeight, world.w, world.h);
    const full = document.createElement('canvas');
    full.width = crop.sw; full.height = crop.sh;
    full.getContext('2d').drawImage(image, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, crop.sw, crop.sh);
    const mw = MAP_WIDTH, mh = Math.max(2, Math.round(MAP_WIDTH * crop.sh / crop.sw));
    const small = document.createElement('canvas');
    small.width = mw; small.height = mh;
    const g = small.getContext('2d', { willReadFrequently: true });
    g.drawImage(full, 0, 0, mw, mh);
    const a = analyseImage(g.getImageData(0, 0, mw, mh).data, mw, mh);

    photo?.dispose(); maps?.dispose();
    photo = new THREE.CanvasTexture(full);
    photo.minFilter = THREE.LinearMipmapLinearFilter;
    photo.generateMipmaps = true;
    maps = new THREE.DataTexture(a.data, mw, mh, THREE.RGBAFormat);
    maps.minFilter = maps.magFilter = THREE.LinearFilter;
    maps.needsUpdate = true;
    uniforms.tImg.value = photo; uniforms.tMap.value = maps;
    const wind = scene.wind === 'auto' ? a.dominant : rad(scene.wind);
    uniforms.uWind.value.set(Math.cos(wind), Math.sin(wind));
    uniforms.uLight.value = rad(scene.light);
    uniforms.uAmp.value = scene.amp;
    uniforms.uSheen.value.set(...a.tint).multiplyScalar(0.36);
    uniforms.uRes.value.set(world.w, world.h);

    const slice = sliceBlades(layoutBlades(world.w, world.h, density), world.w, offset, offset + view.w);
    blades.geometry.dispose();
    blades.geometry = bladeGeometry(slice);

    // the cells this window touches, anchored to the world's top-left
    const cell0 = Math.floor(offset / CELL_W);
    const cols = Math.ceil((offset + view.w) / CELL_W) - cell0, rows = Math.ceil(view.h / CELL_H);
    cellRT?.dispose();
    cellRT = new THREE.WebGLRenderTarget(cols, rows, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
    cellU.uCell0.value = cell0;
    cellU.uOffset.value = offset;
    cellU.uGrid.value.set(cols, rows);
    cellU.tColor.value = rt.texture; cellU.tDir.value = dirRT.texture; cellU.tCells.value = cellRT.texture;
  }

  function pass(material, target) {
    quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(quadScene, cam);
  }

  return {
    get density() { return density; },
    // pixelRatio > 1 draws the cells at the screen's real density (one window);
    // two windows pass 1, so their world coordinates match
    draw(time, world, cssOffset, pixelRatio, paused, extra = {}) {
      if (disposed || !extra.scene) return false;
      ensureImage(extra.scene);
      if (imageFailed) return null;   // showing the still preview for good
      if (!image) return false;
      const pr = Math.min(Math.max(1, +pixelRatio || 1), 2);
      const cssW = Math.max(1, innerWidth), cssH = Math.max(1, innerHeight);
      const w = Math.round(cssW * pr), h = Math.round(cssH * pr), offset = Math.round(cssOffset * pr);
      const wd = { w: Math.max(w + offset, Math.round(world.w * pr)), h: Math.max(h, Math.round(world.h * pr)) };
      const k = worldKey(wd, extra.scene.id, density) + `:${offset}:${w}x${h}`;
      if (k !== key) {
        const now = performance.now();
        if (key && now - lastBuild < REBUILD_MS) return false;   // keep the last frame meanwhile
        sizeTargets(w, h, cssW, cssH);
        build(wd, offset, extra.scene);
        key = k; lastBuild = now;
        guard.reset(); skipSample = true;
      }
      uniforms.uShift.value.set(offset, wd.h - h);
      uniforms.uT.value = livingPhase(time);
      uniforms.uLight.value = rad(extra.scene.light);
      uniforms.uAmp.value = extra.scene.amp;
      uniforms.uPoolLift.value = extra.scene.poolLift;
      uniforms.uRelightMax.value = extra.scene.relightMax;
      uniforms.uShade.value = extra.scene.shade ?? 1;
      uniforms.uGlint.value = extra.scene.glint ?? 1;
      cellU.uSat.value = extra.scene.sat ?? 0.97;
      cellU.uGamma.value = extra.scene.gamma ?? 1;
      cellU.uWarm.value = extra.scene.warm ?? 0;
      cellU.uContrast.value = extra.scene.contrast ?? 1;

      renderer.setRenderTarget(rt);
      renderer.setClearColor(0x000000, 1);
      renderer.clear();
      blades.material = colorMat; ground.visible = true;
      renderer.render(field, cam);
      blades.material = dirMat; ground.visible = false;
      renderer.setRenderTarget(dirRT);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      renderer.render(field, cam);
      ground.visible = true; blades.material = colorMat;
      pass(reduceMat, cellRT);
      pass(drawMat, null);
      canvas.dataset.ready = 'true';
      // only undisturbed, running frames count toward the frame-rate guard
      if (paused || skipSample) { guard.reset(); skipSample = false; }
      else if (guard.sample(performance.now()) && density !== nextDensity(density)) {
        density = nextDensity(density);
        writeDensity(store, density);
        guard.reset();
      }
      return true;
    },
    dispose() {
      disposed = true;
      removeEventListener('storage', onStorage);
      stopHideWatch();
      for (const t of [rt, dirRT, cellRT, photo, maps, atlas]) t?.dispose();
      for (const m of [ground.material, colorMat, dirMat, reduceMat, drawMat]) m.dispose();
      ground.geometry.dispose(); blades.geometry.dispose(); quad.geometry.dispose();
      renderer.dispose();
    },
  };
}
