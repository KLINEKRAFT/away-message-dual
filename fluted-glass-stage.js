// Fluted Glass, animated: ribbed glass in front of a soft gradient that drifts
// in the chosen colors, or in front of a picture you drop in.
//
// The glass shader is adapted from Paper Shaders' fluted-glass filter
// (github.com/paper-design/shaders, packages/shaders/src/shaders/fluted-glass.ts),
// Copyright Paper Design, licensed under the Apache License, Version 2.0
// (http://www.apache.org/licenses/LICENSE-2.0). Distributed on an "AS IS" basis,
// without warranties or conditions of any kind.
// Changes from the original: the ribs are laid out across the whole two-screen
// world and slide slowly over time; the picture behind them is a drifting
// gradient drawn here, or an image that pans gently; the image coordinates are
// worked out in the fragment shader; precision is highp.

import { rgb, coverScale, linkProgram, FULLSCREEN_VERTEX, fitWorld } from './stage-utils.js';

const TAU = Math.PI * 2;
// the look: tall prism ribs, thin highlights, soft shadows
const LOOK = { size: .8, shape: 1, distortionShape: 1, distortion: .5, blur: 0, edges: .25, stretch: 0,
  highlights: .1, shadows: .3, grainMixer: 0, grainOverlay: .04, shiftAmp: .22, shiftPeriod: 45 };

