/* The original motion scenes from the Motion Studio, kept as they were.
   WebGL1 fragment shaders sharing one header. Uniforms:
   u_r resolution, u_world/u_off the two-screen world and this screen's
   offset (device px), u_t seconds, u_m pointer (0..1), u_c/u_c2/u_c3 the
   base, highlight and shadow colors, u_bg the background (every color on
   screen comes from these four), u_au audio level (always 0 now),
   u_ck click ripple (x, y, age). */

const VERT = `attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}`;

const COMMON = `precision highp float;
uniform vec2 u_r;uniform vec2 u_world;uniform vec2 u_off;uniform float u_t;uniform vec2 u_m;uniform vec3 u_c;uniform vec3 u_c2;uniform vec3 u_c3;uniform vec3 u_bg;uniform float u_au;uniform vec3 u_ck;
float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float n(vec2 p){
  vec2 i=floor(p),f=fract(p);
  float a=h(i),b=h(i+vec2(1,0)),c=h(i+vec2(0,1)),d=h(i+vec2(1,1));
  vec2 u=f*f*(3.-2.*f);
  return mix(mix(a,b,u.x),mix(c,d,u.x),u.y);
}
float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<5;i++){v+=a*n(p);p*=2.02;a*=.5;}return v;}
`;


const BASE = [
{name:'Gradient Drift',src:`void main(){vec2 uv=gl_FragCoord.xy/u_r;float ar=u_r.x/u_r.y;vec2 q=uv;q.x*=ar;float t=u_t*.06;float w=fbm(q*1.6+t+(u_m-.5)*1.2);float g=uv.y*.6+uv.x*.2+w*.5;float cd=distance(uv,u_ck.xy);g+=sin(cd*32.-u_ck.z*7.)*exp(-cd*5.)*exp(-u_ck.z*2.5)*.22;float s=smoothstep(.05,1.05,g);vec3 col=mix(mix(u_bg,u_c,.48),u_c*1.18,s);col=mix(col,u_c2,s*s*.14);col+=u_c3*(1.-s)*.07;gl_FragColor=vec4(clamp(col,0.,1.),1.);}`},
{name:'Soft Noise',src:`void main(){vec2 uv=gl_FragCoord.xy/u_r;float ar=u_r.x/u_r.y;vec2 q=uv;q.x*=ar;float t=u_t*.04;float v=fbm(q*3.+vec2(t,t*.7))+fbm(q*7.-t)*.3;float ld=distance(uv,u_m);v=mix(v,v*1.6-.2,exp(-ld*ld*9.)*.7);float cd=distance(uv,u_ck.xy);v+=exp(-cd*cd*38.)*exp(-u_ck.z*1.8)*.38;float sv=smoothstep(.2,.85,v);vec3 col=mix(mix(u_bg,u_c,.72),u_c*1.14,sv);col=mix(col,u_c2,pow(sv,3.)*.16);col+=u_c3*(1.-sv)*.05;gl_FragColor=vec4(clamp(col,0.,1.),1.);}`},
{name:'Contour Lines',ext:true,src:`void main(){vec2 uv=gl_FragCoord.xy/u_r;float ar=u_r.x/u_r.y;vec2 q=uv;q.x*=ar;vec2 m=u_m;m.x*=ar;float t=u_t*.05;float f=fbm(q*2.2+vec2(t*.6,t));f+=exp(-dot(q-m,q-m)*5.)*.24;float cd=distance(uv,u_ck.xy);f+=exp(-cd*cd*18.)*exp(-u_ck.z*2.)*.28;float l=f*16.;float e=fract(l);float w=fwidth(l)*1.5;float c=smoothstep(0.,w,e)*smoothstep(1.,1.-w,e);vec3 col=mix(u_bg,u_c,mix(.94,.36,1.-c))+u_c2*(1.-c)*.14;gl_FragColor=vec4(clamp(col,0.,1.),1.);}`},
{name:'Mono Liquid',src:`void main(){vec2 uv=gl_FragCoord.xy/u_r;float ar=u_r.x/u_r.y;vec2 q=uv;q.x*=ar;vec2 m=u_m;m.x*=ar;float t=u_t*.12;float md=distance(q,m);vec2 dp=q+(q-m)*exp(-md*3.5)*.18;float cd=distance(uv,u_ck.xy);float sh=sin(cd*40.-u_ck.z*9.)*exp(-cd*4.5)*exp(-u_ck.z*2.5);float s=fbm(dp*2.4+vec2(t,t*.5))+fbm(dp*5.-t*.7)*.4+sh*.3;float mt=pow(abs(sin(s*5.+t)),1.5);vec3 col=mix(mix(u_bg,u_c,.4),u_c*1.3,mt);col=mix(col,u_c2,pow(mt,4.)*.28);col+=u_c3*(1.-mt)*.05;gl_FragColor=vec4(clamp(col,0.,1.),1.);}`},
{name:'Liquid Chrome',src:`void main(){vec2 uv=gl_FragCoord.xy/u_r;float ar=u_r.x/u_r.y;vec2 p=vec2(uv.x*ar,uv.y);vec2 m=vec2(u_m.x*ar,u_m.y);float t=u_t*.09;float n1=fbm(p*1.8+vec2(t*.6,t*.4));float n2=fbm(p*3.2-vec2(t*.3,t*.5));float n3=fbm(p*5.5+vec2(t*.7,-t*.3));vec2 dp=vec2(n1-.5,n2-.5)*.38;float md=length(p-m);dp+=(p-m)/max(md,.01)*exp(-md*3.5)*.16;float cd=length(uv-u_ck.xy);float sw=sin(cd*44.-u_ck.z*10.)*exp(-cd*5.)*exp(-u_ck.z*2.5);dp+=vec2(sw)*.07;float env=fbm((uv+dp)*2.5+vec2(t*.2));float v=n1*.42+n2*.33+n3*.25;v=smoothstep(.18,.82,v+env*.28);vec3 dark=mix(u_bg,u_c3,.12);vec3 mid=mix(u_c,u_c3,.25);vec3 bright=mix(u_c2,u_c,.18);vec3 col=mix(dark,mid,smoothstep(0.,.5,v));col=mix(col,bright,smoothstep(.5,1.,v));float iv=n3*2.+t*.14;float ir=pow(max(0.,1.-abs(fract(iv)-.5)*4.),2.);vec3 iri=mix(u_c3,u_c2,.5+.5*sin(iv*6.28));col=mix(col,iri,ir*.2);float ca=fbm(uv*8.+t)*.015;col*=1.+(fbm((uv+dp+ca)*2.5+vec2(t*.2))-.5)*v*.3;gl_FragColor=vec4(clamp(col,0.,1.),1.);}`},
{name:'Mesh Gradient',src:`void main(){vec2 uv=gl_FragCoord.xy/u_r;float t=u_t*.1;vec2 p0=vec2(.15+sin(t*.7)*.12,.22+cos(t*.5)*.15);vec2 p1=vec2(.85+sin(t*.4)*.08,.25+cos(t*.9)*.18);vec2 p2=vec2(.5+sin(t*.55)*.2,.82+cos(t*.3)*.08);vec2 p3=vec2(.1+sin(t*.35)*.08,.72+cos(t*.6)*.12);vec2 p4=vec2(.75+sin(t*.8)*.12,.62+cos(t*.45)*.1);vec3 c0=u_c;vec3 c1=u_c2;vec3 c2=u_c3;vec3 c3=mix(u_bg,u_c3,.45);vec3 c4=mix(u_c2,u_c,.5)*.96;vec3 cm=u_c;float w0=1./max(dot(uv-p0,uv-p0),.0001);float w1=1./max(dot(uv-p1,uv-p1),.0001);float w2=1./max(dot(uv-p2,uv-p2),.0001);float w3=1./max(dot(uv-p3,uv-p3),.0001);float w4=1./max(dot(uv-p4,uv-p4),.0001);float wm=1./max(dot(uv-u_m,uv-u_m),.0001)*.32;float tot=w0+w1+w2+w3+w4+wm;vec3 col=(c0*w0+c1*w1+c2*w2+c3*w3+c4*w4+cm*wm)/tot;float cd=length(uv-u_ck.xy);col+=sin(cd*26.-u_ck.z*6.)*exp(-cd*4.)*exp(-u_ck.z*2.)*.055;gl_FragColor=vec4(clamp(col,0.,1.),1.);}`},
{name:'Aurora',src:`void main(){vec2 uv=gl_FragCoord.xy/u_r;float ar=u_r.x/u_r.y;vec2 q=vec2(uv.x*ar,uv.y);float t=u_t*.08;float n1=fbm(q*2.+vec2(t,0.));float n2=fbm(q*3.5-vec2(t*.7,t*.3));float band1=.55+sin(q.x*2.5+t)*.12+n1*.14;float band2=.42+sin(q.x*3.7-t*1.2)*.1+n2*.1;float band3=.68+cos(q.x*2.1+t*.6)*.09+n1*.12;float d1=exp(-pow((uv.y-band1)*5.5,2.));float d2=exp(-pow((uv.y-band2)*7.,2.));float d3=exp(-pow((uv.y-band3)*6.,2.));vec3 a1=u_c2;vec3 a2=mix(u_c2,u_c3,.55);vec3 a3=u_c3;vec3 base=mix(u_bg,mix(u_bg,u_c3,.22),uv.y);vec3 col=base+a1*d1*.95+a2*d2*.8+a3*d3*.7;col+=u_c*.06*n1;float md=distance(uv,u_m);col+=u_c*.15*exp(-md*md*4.);float cd=distance(uv,u_ck.xy);col+=sin(cd*36.-u_ck.z*8.)*exp(-cd*5.)*exp(-u_ck.z*2.5)*.22;gl_FragColor=vec4(clamp(col,0.,1.),1.);}`},
{name:'Nebula',src:`void main(){vec2 uv=gl_FragCoord.xy/u_r;float ar=u_r.x/u_r.y;vec2 q=vec2(uv.x*ar,uv.y);float t=u_t*.03;float n1=fbm(q*2.4+vec2(t,-t*.6));float n2=fbm(q*4.-vec2(t*.8,t*.4)+n1);float n3=fbm(q*7.+vec2(n2,n1)*1.3+vec2(t*.5,0.));vec3 col=u_bg;col+=u_c*smoothstep(.32,.95,n1)*.42;col+=u_c2*smoothstep(.42,.9,n2)*.5;col+=u_c3*smoothstep(.45,.95,n3)*.55;col+=u_c2*pow(max(n3,0.),7.)*.3;float md=distance(uv,u_m);col+=u_c2*.16*exp(-md*md*5.);float cd=distance(uv,u_ck.xy);col+=sin(cd*36.-u_ck.z*8.)*exp(-cd*5.)*exp(-u_ck.z*2.5)*.18;col+=u_c3*u_au*.25*n2;gl_FragColor=vec4(clamp(col,0.,1.),1.);}`},
{name:'Silk Flow',src:`void main(){vec2 uv=gl_FragCoord.xy/u_r;float ar=u_r.x/u_r.y;vec2 p=vec2(uv.x*ar,uv.y);float t=u_t*.07;vec2 m=vec2(u_m.x*ar,u_m.y);float md=distance(p,m);p+=(p-m)*exp(-md*3.)*.1;float a=fbm(p*1.7+vec2(t*.6,-t*.3));float b=fbm(p*2.3-vec2(t*.4,t*.5)+a*1.6);float s=.5+.5*sin((p.x+p.y)*4.+b*7.-t*2.);float s2=.5+.5*sin((p.x-p.y)*3.-a*6.+t*1.4);vec3 col=mix(mix(u_bg,u_c3,.22),u_c,pow(s,2.2));col=mix(col,u_c2,pow(s2,3.)*.6);col+=u_c2*pow(s*s2,9.)*.22;col*=.55+.45*fbm(p*1.2+b);float cd=distance(uv,u_ck.xy);col+=sin(cd*40.-u_ck.z*9.)*exp(-cd*5.)*exp(-u_ck.z*2.5)*.16;gl_FragColor=vec4(clamp(col,0.,1.),1.);}`},
];

