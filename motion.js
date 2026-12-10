/* The original motion scenes from the Motion Studio, kept as they were.
   WebGL1 fragment shaders sharing one header. Uniforms:
   u_r resolution, u_world/u_off the two-screen world and this screen's
   offset (device px), u_t seconds, u_m pointer (0..1), u_c/u_c2/u_c3 the
   base, highlight and shadow colours, u_au audio level (always 0 now),
   u_ck click ripple (x, y, age). */

const VERT = `attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}`;

const COMMON = `precision highp float;
uniform vec2 u_r;uniform vec2 u_world;uniform vec2 u_off;uniform float u_t;uniform vec2 u_m;uniform vec3 u_c;uniform vec3 u_c2;uniform vec3 u_c3;uniform float u_au;uniform vec3 u_ck;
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
{name:'Gradient Drift',src:`void main(){vec2 uv=gl_FragCoord.xy/u_r;float ar=u_r.x/u_r.y;vec2 q=uv;q.x*=ar;float t=u_t*.06;float w=fbm(q*1.6+t+(u_m-.5)*1.2);float g=uv.y*.6+uv.x*.2+w*.5;float cd=distance(uv,u_ck.xy);g+=sin(cd*32.-u_ck.z*7.)*exp(-cd*5.)*exp(-u_ck.z*2.5)*.22;float s=smoothstep(.05,1.05,g);vec3 col=mix(u_c*.48,u_c*1.18,s);col=mix(col,u_c2,s*s*.14);col+=u_c3*(1.-s)*.07;gl_FragColor=vec4(clamp(col,0.,1.),1.);}`},
{name:'Grid Field',src:`void main(){vec2 uv=gl_FragCoord.xy/u_r;float ar=u_r.x/u_r.y;vec2 p=uv;p.x*=ar;vec2 m=u_m;m.x*=ar;vec2 d=p-m;float dl=length(d);p-=normalize(d+1e-4)*exp(-dl*4.5)*.06;float cd=distance(uv,u_ck.xy);float rg=exp(-abs(cd-u_ck.z*.35)*22.)*exp(-u_ck.z*2.2);vec2 gv=abs(fract(p*26.)-.5);float dot=smoothstep(.46,.5,max(gv.x,gv.y));float ink=mix(.9,.32,(1.-dot)*.5);vec3 col=u_c*ink+u_c2*rg*.5;gl_FragColor=vec4(clamp(col,0.,1.),1.);}`},
{name:'Soft Noise',src:`void main(){vec2 uv=gl_FragCoord.xy/u_r;float ar=u_r.x/u_r.y;vec2 q=uv;q.x*=ar;float t=u_t*.04;float v=fbm(q*3.+vec2(t,t*.7))+fbm(q*7.-t)*.3;float ld=distance(uv,u_m);v=mix(v,v*1.6-.2,exp(-ld*ld*9.)*.7);float cd=distance(uv,u_ck.xy);v+=exp(-cd*cd*38.)*exp(-u_ck.z*1.8)*.38;float sv=smoothstep(.2,.85,v);vec3 col=mix(u_c*.72,u_c*1.14,sv);col=mix(col,u_c2,pow(sv,3.)*.16);col+=u_c3*(1.-sv)*.05;gl_FragColor=vec4(clamp(col,0.,1.),1.);}`},
{name:'Contour Lines',ext:true,src:`void main(){vec2 uv=gl_FragCoord.xy/u_r;float ar=u_r.x/u_r.y;vec2 q=uv;q.x*=ar;vec2 m=u_m;m.x*=ar;float t=u_t*.05;float f=fbm(q*2.2+vec2(t*.6,t));f+=exp(-dot(q-m,q-m)*5.)*.24;float cd=distance(uv,u_ck.xy);f+=exp(-cd*cd*18.)*exp(-u_ck.z*2.)*.28;float l=f*16.;float e=fract(l);float w=fwidth(l)*1.5;float c=smoothstep(0.,w,e)*smoothstep(1.,1.-w,e);vec3 col=u_c*mix(.94,.36,1.-c)+u_c2*(1.-c)*.14;gl_FragColor=vec4(clamp(col,0.,1.),1.);}`},
{name:'Mono Liquid',src:`void main(){vec2 uv=gl_FragCoord.xy/u_r;float ar=u_r.x/u_r.y;vec2 q=uv;q.x*=ar;vec2 m=u_m;m.x*=ar;float t=u_t*.12;float md=distance(q,m);vec2 dp=q+(q-m)*exp(-md*3.5)*.18;float cd=distance(uv,u_ck.xy);float sh=sin(cd*40.-u_ck.z*9.)*exp(-cd*4.5)*exp(-u_ck.z*2.5);float s=fbm(dp*2.4+vec2(t,t*.5))+fbm(dp*5.-t*.7)*.4+sh*.3;float mt=pow(abs(sin(s*5.+t)),1.5);vec3 col=mix(u_c*.4,u_c*1.3,mt);col=mix(col,u_c2,pow(mt,4.)*.28);col+=u_c3*(1.-mt)*.05;gl_FragColor=vec4(clamp(col,0.,1.),1.);}`},
{name:'Liquid Chrome',src:`void main(){vec2 uv=gl_FragCoord.xy/u_r;float ar=u_r.x/u_r.y;vec2 p=vec2(uv.x*ar,uv.y);vec2 m=vec2(u_m.x*ar,u_m.y);float t=u_t*.09;float n1=fbm(p*1.8+vec2(t*.6,t*.4));float n2=fbm(p*3.2-vec2(t*.3,t*.5));float n3=fbm(p*5.5+vec2(t*.7,-t*.3));vec2 dp=vec2(n1-.5,n2-.5)*.38;float md=length(p-m);dp+=(p-m)/max(md,.01)*exp(-md*3.5)*.16;float cd=length(uv-u_ck.xy);float sw=sin(cd*44.-u_ck.z*10.)*exp(-cd*5.)*exp(-u_ck.z*2.5);dp+=vec2(sw)*.07;float env=fbm((uv+dp)*2.5+vec2(t*.2));float v=n1*.42+n2*.33+n3*.25;v=smoothstep(.18,.82,v+env*.28);vec3 dark=mix(vec3(.04,.045,.06),u_c3,.12);vec3 mid=mix(vec3(.5,.54,.6),u_c,.3);vec3 bright=mix(vec3(.9,.93,.96),u_c,.18);vec3 col=mix(dark,mid,smoothstep(0.,.5,v));col=mix(col,bright,smoothstep(.5,1.,v));float iv=n3*2.+t*.14;float ir=pow(max(0.,1.-abs(fract(iv)-.5)*4.),2.);vec3 iri=vec3(.5+.5*sin(iv*6.28),.5+.5*sin(iv*6.28+2.09),.5+.5*sin(iv*6.28+4.19));col=mix(col,iri,ir*.2);float ca=fbm(uv*8.+t)*.015;col.r=mix(col.r,fbm((uv+dp+ca)*2.5+vec2(t*.2)),v*.3);gl_FragColor=vec4(clamp(col,0.,1.),1.);}`},
{name:'Mesh Gradient',src:`void main(){vec2 uv=gl_FragCoord.xy/u_r;float t=u_t*.1;vec2 p0=vec2(.15+sin(t*.7)*.12,.22+cos(t*.5)*.15);vec2 p1=vec2(.85+sin(t*.4)*.08,.25+cos(t*.9)*.18);vec2 p2=vec2(.5+sin(t*.55)*.2,.82+cos(t*.3)*.08);vec2 p3=vec2(.1+sin(t*.35)*.08,.72+cos(t*.6)*.12);vec2 p4=vec2(.75+sin(t*.8)*.12,.62+cos(t*.45)*.1);vec3 c0=mix(vec3(.85),u_c,.8);vec3 c1=mix(vec3(.8),u_c2,.62);vec3 c2=mix(vec3(.8),u_c3,.58);vec3 c3=mix(u_c,u_c3,.45)*.92;vec3 c4=mix(u_c2,u_c,.5)*.96;vec3 cm=u_c;float w0=1./max(dot(uv-p0,uv-p0),.0001);float w1=1./max(dot(uv-p1,uv-p1),.0001);float w2=1./max(dot(uv-p2,uv-p2),.0001);float w3=1./max(dot(uv-p3,uv-p3),.0001);float w4=1./max(dot(uv-p4,uv-p4),.0001);float wm=1./max(dot(uv-u_m,uv-u_m),.0001)*.32;float tot=w0+w1+w2+w3+w4+wm;vec3 col=(c0*w0+c1*w1+c2*w2+c3*w3+c4*w4+cm*wm)/tot;float cd=length(uv-u_ck.xy);col+=sin(cd*26.-u_ck.z*6.)*exp(-cd*4.)*exp(-u_ck.z*2.)*.055;gl_FragColor=vec4(clamp(col,0.,1.),1.);}`},
{name:'Aurora',src:`void main(){vec2 uv=gl_FragCoord.xy/u_r;float ar=u_r.x/u_r.y;vec2 q=vec2(uv.x*ar,uv.y);float t=u_t*.08;float n1=fbm(q*2.+vec2(t,0.));float n2=fbm(q*3.5-vec2(t*.7,t*.3));float band1=.55+sin(q.x*2.5+t)*.12+n1*.14;float band2=.42+sin(q.x*3.7-t*1.2)*.1+n2*.1;float band3=.68+cos(q.x*2.1+t*.6)*.09+n1*.12;float d1=exp(-pow((uv.y-band1)*5.5,2.));float d2=exp(-pow((uv.y-band2)*7.,2.));float d3=exp(-pow((uv.y-band3)*6.,2.));vec3 a1=u_c2;vec3 a2=mix(u_c2,u_c3,.55);vec3 a3=u_c3;vec3 base=mix(vec3(.02,.025,.06),mix(vec3(.06,.04,.12),u_c3*.22,.5),uv.y);vec3 col=base+a1*d1*.95+a2*d2*.8+a3*d3*.7;col+=u_c*.06*n1;float md=distance(uv,u_m);col+=u_c*.15*exp(-md*md*4.);float cd=distance(uv,u_ck.xy);col+=sin(cd*36.-u_ck.z*8.)*exp(-cd*5.)*exp(-u_ck.z*2.5)*.22;gl_FragColor=vec4(clamp(col,0.,1.),1.);}`},
{name:'Starfield',src:`void main(){vec2 uv=gl_FragCoord.xy/u_r;float ar=u_r.x/u_r.y;vec2 p=vec2(uv.x*ar,uv.y);float t=u_t*.04;vec3 col=vec3(.012,.018,.038);for(float i=0.;i<4.;i++){float s=1.6+i*1.4;vec2 q=p*s+vec2(t*(.5+i*.25),sin(t*.4+i)*.04);vec2 id=floor(q);vec2 f=fract(q)-.5;float r=h(id+i*17.);if(r>.86){float d=length(f);float br=exp(-d*24.)*(.45+.55*sin(u_t*(.7+r*2.5)+r*30.));col+=u_c*br*(1.3-i*.22);}}col+=u_c*.05*fbm(p*1.3+vec2(t*.4,0.));col+=u_c3*.05*fbm(p*.8-vec2(t*.3,0.));float md=distance(uv,u_m);col+=u_c2*.15*exp(-md*md*6.);float cd=distance(uv,u_ck.xy);col+=sin(cd*40.-u_ck.z*9.)*exp(-cd*5.)*exp(-u_ck.z*2.5)*.22;gl_FragColor=vec4(clamp(col,0.,1.),1.);}`},
{name:'Nebula',src:`void main(){vec2 uv=gl_FragCoord.xy/u_r;float ar=u_r.x/u_r.y;vec2 q=vec2(uv.x*ar,uv.y);float t=u_t*.03;float n1=fbm(q*2.4+vec2(t,-t*.6));float n2=fbm(q*4.-vec2(t*.8,t*.4)+n1);float n3=fbm(q*7.+vec2(n2,n1)*1.3+vec2(t*.5,0.));vec3 col=vec3(.012,.014,.03);col+=u_c*smoothstep(.32,.95,n1)*.42;col+=u_c2*smoothstep(.42,.9,n2)*.5;col+=u_c3*smoothstep(.45,.95,n3)*.55;col+=vec3(1.)*pow(max(n3,0.),7.)*.3;float md=distance(uv,u_m);col+=u_c2*.16*exp(-md*md*5.);float cd=distance(uv,u_ck.xy);col+=sin(cd*36.-u_ck.z*8.)*exp(-cd*5.)*exp(-u_ck.z*2.5)*.18;col+=u_c3*u_au*.25*n2;gl_FragColor=vec4(clamp(col,0.,1.),1.);}`},
{name:'Silk Flow',src:`void main(){vec2 uv=gl_FragCoord.xy/u_r;float ar=u_r.x/u_r.y;vec2 p=vec2(uv.x*ar,uv.y);float t=u_t*.07;vec2 m=vec2(u_m.x*ar,u_m.y);float md=distance(p,m);p+=(p-m)*exp(-md*3.)*.1;float a=fbm(p*1.7+vec2(t*.6,-t*.3));float b=fbm(p*2.3-vec2(t*.4,t*.5)+a*1.6);float s=.5+.5*sin((p.x+p.y)*4.+b*7.-t*2.);float s2=.5+.5*sin((p.x-p.y)*3.-a*6.+t*1.4);vec3 col=mix(u_c3*.22,u_c,pow(s,2.2));col=mix(col,u_c2,pow(s2,3.)*.6);col+=vec3(1.)*pow(s*s2,9.)*.22;col*=.55+.45*fbm(p*1.2+b);float cd=distance(uv,u_ck.xy);col+=sin(cd*40.-u_ck.z*9.)*exp(-cd*5.)*exp(-u_ck.z*2.5)*.16;gl_FragColor=vec4(clamp(col,0.,1.),1.);}`},
{name:'Lava Lamp',src:`void main(){vec2 uv=gl_FragCoord.xy/u_r;float ar=u_r.x/u_r.y;vec2 p=vec2(uv.x*ar,uv.y);float t=u_t*.14;float f=0.;for(int i=0;i<7;i++){float fi=float(i);vec2 b=vec2((.5+sin(t*(.33+fi*.11)+fi*2.4)*.36)*ar,.5+cos(t*(.26+fi*.09)+fi*1.7)*.4);float rad=.075+.045*sin(fi*3.1+t*.6);f+=rad*rad/max(dot(p-b,p-b),1e-5);}vec2 m=vec2(u_m.x*ar,u_m.y);f+=.006/max(dot(p-m,p-m),1e-4);float cd=distance(uv,u_ck.xy);f+=exp(-cd*8.)*exp(-u_ck.z*2.)*.6;float body=smoothstep(.95,1.2,f);float rim=smoothstep(.55,.95,f)-body;vec3 col=u_c3*.13+u_c3*uv.y*.09;col=mix(col,u_c*.92,body);col+=u_c2*rim*.8;col+=u_c2*smoothstep(2.,3.6,f)*.3;col+=u_c2*u_au*.25*body;gl_FragColor=vec4(clamp(col,0.,1.),1.);}`},
{name:'Bokeh Drift',src:`void main(){vec2 uv=gl_FragCoord.xy/u_r;float ar=u_r.x/u_r.y;vec2 p=vec2(uv.x*ar,uv.y);vec3 col=u_c3*.09+mix(u_c3,u_c,uv.y)*.07;for(int L=0;L<3;L++){float fl=float(L);float sc=2.6+fl*1.9;float dir=(L==1)?-1.:1.;vec2 q=p*sc+vec2(u_t*(.05+fl*.03)*dir,sin(u_t*.04+fl*2.1)*.25);vec2 id=floor(q);vec2 f=fract(q)-.5;float rn=h(id+fl*31.7);vec2 off=(vec2(h(id+7.1),h(id+13.7))-.5)*.6;float d=length(f-off);float rad=.10+rn*.16;float tw=.35+.65*(.5+.5*sin(u_t*(.25+rn*.9)+rn*40.));float glow=exp(-pow(d/rad,2.)*3.5)*tw;vec3 bc=rn>.66?u_c:(rn>.33?u_c2:u_c3);col+=bc*glow*(.34-fl*.09);}float md=distance(uv,u_m);col+=u_c2*.09*exp(-md*md*6.);float cd=distance(uv,u_ck.xy);col+=sin(cd*30.-u_ck.z*7.)*exp(-cd*4.)*exp(-u_ck.z*2.2)*.13;col+=u_c2*u_au*.15;gl_FragColor=vec4(clamp(col,0.,1.),1.);}`},
];

const EXTRA = [
  {name:'Liquid Marble',group:'Organic',src:`void main(){
    vec2 uv=gl_FragCoord.xy/u_r;vec2 p=uv*vec2(u_r.x/u_r.y,1.)*2.;float t=u_t*.08;
    vec2 q=vec2(fbm(p+t),fbm(p+vec2(4.2,1.3)-t));
    float f=fbm(p+q*3.+vec2(t,-t));float veins=.5+.5*sin(f*24.+q.x*4.);
    vec3 c=mix(u_c3*.25,u_c,smoothstep(.1,.85,veins));c=mix(c,u_c2,pow(max(veins,0.),8.)*.85);
    gl_FragColor=vec4(c,1.);
  }`},
  {name:'Heat Haze',group:'Organic',src:`void main(){
    vec2 uv=gl_FragCoord.xy/u_r;vec2 p=uv*vec2(u_r.x/u_r.y,1.);float t=u_t*.13;
    float f=fbm(p*2.+vec2(0.,-t));float s=.5+.5*sin(uv.y*5.+f*6.-t);
    vec3 c=mix(u_c3,u_c,s);c=mix(c,u_c2,pow(s,3.)*.7);
    float glow=exp(-length(p-vec2(.5*u_r.x/u_r.y,.5))*2.);gl_FragColor=vec4(c*(.45+.55*glow),1.);
  }`},
  {name:'Topo Glow',group:'Organic',src:`void main(){
    vec2 uv=gl_FragCoord.xy/u_r;vec2 p=uv*vec2(u_r.x/u_r.y,1.);float t=u_t*.05;
    float v=fbm(p*2.+t)+.22*sin(p.x*3.+p.y*2.-t);
    float d=abs(fract(v*13.)-.5);float line=exp(-d*35.);
    vec3 c=mix(u_c,u_c2,.5+.5*sin(v*7.+t));gl_FragColor=vec4(u_c3*.09+c*(line*.9+exp(-d*7.)*.15),1.);
  }`},
  {name:'Northern Veil',group:'Organic',src:`void main(){
    vec2 uv=gl_FragCoord.xy/u_r;vec2 p=uv*vec2(u_r.x/u_r.y,1.);float t=u_t*.1;
    float f=fbm(vec2(p.x*3.+t,uv.y*.5));float band=.4+sin(p.x*2.+t)*.15+f*.22;
    float curtain=exp(-abs(uv.y-band)*7.)*(.35+.65*fbm(vec2(p.x*25.-t,uv.y*2.)));
    vec3 c=mix(u_c2,u_c,.5+.5*sin(p.x*2.+t));gl_FragColor=vec4(u_c3*.1+c*curtain,1.);
  }`},
  {name:'Tidal Bands',src:`void main(){
    vec2 uv=gl_FragCoord.xy/u_r;
    float t=u_t*.12;
    float x=uv.x*u_r.x/u_r.y;
    float height=uv.y+.16*sin(x*2.8+t)+.07*sin(x*5.1-t*.7);
    float phase=height*5.5;
    float band=fract(phase);
    float crest=smoothstep(.77,.99,band);
    float light=.5+.5*cos(phase*.84-.4);
    vec3 body=mix(u_c3,u_c,light*.82+.08);
    gl_FragColor=vec4(mix(body,u_c2,crest*.55),1.);
  }`},
  {name:'Light Ribbons',src:`void main(){
    vec2 uv=gl_FragCoord.xy/u_r;
    float x=uv.x*u_r.x/u_r.y;
    float t=u_t*.14;
    vec3 color=mix(u_c3*.18,u_c*.36,uv.y);
    for(int i=0;i<3;i++){
      float k=float(i);
      float arc=.3+.1*k+.27*sin(x*1.8+t*.6+k*.5)+.12*sin(x*3.5-t*.4+.4*k);
      float d=uv.y-arc;
      float ribbon=exp(-abs(d)*mix(10.,80.,step(0.,d)));
      color+=mix(u_c,u_c2,k*.42)*ribbon*.60;
    }
    gl_FragColor=vec4(color,1.);
  }`},
];

/* WebGL2-only scenes live in their own modules. */
export const MOTION_SCENES = [
  ...BASE, ...EXTRA,
  { name: 'Halftone Mono', stage: 'halftone', fixedPalette: true },
  { name: 'Dithered Saturn', stage: 'saturn', fixedPalette: true },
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
      for (const k of ['r', 'world', 'off', 't', 'm', 'c', 'c2', 'c3', 'au', 'ck']) loc[k] = gl.getUniformLocation(p, 'u_' + k);
      entry = { p, loc };
    } catch (err) { console.warn('Motion scene unavailable:', scene.name, err.message); }
    progs.set(scene.id, entry);
    return entry;
  }
  return {
    gl,
    /** world/offset in CSS px; colours as [r,g,b] 0..1. */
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
      gl.uniform1f(g.loc.au, 0);
      gl.uniform3f(g.loc.ck, click[0], click[1], click[2]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return true;
    },
  };
}