const GLASS = `#version 300 es
precision highp float;

uniform vec2 u_resolution;
uniform float u_pixelRatio;
uniform vec4 u_colorBack;
uniform vec4 u_colorShadow;
uniform vec4 u_colorHighlight;
uniform sampler2D u_image;
uniform float u_worldAspect;
uniform float u_widthScale;
uniform vec4 u_source;          // the picture behind the glass: uv scale (xy) and pan (zw)
uniform float u_size;
uniform float u_shadows;
uniform float u_angle;
uniform float u_stretch;
uniform float u_shape;
uniform float u_distortion;
uniform float u_highlights;
uniform float u_distortionShape;
uniform float u_shift;
uniform float u_blur;
uniform float u_edges;
uniform float u_marginLeft;
uniform float u_marginRight;
uniform float u_marginTop;
uniform float u_marginBottom;
uniform float u_grainMixer;
uniform float u_grainOverlay;

out vec4 fragColor;

#define TWO_PI 6.28318530718
#define PI 3.14159265358979323846
#define v_imageUV (gl_FragCoord.xy / u_resolution)

vec2 rotate(vec2 uv, float th) {
  return mat2(cos(th), sin(th), -sin(th), cos(th)) * uv;
}
float hash21(vec2 p) {
  p = fract(p * vec2(0.3183099, 0.3678794)) + 0.1;
  p += dot(p, p + 19.19);
  return fract(p.x * p.y);
}
vec2 sourceUV(vec2 uv) { return (uv - .5) * u_source.xy + .5 + u_source.zw; }

float valueNoise(vec2 st) {
  vec2 i = floor(st);
  vec2 f = fract(st);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  vec2 u = f * f * (3.0 - 2.0 * f);
  float x1 = mix(a, b, u.x);
  float x2 = mix(c, d, u.x);
  return mix(x1, x2, u.y);
}

float getUvFrame(vec2 uv, float softness) {
  float aax = 2. * fwidth(uv.x);
  float aay = 2. * fwidth(uv.y);
  float left   = smoothstep(0., aax + softness, uv.x);
  float right  = 1. - smoothstep(1. - softness - aax, 1., uv.x);
  float bottom = smoothstep(0., aay + softness, uv.y);
  float top    = 1. - smoothstep(1. - softness - aay, 1., uv.y);
  return left * right * bottom * top;
}

const int MAX_RADIUS = 50;
vec4 getBlur(sampler2D tex, vec2 uv, vec2 texelSize, vec2 dir, float sigma) {
  if (sigma <= .5) return texture(tex, uv);
  int radius = int(min(float(MAX_RADIUS), ceil(3.0 * sigma)));

  float twoSigma2 = 2.0 * sigma * sigma;
  float gaussianNorm = 1.0 / sqrt(TWO_PI * sigma * sigma);

  vec4 sum = texture(tex, uv) * gaussianNorm;
  float weightSum = gaussianNorm;

  for (int i = 1; i <= MAX_RADIUS; i++) {
    if (i > radius) break;

    float x = float(i);
    float w = exp(-(x * x) / twoSigma2) * gaussianNorm;

    vec2 offset = dir * texelSize * x;
    vec4 s1 = texture(tex, uv + offset);
    vec4 s2 = texture(tex, uv - offset);

    sum += (s1 + s2) * w;
    weightSum += 2.0 * w;
  }

  return sum / weightSum;
}

vec2 rotateAspect(vec2 p, float a, float aspect) {
  p.x *= aspect;
  p = rotate(p, a);
  p.x /= aspect;
  return p;
}

float smoothFract(float x) {
  float f = fract(x);
  float w = fwidth(x);

  float edge = abs(f - 0.5) - 0.5;
  float band = smoothstep(-w, w, edge);

  return mix(f, 1.0 - f, band);
}

float marginMask(float t, float marginStart, float marginEnd, float edgeFrom, float edgeTo, float shift) {
  float fromStart = smoothstep(marginStart + edgeFrom, marginStart + edgeTo, t + shift);
  float fromEnd = smoothstep(marginEnd + edgeFrom, marginEnd + edgeTo, 1. - t + shift);
  return marginStart + marginEnd > 1. ? fromStart + fromEnd - fromStart * fromEnd : fromStart * fromEnd;
}

void main() {

  float patternRotation = -u_angle * PI / 180.;
  float patternSize = (u_size <= 1. ? mix(200., 5., u_size) : 5. / u_size) * u_widthScale;
  float aaSize = min(u_size, 1.);

  vec2 uv = v_imageUV;
  float u_imageAspectRatio = u_worldAspect;

  vec2 uvMask = gl_FragCoord.xy / u_resolution.xy;
  float sw = .005;
  float mask =
  marginMask(uvMask.x, u_marginLeft, u_marginRight, 0., sw, sw) *
  marginMask(uvMask.y, u_marginBottom, u_marginTop, 0., sw, sw);
  float maskOuter =
  marginMask(uvMask.x, u_marginLeft, u_marginRight, -sw, 0., sw) *
  marginMask(uvMask.y, u_marginBottom, u_marginTop, -sw, 0., sw);
  float maskStroke = maskOuter - mask;
  float maskInner =
  marginMask(uvMask.x, u_marginLeft, u_marginRight, -2. * sw, 0., 0.) *
  marginMask(uvMask.y, u_marginBottom, u_marginTop, -2. * sw, 0., 0.);
  float maskStrokeInner = maskInner - mask;

  uv -= .5;
  uv *= patternSize;
  uv = rotateAspect(uv, patternRotation, u_imageAspectRatio);

  float curve = 0.;
  float patternY = uv.y / u_imageAspectRatio;
  if (u_shape > 4.5) {
    // pattern
    curve = .5 + .5 * sin(.5 * PI * uv.x) * cos(.5 * PI * patternY);
  } else if (u_shape > 3.5) {
    // zigzag
    curve = 10. * abs(fract(.1 * patternY) - .5);
  } else if (u_shape > 2.5) {
    // wave
    curve = 4. * sin(.23 * patternY);
  } else if (u_shape > 1.5) {
    // lines irregular
    curve = .5 + .5 * sin(.5 * uv.x) * sin(1.7 * uv.x);
  } else {
    // lines
  }

  vec2 UvToFract = uv + curve;
  vec2 fractOrigUV = fract(uv);
  vec2 floorOrigUV = floor(uv);

  float x = smoothFract(UvToFract.x);
  float xNonSmooth = fract(UvToFract.x) + .0001;

  float highlightsWidth = 2. * max(.001, fwidth(UvToFract.x));
  highlightsWidth += 2. * maskStrokeInner;
  float highlights = smoothstep(0., highlightsWidth, xNonSmooth);
  highlights *= smoothstep(1., 1. - highlightsWidth, xNonSmooth);
  highlights = 1. - highlights;
  highlights *= u_highlights;
  highlights = clamp(highlights, 0., 1.);
  highlights *= mask;

  float shadows = pow(x, 1.3);
  float distortion = 0.;
  float fadeX = 1.;
  float frameFade = 0.;

  float aa = fwidth(xNonSmooth);
  aa = max(aa, fwidth(uv.x));
  aa = max(aa, fwidth(UvToFract.x));
  aa = max(aa, .0001);

  if (u_distortionShape == 1.) {
    distortion = -pow(1.5 * x, 3.);
    distortion += (.5 - u_shift);

    frameFade = pow(1.5 * x, 3.);
    aa = max(.2, aa);
    aa += mix(.2, 0., aaSize);
    fadeX = smoothstep(0., aa, xNonSmooth) * smoothstep(1., 1. - aa, xNonSmooth);
    distortion = mix(.5, distortion, fadeX);
  } else if (u_distortionShape == 2.) {
    distortion = 2. * pow(x, 2.);
    distortion -= (.5 + u_shift);

    frameFade = pow(abs(x - .5), 4.);
    aa = max(.2, aa);
    aa += mix(.2, 0., aaSize);
    fadeX = smoothstep(0., aa, xNonSmooth) * smoothstep(1., 1. - aa, xNonSmooth);
    distortion = mix(.5, distortion, fadeX);
    frameFade = mix(1., frameFade, .5 * fadeX);
  } else if (u_distortionShape == 3.) {
    distortion = pow(2. * (xNonSmooth - .5), 6.);
    distortion -= .25;
    distortion -= u_shift;

    frameFade = 1. - 2. * pow(abs(x - .4), 2.);
    aa = .15;
    aa += mix(.1, 0., aaSize);
    fadeX = smoothstep(0., aa, xNonSmooth) * smoothstep(1., 1. - aa, xNonSmooth);
    frameFade = mix(1., frameFade, fadeX);

  } else if (u_distortionShape == 4.) {
    x = xNonSmooth;
    distortion = sin((x + .25) * TWO_PI);
    shadows = .5 + .5 * asin(distortion) / (.5 * PI);
    distortion *= .5;
    distortion -= u_shift;
    frameFade = .5 + .5 * sin(x * TWO_PI);
  } else if (u_distortionShape == 5.) {
    distortion -= pow(abs(x), .2) * x;
    distortion += .33;
    distortion -= 3. * u_shift;
    distortion *= .33;

    frameFade = .3 * (smoothstep(.0, 1., x));
    shadows = pow(x, 2.5);

    aa = max(.1, aa);
    aa += mix(.1, 0., aaSize);
    fadeX = smoothstep(0., aa, xNonSmooth) * smoothstep(1., 1. - aa, xNonSmooth);
    distortion *= fadeX;
  }

  vec2 dudx = dFdx(v_imageUV);
  vec2 dudy = dFdy(v_imageUV);
  vec2 grainUV = v_imageUV - .5;
  grainUV *= (.8 / vec2(length(dudx), length(dudy)));
  grainUV += .5;
  if (u_grainMixer > 0.) {
    float grain = valueNoise(grainUV);
    grain = smoothstep(.4, .7, grain);
    grain *= u_grainMixer;
    distortion = mix(distortion, 0., grain);
  }

  shadows = min(shadows, 1.);
  shadows += maskStrokeInner;
  shadows *= mask;
  shadows = min(shadows, 1.);
  shadows *= pow(u_shadows, 2.);
  shadows = clamp(shadows, 0., 1.);

  distortion *= 3. * u_distortion;
  frameFade *= u_distortion;

  fractOrigUV.x += distortion;
  floorOrigUV = rotateAspect(floorOrigUV, -patternRotation, u_imageAspectRatio);
  fractOrigUV = rotateAspect(fractOrigUV, -patternRotation, u_imageAspectRatio);

  uv = (floorOrigUV + fractOrigUV) / patternSize;
  uv += pow(maskStroke, 4.);

  uv += vec2(.5);

  uv = mix(v_imageUV, uv, smoothstep(0., .7, mask));
  float blur = mix(0., 50., u_blur);
  blur = mix(0., blur, smoothstep(.5, 1., mask));

  float edgeDistortion = mix(.0, .04, u_edges);
  edgeDistortion += .06 * frameFade * u_edges;
  edgeDistortion *= mask;
  float frame = getUvFrame(uv, edgeDistortion);

  float stretch = 1. - smoothstep(0., .5, xNonSmooth) * smoothstep(1., 1. - .5, xNonSmooth);
  stretch = pow(stretch, 2.);
  stretch *= mask;
  stretch *= getUvFrame(uv, .1 + .05 * mask * frameFade);
  uv.y = mix(uv.y, .5, u_stretch * stretch);

  vec4 image = getBlur(u_image, sourceUV(uv), 1. / u_resolution / u_pixelRatio, vec2(0., 1.), blur);
  vec4 backColor = u_colorBack;
  backColor.rgb *= backColor.a;
  vec4 highlightColor = u_colorHighlight;
  highlightColor.rgb *= highlightColor.a;
  vec4 shadowColor = u_colorShadow;

  vec3 color = highlightColor.rgb * highlights;
  float opacity = highlightColor.a * highlights;

  shadows = mix(shadows * shadowColor.a, 0., highlights);
  color = mix(color, shadowColor.rgb * shadowColor.a, .5 * shadows);
  color += .5 * pow(shadows, .5) * shadowColor.rgb;
  opacity += shadows;
  color = clamp(color, vec3(0.), vec3(1.));
  opacity = clamp(opacity, 0., 1.);

  color += image.rgb * (1. - opacity) * frame;
  opacity += image.a * (1. - opacity) * frame;

  color += backColor.rgb * (1. - opacity);
  opacity += backColor.a * (1. - opacity);

  if (u_grainOverlay > 0.) {
    float grainOverlay = valueNoise(rotate(grainUV, 1.) + vec2(3.));
    grainOverlay = mix(grainOverlay, valueNoise(rotate(grainUV, 2.) + vec2(-1.)), .5);
    grainOverlay = pow(grainOverlay, 1.3);

    float grainOverlayV = grainOverlay * 2. - 1.;
    vec3 grainOverlayColor = vec3(step(0., grainOverlayV));
    float grainOverlayStrength = (u_grainOverlay <= 1. ? u_grainOverlay : sqrt(u_grainOverlay)) * abs(grainOverlayV);
    grainOverlayStrength = pow(grainOverlayStrength, .8);
    grainOverlayStrength *= mask;
    color = mix(color, grainOverlayColor, min(1., .35 * grainOverlayStrength));

    opacity += .5 * grainOverlayStrength;
  }
  opacity = clamp(opacity, 0., 1.);

  fragColor = vec4(color, opacity);
}
`;

