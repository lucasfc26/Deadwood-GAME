import { LAYER_COUNT, LAYER_SCALE } from '../materials/layers';
import { LIGHTING } from '../materials/shaders';
import { BUTTE, NOISE } from '../stage/sky';

export const LAMPS = 8;
/** The tone curve of the baked art, so both views share one look. */
const TONE = LIGHTING.slice(LIGHTING.indexOf('/** Gran Turismo'), LIGHTING.indexOf('vec3 shadeAll('));
const HEAD = 'precision highp float; precision highp int; precision highp sampler2DShadow; precision highp sampler2DArray;\n';
const SKIN = `in vec4 aBone; in vec4 aWgt; uniform sampler2D uBones;
mat4 boneAt(int b){ int x=b*3; return transpose(mat4(texelFetch(uBones,ivec2(x,0),0),texelFetch(uBones,ivec2(x+1,0),0),texelFetch(uBones,ivec2(x+2,0),0),vec4(0.,0.,0.,1.))); }
`;

export interface LiveVariant { skin?: boolean; indoors?: boolean; ground?: boolean; glass?: boolean; grip?: boolean }

export const liveVertex = (v: LiveVariant): string => `${HEAD}
in vec3 position; in vec4 normal; in vec2 uv; in vec4 aCol; in vec4 aPar; ${v.skin ? SKIN : v.grip ? 'uniform mat4 uGrip;' : 'in vec4 aAt; in float aSize;'}
uniform mat4 uVP; uniform float uInflate;
out vec3 vP; out vec3 vN; out vec2 vUv; out vec3 vCol; flat out float vLayer; out vec4 vPar;
void main(){
  ${v.skin ? 'mat4 m=boneAt(int(aBone.x))*aWgt.x; if(aWgt.y>0.) m+=boneAt(int(aBone.y))*aWgt.y; if(aWgt.z>0.) m+=boneAt(int(aBone.z))*aWgt.z; vec3 p=(m*vec4(position,1.)).xyz, n=mat3(m)*normal.xyz;'
    : v.grip ? 'vec3 p=(uGrip*vec4(position,1.)).xyz, n=mat3(uGrip)*normal.xyz;' : 'float c=cos(aAt.w), s=sin(aAt.w); vec3 q=position*aSize; vec3 p=vec3(c*q.x+s*q.z,q.y,c*q.z-s*q.x)+aAt.xyz, n=vec3(c*normal.x+s*normal.z,normal.y,c*normal.z-s*normal.x);'}
  n=normalize(n); p+=n*uInflate; vP=p; vN=n; vUv=uv; vCol=aCol.rgb; vLayer=floor(aCol.a*255.+.5); vPar=aPar; gl_Position=uVP*vec4(p,1.);
}`;