const EXTRA = [
  {name:'Liquid Marble',group:'Organic',src:`void main(){
    vec2 uv=gl_FragCoord.xy/u_r;vec2 p=uv*vec2(u_r.x/u_r.y,1.)*2.;float t=u_t*.08;
    vec2 q=vec2(fbm(p+t),fbm(p+vec2(4.2,1.3)-t));
    float f=fbm(p+q*3.+vec2(t,-t));float veins=.5+.5*sin(f*24.+q.x*4.);
    vec3 c=mix(mix(u_bg,u_c3,.25),u_c,smoothstep(.1,.85,veins));c=mix(c,u_c2,pow(max(veins,0.),8.)*.85);
    gl_FragColor=vec4(c,1.);
  }`},
  {name:'Heat Haze',group:'Organic',src:`void main(){
    vec2 uv=gl_FragCoord.xy/u_r;vec2 p=uv*vec2(u_r.x/u_r.y,1.);float t=u_t*.13;
    float f=fbm(p*2.+vec2(0.,-t));float s=.5+.5*sin(uv.y*5.+f*6.-t);
    vec3 c=mix(u_c3,u_c,s);c=mix(c,u_c2,pow(s,3.)*.7);
    float glow=exp(-length(p-vec2(.5*u_r.x/u_r.y,.5))*2.);gl_FragColor=vec4(mix(u_bg,c,.45+.55*glow),1.);
  }`},
  {name:'Topo Glow',group:'Organic',src:`void main(){
    vec2 uv=gl_FragCoord.xy/u_r;vec2 p=uv*vec2(u_r.x/u_r.y,1.);float t=u_t*.05;
    float v=fbm(p*2.+t)+.22*sin(p.x*3.+p.y*2.-t);
    float d=abs(fract(v*13.)-.5);float line=exp(-d*35.);
    vec3 c=mix(u_c,u_c2,.5+.5*sin(v*7.+t));gl_FragColor=vec4(mix(u_bg,u_c3,.09)+c*(line*.9+exp(-d*7.)*.15),1.);
  }`},
  {name:'Northern Veil',group:'Organic',src:`void main(){
    vec2 uv=gl_FragCoord.xy/u_r;vec2 p=uv*vec2(u_r.x/u_r.y,1.);float t=u_t*.1;
    float f=fbm(vec2(p.x*3.+t,uv.y*.5));float band=.4+sin(p.x*2.+t)*.15+f*.22;
    float curtain=exp(-abs(uv.y-band)*7.)*(.35+.65*fbm(vec2(p.x*25.-t,uv.y*2.)));
    vec3 c=mix(u_c2,u_c,.5+.5*sin(p.x*2.+t));gl_FragColor=vec4(mix(u_bg,u_c3,.1)+c*curtain,1.);
  }`},
];

