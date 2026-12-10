/* ASCII backgrounds.

   Two passes. The first computes one value per character cell into a tiny
   texture (a 4K screen is only ~350x120 cells), so the noise runs once per
   cell instead of once per pixel. The second draws each cell's glyph from a
   font atlas.

   Every moving term is periodic in the loop phase u_p (0..1): noise travels a
   circle through two extra dimensions, and every sine or drop advances a whole
   number of turns per loop. Frame 1.0 is frame 0.0, so the loop has no seam.
   The idea comes from living-ascii (github.com/yusen-dev/living-ascii); the
   looping 4D noise is adapted from Scrolltide's Paper ASCII shader. */

export const GLYPHS = " .:-=+*#%|/-\\~',_";

export const SCENES = [
  { id: 'drift',   name: 'Drift',   preview: ' .:-=+*=-:. \n:-=+*#*+=-:.\n .:-==-:..  ' },
  { id: 'meadow',  name: 'Meadow',  preview: "/|\\|/ '|/|\\|\n|/|\\|/|\\|/|/\n\\|/|/|\\|/|\\|" },
  { id: 'contour', name: 'Contour', preview: '  /--\\   /-\n -    \\ |  \n  \\--/   \\-' },
  { id: 'tide',    name: 'Tide',    preview: '~~--..  ..--\n ..--~~~~--.\n~--..  ..--~' },
  { id: 'rain',    name: 'Rain',    preview: " |   .  :  |\n :   |  .  :\n .   :  |  ." },
];

export const PALETTES = [
  { id: 'paper',  name: 'Paper',  bg: '#efeadf', ink: '#155742', accent: '#c8553d', text: '#10261c' },
  { id: 'forest', name: 'Forest', bg: '#123b2e', ink: '#d9e4d0', accent: '#e3a857', text: '#f5f1e6' },
  { id: 'night',  name: 'Night',  bg: '#0e1110', ink: '#b9c2b4', accent: '#6fd3a0', text: '#f2efe6' },
];

/* World units: noise coordinates are CSS pixels divided by this, so the
   pattern is the same size on every screen and continuous across two. */
export const WORLD_SCALE = 900;
export const PERIOD_S = 40;

/** Loop phase shared by every window on this machine: same clock, same frame. */
export function loopPhase(nowMs, periodS = PERIOD_S) {
  const p = (nowMs / 1000 / periodS) % 1;
  return p < 0 ? p + 1 : p;
}

const VERT = `#version 300 es
void main(){float x=float((gl_VertexID&1)<<2);float y=float((gl_VertexID&2)<<1);gl_Position=vec4(x-1.,y-1.,0.,1.);}`;

