import { LAYER_COUNT, LAYER_SCALE } from './layers';

/** Sky directions sampled for soft ambient occlusion; view 0 is always the key light. */
export const STATIC_AMBIENT = 16;
export const SKIN_AMBIENT = 8;
/** Poses drawn per batch of the character baker. */
export const MAX_POSES = 48;
export const MAX_BONES = 48;

const SKIN_VERTEX = /* glsl */ `
in vec4 aBone; in vec4 aWgt;
uniform sampler2D uBones; uniform int uCount; uniform float uRow[MAX_POSES]; uniform vec4 uCell[MAX_POSES];
mat4 boneAt(int b,int row){ int x=b*3; vec4 r0=texelFetch(uBones,ivec2(x,row),0), r1=texelFetch(uBones,ivec2(x+1,row),0), r2=texelFetch(uBones,ivec2(x+2,row),0);
  return transpose(mat4(r0,r1,r2,vec4(0.,0.,0.,1.))); }
mat4 skinMat(int row){ mat4 m=boneAt(int(aBone.x),row)*aWgt.x; if(aWgt.y>0.) m+=boneAt(int(aBone.y),row)*aWgt.y; if(aWgt.z>0.) m+=boneAt(int(aBone.z),row)*aWgt.z; return m; }
`;

/** `grid`: one shadow tile per pose and view (batch baking); otherwise one tile per view (`uTile`). */
export interface ShaderVariant { skin: boolean; views: number; grid: boolean }
const head = ({ skin, views, grid }: ShaderVariant): string => `precision highp float; precision highp int; precision highp sampler2DShadow; precision highp sampler2DArray;
#define VIEWS ${views}
#define NAMB ${views - 1}
#define MAX_POSES ${MAX_POSES}
${skin ? '#define SKIN' : ''}
${grid ? '#define TILE_GRID' : ''}
`;

export const litVertex = (v: ShaderVariant): string => `${head(v)}
in vec3 position; in vec4 normal; in vec2 uv; in vec4 aCol; in vec4 aPar;
uniform mat4 modelMatrix; uniform mat4 uVP; uniform float uInflate;
out vec3 vP; out vec3 vN; centroid out vec3 vPc; centroid out vec3 vNc; out vec2 vUv; out vec3 vCol; flat out float vLayer; out vec4 vPar; flat out int vInst;
${v.skin ? SKIN_VERTEX : ''}
void main(){
  #ifdef SKIN
    int row=int(uRow[gl_InstanceID]); mat4 m=modelMatrix*skinMat(row); vInst=gl_InstanceID;
  #else
    mat4 m=modelMatrix; vInst=0;
  #endif
  vec4 w=m*vec4(position,1.); vec3 n=normalize(mat3(m)*normal.xyz); w.xyz+=n*uInflate;
  vP=w.xyz; vN=n; vPc=vP; vNc=n; vUv=uv; vCol=aCol.rgb; vLayer=floor(aCol.a*255.+.5); vPar=aPar;
  gl_Position=uVP*w;
  #ifdef SKIN
    vec4 c=uCell[gl_InstanceID]; gl_Position.xy=gl_Position.xy*c.xy+c.zw*gl_Position.w;
  #endif
}`;

export const depthVertex = (v: ShaderVariant): string => `${head(v)}
in vec3 position; in vec4 aPar;
uniform mat4 modelMatrix; uniform mat4 uL[VIEWS]; uniform vec4 uTile[VIEWS]; uniform vec4 uGrid;
out vec2 vQ;
${v.skin ? SKIN_VERTEX : ''}
void main(){
  #ifdef SKIN
    int inst=gl_InstanceID%uCount; int view=gl_InstanceID/uCount; mat4 m=modelMatrix*skinMat(int(uRow[inst]));
  #else
    int view=gl_InstanceID; mat4 m=modelMatrix;
  #endif
  vec3 q=(uL[view]*(m*vec4(position,1.))).xyz; vQ=q.xy;
  #ifdef TILE_GRID
    float id=float(inst*VIEWS+view); vec2 cell=vec2(mod(id,uGrid.x),floor(id/uGrid.x)); vec2 p=(cell+q.xy)*uGrid.zw;
  #else
    vec2 p=uTile[view].xy+q.xy*uTile[view].zw;
  #endif
  gl_Position=vec4(p*2.-1.,max(q.z*2.-1.,-1.),1.);
}`;

export const depthFragment = `precision highp float; in vec2 vQ; out vec4 o;
void main(){ if(vQ.x<0.||vQ.y<0.||vQ.x>1.||vQ.y>1.) discard; o=vec4(1.); }`;

