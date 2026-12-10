// Small, GPU-free helpers shared by the WebGL2 stages, kept here so they can be
// tested in Node.

export const rgb = hex => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
};
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

/** An n x n ordered-dither (Bayer) matrix, row by row, thresholds centred in 0..1. */
export function bayer(n) {
  let m = [0];
  for (let size = 1; size < n; size *= 2) {
    const next = new Array(size * 2 * size * 2);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const v = m[y * size + x] * 4;
      next[y * 2 * size + x] = v;
      next[y * 2 * size + x + size] = v + 2;
      next[(y + size) * 2 * size + x] = v + 3;
      next[(y + size) * 2 * size + x + size] = v + 1;
    }
    m = next;
  }
  return m.map(v => (v + .5) / (n * n));
}

const luma = c => .2126 * c[0] + .7152 * c[1] + .0722 * c[2];
/** Five inks for Dither Clouds, sky to bright crown: main, highlight and
    shadow sorted by lightness, with a step between each pair. With a fourth
    color, the background, the sky takes it and the clouds take the rest. */
export function cloudInks(colors) {
  const [d, m, l] = colors.slice(0, 3).map(rgb).sort((a, b) => luma(a) - luma(b));
  return colors[3] ? [rgb(colors[3]), d, m, mix(m, l, .5), l] : [d, mix(d, m, .5), m, mix(m, l, .5), l];
}

/** Halftone Mono's five tones from the palette, in its own order: paper and
    paper shade from the lightest colors, ink and ink shade from the darkest,
    then the tint its highlights lean towards. */
export function halftoneInks(colors) {
  const [a, b, c, d] = colors.slice(0, 4).map(rgb).sort((x, y) => luma(x) - luma(y));
  return [d, mix(d, c, .25), a, mix(a, b, .5), mix(b, c, .5)];
}

/** UV scale that makes an image of aspect `image` cover a world of aspect `world`. */
export function coverScale(image, world) {
  return image > world ? [world / image, 1] : [1, image / world];
}

/** Compile and link one program; returns { program, uniforms }. */
export function linkProgram(gl, vertex, fragment, names) {
  const shaders = [];
  const compile = (type, source) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, source); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    shaders.push(s);
    return s;
  };
  const program = gl.createProgram();
  try {
    gl.attachShader(program, compile(gl.VERTEX_SHADER, vertex));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragment));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  } catch (err) { gl.deleteProgram(program); throw err; }
  finally { for (const s of shaders) gl.deleteShader(s); }
  return { program, uniforms: Object.fromEntries(names.map(n => [n, gl.getUniformLocation(program, n)])) };
}

export const FULLSCREEN_VERTEX = `#version 300 es
void main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));gl_Position=vec4(p*2.-1.,0.,1.);}`;

/** Size a stage canvas to the whole two-screen world and slide it so this window shows its part. */
export function fitWorld(gl, canvas, world, offset, pixelRatio) {
  const max = gl.getParameter(gl.MAX_RENDERBUFFER_SIZE);
  const ratio = Math.min(pixelRatio, max / world.w, max / world.h);
  const w = Math.max(1, Math.round(world.w * ratio)), h = Math.max(1, Math.round(world.h * ratio));
  canvas.style.width = world.w + 'px';
  canvas.style.height = world.h + 'px';
  canvas.style.left = -offset + 'px';
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  return { w, h, ratio };
}