/** One sun with a shadow map drawn once, the open sky seen from above, and the nearest lamps. */
const LIGHT = (v: LiveVariant): string => `
uniform vec3 uEye; uniform vec3 uSun; uniform vec3 uSunCol; uniform mat4 uSunMat; uniform sampler2DShadow uShadow; uniform mat4 uTopMat; uniform sampler2DShadow uTop;
uniform vec3 uAmbient; uniform vec4 uMe; uniform vec4 uFog; uniform vec3 uFogCol; uniform float uFlash; uniform float uNight;
uniform vec4 uLamp[${LAMPS}]; uniform vec3 uLampCol[${LAMPS}]; uniform int uLamps;
${TONE}
float sunAt(vec3 p,vec3 n){ vec3 q=(uSunMat*vec4(p+n*.05,1.)).xyz; if(q.x<0.||q.y<0.||q.x>1.||q.y>1.) return 1.; q.z-=.0009; vec2 t=.8/vec2(textureSize(uShadow,0));
  return (texture(uShadow,q)+texture(uShadow,q+vec3(t.x,t.y*.4,0.))+texture(uShadow,q+vec3(-t.x*.4,t.y,0.))+texture(uShadow,q+vec3(-t.x,-t.y*.4,0.))+texture(uShadow,q+vec3(t.x*.4,-t.y,0.)))*.2; }
float skyAt(vec3 p,vec3 n){ vec3 q=(uTopMat*vec4(p+n*.3+vec3(0.,.12,0.),1.)).xyz; if(q.x<0.||q.y<0.||q.x>1.||q.y>1.) return 1.; vec2 t=vec2(uTopMat[0][0],uTopMat[2][1])*.42;
  return (texture(uTop,q+vec3(t.x,t.y*.3,0.))+texture(uTop,q+vec3(-t.x*.3,t.y,0.))+texture(uTop,q+vec3(-t.x,-t.y*.3,0.))+texture(uTop,q+vec3(t.x*.3,-t.y,0.)))*.25; }
vec3 shade(vec3 alb,vec3 N,vec3 V,vec4 par,vec3 p){
  float nl=dot(N,uSun), sun=nl>-.1?smoothstep(-.1,.95,nl)*sunAt(p,N):0.;
  ${v.indoors ? 'vec3 amb=mix(vec3(.62,.46,.34),vec3(1.02,.90,.80),N.y*.4+.6)*(.82+.18*dot(N,vec3(.45,0.,.6)));'
    : 'float sky=skyAt(p,N); vec3 amb=mix(vec3(.66,.46,.32),vec3(.98,.98,1.14),N.y*.5+.5)*mix(.34,1.,sky)*(.9+.1*N.x);'}
  vec3 lit=(uSunCol*sun*${v.indoors ? '.8' : '1.'}+amb)*uAmbient; ${v.indoors ? '' : 'lit+=vec3(.7,.8,1.1)*uFlash*(.4+.6*max(N.y,0.));'}
  vec3 H=normalize(uSun+V); float g=mix(6.,140.,par.y*par.y); vec3 spec=uSunCol*sun*uAmbient*pow(max(dot(N,H),0.),g)*(g+8.)/44.;
  for(int i=0;i<uLamps;i++){ vec3 L=uLamp[i].xyz-p; float d=length(L), r=uLamp[i].w; if(d>=r) continue; L/=max(d,.001); float f=1.-d/r; f*=f; float k=(dot(N,L)*.5+.5); lit+=uLampCol[i]*f*k*k*1.5; spec+=uLampCol[i]*f*pow(max(dot(N,normalize(L+V)),0.),g)*(g+8.)/60.; }
  vec3 f0=mix(vec3(par.x*.35),alb,par.w); float fr=pow(1.-max(dot(N,V),0.),4.);
  vec3 col=alb*lit*mix(1.,.5,par.w)+spec*f0+(f0+fr*par.x*.2)*uAmbient*mix(par.y*.4,.9,par.w)*.6;
  return mix(col,alb*2.2,par.z);
}
vec3 finish(vec3 col,vec3 p){
  float far=distance(p.xz,uMe.xy); col*=mix(1.,.16,smoothstep(uMe.z*.8,uMe.z*1.9,far)*uMe.w);
  float d=distance(p,uEye), f=1.-exp(-pow(d*uFog.x,uFog.y)); col=mix(col,uFogCol,clamp(f,0.,1.)); return toSrgb(gt(col*.84)); }
`;

export const liveFragment = (v: LiveVariant): string => `${HEAD}
uniform sampler2DArray uTex; uniform sampler2D uDecal; uniform vec4 uTint; uniform float uAlpha; uniform float uGlass;
in vec3 vP; in vec3 vN; in vec2 vUv; in vec3 vCol; flat in float vLayer; in vec4 vPar; out vec4 o;
const float SCALE[${LAYER_COUNT}]=float[](${LAYER_SCALE.map((s) => s.toFixed(3)).join(',')});
${LIGHT(v)}
void main(){
  vec3 V=normalize(uEye-vP), Ng=normalize(cross(dFdx(vP),dFdy(vP))); if(dot(Ng,V)<0.) Ng=-Ng; vec3 N=normalize(vN); if(dot(N,Ng)<-.05) N=-N;
  vec3 c=vCol; float a=1.; int layer=int(vLayer+.5);
  if(layer==255){ vec4 d=texture(uDecal,vUv); if(d.a<.02) discard; c*=d.rgb; a=d.a; } else c*=texture(uTex,vec3(vUv*SCALE[layer],vLayer)).rgb*2.;
  vec3 col=shade(mix(toLin(clamp(c,0.,1.)),uTint.rgb,uTint.a),N,V,vPar,vP);
  ${v.glass ? 'col+=vec3(1.25,.72,.30)*uGlass*(.55+.45*toLin(clamp(c,0.,1.)).r);' : ''}
  o=vec4(finish(col,vP),a*uAlpha);
}`;

