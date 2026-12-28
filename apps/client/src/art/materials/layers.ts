/** Layers of the shared detail texture array. rgb modulates the vertex colour (0.5 = neutral), alpha is height. */
export const TEX = {
  flat: 0, wood: 1, cloth: 2, leather: 3, metal: 4, sand: 5, dirt: 6, grass: 7, gravel: 8, rock: 9, masonry: 10, brick: 11,
  shingle: 12, plaster: 13, paperStripe: 14, paperDamask: 15, checker: 16, carpet: 17, hay: 18, hair: 19, skin: 20, felt: 21, bark: 22, plaid: 23, stripes: 24, pinstripe: 25, scales: 26, painted: 27,
  /** Sampled from the decal canvas (signs, posters, fabric prints) instead of the array. */
  decal: 255,
} as const;
export type TexLayer = (typeof TEX)[keyof typeof TEX];
export const LAYER_COUNT = 28;
export const LAYER_SIZE = 512;
/** Repeats per world unit of each layer. */
export const LAYER_SCALE: readonly number[] = [
  0.25, 0.5, 1.6, 1.4, 0.7, 0.2, 0.2, 0.3, 0.45, 0.35, 0.42, 0.7, 0.42, 0.3, 0.8, 0.8, 0.5, 0.33, 0.8, 1.2, 1, 1.2, 0.8, 1, 1, 1, 1, 0.5,
];