// The drifting gradient behind the glass: soft pools of main, highlight and
// shadow moving slowly over a wash that rises from the background color.
const SOURCE = `#version 300 es
precision highp float;
out vec4 fragColor;
uniform vec2 uRes;
uniform float uTime, uAspect;
uniform vec3 uMain, uHigh, uShadow, uBack;
void main(){
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = vec2(uv.x * uAspect, uv.y);
  vec3 col = mix(uBack, mix(uShadow, uMain, .55), uv.y);
  for (int i = 0; i < 5; i++) {
    float f = float(i);
    vec2 c = vec2((.5 + .46 * sin(uTime * (.021 + .006 * f) + f * 2.1)) * uAspect,
                  .5 + .4 * cos(uTime * (.017 + .005 * f) + f * 1.3));
    float r = .30 + .08 * sin(f * 1.7) + .06 * uAspect / 1.78;
    float w = exp(-dot(p - c, p - c) / (r * r));
    float k = mod(f, 3.);
    col = mix(col, k < .5 ? uMain : k < 1.5 ? uHigh : uShadow, w * (k < .5 ? .9 : k < 1.5 ? .75 : .7));
  }
  fragColor = vec4(col, 1.);
}`;

const GLASS_UNIFORMS = ['u_resolution', 'u_pixelRatio', 'u_colorBack', 'u_colorShadow', 'u_colorHighlight', 'u_image',
  'u_worldAspect', 'u_widthScale', 'u_source', 'u_size', 'u_shadows', 'u_angle', 'u_stretch', 'u_shape', 'u_distortion',
  'u_highlights', 'u_distortionShape', 'u_shift', 'u_blur', 'u_edges', 'u_marginLeft', 'u_marginRight', 'u_marginTop',
  'u_marginBottom', 'u_grainMixer', 'u_grainOverlay'];