const LIGHTING = /* glsl */ `
uniform sampler2DShadow uShadow; uniform mat4 uL[VIEWS]; uniform vec4 uTile[VIEWS]; uniform vec4 uGrid; uniform float uTexel[VIEWS];
uniform vec3 uDir[VIEWS]; uniform vec3 uCol[VIEWS]; uniform vec3 uFillDir; uniform vec3 uFill; uniform vec3 uBounce; uniform vec4 uEye; uniform vec3 uRim; uniform float uExposure;
uniform float uSoft; uniform vec4 uFog; uniform vec3 uFogCol; uniform float uAmbFloor;
vec2 tileUv(int view,vec2 q,int inst){
  q=clamp(q,.004,.996);
  #ifdef TILE_GRID
    float id=float(inst*VIEWS+view); vec2 cell=vec2(mod(id,uGrid.x),floor(id/uGrid.x)); return (cell+q)*uGrid.zw;
  #else
    return uTile[view].xy+q*uTile[view].zw;
  #endif
}
const vec2 DISK[12]=vec2[](vec2(-.326,-.406),vec2(-.840,-.074),vec2(-.696,.457),vec2(-.203,.621),vec2(.962,-.195),vec2(.473,-.480),vec2(.519,.767),vec2(.185,-.893),vec2(.507,.064),vec2(.896,.412),vec2(-.322,-.933),vec2(-.792,-.598));
float keyShadow(vec3 p,vec3 n,int inst){
  vec3 q=(uL[0]*vec4(p+n*uTexel[0]*1.8,1.)).xyz; vec2 r=vec2(uSoft)*vec2(length(vec3(uL[0][0][0],uL[0][1][0],uL[0][2][0])),length(vec3(uL[0][0][1],uL[0][1][1],uL[0][2][1])));
  float s=0.; for(int i=0;i<12;i++) s+=texture(uShadow,vec3(tileUv(0,q.xy+DISK[i]*r,inst),q.z-.0006)); return s/12.;
}
vec4 ambient(vec3 p,vec3 n,vec3 ng,int inst){
  vec3 sum=vec3(0.); float vis=0., tot=0.;
  for(int i=1;i<VIEWS;i++){ float nl=max(dot(n,uDir[i])*.82+.18,0.); vec3 q=(uL[i]*vec4(p+ng*uTexel[i]*1.6,1.)).xyz; float s=texture(uShadow,vec3(tileUv(i,q.xy,inst),q.z-.002)); sum+=uCol[i]*nl*mix(uAmbFloor,1.,s); vis+=s*nl; tot+=nl; }
  return vec4(sum,vis/max(tot,.001));
}
/** Gran Turismo curve: linear mid-tones keep the palette honest, soft shoulder for the highlights. */
vec3 gt(vec3 x){ const float P=1., a=1., m=.24, l=.42, c=1.22, b=0.; float l0=((P-m)*l)/a; float S0=m+l0, S1=m+a*l0; float C2=(a*P)/(P-S1); float CP=-C2/P;
  vec3 w0=1.-smoothstep(vec3(0.),vec3(m),x), w2=step(vec3(m+l0),x), w1=1.-w0-w2; vec3 T=m*pow(x/m,vec3(c))+b, S=P-(P-S1)*exp(CP*(x-S0)), L=m+a*(x-m); return T*w0+L*w1+S*w2; }
vec3 toSrgb(vec3 c){ return mix(c*12.92,1.055*pow(max(c,vec3(0.)),vec3(1./2.4))-.055,step(.0031308,c)); }
vec3 toLin(vec3 c){ return mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(.04045,c)); }
vec3 shadeAll(vec3 alb,vec3 N,vec3 Ng,vec3 V,vec4 par,vec3 p,int inst){
  float nl=dot(N,uDir[0]); float key=smoothstep(-.10,.95,nl)*.95; float sh=nl>-.12?keyShadow(p,Ng,inst):0.; key*=sh;
  vec4 amb=ambient(p,N,Ng,inst); float metal=par.w;
  float up=.5-.5*N.y; vec3 bounce=uBounce*up*(.35+.65*amb.a); float fill=pow(max(dot(N,uFillDir)*.6+.4,0.),1.5);
  vec3 lit=uCol[0]*key+amb.rgb+bounce+uFill*fill*(.35+.65*amb.a);
  vec3 col=alb*lit*mix(1.,.45,metal);
  vec3 H=normalize(uDir[0]+V); float g=mix(6.,160.,par.y*par.y); float sp=pow(max(dot(N,H),0.),g)*(g+8.)/40.;
  vec3 f0=mix(vec3(par.x*.35),alb,metal); float fr=pow(1.-max(dot(N,V),0.),4.);
  col+=f0*sp*uCol[0]*sh*.9;
  vec3 R=reflect(-V,N); float hz=smoothstep(-.25,.35,R.y); vec3 env=mix(uBounce*1.3,uCol[1]*float(NAMB)*.55+uFill,hz)+uCol[0]*.45*smoothstep(.55,.95,dot(R,uDir[0]));
  col+=env*(f0+fr*par.x*.25)*(.25+.75*amb.a)*mix(par.y*.5,1.,metal);
  col+=alb*uRim*pow(1.-max(dot(N,V),0.),2.5)*(.3+.7*max(dot(N,normalize(vec3(-.6,.7,-.45))),0.))*amb.a;
  return mix(col,alb*2.4,par.z);
}
vec3 finish(vec3 col,vec3 p){ if(uFog.x>0.){ float d=length(p-uEye.xyz); float f=1.-exp(-pow(d*uFog.x,1.6)); f=clamp(f*exp(-max(p.y-uFog.z,0.)*uFog.y),0.,1.); col=mix(col,uFogCol,f); } return toSrgb(gt(col*uExposure)); }
`;