export const groundLiveVertex = `${HEAD} in vec3 position; uniform mat4 uVP; out vec3 vP; void main(){ vP=position; gl_Position=uVP*vec4(position,1.); }`;
/** The painting of the baker, taken once as a picture; close to the eye a finer grain takes over. */
export const groundLiveFragment = `${HEAD}
uniform sampler2DArray uTex; uniform sampler2D uPicture; uniform sampler2D uDesert; uniform vec4 uArea; uniform float uSnow; in vec3 vP; out vec4 o;
${LIGHT({})}
void main(){
  vec2 p=vP.xz, q=(p-uArea.xy)/uArea.zw, e=min(q,1.-q)*uArea.zw; vec3 far=texture(uDesert,p/8.).rgb;
  vec3 c=mix(far,texture(uPicture,q).rgb,smoothstep(.0,1.2,min(e.x,e.y)));
  float d=distance(vP,uEye); if(d<14.){ vec4 t=texture(uTex,vec3(p*1.7,1.)); c*=mix(1.,.72+t.g*.56,(1.-d/14.)*.8); }
  vec3 alb=mix(toLin(c),vec3(.82,.87,.95),uSnow*.75);
  o=vec4(finish(shade(alb,vec3(0.,1.,0.),normalize(uEye-vP),vec4(.05,.1,0.,0.),vP),vP),1.);
}`;

export const casterVertex = `${HEAD} in vec3 position; in vec4 aAt; in float aSize; uniform mat4 uVP;
void main(){ float c=cos(aAt.w), s=sin(aAt.w); vec3 q=position*aSize; gl_Position=uVP*vec4(vec3(c*q.x+s*q.z,q.y,c*q.z-s*q.x)+aAt.xyz,1.); }`;
export const casterFragment = `${HEAD} out vec4 o; void main(){ o=vec4(1.); }`;

/** Drawn last, at the far end of the depth range: only where nothing else is. */
export const skyVertex = `${HEAD} in vec3 position; uniform vec3 uRight; uniform vec3 uUp; uniform vec3 uFront; out vec3 vD; void main(){ vD=uFront+uRight*position.x+uUp*position.y; gl_Position=vec4(position.xy,1.,1.); }`;
export const skyFragment = `${HEAD}
in vec3 vD; out vec4 o; uniform vec3 uSun; uniform vec3 uTint; uniform vec3 uFogCol; uniform float uNight; uniform float uT; uniform float uVeil; uniform float uFlash;
${NOISE}
${BUTTE}
${TONE}
void main(){
  vec3 d=normalize(vD); float y=max(d.y,0.), s=max(dot(d,uSun),0.), a=atan(d.x,-d.z);
  vec3 day=mix(vec3(.98,.80,.58),vec3(.62,.72,.80),smoothstep(0.,.22,y)); day=mix(day,vec3(.25,.45,.72),smoothstep(.15,.8,y));
  vec3 night=mix(vec3(.10,.12,.24),vec3(.015,.022,.07),smoothstep(0.,.5,y)); vec3 c=mix(day*uTint,night,uNight);
  vec2 q=vec2(d.x,d.z)/(y+.12)*.55+uT*.004; float n=fbm(q), m=smoothstep(.46,.72,n)*smoothstep(.02,.2,y); c=mix(c,mix(vec3(1.,.93,.84)*uTint,vec3(.13,.15,.25),uNight)*(.75+.5*n),m*.75);
  c+=vec3(1.,.8,.5)*(pow(s,60.)*.25+pow(s,900.)*2.)*(1.-uNight)*(1.-uVeil)*uTint;
  if(uNight>.05){ vec3 moon=normalize(vec3(.5,.55,-.65)); float k=dot(d,moon); c+=vec3(.75,.82,1.)*(smoothstep(.9992,.9995,k)*.9+pow(max(k,0.),180.)*.12)*uNight*(1.-m*.7);
    vec3 g=floor(d*170.); float st=h1(g.xy+g.z*17.3); vec3 f=fract(d*170.)-.5; c+=vec3(.9,.93,1.)*step(.9965,st)*smoothstep(.3,.0,length(f))*(.6+.4*sin(uT*2.+st*900.))*uNight*(1.-m)*smoothstep(.02,.2,y); }
  for(int i=0;i<3;i++){ float k=float(i), sc=2.6-k*.55, x=a*sc+k*7.3+2.2, h=(.085-.018*k)*butte(x,k*11.+2.,.62+.1*k)+.008; float g=smoothstep(h+.0012,h-.0012,d.y); vec3 rock=mix(vec3(.62,.36,.26)*uTint,vec3(.05,.05,.11),uNight); c=mix(c,mix(rock,uFogCol,.75-.2*k),g); }
  c=mix(c,uFogCol,max(uVeil,smoothstep(.035,-.01,d.y))); c+=vec3(.5,.6,.9)*uFlash*.6;
  o=vec4(toSrgb(gt(c*.9)),1.);
}`;

