const head = `#version 300 es
precision highp float; precision highp sampler2D;
`;
export const quad = `#version 300 es
void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); gl_Position=vec4(p*2.-1.,0.,1.); }`;

// The same air in both views: single scattering (Rayleigh, Mie) and ozone, which
// gives the blue hour its colour. The planet's radius is 1. "puff" thickens the
// air as seen from space, with the vertical optical depth unchanged.
const common = `${head}
uniform vec2 res, centre;
uniform float view, focal, dist, ppd, horizon, facing, expose, dark, time;
uniform vec3 sun, right, up, eye;
uniform sampler2D dayMap, nightMap, relief, sky;
out vec4 light;
#ifndef N
#define N 16
#endif
const float PI=3.14159265;
const vec3 RAY=vec3(30.,104.,236.), OZONE=vec3(9.,22.,1.);
const float MIE=15.;
float puff;

float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float hash3(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float noise(vec2 p){ vec2 i=floor(p),f=p-i; f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y); }
vec2 ball(vec3 o,vec3 d,float r){ float b=dot(o,d),c=dot(o,o)-r*r,h=b*b-c;
  if(h<0.) return vec2(1e9,-1e9); h=sqrt(h); return vec2(-b-h,-b+h); }
vec3 air(vec3 p){ float h=max(length(p)-1.,0.)/puff;
  return vec3(exp(-h/.00126),exp(-h/.00019),max(0.,1.-abs(h-.0039)/.0024))/puff; }
vec3 fade(vec3 depth){ return exp(-(RAY*depth.x+MIE*1.1*depth.y+OZONE*depth.z)); }
float top(){ return 1.+.0125*puff; }
// The sunlight that reaches a point.
vec3 sunlight(vec3 p){
  float b=dot(p,sun), miss=sqrt(max(dot(p,p)-b*b,0.));
  float open=b>0.?1.:smoothstep(1.-.0006*puff,1.+.0004*puff,miss);
  if(open<=0.) return vec3(0);
  float far=ball(p,sun,top()).y; vec3 depth=vec3(0); float last=0.;
  for(int i=1;i<=6;i++){ float s=float(i)/6., t=far*s*s; depth+=air(p+sun*(t+last)*.5)*(t-last); last=t; }
  return fade(depth)*open;
}
vec3 scatter(vec3 o,vec3 d,float near,float far,float bias,out vec3 through){
  vec3 depth=vec3(0),ray=vec3(0),mie=vec3(0); float last=near, j=puff>1.?hash(gl_FragCoord.xy)-.5:0.;
  for(int i=1;i<=N;i++){
    float s=float(i)/float(N), t=near+(far-near)*pow(s,bias), dt=t-last;
    vec3 p=o+d*(last+dt*(.5+.45*j)); vec3 a=air(p)*dt; depth+=a*.5;
    vec3 l=sunlight(p)*fade(depth); ray+=l*a.x; mie+=l*a.y; depth+=a*.5; last=t;
  }
  through=fade(depth);
  float c=dot(d,sun), g=.78;
  float phaseR=.0597*(1.+c*c), phaseM=.1194*(1.-g*g)*(1.+c*c)/((2.+g*g)*pow(max(1.+g*g-2.*g*c,1e-4),1.5));
  // A small even term stands in for light scattered more than once.
  return (ray*RAY*(phaseR+.018)+mie*MIE*(phaseM+.01))*20.;
}
vec3 stars(vec3 d,float grid){
  vec3 p=d*grid,i=floor(p); float n=hash3(i); if(n<.988) return vec3(0);
  vec3 c=i+.5+.55*(vec3(hash3(i+7.1),hash3(i+3.7),hash3(i+11.3))-.5);
  float r=length(p-normalize(c)*grid), m=pow(hash3(i+19.),6.);
  return mix(vec3(1.,.82,.62),vec3(.66,.8,1.),hash3(i+5.))*exp(-r*r*90.)*(.12+1.7*m);
}

`;
// The sky is smooth: it is computed in a small texture (direction × height), only
// when the sun has moved. The rest of the picture reads from it.
export const dome = `${common.replace("#ifndef N", "#define N 40\n#ifndef N")}
void main(){
  puff=1.; vec2 v=gl_FragCoord.xy/res;
  float az=v.x*2.*PI, high=max(v.y*v.y*90.,.02)*PI/180.;
  vec3 d=vec3(cos(high)*sin(az),cos(high)*cos(az),sin(high)), o=vec3(0,0,1.00002), through;
  light=vec4(scatter(o,d,0.,ball(o,d,top()).y,2.2,through),1);
}`;
export const world = `${common}
vec3 space(){
  puff=3.;
  vec2 q=(gl_FragCoord.xy-centre)/focal;
  vec3 d=normalize(-eye+q.x*right+q.y*up), o=eye*dist, c=vec3(0);
  vec2 g=ball(o,d,1.), a=ball(o,d,top());
  bool land=g.x<1e8;
  // Derivatives are taken outside the branch, or a seam shows at the date line.
  vec3 n=normalize(o+d*(land?g.x:dot(o,-d)));
  vec2 uv=vec2(atan(n.y,n.x)/(2.*PI)+.5,.5-asin(clamp(n.z,-1.,1.))/PI);
  vec2 dx=dFdx(uv),dy=dFdy(uv); dx.x-=round(dx.x); dy.x-=round(dy.x);
  if(land){
    vec3 albedo=pow(textureGrad(dayMap,uv,dx,dy).rgb,vec3(2.2));
    vec3 lamps=pow(textureGrad(nightMap,uv,dx,dy).rgb,vec3(2.2));
    vec2 e=vec2(1./2048.,1./1024.);
    float hx=textureGrad(relief,uv+vec2(e.x,0),dx,dy).r-textureGrad(relief,uv-vec2(e.x,0),dx,dy).r;
    float hy=textureGrad(relief,uv+vec2(0,e.y),dx,dy).r-textureGrad(relief,uv-vec2(0,e.y),dx,dy).r;
    vec3 east=normalize(vec3(-n.y,n.x,1e-5)), north=cross(n,east);
    vec3 bump=normalize(n-east*hx*1.6+north*hy*1.6);
    float sea=smoothstep(.0,.05,albedo.b-albedo.r)*(1.-smoothstep(.1,.3,albedo.r));
    float lit=max(dot(bump,sun),0.)*smoothstep(-.02,.06,dot(n,sun));
    vec3 beam=sunlight(n*1.0003);
    c=pow(albedo,vec3(1.12))*beam*lit*5.6;
    vec3 h=normalize(sun-d); float f=pow(1.-max(dot(n,-d),0.),4.);
    c+=beam*sea*(pow(max(dot(n,h),0.),90.)*1.5+pow(max(dot(n,h),0.),900.)*3.)*(.25+f)*smoothstep(0.,.1,dot(n,sun));
    float dusk=1.-smoothstep(-.16,.02,dot(n,sun));
    c+=(vec3(dot(albedo,vec3(.45,.45,.1)))+.006)*vec3(.045,.07,.13)*(.35+.65*dusk);
    // City lights are grey in the map and ice is blue. The difference tells them apart.
    c+=max(lamps.r-lamps.b*.4-.002,0.)*vec3(1.,.56,.22)*34.*dusk;
  } else c=stars(d,150.)*.55+stars(d.yzx,60.)*.4;
  if(a.y>0.&&a.x<1e8){
    vec3 through; vec3 s=scatter(o,d,max(a.x,0.),land?g.x:a.y,1.,through);
    c=c*mix(vec3(1),through,.6)+s*(land?.34:1.4);
    // A thin airglow around the night side, so the globe never disappears.
    float rim=land?pow(1.-max(dot(n,-d),0.),4.):exp(-(dot(d*dot(o,-d)+o,d*dot(o,-d)+o)-1.)*60.);
    c+=vec3(.03,.075,.16)*rim*.5;
  }
  return c*1.15;
}

vec3 pinpricks(vec2 p,float k){
  vec2 i=floor(p),f=p-i; float n=hash(i+k); if(n<.945) return vec3(0);
  vec2 at=.2+.6*vec2(hash(i+k+3.1),hash(i+k+8.7));
  float r=length(f-at)*ppd*(k>0.?4.8:1.8), m=pow(hash(i+k+5.),4.), size=res.y/900.;
  return mix(vec3(1.,.82,.62),vec3(.66,.8,1.),hash(i+k+2.))*exp(-r*r/(size*size*.9))*(.07+1.7*m)*(.8+.2*sin(time*1.7+n*900.));
}
vec3 ground(){
  puff=1.;
  vec2 q=(gl_FragCoord.xy-vec2(centre.x,horizon))/ppd;
  float az=(q.x+facing)*PI/180., alt=q.y, depth=max(-alt,0.), swell=0.;
  if(alt<0.){
    float far=1./(depth*.05+.012); vec2 w=vec2(q.x*far*.09,far*2.2);
    swell=noise(w*vec2(1.,1.6)+vec2(time*.10,time*.22))+.6*noise(w*vec2(2.7,3.4)-vec2(time*.17,-time*.31))-.8;
    alt=depth*.55+.4+swell*(1.2+depth*.38);
    az+=swell*.012*(noise(w*3.)-.5)*min(depth,12.);
  }
  float high=clamp(abs(alt),.02,90.)*PI/180.;
  vec3 d=vec3(cos(high)*sin(az),cos(high)*cos(az),sin(high)), o=vec3(0,0,1.00002);
  vec3 c=texture(sky,vec2(az/(2.*PI),sqrt(high*2./PI))).rgb*expose;
  // Twilight that has leaked around the Earth, and the night's own faint glow.
  c+=mix(vec3(.005,.009,.024),vec3(.016,.022,.046),exp(-high*4.))*dark;
  float near=acos(clamp(dot(d,sun),-1.,1.))*180./PI;
  vec3 through=vec3(0);
  if(near<16.){
    float far=ball(o,d,top()).y,last=0.; vec3 sum=vec3(0);
    for(int i=1;i<=10;i++){ float s=float(i)/10.,t=far*s*s; sum+=air(o+d*(t+last)*.5)*(t-last); last=t; }
    through=fade(sum);
  }
  // Warm light around a low sun.
  float height=asin(sun.z)*180./PI, low=smoothstep(-5.,-.5,height)*(1.-smoothstep(3.,14.,height));
  c+=(vec3(1.,.40,.09)*exp(-near*.11)*.42+vec3(1.,.62,.25)*exp(-near*.4)*.9)*low*(depth>0.?.5+max(swell,0.):1.);
  if(depth==0.){
    c+=(pinpricks(q*vec2(.55),0.)+pinpricks(q*.21,9.)*1.5)*dark*smoothstep(0.,.3,high);
    c+=through*((1.-smoothstep(1.1,1.6,near))*26.+exp(-near*near*.05)*1.5+exp(-near*.35)*.5)*smoothstep(-1.4,-.4,asin(sun.z)*180./PI);
  } else {
    float shine=.30+.55*exp(-depth*.13);
    c*=vec3(.62,.80,.92)*shine;
    c+=through*exp(-near*near*.012)*(.35+max(swell,0.)*2.6)*smoothstep(-1.2,1.,asin(sun.z)*180./PI);
    c+=vec3(.0015,.004,.008);
  }
  return c;
}
void main(){
  vec3 c=vec3(0);
  if(view<1.) c+=space()*(1.-view);
  if(view>0.) c+=ground()*view;
  light=vec4(clamp(c,0.,60.),1);
}`;