export const litFragment = (v: ShaderVariant): string => `${head(v)}
uniform sampler2DArray uTex; uniform sampler2D uDecal; uniform vec4 uTint; uniform float uFlatten;
in vec3 vP; in vec3 vN; centroid in vec3 vPc; centroid in vec3 vNc; in vec2 vUv; in vec3 vCol; flat in float vLayer; in vec4 vPar; flat in int vInst;
out vec4 o;
const float SCALE[${LAYER_COUNT}]=float[](${LAYER_SCALE.map((v) => v.toFixed(3)).join(',')});
${LIGHTING}
void main(){
  vec3 dx=dFdx(vP), dy=dFdy(vP); vec3 V=uEye.w>0.?normalize(uEye.xyz-vP):uEye.xyz;
  vec3 Ng=normalize(cross(dx,dy)); if(dot(Ng,V)<0.) Ng=-Ng; vec3 N=normalize(vNc); if(dot(N,Ng)<-.05) N=-N;
  vec3 c=vCol; vec2 bump=vec2(0.); int layer=int(vLayer+.5); float alpha=1.;
  if(layer==255){ vec4 d=texture(uDecal,vUv); if(d.a<.02) discard; c=c*d.rgb; alpha=d.a; }
  else { vec2 q=vUv*SCALE[layer]; vec4 t=texture(uTex,vec3(q,vLayer)); c*=t.rgb*2.; bump=vec2(texture(uTex,vec3(q+dFdx(q),vLayer)).a,texture(uTex,vec3(q+dFdy(q),vLayer)).a)-t.a; }
  if(bump!=vec2(0.)){ vec3 r1=cross(dy,N), r2=cross(N,dx); float det=dot(dx,r1); vec3 gr=sign(det)*(bump.x*r1+bump.y*r2); float k=layer==9?.05:layer==12?.05:layer==20||layer==0||layer==2?.0:layer==3||layer==21?.014:.028; vec3 nn=abs(det)*N-k*gr; if(dot(nn,nn)>1e-18) N=normalize(nn); }
  vec3 alb=toLin(clamp(c,0.,1.)); if(uTint.a>0.) alb=mix(alb,uTint.rgb,uTint.a);
  vec3 col=shadeAll(alb,N,normalize(mix(Ng,normalize(vNc)*sign(dot(vNc,Ng)+1e-4),.5)),V,vPar,vPc,vInst);
  o=vec4(finish(col,vP),alpha);
}`;

/** Additive night glow: vertex colour times a radial or edge falloff carried in uv. */
export const glowVertex = `precision highp float; in vec3 position; in vec2 uv; in vec4 aCol; in vec4 aPar; uniform mat4 modelMatrix, uVP; out vec2 vUv; out vec3 vCol; out vec4 vPar;
void main(){ vUv=uv; vCol=aCol.rgb; vPar=aPar; gl_Position=uVP*modelMatrix*vec4(position,1.); }`;
export const glowFragment = `precision highp float; in vec2 vUv; in vec3 vCol; in vec4 vPar; out vec4 o;
void main(){ float r=length(vUv); float a=vPar.x>.5?pow(clamp(1.-r,0.,1.),2.2):1.; a*=vPar.y; o=vec4(vCol*a,a); }`;

export const blitVertex = `precision highp float; in vec3 position; out vec2 vUv; void main(){ vUv=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }`;
/** `uSharp` counters the slight softness of downsampling; it works on premultiplied colour so edges stay clean. */
export const blitFragment = `precision highp float; uniform sampler2D uSrc; uniform vec2 uPx; uniform float uSharp; in vec2 vUv; out vec4 o;
void main(){ vec4 c=texture(uSrc,vUv); if(uSharp>0.){ vec4 b=(texture(uSrc,vUv+vec2(uPx.x,0.))+texture(uSrc,vUv-vec2(uPx.x,0.))+texture(uSrc,vUv+vec2(0.,uPx.y))+texture(uSrc,vUv-vec2(0.,uPx.y)))*.25; c.rgb=clamp(c.rgb+(c.rgb-b.rgb)*uSharp,vec3(0.),vec3(c.a)); } o=c; }`;

export { LIGHTING, head as shaderHead };