/** `aWhat`: shape, 1 = glows, 1 = lies flat, turn. `aEnd`: the other end of a line, or w = 0. */
export const spriteVertex = `${HEAD} in vec3 position; in vec4 aPos; in vec4 aCol; in vec4 aWhat; in vec4 aEnd; uniform mat4 uVP; uniform vec3 uEye; uniform vec3 uRight; uniform vec3 uUp; out vec2 vQ; out vec4 vCol; flat out vec2 vWhat; out float vD;
void main(){ vec2 q=position.xy; vQ=q; vCol=aCol; vWhat=aWhat.xy; float c=cos(aWhat.w), s=sin(aWhat.w); vec3 p;
  if(aEnd.w>0.){ vec3 a=aPos.xyz, b=aEnd.xyz, l=b-a; vec3 side=normalize(cross(l,uEye-a)+1e-6); p=mix(a,b,q.y*.5+.5)+side*q.x*aPos.w; }
  else { vec2 r=vec2(c*q.x-s*q.y,s*q.x+c*q.y)*aPos.w; p=aPos.xyz+(aWhat.z>.5?vec3(r.x,0.,-r.y):uRight*r.x+uUp*r.y); }
  vD=distance(p,uEye); gl_Position=uVP*vec4(p,1.); }`;
export const spriteFragment = `${HEAD} in vec2 vQ; in vec4 vCol; flat in vec2 vWhat; in float vD; out vec4 o; uniform vec4 uFog; uniform vec3 uFogCol;
${NOISE}
${TONE}
void main(){ float r=length(vQ), a; int k=int(vWhat.x+.5); vec3 c=toLin(vCol.rgb);
  if(k==0) a=pow(max(1.-r,0.),1.6);
  else if(k==1) a=smoothstep(1.,.25,r+(fbm(vQ*2.2+vCol.a*3.)-.45)*.7);
  else if(k==2){ float w=(1.-vQ.y)*.5; a=smoothstep(.0,.35,(.62*sqrt(max(w,0.))*smoothstep(-1.,-.72,vQ.y))-abs(vQ.x+(vn(vec2(vQ.y*3.,vCol.a*40.))-.5)*.35)); c=mix(c,vec3(1.,.85,.4),a*a*.8); }
  else if(k==3) a=smoothstep(1.,.2,r);
  else if(k==4) a=smoothstep(.0,.06,.12-abs(r-.86));
  else if(k==5) a=max(smoothstep(1.,.8,length((vQ-vec2(0.,.28))*vec2(2.6,1.6))),smoothstep(1.,.8,length((vQ+vec2(0.,.62))*vec2(3.1,3.2))));
  else if(k==6) a=smoothstep(1.,.0,r);
  else a=smoothstep(1.,.7,max(abs(vQ.x),abs(vQ.y)));
  a*=vCol.a; if(a<.004) discard; float f=1.-exp(-pow(vD*uFog.x,uFog.y)); c=mix(c,uFogCol,f*(1.-vWhat.y)); a*=1.-f*vWhat.y*.7; o=vec4(toSrgb(c)*a,vWhat.y>.5?0.:a); }`;