// Bloom, film curve and grain come from Phase Studio (src/lib/cinema.ts, AGPL-3.0).
export const shrink = `${head}uniform sampler2D src; uniform vec2 res; out vec4 o;
void main(){ vec2 u=gl_FragCoord.xy/res,d=.5/res;
  o=vec4((texture(src,u).rgb*4.+texture(src,u+d).rgb+texture(src,u-d).rgb
   +texture(src,u+vec2(d.x,-d.y)).rgb+texture(src,u+vec2(-d.x,d.y)).rgb)/8.,1); }`;
export const grow = `${head}uniform sampler2D src; uniform vec2 res; uniform float gain; out vec4 o;
void main(){ vec2 u=gl_FragCoord.xy/res,d=1./res;
  vec3 c=texture(src,u+vec2(d.x*2.,0)).rgb+texture(src,u-vec2(d.x*2.,0)).rgb
   +texture(src,u+vec2(0,d.y*2.)).rgb+texture(src,u-vec2(0,d.y*2.)).rgb
   +2.*(texture(src,u+d).rgb+texture(src,u-d).rgb
   +texture(src,u+vec2(d.x,-d.y)).rgb+texture(src,u+vec2(-d.x,d.y)).rgb);
  o=vec4(c/12.*gain,1); }`;
export const lens = `${head}uniform sampler2D src,halo; uniform vec2 res; uniform float glow,seed;
out vec4 o;
float h(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
void main(){
  vec2 u=gl_FragCoord.xy/res,q=u-.5; float r=dot(q,q);
  vec3 c=texture(src,u).rgb+texture(halo,u).rgb*glow;
  c*=1.-.5*r;
  float l=dot(c,vec3(.25,.6,.15)); c=mix(c,vec3(l),smoothstep(2.,14.,l)*.35);
  c=max(c-.0015,0.);
  c=(c*(6.2*c+.5))/(c*(6.2*c+1.7)+.06);
  c+=(h(gl_FragCoord.xy+seed)+h(gl_FragCoord.yx+seed+71.)-1.)*(.008+.012*(1.-c));
  o=vec4(c,1); }`;