/** Everything is tileable: every lattice wraps at `per`. */
export const LAYER_FRAGMENT = /* glsl */ `precision highp float;
uniform int uLayer;
in vec2 vUv;
out vec4 o;
float h1(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
vec2 h2(vec2 p){ return vec2(h1(p+3.1),h1(p+17.7)); }
float vn(vec2 p, vec2 per){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  float a=h1(mod(i,per)), b=h1(mod(i+vec2(1,0),per)), c=h1(mod(i+vec2(0,1),per)), d=h1(mod(i+vec2(1,1),per));
  return mix(mix(a,b,f.x),mix(c,d,f.x),f.y); }
float fbm(vec2 p, vec2 per){ float s=0., a=.5; for(int k=0;k<5;k++){ s+=a*vn(p,per); p=p*2.; per*=2.; a*=.5; p+=vec2(0.); } return s/.97; }
/** x: F1, y: F2, z: id */
vec3 wor(vec2 p, vec2 per){ vec2 i=floor(p), f=fract(p); float a=9., b=9., id=0.;
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 g=vec2(x,y); vec2 c=mod(i+g,per); vec2 r=g+h2(c)*.86+.07-f; float d=dot(r,r);
    if(d<a){ b=a; a=d; id=h1(c+9.3); } else if(d<b) b=d; }
  return vec3(sqrt(a),sqrt(b),id); }
float strokes(vec2 p, vec2 per){ return vn(p,per)*.6+vn(p*vec2(2.,2.)+vec2(0.),per*2.)*.4; }
void main(){
  vec2 u=vUv; vec3 c=vec3(.5); float h=.5;
  float big=fbm(u*4.,vec2(4.)), fine=fbm(u*32.,vec2(32.));
  if(uLayer==0){ c*=.94+.12*big; h=.5+.1*(fine-.5); }
  else if(uLayer==1){ // wood grain along u
    float w=fbm(u*vec2(2.,6.),vec2(2.,6.));
    float g=vn(vec2(u.x*5.,u.y*56.+0.)+vec2(0.,floor(w*0.)),vec2(5.,56.));
    float g2=vn(vec2(u.x*14.,u.y*150.),vec2(14.,150.));
    vec2 kp=u*vec2(3.,8.); vec3 k=wor(kp,vec2(3.,8.)); float knot=smoothstep(.22,.05,k.x)*step(.72,k.z);
    float ring=.5+.5*sin((u.y*8.+w*1.5)*6.2832*3.);
    float crack=smoothstep(.86,.97,vn(vec2(u.x*3.,u.y*40.+0.),vec2(3.,40.)));
    float t=.62*g+.25*g2+.13*ring; c=vec3(.5)*(.74+.46*t); c*=mix(vec3(1.),vec3(.62,.54,.47),knot); c*=1.-.42*crack;
    c*=mix(vec3(1.05,1.,.92),vec3(.95,1.,1.06),w); h=.4+.45*t-.5*crack-.2*knot; }
  else if(uLayer==2){ float wv=.5+.25*sin(u.x*6.2832*64.)+.25*sin(u.y*6.2832*64.); c*=.965+.05*(wv-.5)+.16*(big-.5); h=.5; }
  else if(uLayer==3){ vec3 w=wor(u*42.,vec2(42.)); float cr=smoothstep(.0,.22,w.y-w.x); float worn=smoothstep(.55,.75,big);
    float md=fbm(u*9.,vec2(9.)); c*=.86+.05*cr+.12*worn+.20*(md-.4); h=.16*cr+.5*md; }
  else if(uLayer==4){ float s=vn(u*vec2(6.,190.),vec2(6.,190.)); float b=smoothstep(.5,.72,fbm(u*6.,vec2(6.)));
    c*=.92+.14*s; c*=mix(vec3(1.),vec3(.98,.78,.62),b*.55); h=.5+.12*s-.2*b; }
  else if(uLayer==5){ float r=fbm(u*vec2(5.,10.),vec2(5.,10.)); float rp=.5+.5*sin((u.y*16.+r*2.4)*6.2832);
    float sp=step(.965,h1(floor(u*256.))); vec3 g=wor(u*20.,vec2(20.)); float cell=smoothstep(.0,.10,g.y-g.x);
    c*=.93+.10*big+.05*rp*smoothstep(.45,.7,r)+.05*(cell-.8); c-=sp*.035; c*=mix(vec3(1.02,1.,.95),vec3(1.,.98,1.),big); h=.35*rp*smoothstep(.4,.7,r)+.4*big+.1*cell; }
  else if(uLayer==6){ vec3 w=wor(u*9.+0.*big,vec2(9.)); float cr=smoothstep(.0,.07,w.y-w.x); vec3 w2=wor(u*26.,vec2(26.));
    float peb=smoothstep(.3,.2,w2.x)*step(.8,w2.z); c*=.86+.10*mix(1.,cr,.55)+.16*(big-.4)+.05*w.z; c+=peb*.09; h=.45*cr+.35*big+peb*.3; }
  else if(uLayer==7){ float a=0.; float top=0.;
    for(int k=0;k<4;k++){ float fk=float(k); vec2 q=u*vec2(26.,9.)+vec2(fk*5.,fk*3.); q.x+=sin(u.y*6.2832+fk)*0.8; float s=vn(q,vec2(26.,9.)); a=max(a,s*(1.-.09*fk)); }
    vec3 w=wor(u*11.,vec2(11.)); c*=vec3(.80,.84,.72)+.38*a*vec3(1.,.95,.6)+.10*(w.z-.5); h=a; }
  else if(uLayer==8){ vec3 w=wor(u*15.,vec2(15.)); float peb=smoothstep(.02,.26,w.y-w.x); float dome=1.-smoothstep(0.,.62,w.x);
    vec3 w2=wor(u*38.,vec2(38.)); c*=mix(.72,.90+.34*(w.z-.4)+.12*dome,peb)*(.94+.1*w2.z); c*=mix(vec3(1.),vec3(1.05,.98,.9),step(.5,w.z)); h=peb*(.4+.6*dome); }
  else if(uLayer==9){ float s=fbm(u*vec2(3.,3.),vec2(3.)); float st=vn(vec2(s*3.,u.y*13.+s*3.),vec2(64.,1000.)); vec3 w=wor(u*5.,vec2(5.)); vec3 w2=wor(u*13.,vec2(13.));
    float e=smoothstep(.0,.06,w.y-w.x); c*=.84+.14*w.z+.08*w2.z+.10*(s-.5)+.05*e; h=.55*w.z+.25*w2.z+.2*e; }
  else if(uLayer==10){ float rows=5.; float ry=u.y*rows; float r=floor(ry); vec2 p=vec2(u.x*3.+h1(vec2(r,2.))*3.,ry); float ci=floor(p.x); float jit=(h1(vec2(mod(ci,3.),r))-.5)*.3;
    float x=fract(p.x); float wob=(vn(u*22.,vec2(22.))-.5)*.05; float ex=min(x,1.-x)*rows/3.*1.2+wob; float ey=min(fract(ry),1.-fract(ry))+wob; float e=min(ex,ey);
    float m=smoothstep(.03,.11,e); float id=h1(vec2(mod(ci,3.),r)+.5); c*=mix(.66,.86+.26*id+.12*(big-.5)+.08*(fine-.5),m); c*=mix(vec3(1.),mix(vec3(1.05,1.,.93),vec3(.95,1.,1.05),id),m); h=m*(.6+.25*id)+.12*fine+jit*0.; }
  else if(uLayer==11){ float ry=u.y*14.; float r=floor(ry); float px=u.x*6.+.5*mod(r,2.); float ex=min(fract(px),1.-fract(px))*2.33, ey=min(fract(ry),1.-fract(ry)); float e=min(ex,ey)+(vn(u*60.,vec2(60.))-.5)*.08;
    float m=smoothstep(.05,.14,e); float id=h1(vec2(mod(floor(px),6.),r)); c=mix(vec3(.60,.62,.62),vec3(.5)*(.78+.42*id+.1*(fine-.5)),m); h=m*.8+.1*fine; }
  else if(uLayer==12){ float ry=u.y*8.; float r=floor(ry), fy=fract(ry); float px=u.x*9.+h1(vec2(r,7.))*9.; float ci=mod(floor(px),9.), fx=fract(px); float id=h1(vec2(ci,r));
    float g=vn(vec2(px*7.,ry*1.5),vec2(63.,12.)); float gap=smoothstep(.02,.07,min(fx,1.-fx)); float lip=smoothstep(.0,.16+.08*id,fy); 
    c*=(.88+.2*id+.14*(g-.5))*mix(.6,1.,gap)*mix(.62,1.,lip); c*=mix(vec3(1.05,1.,.93),vec3(.97,.99,1.02),h1(vec2(ci+3.,r))); h=gap*lip*(.5+.3*(1.-fy)+.2*id); }
  else if(uLayer==13){ vec3 w=wor(u*4.,vec2(4.)); float cr=smoothstep(.0,.014,w.y-w.x+.02*(fine-.5)); float mask=smoothstep(.55,.7,fbm(u*3.+0.,vec2(3.)));
    c*=.92+.14*big+.03*(fine-.5); c*=1.-.16*(1.-cr)*mask; h=.4*big+.2*fine; }
  else if(uLayer==14){ float x=fract(u.x*4.); float s=smoothstep(.02,.06,x)*smoothstep(.52,.48,x); float ln=smoothstep(.02,.0,abs(x-.75)-.012); vec2 q=vec2(x-.27,fract(u.y*4.)-.5); float dot_=smoothstep(.07,.05,length(q*vec2(1.,.8)))+smoothstep(.035,.025,abs(length(q)-.12));
    c*=.90+.15*s+.10*ln+.16*dot_*s+.08*(big-.5); h=.5; }
  else if(uLayer==15){ vec2 g=u*4.; float row=floor(g.y); vec2 q=fract(vec2(g.x+.5*mod(row,2.),g.y))-.5; float a=atan(q.y,q.x), r=length(q*vec2(1.25,1.));
    float pet=smoothstep(.03,.0,r-(.20+.10*cos(a*4.))) ; float core=smoothstep(.02,.0,r-.07); float dia=smoothstep(.03,.0,abs(abs(q.x)+abs(q.y)-.46)-.010);
    c*=.93+.14*pet-.12*core+.12*dia+.08*(big-.5); h=.5; }
  else if(uLayer==16){ vec2 g=u*4.; vec2 f=fract(g); float e=min(min(f.x,1.-f.x),min(f.y,1.-f.y)); float ck=mod(floor(g.x)+floor(g.y),2.); float m=smoothstep(.01,.045,e); float id=h1(mod(floor(g),4.));
    c*=mix(.62,mix(.72,1.18,ck)*(.93+.12*id+.08*(big-.5)),m); h=m*.6+.05*id; }
  else if(uLayer==17){ vec2 q=fract(u*3.)-.5; float d=abs(q.x)+abs(q.y); float r=length(q); float k=.5+.5*sin(atan(q.y,q.x)*8.); float a=smoothstep(.02,.0,abs(d-.42)-.02); float b=smoothstep(.02,.0,r-.14-.06*k); float e=smoothstep(.02,.0,abs(r-.29)-.014);
    c*=.86+.26*a+.30*b+.18*e+.06*(fine-.5); c*=mix(vec3(1.),vec3(1.05,.96,.8),a+b); h=.4+.3*fine; }
  else if(uLayer==18){ float a=0., t=0.; for(int k=0;k<5;k++){ float fk=float(k); float an=mod(fk*2.,5.)-2.; vec2 q=vec2(u.x*40.+u.y*4.*an*3., u.y*5.+fk); float s=vn(q,vec2(40.,5.)); if(s>a){a=s;t=h1(vec2(fk,1.));} }
    c*=.55+.62*a+.08*t; h=a; }
  else if(uLayer==19){ float w=(vn(u*vec2(3.,3.),vec2(3.))-.5)*.10; float s=vn(vec2((u.x+w)*26.,u.y*2.),vec2(26.,2.)), s2=vn(vec2((u.x+w)*70.,u.y*3.),vec2(70.,3.)); float t=s*.7+s2*.3; c*=.70+.60*t; h=t; }
  else if(uLayer==20){ c*=.975+.05*big; h=.5; }
  else if(uLayer==21){ float n=vn(u*120.,vec2(120.)); c*=.95+.05*(n-.5)+.12*(big-.4); h=.12*n+.4*big; }
  else if(uLayer==22){ float w=fbm(u*vec2(3.,2.),vec2(3.,2.)); float s=vn(vec2(u.x*16.+w*3.,u.y*3.),vec2(16.,3.)); vec3 k=wor(u*vec2(9.,4.)+0.,vec2(9.,4.)); float cr=smoothstep(.0,.16,k.y-k.x); c*=.62+.32*s+.24*cr; h=.5*s+.5*cr; }
  else if(uLayer==23){ vec2 g=fract(u*4.); vec2 b=smoothstep(.02,.05,g)*smoothstep(.45,.42,g); vec2 l=smoothstep(.02,.0,abs(g-.72)-.025); float tw=.5+.5*sin((u.x+u.y)*6.2832*64.);
    c*=1.08-.42*b.x-.42*b.y+.10*b.x*b.y; c+=vec3(.20,.16,.09)*max(l.x,l.y); c*=.97+.05*tw; h=.5; }
  else if(uLayer==24){ float g=fract(u.x*8.); float s=smoothstep(.05,.09,g)*smoothstep(.46,.42,g); c*=mix(vec3(1.02),vec3(.50,.62,.88),s); h=.5; }
  else if(uLayer==25){ float g=fract(u.x*10.); float s=smoothstep(.05,.0,abs(g-.5)-.06); c*=mix(.95,1.85,s); h=.5; }
  else if(uLayer==26){ vec2 g=u*vec2(9.,9.); float r=floor(g.y); vec2 q=vec2(fract(g.x+.5*mod(r,2.))-.5,fract(g.y)); float e=length(q*vec2(1.,.8)); float m=smoothstep(.58,.44,e); c*=.55+.6*m*(.8+.4*fract(g.y)); c*=1.-.45*smoothstep(.55,.7,fbm(u*5.,vec2(5.))); h=m; }
  else if(uLayer==27){ // painted boards: faint grain, brush marks and a few chips
    float w=fbm(u*vec2(2.,6.),vec2(2.,6.)), g=vn(vec2(u.x*5.,u.y*56.),vec2(5.,56.)), g2=vn(vec2(u.x*12.,u.y*140.),vec2(12.,140.));
    float chip=smoothstep(.80,.85,vn(vec2(u.x*22.,u.y*70.),vec2(22.,70.))*.6+fbm(u*vec2(5.,16.),vec2(5.,16.))*.55); c*=.93+.09*w+.07*(g-.5)+.05*(g2-.5); c=mix(c,vec3(.36,.30,.25),chip*.4); h=.55+.25*(g-.5)-.25*chip; }
  o=vec4(clamp(c,0.,1.),clamp(h,0.,1.));
}`;
