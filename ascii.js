/* ASCII backgrounds in the living-ascii style.

   The screen is a fine grid of tiny cells (5x7 CSS px, living-ascii's cell). Each cell holds one
   stroke turned to follow the flow underneath it, drawn thicker and longer
   where the light is stronger, over a dimmed ground of the same colour, so
   from a few feet away it reads as a moving picture with a woven texture.

   Two passes. The first computes each cell's direction, light and glint into
   a small texture, so the noise runs once per cell. The second draws the
   strokes as anti-aliased line segments, per pixel.

   Every moving term is periodic in the loop phase u_p (0..1): noise travels a
   circle through two extra dimensions, and every sine advances a whole number
   of turns per loop, so frame 1.0 is frame 0.0. That idea, and the wind
   field of the Grass scene, come from living-ascii
   (github.com/yusen-dev/living-ascii, MIT). The looping 4D noise is adapted
   from Scrolltide's Paper ASCII shader. */

export const SCENES = [
  { id: 'grass',   name: 'Grass' },
  { id: 'drift',   name: 'Drift' },
  { id: 'contour', name: 'Contour' },
  { id: 'tide',    name: 'Tide' },
  { id: 'rain',    name: 'Rain' },
];

/* ramp: shadow → light for the strokes. motion: base, highlight and shadow
   colours for the original motion scenes. */
export const PALETTES = [
  { id: 'meadow', name: 'Meadow', bg: '#07130d', text: '#f3f7e6', accent: '#fff3c4',
    ramp: ['#0c2015', '#2d5b2a', '#7fae45', '#dcef8f'], motion: ['#5f8f3a', '#d8ec8a', '#0d2216'] },
  { id: 'paper',  name: 'Paper',  bg: '#efeadf', text: '#10261c', accent: '#c8553d',
    ramp: ['#e9e3d5', '#b8c5a5', '#4b8560', '#155742'], motion: ['#e6dfcf', '#3a9a74', '#155742'] },
  { id: 'forest', name: 'Forest', bg: '#0f2f24', text: '#f5f1e6', accent: '#e3a857',
    ramp: ['#123829', '#2f6b4f', '#8fb98a', '#ece6d6'], motion: ['#2f6b4f', '#e3a857', '#0b2a20'] },
  { id: 'night',  name: 'Night',  bg: '#0b0d0c', text: '#f2efe6', accent: '#6fd3a0',
    ramp: ['#101413', '#2c3532', '#7f8c85', '#e8ece6'], motion: ['#3a4440', '#6fd3a0', '#0b0d0c'] },
  { id: 'classic', name: 'Classic', bg: '#ecebe6', text: '#101329', accent: '#817dfa',
    ramp: ['#e6e3dc', '#b4abf3', '#7a5cff', '#2a2373'], motion: ['#cfcabf', '#4fe3a0', '#7a5cff'] },
];

export const CELL = { w: 5, h: 7 };
export const WORLD_SCALE = 900;
export const PERIOD_S = 24;

/** Loop phase shared by every window on this machine: same clock, same frame. */
export function loopPhase(nowMs, periodS = PERIOD_S) {
  const p = (nowMs / 1000 / periodS) % 1;
  return p < 0 ? p + 1 : p;
}