/* WebGL2-only scenes live in their own modules. */
export const MOTION_SCENES = [
  ...BASE, ...EXTRA,
  { name: 'Halftone Mono', stage: 'halftone' },
  { name: 'Dither Clouds', stage: 'clouds' },
  { name: 'Fluted Glass', stage: 'glass' },
].map(s => ({ ...s, id: 'm-' + s.name.toLowerCase().replace(/[^a-z]+/g, '-') }));

/* Sample in world UV so a pattern spans both monitors. */
for (const s of MOTION_SCENES) {
  if (!s.src) continue;
  s.src = s.src
    .replace(/gl_FragCoord\.xy\s*\/\s*u_r/g, '(gl_FragCoord.xy+u_off)/u_world')
    .replace(/u_r\.x\s*\/\s*u_r\.y/g, 'u_world.x/u_world.y');
}

/** Returns null when WebGL is unavailable. */
export function createMotionRenderer(canvas) {
  const gl = canvas.getContext('webgl', { antialias: false, preserveDrawingBuffer: false });
  if (!gl) return null;
  gl.getExtension('OES_standard_derivatives');
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const progs = new Map();
  const mk = (type, src) => {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  function program(scene) {
    if (progs.has(scene.id)) return progs.get(scene.id);
    let entry = null;
    try {
      const head = (scene.ext ? '#extension GL_OES_standard_derivatives : enable\n' : '') + COMMON;
      const p = gl.createProgram();
      gl.attachShader(p, mk(gl.VERTEX_SHADER, VERT));
      gl.attachShader(p, mk(gl.FRAGMENT_SHADER, head + scene.src));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      const loc = { pos: gl.getAttribLocation(p, 'p') };
      for (const k of ['r', 'world', 'off', 't', 'm', 'c', 'c2', 'c3', 'bg', 'au', 'ck']) loc[k] = gl.getUniformLocation(p, 'u_' + k);
      entry = { p, loc };
    } catch (err) { console.warn('Motion scene unavailable:', scene.name, err.message); }
    progs.set(scene.id, entry);
    return entry;
  }
  return {
    gl,
    /** world/offset in CSS px; colors as [r,g,b] 0..1. */
    render(scene, { t, world, offset, dpr, mouse = [.5, .5], click = [.5, .5, 99], colors }) {
      const w = Math.max(1, Math.round(canvas.clientWidth * dpr)), h = Math.max(1, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      const g = program(scene);
      if (!g) return false;
      gl.viewport(0, 0, w, h);
      gl.useProgram(g.p);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(g.loc.pos);
      gl.vertexAttribPointer(g.loc.pos, 2, gl.FLOAT, false, 0, 0);
      gl.uniform2f(g.loc.r, w, h);
      gl.uniform2f(g.loc.world, world.w * dpr, world.h * dpr);
      gl.uniform2f(g.loc.off, offset * dpr, 0);
      gl.uniform1f(g.loc.t, t);
      gl.uniform2f(g.loc.m, mouse[0], mouse[1]);
      gl.uniform3fv(g.loc.c, colors[0]);
      gl.uniform3fv(g.loc.c2, colors[1]);
      gl.uniform3fv(g.loc.c3, colors[2]);
      gl.uniform3fv(g.loc.bg, colors[3] || colors[2].map(v => v * .65));
      gl.uniform1f(g.loc.au, 0);
      gl.uniform3f(g.loc.ck, click[0], click[1], click[2]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return true;
    },
  };
}
