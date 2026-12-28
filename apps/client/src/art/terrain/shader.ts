import { LIGHTING, STATIC_AMBIENT, shaderHead, type ShaderVariant } from '../materials/shaders';
import { TEX } from '../materials/layers';

const V: ShaderVariant = { skin: false, views: STATIC_AMBIENT + 1, grid: false };
export const groundVertex = `${shaderHead(V)}
in vec3 position; uniform mat4 uVP; out vec3 vP;
void main(){ vP=position; gl_Position=uVP*vec4(position,1.); }`;

/**
 * One continuous painting over the whole town: the terrain ids of the four nearest tiles are blended with noisy,
 * height-aware weights, so no tile edge is ever straight. Outside the map everything settles into a desert that
 * repeats every 8 units, which lets one shared picture continue it for ever.
 */
export const groundFragment = `${shaderHead(V)}
uniform sampler2DArray uTex; uniform sampler2D uMap; uniform sampler2D uPaint; uniform vec2 uSize;
in vec3 vP; out vec4 o;
${LIGHTING}
float h1(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ return vn(p)*.5+vn(p*2.03+3.1)*.25+vn(p*4.1+7.7)*.15+vn(p*8.3+1.3)*.1; }
vec4 T(int l,vec2 q){ return texture(uTex,vec3(q,float(l))); }
int idAt(vec2 t){ return int(texelFetch(uMap,ivec2(clamp(t,vec2(0.),uSize-1.)),0).r*255.+.5); }
/** rgb: albedo in sRGB, a: height 0..1 */
vec4 ground(int id,vec2 p,float m,float m2){
  float crack=smoothstep(.54,.74,m2); // dry cracks only show in patches
  if(id==1){ vec4 t=T(${TEX.dirt},p*.25); return vec4(mix(vec3(.60,.425,.29),vec3(.685,.50,.345),m)*mix(vec3(1.),t.rgb*2.,.12+.42*crack)*mix(vec3(1.),T(${TEX.sand},p*.5).rgb*2.,.6),mix(.5,t.a,.15+.4*crack)); }
  if(id==2||id==5){ vec4 t=T(${TEX.dirt},p*.25+.37); vec4 g=T(${TEX.sand},p*.5); return vec4(mix(vec3(.67,.51,.37),vec3(.74,.585,.44),m)*mix(vec3(1.),t.rgb*2.,.05+.08*crack)*mix(vec3(1.),g.rgb*2.,.75),mix(.35,t.a*.7,.1+.1*crack)); }
  if(id==3){ vec4 t=T(${TEX.grass},p*.375), s=T(${TEX.dirt},p*.25); float k=smoothstep(.34,.62,m2*.75+t.a*.35); return vec4(mix(vec3(.63,.48,.32)*s.rgb*2.,mix(vec3(.40,.375,.24),vec3(.50,.44,.285),m)*t.rgb*2.,k),mix(s.a*.6,t.a,k)); }
  if(id==4){ vec4 t=T(${TEX.rock},p*.25), s=T(${TEX.sand},p*.25); float k=smoothstep(.42,.6,t.a*.7+m2*.4); return vec4(mix(vec3(.67,.49,.335)*s.rgb*2.,mix(vec3(.585,.445,.34),vec3(.665,.52,.405),m)*t.rgb*2.,k),mix(s.a*.5,.35+.65*t.a,k)); }
  if(id==6||id==7){ vec4 t=T(${TEX.gravel},p*.5); return vec4(mix(vec3(.60,.52,.44),vec3(.69,.61,.52),m)*t.rgb*2.,.25+.75*t.a); }
  if(id==8){ vec4 t=T(${TEX.dirt},p*.25); return vec4(mix(vec3(.42,.295,.20),vec3(.50,.36,.245),m)*t.rgb*2.,t.a*.5); }
  vec4 t=T(${TEX.sand},p*.25), u=T(${TEX.sand},vec2(-p.y,p.x)*.125+.2); return vec4(mix(vec3(.695,.515,.35),vec3(.765,.59,.415),m)*mix(t.rgb,u.rgb,.4)*2.,t.a*.7);
}
/** Texture that gives a terrain its relief: layer and scale. */
vec2 reliefOf(int id){ return id==2||id==5?vec2(float(${TEX.sand}),.5):id==1||id==8?vec2(float(${TEX.dirt}),.25):id==3?vec2(float(${TEX.grass}),.375):id==4?vec2(float(${TEX.rock}),.25):id==6||id==7?vec2(float(${TEX.gravel}),.5):vec2(float(${TEX.sand}),.25); }
void main(){
  vec2 p=vP.xz; vec2 dOut=max(-p,p-uSize); float far=max(dOut.x,dOut.y);
  float wild=smoothstep(2.4,.6,far); // 0 = pure repeating desert
  float m=mix(.5,smoothstep(.2,.8,fbm(p*.23)),wild), m2=mix(.5,fbm(p*.62+11.),wild);
  vec2 q=p+(vec2(fbm(p*.9),fbm(p*.9+31.))-.5)*1.25+(vec2(vn(p*4.5),vn(p*4.5+9.))-.5)*.34;
  vec2 g=q-.5, i=floor(g), f=smoothstep(.12,.88,fract(g));
  float w[4]; w[0]=(1.-f.x)*(1.-f.y); w[1]=f.x*(1.-f.y); w[2]=(1.-f.x)*f.y; w[3]=f.x*f.y;
  vec4 s[4]; float top=0.; int last=-1, main_=0; vec4 cur=vec4(0.);
  for(int k=0;k<4;k++){ int id=idAt(i+vec2(k&1,k>>1)); if(id!=last){ cur=ground(id,p,m,m2); last=id; } s[k]=cur; float v=w[k]>.001?w[k]*1.5+s[k].a*.55:0.; w[k]=v; if(v>top){ top=v; main_=id; } }
  vec3 c=vec3(0.); float tw=0.; for(int k=0;k<4;k++){ float b=max(w[k]-top+.28,0.); c+=s[k].rgb*b; tw+=b; } c/=tw;
  vec4 des=ground(0,p,.5,.5); float e=smoothstep(-1.4,1.9,far+(fbm(p*.7)-.5)*2.6*wild); c=mix(c,des.rgb,e);
  vec4 pt=texture(uPaint,p/uSize); vec3 paint=mix(pt.rgb*2.,vec3(1.),smoothstep(-.4,.2,far));
  c*=paint;
  c*=mix(1.,.90+.2*fbm(p*.11+5.),wild);
  vec3 dx=dFdx(vP), dy=dFdy(vP); vec3 N=vec3(0.,1.,0.); // relief from the blended height
  vec2 px=dFdx(p), py=dFdy(p); vec2 rl=reliefOf(e>.5?0:main_); int L=int(rl.x+.5); float k0=T(L,p*rl.y).a; float amp=main_==4?1.:main_==6||main_==7?.9:main_==3?.7:main_==1||main_==8?.12+.45*smoothstep(.54,.74,m2):.5;
  float inn=1.-smoothstep(-.4,.2,far); vec3 lum=vec3(.55); float p0=dot(texture(uPaint,p/uSize).rgb,lum); float hx=(T(L,(p+px)*rl.y).a-k0)*amp+(dot(texture(uPaint,(p+px)/uSize).rgb,lum)-p0)*inn, hy=(T(L,(p+py)*rl.y).a-k0)*amp+(dot(texture(uPaint,(p+py)/uSize).rgb,lum)-p0)*inn; vec3 r1=cross(dy,N), r2=cross(N,dx); float det=dot(dx,r1); vec3 nn=abs(det)*N-.05*sign(det)*(hx*r1+hy*r2); N=normalize(nn);
  vec3 col=shadeAll(toLin(clamp(c,0.,1.)),N,vec3(0.,1.,0.),uEye.w>0.?normalize(uEye.xyz-vP):uEye.xyz,vec4(.05,.1,0.,0.),vP,0);
  o=vec4(finish(col,vP),1.);
}`;