const FIELD = `#version 300 es
precision highp float;precision highp int;
uniform float u_p;uniform int u_scene;uniform vec2 u_cell;uniform ivec2 u_first;uniform ivec2 u_grid;
out vec4 o;
#define PI 3.141592653589793
#define TAU 6.283185307179586
#define WS ${WORLD_SCALE.toFixed(1)}
uint hashU(uvec4 v){uint h=v.x*0x9E3779B1u;h^=v.y+0x85EBCA6Bu+(h<<6)+(h>>2);h^=v.z+0xC2B2AE35u+(h<<6)+(h>>2);h^=v.w+0x27D4EB2Fu+(h<<6)+(h>>2);h^=h>>15;h*=0x2C1B3C6Du;h^=h>>12;h*=0x297A2D39u;h^=h>>15;return h;}
float hash41(vec4 p){return float(hashU(uvec4(ivec4(p)+0x8000)))*(1./4294967296.);}
float hash21(vec2 p){return hash41(vec4(p,0.,0.));}
float vnoise4(vec4 x){vec4 i=floor(x),f=fract(x),u=f*f*f*(f*(f*6.-15.)+10.);
  float a0=mix(hash41(i),hash41(i+vec4(1,0,0,0)),u.x),a1=mix(hash41(i+vec4(0,1,0,0)),hash41(i+vec4(1,1,0,0)),u.x);
  float a2=mix(hash41(i+vec4(0,0,1,0)),hash41(i+vec4(1,0,1,0)),u.x),a3=mix(hash41(i+vec4(0,1,1,0)),hash41(i+vec4(1,1,1,0)),u.x);
  float b0=mix(hash41(i+vec4(0,0,0,1)),hash41(i+vec4(1,0,0,1)),u.x),b1=mix(hash41(i+vec4(0,1,0,1)),hash41(i+vec4(1,1,0,1)),u.x);
  float b2=mix(hash41(i+vec4(0,0,1,1)),hash41(i+vec4(1,0,1,1)),u.x),b3=mix(hash41(i+vec4(0,1,1,1)),hash41(i+vec4(1,1,1,1)),u.x);
  return mix(mix(mix(a0,a1,u.y),mix(a2,a3,u.y),u.z),mix(mix(b0,b1,u.y),mix(b2,b3,u.y),u.z),u.w)*2.-1.;}
const mat2 R=mat2(.8,.6,-.6,.8);
float fbmL(vec2 p,vec2 loop,int oct){vec4 q=vec4(p,loop);float a=.5,s=0.,n=0.;
  for(int i=0;i<6;i++){if(i>=oct)break;s+=a*vnoise4(q);n+=a;q=vec4(R*q.xy,q.zw)*2.+19.19;a*=.5;}return s/n;}
vec2 loopAxis(float r){float a=TAU*fract(u_p);return vec2(cos(a),sin(a))*r;}
float ramp(float v){ /* blank below .32, then . : - = + * # % */
  return v<.32?0.:min(8.,1.+floor((v-.32)/.68*8.));}
float dirGlyph(float ang){ /* line direction, y up -> - / | \\ */
  int k=int(floor(mod(ang+PI/8.,PI)/(PI/4.)));
  return k==0?11.:k==1?10.:k==2?9.:12.;}

vec3 drift(vec2 p){
  vec2 l=loopAxis(.55);p*=2.6;
  vec2 q=vec2(fbmL(p,l,3),fbmL(p+vec2(6.1,2.4),l,3));
  float v=clamp(fbmL(p+1.3*q,l,4)*1.25+.5,0.,1.);
  /* light ramp only: . : - = + *, so it reads as texture, not as a picture */
  float g=v<.42?0.:min(6.,1.+floor((v-.42)/.5*6.));
  return vec3(g,v,smoothstep(.9,1.,v)*.7);}

vec3 meadow(vec2 p,vec2 world){
  vec2 l=loopAxis(.35);
  float n=fbmL(p*.9,l,3);
  float wave=sin(TAU*(1.1*p.x+.25*p.y)-TAU*2.*u_p+2.*n);
  float ang=PI*.5-.3-.42*wave-.3*n;
  float clump=fbmL(p*2.2+7.3,vec2(0),3);
  float dens=.5+.9*clump;
  float tone=.15+.65*smoothstep(-.2,1.,wave);
  float h=hash21(floor(world/u_cell));
  float g=dens<.42?0.:dens<.56?(h<.6?0.:h<.8?14.:1.):(h<.18?0.:dirGlyph(ang+(h-.5)*.25));
  return vec3(g,tone,smoothstep(.93,1.,wave)*step(.8,h));}

float heightAt(vec2 p,vec2 l){return fbmL(p*.8,l,4);}
vec3 contour(vec2 p){
  vec2 l=loopAxis(.45);
  float bands=9.;
  vec2 e=u_cell/WS;
  float h=heightAt(p,l);
  float gx=(heightAt(p+vec2(e.x,0),l)-h)/e.x,gy=(heightAt(p+vec2(0,e.y),l)-h)/e.y;
  float f=h*bands,dist=min(fract(f),1.-fract(f));
  float w=.5*length(vec2(gx,gy))*bands*max(e.x,e.y)+.02;
  if(dist>w)return vec3(0.);
  float idx=floor(f+.5);
  float major=step(.5,1.-step(.5,abs(mod(idx,4.))));
  return vec3(dirGlyph(atan(gy,gx)+PI*.5),.75+.25*major,major*.85);}

vec3 tide(vec2 p){
  vec2 l=loopAxis(.3);
  float sw=.55*sin(TAU*(.6*p.x-u_p))+.9*fbmL(p*.7,l,3);
  float v=.5+.5*sin(TAU*(3.2*p.y)+2.2*sw+TAU*u_p);
  float g=v>.86?13.:v>.68?11.:v>.52?16.:v>.4?1.:0.;
  return vec3(g,v,smoothstep(.975,1.,v)*step(.6,fbmL(p*3.,l,2)+.5));}

vec3 rain(vec2 world){
  vec2 c=floor(world/u_cell);
  float h=hash21(vec2(c.x,11.));
  if(h<.58)return vec3(0.);
  float k=1.+floor(hash21(vec2(c.x,23.))*3.);
  float ph=hash21(vec2(c.x,37.));
  float L=WS*(1.6+.8*hash21(vec2(c.x,71.)));
  float yn=fract(world.y/L);
  float best=1.;
  for(int j=0;j<2;j++){float head=fract(ph+float(j)*(.31+.38*hash21(vec2(c.x,53.)))+u_p*k);best=min(best,fract(head-yn));}
  float len=.06+.1*h;
  if(best>len)return vec3(0.);
  float t=1.-best/len;
  float g=best<u_cell.y/L?9.:t>.55?2.:1.;
  return vec3(g,t,step(.97,h)*step(.8,t));}

void main(){
  ivec2 ic=ivec2(gl_FragCoord.xy);
  vec2 cell=vec2(float(u_first.x+ic.x),float(u_first.y+(u_grid.y-1-ic.y)));
  vec2 world=(cell+.5)*u_cell;
  vec2 p=vec2(world.x,-world.y)/WS;
  vec3 r=u_scene==0?drift(p):u_scene==1?meadow(p,world):u_scene==2?contour(p):u_scene==3?tide(p):rain(world);
  o=vec4(r.x/255.,clamp(r.y,0.,1.),clamp(r.z,0.,1.),1.);}`;