export function hexToRgb(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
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
float fbmS(vec2 p,int oct){return fbmL(p,vec2(0.),oct);}
vec2 loopAxis(float r){float a=TAU*fract(u_p);return vec2(cos(a),sin(a))*r;}
/* glint when a strand turns across the sun */
float glint(float ang,float sun,float h){return pow(max(0.,cos(ang-sun)),24.)*step(.55,h);}

/* Grass: living-ascii's wind. A travelling wave with value-noise sub-schools,
   a slow lean, and each strand's own flutter; light pools drift over a
   clumped field and the sun swings once per loop. */
vec4 grass(vec2 p,float h){
  vec2 l=loopAxis(.4);
  float sub=fbmL(p*1.3,l,3);
  float wave=sin(TAU*(1.25*p.x+.3*p.y)-TAU*3.*u_p+2.*sub);
  float lean=.3*sin(TAU*u_p);
  float flutter=.12*sin(TAU*6.*u_p+TAU*h);
  float tuft=fbmS(p*3.2+9.,3);
  float ang=PI*.5-.55+.95*tuft+.35*wave+.4*lean+flutter+(h-.5)*.3;
  /* streaks run along the blades: low frequency along, high across */
  vec2 dir=vec2(cos(ang),sin(ang));
  vec2 sp=vec2(dot(p,dir),dot(p,vec2(-dir.y,dir.x)));
  float streak=fbmS(sp*vec2(3.,26.)+vec2(.25*wave,0.),3);
  float clump=fbmS(p*1.6+3.1,4);
  float pool=fbmL(p*.8+5.,l*1.2,3);
  float b=.45+.6*clump+.55*pool+.45*streak+.1*wave;
  b=smoothstep(.02,1.,b);
  float sun=PI*.25+.35*sin(TAU*u_p);
  return vec4(ang,b,glint(ang,sun,h)*b,1.);}

/* Drift: strokes follow the curl of a slow looping field, like brushed fur. */
vec4 drift(vec2 p,float h){
  vec2 l=loopAxis(.55);vec2 q=p*1.6;float e=.03;
  float n=fbmL(q,l,4),nx=fbmL(q+vec2(e,0),l,4),ny=fbmL(q+vec2(0,e),l,4);
  vec2 curl=vec2(ny-n,-(nx-n));
  float ang=atan(curl.y,curl.x)+(h-.5)*.25;
  float b=clamp(.5+.75*fbmL(q*.7+4.,l,3)+.25*n,0.,1.);
  return vec4(ang,b,glint(ang,PI*.3+.4*sin(TAU*u_p),h)*b*.7,1.);}

/* Contour: strokes run along the terrain lines; ridges catch the light. */
vec4 contour(vec2 p,float h,vec2 e){
  vec2 l=loopAxis(.45);vec2 q=p*.9;
  float z=fbmL(q,l,4),zx=fbmL(q+vec2(e.x,0),l,4),zy=fbmL(q+vec2(0,e.y),l,4);
  vec2 g=vec2(zx-z,zy-z)/e;
  float ang=atan(g.y,g.x)+PI*.5;
  float f=z*10.,band=1.-smoothstep(.0,.18,min(fract(f),1.-fract(f)));
  float shade=.5+.5*dot(normalize(vec2(-1.,1.)),normalize(g+1e-5));
  float b=clamp(.18+.35*shade+.55*band,0.,1.);
  return vec4(ang,b,band*step(.7,h)*.5,1.);}

/* Tide: long swells rolling sideways, strokes tilting with the slope. */
vec4 tide(vec2 p,float h){
  vec2 l=loopAxis(.3);
  float sw=.55*sin(TAU*(.6*p.x-u_p))+.9*fbmL(p*.7,l,3);
  float ph=TAU*(3.2*p.y)+2.2*sw+TAU*u_p;
  float v=.5+.5*sin(ph);
  float ang=.35*cos(ph)+.15*sw+(h-.5)*.2;
  float b=clamp(.12+.88*v*v,0.,1.);
  return vec4(ang,b,smoothstep(.96,1.,v)*step(.6,h),1.);}

/* Rain: columns of falling streaks, each column a whole number of drops per loop. */
vec4 rain(vec2 world,float h){
  vec2 c=floor(world/u_cell);
  float k=1.+floor(hash21(vec2(c.x,23.))*3.);
  float ph=hash21(vec2(c.x,37.));
  float L=WS*(1.4+.8*hash21(vec2(c.x,71.)));
  float yn=fract(world.y/L);
  float best=1.;
  for(int j=0;j<3;j++){float head=fract(ph+float(j)*(.27+.2*hash21(vec2(c.x,53.+float(j))))+u_p*k);best=min(best,fract(head-yn));}
  float len=.05+.12*hash21(vec2(c.x,11.));
  float t=best<len?1.-best/len:0.;
  float ang=PI*.5+.08+(h-.5)*.06;
  float b=.1+.85*t*t;
  return vec4(ang,b,step(.985,1.-best/len)*step(.5,t),1.);}

void main(){
  ivec2 ic=ivec2(gl_FragCoord.xy);
  vec2 cell=vec2(float(u_first.x+ic.x),float(u_first.y+(u_grid.y-1-ic.y)));
  vec2 world=(cell+.5)*u_cell;
  vec2 p=vec2(world.x,-world.y)/WS;
  float h=hash21(cell);
  vec4 r=u_scene==0?grass(p,h):u_scene==1?drift(p,h):u_scene==2?contour(p,h,u_cell/WS):u_scene==3?tide(p,h):rain(world,h);
  /* line direction is modulo PI; store it 0..1 */
  o=vec4(fract(r.x/PI),clamp(r.y,0.,1.),clamp(r.z,0.,1.),1.);}`;

const DRAW = `#version 300 es
precision highp float;precision highp int;
#define PI 3.141592653589793
uniform vec2 u_res;uniform float u_dpr;uniform vec2 u_off;uniform vec2 u_cell;uniform ivec2 u_first;
uniform sampler2D u_field;
uniform vec3 u_bg,u_r0,u_r1,u_r2,u_r3,u_acc;uniform vec4 u_hole;uniform float u_holeOn;
out vec4 o;
vec3 ramp(float t){t=clamp(t,0.,1.)*3.;return t<1.?mix(u_r0,u_r1,t):t<2.?mix(u_r1,u_r2,t-1.):mix(u_r2,u_r3,t-2.);}
float sdBox(vec2 p,vec2 c,vec2 b,float r){vec2 d=abs(p-c)-b+r;return length(max(d,0.))+min(max(d.x,d.y),0.)-r;}
void main(){
  vec2 css=vec2(gl_FragCoord.x,u_res.y-gl_FragCoord.y)/u_dpr;
  vec2 world=css+u_off;
  vec2 cf=floor(world/u_cell);
  vec4 f=texelFetch(u_field,ivec2(cf)-u_first,0);
  float ang=f.r*PI,b=f.g;
  vec2 d=vec2(cos(ang),-sin(ang));
  vec2 local=(fract(world/u_cell)-.5)*u_cell;
  /* four weights, as in living-ascii: longer and heavier where it is lit */
  float w=floor(b*3.999);
  float halfLen=u_cell.y*(.22+.09*w);
  float thick=.6+.3*w;
  float aa=.6/u_dpr;
  float t=clamp(dot(local,d),-halfLen,halfLen);
  float dist=length(local-d*t);
  float cover=1.-smoothstep(thick*.5-aa,thick*.5+aa,dist);
  if(b<.1)cover=0.;
  vec3 ground=mix(u_bg,ramp(b*.7),.3);
  vec3 ink=mix(ramp(min(1.,b*1.08+.06)),u_acc,f.b);
  vec3 col=mix(ground,ink,cover);
  if(u_holeOn>.5){
    vec2 cc=(cf+.5)*u_cell-u_off;
    vec2 c=(u_hole.xy+u_hole.zw)*.5,bx=(u_hole.zw-u_hole.xy)*.5;
    col=mix(mix(u_bg,col,.1),col,smoothstep(0.,170.,sdBox(cc,c,bx,40.)));
  }
  o=vec4(col,1.);}`;

/** Returns null when WebGL2 is unavailable. */
export function createAsciiRenderer(canvas, { cellW = CELL.w, cellH = CELL.h } = {}) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false });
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

  const fieldTex = gl.createTexture(), fbo = gl.createFramebuffer();
  const state = { scene: 0, palette: PALETTES[0], offset: 0, hole: null, dpr: 1, grid: [0, 0], first: [0, 0] };

  function resize() {
    state.dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(canvas.clientWidth * state.dpr));
    const h = Math.max(1, Math.round(canvas.clientHeight * state.dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const fx = Math.floor(state.offset / cellW);
    const cols = Math.ceil((state.offset + canvas.clientWidth) / cellW) - fx + 1;
    const rows = Math.ceil(canvas.clientHeight / cellH) + 1;
    if (cols !== state.grid[0] || rows !== state.grid[1]) {
      gl.bindTexture(gl.TEXTURE_2D, fieldTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, cols, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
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
    gl.uniform3fv(u.u_bg, hexToRgb(pal.bg));
    pal.ramp.forEach((c, i) => gl.uniform3fv(u['u_r' + i], hexToRgb(c)));
    gl.uniform3fv(u.u_acc, hexToRgb(pal.accent));
    const hole = state.hole;
    gl.uniform1f(u.u_holeOn, hole ? 1 : 0);
    gl.uniform4f(u.u_hole, ...(hole || [0, 0, 0, 0]));
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, fieldTex); gl.uniform1i(u.u_field, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  resize();
  return {
    gl,
    resize,
    render,
    setScene(i) { state.scene = i; },
    setPalette(p) { state.palette = p; },
    setOffset(x) { if (x !== state.offset) { state.offset = x; resize(); } },
    /** [x0, y0, x1, y1] in CSS pixels of this window, or null. */
    setHole(r) { state.hole = r; },
  };
}