export function createGlassStage(canvas) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  if (!gl) return null;
  let glass, source, vao, srcTex, fbo, srcSize = [0, 0], lost = false, disposed = false;
  let imgTex = null, imgAspect = 1, imgUrl = null, imgWanted = null, imgLoading = null;

  const texParams = () => {
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  };
  function init() {
    glass = linkProgram(gl, FULLSCREEN_VERTEX, GLASS, GLASS_UNIFORMS);
    source = linkProgram(gl, FULLSCREEN_VERTEX, SOURCE, ['uRes', 'uTime', 'uAspect', 'uMain', 'uHigh', 'uShadow', 'uBack']);
    vao = gl.createVertexArray();
    srcTex = gl.createTexture(); fbo = gl.createFramebuffer(); srcSize = [0, 0];
    imgTex = null; imgUrl = null;
  }
  init();

  // load a dropped-in picture; a newer choice wins over one still loading
  function wantImage(url) {
    imgWanted = url || null;
    if (imgWanted === imgUrl || imgWanted === imgLoading) return;
    if (!imgWanted) { if (imgTex) gl.deleteTexture(imgTex); imgTex = null; imgUrl = null; return; }
    const want = imgLoading = imgWanted;
    const img = new Image();
    img.onload = () => {
      if (disposed || lost || imgWanted !== want) return;
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      texParams();
      if (imgTex) gl.deleteTexture(imgTex);
      imgTex = tex; imgAspect = img.naturalWidth / img.naturalHeight; imgUrl = want; imgLoading = null;
    };
    img.onerror = () => {
      if (imgWanted !== want) return;
      console.warn('Fluted Glass could not read that picture; showing colors');
      imgLoading = null; imgUrl = want;
    };
    img.src = want;
  }

  const onLost = e => { e.preventDefault(); lost = true; canvas.dataset.ready = 'false'; };
  const onRestored = () => { try { init(); lost = false; } catch (err) { console.warn('Fluted Glass could not recover', err); } };
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);

  return {
    draw(time, world, offset, pixelRatio, paused, extra = {}) {
      if (lost || disposed) return;
      wantImage(extra.image);
      const { w, h, ratio } = fitWorld(gl, canvas, world, offset, pixelRatio);
      const aspect = w / h;
      const colors = extra.colors || ['#5f8f3a', '#d8ec8a', '#0d2216', '#030a06'];
      const [main, high, shadow] = colors.slice(0, 3).map(rgb);
      const back = colors[3] ? rgb(colors[3]) : shadow;
      gl.bindVertexArray(vao);

      let tex = imgTex, src = [1, 1, 0, 0];
      if (tex) {
        // cover the world, zoomed in a little so a slow pan never shows an edge
        const [sx, sy] = coverScale(imgAspect, aspect), zoom = 1.08;
        src = [sx / zoom, sy / zoom, .03 * sx * Math.sin(TAU * time / 70), .025 * sy * Math.cos(TAU * time / 90)];
      } else {
        const sw = Math.max(1, Math.round(w / 2)), sh = Math.max(1, Math.round(h / 2));
        if (sw !== srcSize[0] || sh !== srcSize[1]) {
          gl.bindTexture(gl.TEXTURE_2D, srcTex);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, sw, sh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
          texParams();
          gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, srcTex, 0);
          srcSize = [sw, sh];
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.viewport(0, 0, sw, sh);
        gl.useProgram(source.program);
        const s = source.uniforms;
        gl.uniform2f(s.uRes, sw, sh); gl.uniform1f(s.uTime, time); gl.uniform1f(s.uAspect, aspect);
        gl.uniform3fv(s.uMain, main); gl.uniform3fv(s.uHigh, high); gl.uniform3fv(s.uShadow, shadow); gl.uniform3fv(s.uBack, back);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        tex = srcTex;
      }

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, w, h);
      gl.useProgram(glass.program);
      const u = glass.uniforms;
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(u.u_image, 0);
      gl.uniform2f(u.u_resolution, w, h);
      gl.uniform1f(u.u_pixelRatio, ratio);
      gl.uniform4f(u.u_colorBack, ...back, 1);
      gl.uniform4f(u.u_colorShadow, ...back.map(v => v * .5), 1);
      gl.uniform4f(u.u_colorHighlight, ...high, 1);
      gl.uniform1f(u.u_worldAspect, aspect);
      gl.uniform1f(u.u_widthScale, aspect / (16 / 9));   // the same rib width on one screen or two
      gl.uniform4f(u.u_source, ...src);
      gl.uniform1f(u.u_size, LOOK.size);
      gl.uniform1f(u.u_shadows, LOOK.shadows);
      gl.uniform1f(u.u_angle, 0);
      gl.uniform1f(u.u_stretch, LOOK.stretch);
      gl.uniform1f(u.u_shape, LOOK.shape);
      gl.uniform1f(u.u_distortion, LOOK.distortion);
      gl.uniform1f(u.u_highlights, LOOK.highlights);
      gl.uniform1f(u.u_distortionShape, LOOK.distortionShape);
      gl.uniform1f(u.u_shift, LOOK.shiftAmp * Math.sin(TAU * time / LOOK.shiftPeriod));
      gl.uniform1f(u.u_blur, LOOK.blur);
      gl.uniform1f(u.u_edges, LOOK.edges);
      for (const m of ['u_marginLeft', 'u_marginRight', 'u_marginTop', 'u_marginBottom']) gl.uniform1f(u[m], 0);
      gl.uniform1f(u.u_grainMixer, LOOK.grainMixer);
      gl.uniform1f(u.u_grainOverlay, LOOK.grainOverlay);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      canvas.dataset.ready = 'true';
      // a picture still loading: ask for another frame, even when paused
      return imgLoading ? false : undefined;
    },
    dispose() {
      disposed = true;
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      gl.deleteProgram(glass.program); gl.deleteProgram(source.program);
      gl.deleteTexture(srcTex); if (imgTex) gl.deleteTexture(imgTex);
      gl.deleteFramebuffer(fbo); gl.deleteVertexArray(vao);
    },
  };
}