const DRAW = `#version 300 es
precision highp float;precision highp int;
uniform vec2 u_res;uniform float u_dpr;uniform vec2 u_off;uniform vec2 u_cell;uniform ivec2 u_first;
uniform sampler2D u_field;uniform sampler2D u_atlas;uniform float u_n;
uniform vec3 u_bg,u_ink,u_acc;uniform float u_strength;uniform vec4 u_hole;uniform float u_holeOn;
out vec4 o;
float sdBox(vec2 p,vec2 c,vec2 b,float r){vec2 d=abs(p-c)-b+r;return length(max(d,0.))+min(max(d.x,d.y),0.)-r;}
void main(){
  vec2 css=vec2(gl_FragCoord.x,u_res.y-gl_FragCoord.y)/u_dpr;
  vec2 world=css+u_off;
  vec2 cf=floor(world/u_cell);
  vec4 f=texelFetch(u_field,ivec2(cf)-u_first,0);
  int idx=int(f.r*255.+.5);
  vec3 col=u_bg;
  if(idx>0){
    vec2 local=fract(world/u_cell);
    float a=texture(u_atlas,vec2((float(idx)+local.x)/u_n,local.y)).a;
    vec2 cc=(cf+.5)*u_cell-u_off;
    float fade=1.;
    if(u_holeOn>.5){vec2 c=(u_hole.xy+u_hole.zw)*.5,b=(u_hole.zw-u_hole.xy)*.5;
      fade=mix(.08,1.,smoothstep(0.,110.,sdBox(cc,c,b,24.)));}
    vec3 ink=mix(u_ink,u_acc,f.b);
    col=mix(u_bg,ink,a*(.3+.7*f.g)*u_strength*fade);
  }
  o=vec4(col,1.);}`;

function hexToRgb(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
}

/** Returns null when WebGL2 is unavailable. */
export function createAsciiRenderer(canvas, { cellW = 11, cellH = 20, font = 'DM Mono' } = {}) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false });
  if (!gl) return null;

  const compile = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const link = (fs) => {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, VERT));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name; u[name] = gl.getUniformLocation(p, name); }
    return { p, u };
  };
  const field = link(FIELD), draw = link(DRAW);
  gl.bindVertexArray(gl.createVertexArray());

  const fieldTex = gl.createTexture(), fbo = gl.createFramebuffer(), atlasTex = gl.createTexture();
  const setNearest = (filter) => {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  };

  const state = { scene: 0, palette: PALETTES[0], offset: 0, hole: null, dpr: 1, grid: [0, 0], first: [0, 0], atlasDpr: 0, strength: .62 };

  function buildAtlas() {
    const dpr = state.dpr, w = Math.round(cellW * dpr), h = Math.round(cellH * dpr);
    const c = document.createElement('canvas');
    c.width = w * GLYPHS.length; c.height = h;
    const x = c.getContext('2d');
    x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = `${Math.round(15 * dpr)}px '${font}', ui-monospace, monospace`;
    [...GLYPHS].forEach((g, i) => x.fillText(g, i * w + w / 2, h / 2 + dpr));
    gl.bindTexture(gl.TEXTURE_2D, atlasTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    setNearest(gl.LINEAR);
    state.atlasDpr = dpr;
  }

  function resize() {
    state.dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(canvas.clientWidth * state.dpr));
    const h = Math.max(1, Math.round(canvas.clientHeight * state.dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    if (state.atlasDpr !== state.dpr) buildAtlas();
    const fx = Math.floor(state.offset / cellW);
    const cols = Math.ceil((state.offset + canvas.clientWidth) / cellW) - fx + 1;
    const rows = Math.ceil(canvas.clientHeight / cellH) + 1;
    if (cols !== state.grid[0] || rows !== state.grid[1]) {
      gl.bindTexture(gl.TEXTURE_2D, fieldTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, cols, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      setNearest(gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, fieldTex, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      state.grid = [cols, rows];
    }
    state.first = [fx, 0];
  }

  function render(progress) {
    const [cols, rows] = state.grid;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, cols, rows);
    gl.useProgram(field.p);
    gl.uniform1f(field.u.u_p, progress);
    gl.uniform1i(field.u.u_scene, state.scene);
    gl.uniform2f(field.u.u_cell, cellW, cellH);
    gl.uniform2i(field.u.u_first, state.first[0], state.first[1]);
    gl.uniform2i(field.u.u_grid, cols, rows);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(draw.p);
    const u = draw.u, pal = state.palette;
    gl.uniform2f(u.u_res, canvas.width, canvas.height);
    gl.uniform1f(u.u_dpr, state.dpr);
    gl.uniform2f(u.u_off, state.offset, 0);
    gl.uniform2f(u.u_cell, cellW, cellH);
    gl.uniform2i(u.u_first, state.first[0], state.first[1]);
    gl.uniform1f(u.u_n, GLYPHS.length);
    gl.uniform3fv(u.u_bg, hexToRgb(pal.bg));
    gl.uniform3fv(u.u_ink, hexToRgb(pal.ink));
    gl.uniform3fv(u.u_acc, hexToRgb(pal.accent));
    gl.uniform1f(u.u_strength, state.strength);
    const hole = state.hole;
    gl.uniform1f(u.u_holeOn, hole ? 1 : 0);
    gl.uniform4f(u.u_hole, ...(hole || [0, 0, 0, 0]));
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, fieldTex); gl.uniform1i(u.u_field, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, atlasTex); gl.uniform1i(u.u_atlas, 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  resize();
  return {
    gl,
    resize,
    render,
    rebuildAtlas: buildAtlas,
    setScene(i) { state.scene = i; },
    setPalette(p) { state.palette = p; },
    setOffset(x) { if (x !== state.offset) { state.offset = x; resize(); } },
    /** [x0, y0, x1, y1] in CSS pixels of this window, or null. */
    setHole(r) { state.hole = r; },
  };
}
