#version 300 es
precision highp float;
out vec4 o;
uniform vec2 R; uniform vec2 O; uniform float seed; uniform int scene; uniform int look;
uniform vec3 cTop, cMid, cLow, cSun, cInk; uniform vec2 sun; uniform float sunR; uniform float pitch;
#define PI 3.14159265
float h1(float n){return fract(sin(n*127.1+seed*3.17)*43758.5453);}
float h2(vec2 p){p=fract(p*vec2(123.34,456.21)+seed*.071);p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+1.),f.x),f.y);}
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<7;i++){s+=a*vn(p);p=rot(.62)*p*2.03+17.;a*=.5;}return s;}
float rid(vec2 p){float a=.5,s=0.,w=1.;for(int i=0;i<7;i++){float n=1.-abs(vn(p)*2.-1.);n*=n;s+=a*n*w;w=clamp(n*1.6,0.,1.);p=rot(.5)*p*2.07+9.;a*=.5;}return s;}
float stars(vec2 p,float d){vec2 g=p*d,i=floor(g),f=fract(g)-.5;float r=h2(i);vec2 q=vec2(h2(i+3.),h2(i+7.))-.5;float s=smoothstep(.09*r+.02,0.,length(f-q*.7));return s*step(.86,r)*(.35+.65*h2(i+11.));}
vec3 sky(vec2 p){float y=p.y;vec3 c=mix(cLow,cMid,smoothstep(-.35,.12,y));c=mix(c,cTop,smoothstep(.05,.62,y));return c;}
float disc(vec2 p,float r){return smoothstep(r+.0022,r-.0022,length(p-sun));}
vec3 disk(vec3 c,vec2 p){float d=length(p-sun);c+=cSun*.34*exp(-d*5.)+cSun*.22*exp(-d*14.);float m=disc(p,sunR);float tex=.90+.14*fbm(p*9.+3.)-.10*smoothstep(.4,.62,fbm(p*4.5+8.));return mix(c,cSun*tex*1.05,m);}

// 0: قمم في الضباب
vec3 peaks(vec2 p){
  vec3 c=sky(p); c+=stars(p,38.)*smoothstep(.1,.5,p.y)*.8*(1.-dot(cTop,vec3(.33)));
  c=disk(c,p);
  float cl=fbm(vec2(p.x*1.6+seed,p.y*7.));c=mix(c,cSun*.8+cMid*.3,smoothstep(.52,.8,cl)*.35*smoothstep(-.2,.2,p.y)*smoothstep(.45,.1,p.y));
  for(int i=0;i<7;i++){float f=float(i)/6.;float base=mix(.13,-.44,pow(f,.9));
    float amp=mix(.16,.24,f);float fr=mix(2.1,1.15,f);
    float hh=base+amp*(rid(vec2(p.x*fr+float(i)*13.7+seed*5.,float(i)*3.1))-.42)*1.35;
    if(i==3)hh+=.10*exp(-pow((p.x+.34)*3.2,2.));
    float m=smoothstep(.0016,-.0016,p.y-hh);
    float up=hh-p.y;
    vec3 col=mix(mix(cMid,cLow,.55),cInk,pow(f,.72));
    float rk=fbm(vec2(p.x*22.+float(i)*9.,p.y*34.));
    float lit=clamp((rid(vec2((p.x-.012)*fr+float(i)*13.7+seed*5.,float(i)*3.1))-rid(vec2((p.x+.012)*fr+float(i)*13.7+seed*5.,float(i)*3.1)))*3.*sign(sun.x-p.x+.001),0.,1.);
    col+=cSun*lit*.30*(1.-f)*exp(-up*9.)*(.5+rk);
    float fog=smoothstep(0.,.26,up)*(1.-f*.72)*.95; fog*=.72+.55*fbm(vec2(p.x*2.5+float(i)*4.,p.y*6.));
    col=mix(col,mix(cLow,cMid,.35),clamp(fog,0.,.96));
    c=mix(c,col,m);
  }
  return c;
}
// 1: بحر ومنارة
float wav(vec2 p){float s=0.,a=.5,w=1.;for(int i=0;i<8;i++){float n=1.-abs(sin(p.x*w+vn(p*w*.7)*2.7)*.6+vn(p*w+float(i)*7.)*.8-.4);s+=a*n*n;p=rot(1.1)*p+3.;w*=1.72;a*=.52;}return s;}
vec3 sea(vec2 p,float hz){
  vec3 rd=normalize(vec3(p.x,p.y-hz,1.15));vec3 ro=vec3(0.,.95,seed*3.);
  float t=-ro.y/min(rd.y,-.0006);t=min(t,220.);
  for(int i=0;i<10;i++){vec3 q=ro+rd*t;float d=q.y-(wav(q.xz*.62)-.5)*.42*exp(-t*.012);t+=d*.75/max(-rd.y,.09)*.55;}
  vec3 q=ro+rd*t;float e=.004+.0035*t;
  float a=wav(q.xz*.62),b=wav((q.xz+vec2(e,0))*.62),d=wav((q.xz+vec2(0,e))*.62);
  vec3 n=normalize(vec3(-(b-a)/e*.42,1.,-(d-a)/e*.42));n=normalize(mix(n,vec3(0,1,0),smoothstep(4.,90.,t)*.86));
  vec3 L=normalize(vec3(sun.x,max(sun.y-hz,.06),1.15));vec3 rf=reflect(rd,n);
  float fr=pow(1.-max(dot(-rd,n),0.),5.)*.85+.05;
  vec3 sk=mix(cMid,cTop,clamp(rf.y*1.5,0.,1.));
  vec3 col=mix(cInk*.9,sk,clamp(fr,0.,1.));
  float sp=pow(max(dot(rf,L),0.),160.)*3.4+pow(max(dot(rf,L),0.),18.)*.22;col+=cSun*sp;
  col+=cMid*.16*smoothstep(.62,1.,a)*exp(-t*.05);
  col=mix(col,mix(cMid,cLow,.5),smoothstep(26.,190.,t)*.9);
  return col;
}
vec3 lighthouse(vec2 p){
  float hz=-.12;vec3 c=sky(p);
  c+=stars(p,42.)*.55*smoothstep(.05,.5,p.y);
  float cl=fbm(vec2(p.x*1.5+2.,p.y*3.6)+fbm(p*2.+seed)*.6);
  c=disk(c,p);
  c=mix(c,mix(cInk,cMid,.55),smoothstep(.42,.74,cl)*.78*smoothstep(-.2,.12,p.y));
  c+=cSun*.18*smoothstep(.5,.62,cl)*smoothstep(.72,.6,cl)*exp(-length(p-sun)*3.);
  if(p.y<hz)c=sea(p,hz);
  // الرأس الصخري
  float x=p.x+.02;float rock=hz-.02+.20*smoothstep(-.02,.42,x)*(.72+.6*rid(vec2(x*3.2+seed,4.)))-.05*smoothstep(.02,-.05,x)*9.*step(x,.0);
  rock+=.012*fbm(vec2(x*40.,1.));float rm=smoothstep(.002,-.002,p.y-rock)*step(-.02,x)*smoothstep(hz-.075-.02*fbm(vec2(x*18.,2.)),hz-.06,p.y);
  float sh=fbm(vec2(p.x*16.,p.y*30.+p.x*20.));vec3 rc=mix(cInk*.55,cMid*.5,smoothstep(.45,.9,sh)*.5);
  rc=mix(rc,mix(cMid,cLow,.4),smoothstep(.16,-.02,p.y-hz)*.30);
  c=mix(c,rc,rm);
  vec2 l=vec2(.30,hz+.155);float w=mix(.021,.0125,clamp((p.y-l.y)/.23,0.,1.));
  float tw=smoothstep(.0016,-.0016,abs(p.x-l.x)-w)*step(l.y-.03,p.y)*step(p.y,l.y+.23);
  float band=step(.5,fract((p.y-l.y)*11.));vec3 tc=mix(cInk*1.6+.03,cLow*.8+cMid*.25,band)*(0.45+.75*smoothstep(l.x+w,l.x-w,p.x));
  c=mix(c,tc,tw);
  vec2 g=vec2(l.x,l.y+.243);
  float gal=step(abs(p.x-g.x),.019)*step(abs(p.y-(g.y-.013)),.0035);c=mix(c,cInk*.6,gal);
  float roof=step(abs(p.x-g.x),.017*(1.-clamp((p.y-g.y-.013)/.026,0.,1.)))*step(g.y+.013,p.y)*step(p.y,g.y+.039);c=mix(c,cInk*.5,roof);
  float lamp=step(abs(p.x-g.x),.0105)*step(abs(p.y-g.y),.014);c=mix(c,vec3(1.,.93,.76)*1.5,lamp);
  // الشعاع
  vec2 v=p-g;float r=length(v);vec2 bd=normalize(vec2(-1.,.115));float al=dot(v,bd),ac=abs(dot(v,vec2(-bd.y,bd.x)));
  float wd=.010+.115*al;float bm=step(0.,al)*exp(-pow(ac/wd,2.)*2.2)*(.95/(1.+al*2.4))*(.55+.75*fbm(vec2(al*4.-seed,ac*9.+p.y*5.)));
  c+=vec3(1.,.90,.70)*bm*.72;c+=vec3(1.,.86,.6)*(.0065/(r*r*7.+.006))*.62;
  float al2=dot(v,vec2(1.,.08));c+=vec3(1.,.9,.7)*step(0.,al2)*exp(-pow(abs(v.y-.08*v.x)/(.01+.1*al2),2.)*2.)*.10;
  return c;
}
// 2: سماء سحاب ركامي
float cd(vec2 p,float k){return fbm(p*vec2(1.35,1.75)+vec2(k*7.3+seed*2.,k*3.1))+.30*fbm(p*5.2+k*3.)+.10*fbm(p*17.+k);}
vec3 clouds(vec2 p){
  vec3 c=sky(p);float hz=-.27;c=disk(c,p);
  c+=stars(p,46.)*smoothstep(.2,.55,p.y)*.28;
  float ci=fbm(vec2(p.x*2.+p.y*3.,p.y*11.));c=mix(c,vec3(1.),smoothstep(.55,.85,ci)*.30*smoothstep(.02,.4,p.y));
  for(int k=0;k<4;k++){float f=float(k);
    float top=mix(.36,-.02,f/3.)+.17*sin(p.x*(1.7+f*.6)+f*2.1+seed*1.7)+.11*(vn(vec2(p.x*2.4+f*9.,f))-.5);
    float d=cd(p+vec2(0.,f*.4),f)-.56-.0-smoothstep(top-.34,top+.05,p.y)*.62+smoothstep(.1,-.3,p.y)*.18;
    vec2 L=normalize(sun-p+.0001)*.034;
    float d2=cd(p+L+vec2(0.,f*.4),f)-.56-smoothstep(top-.34,top+.05,p.y+L.y)*.62+smoothstep(.1,-.3,p.y+L.y)*.18;
    float m=smoothstep(0.,.045,d);float li=clamp((d-d2)*4.6+.42,0.,1.);
    li=mix(li,floor(li*4.+.5)/4.,.45);
    vec3 sh=mix(mix(cTop,cMid,.62),cLow,.25+.18*f);vec3 hi=mix(vec3(1.),cSun,.42);
    vec3 col=mix(sh,hi,li);col=mix(col,cLow,smoothstep(.18,-.26,p.y)*(.55-.1*f));
    col+=cSun*.5*exp(-length(p-sun)*4.5)*smoothstep(.12,0.,d);
    c=mix(c,col,m*(.96));
  }
  if(p.y<hz){vec2 q=p;float dz=1./(hz-p.y+.012);float w=fbm(vec2(p.x*dz*.55,dz*.9));vec3 s=mix(cLow,mix(cTop,cMid,.25),smoothstep(0.,.22,hz-p.y));
    float gl=smoothstep(.52,.70,w+.22*exp(-abs(p.x-sun.x)*3.2));s=mix(s,mix(vec3(1.),cSun,.5),gl*.62*exp(-abs(p.x-sun.x)*1.5));c=s;}
  return c;
}
// 3: كثبان
vec3 dunes(vec2 p){
  vec3 c=sky(p);c+=stars(p,40.)*.6*smoothstep(.1,.5,p.y)*(1.-dot(cTop,vec3(.33)));c=disk(c,p);
  float du=fbm(vec2(p.x*2.2,p.y*8.));c=mix(c,cLow,smoothstep(.5,.9,du)*.35);
  for(int i=0;i<6;i++){float f=float(i)/5.;float b=mix(.02,-.40,f);float fr=mix(2.8,1.05,f),ph=float(i)*2.3+seed*1.9;
    float x=p.x*fr+ph;float s=sin(x)+.35*sin(x*2.13+1.3)+.22*(vn(vec2(x*1.4,ph))-.5);
    float amp=mix(.035,.11,f);float hh=b+amp*s;float m=smoothstep(.0014,-.0014,p.y-hh);
    float up=hh-p.y;float sl=cos(x)*fr*amp+.35*2.13*cos(x*2.13+1.3)*fr*amp*.8;
    float cr=sin(x*.9+up*mix(26.,9.,f)+.9*vn(vec2(x*2.,up*9.)));float side=smoothstep(-.10,.10,sl*clamp((sun.x-p.x)*5.,-1.,1.)*-1.+.05*cr-.03*smoothstep(.15,.0,abs(sun.x-p.x))-up*.34*(1.-f*.5));
    vec3 lit=mix(cSun*.86,mix(cSun,cLow,.45),smoothstep(0.,.25,up));vec3 dk=mix(mix(cMid,cInk,.62),cInk,f*.8);
    float rp=.5+.5*sin((p.y*mix(520.,150.,f)+vn(vec2(p.x*20.,p.y*30.))*7.+p.x*34.)*1.);
    vec3 col=mix(dk,lit*mix(.92,.72,f),side);col*=.95+.08*rp*side;
    col=mix(col,mix(cLow,cMid,.3),(1.-f)*.62);c=mix(c,col,m);
  }
  return c;
}
// 4: مدينة في المطر
float win(vec2 q,float id){vec2 g=q*vec2(1.,1.);vec2 i=floor(g),f=fract(g);float on=step(.62,h2(i+id*31.));float s=step(.2,f.x)*step(f.x,.78)*step(.25,f.y)*step(f.y,.72);return on*s*(.4+.6*h2(i+id));}
vec3 city(vec2 p){
  float hz=-.20;vec2 pp=p;float rfl=0.;if(p.y<hz){rfl=1.;float rp=(fbm(vec2(p.x*18.,p.y*70.))-.5)*.05*(1.+(hz-p.y)*5.);pp=vec2(p.x+rp,2.*hz-p.y);}
  vec3 c=sky(pp);c=disk(c,pp);float fg=fbm(vec2(pp.x*2.,pp.y*3.)+seed);c=mix(c,cLow*.9,smoothstep(.45,.85,fg)*.35);
  for(int i=0;i<6;i++){float f=float(i)/5.;float n=mix(15.,5.5,f);float x=pp.x*n+float(i)*7.1+seed*3.;float id=floor(x),fx=fract(x);
    float r=h1(id+float(i)*50.);float hh=hz+mix(.27,.40,f)*(.22+.9*r*r)+(1.-f)*.05;float gap=step(.04,fx)*step(fx,.96-.2*h1(id+9.));
    float step1=step(.25,fx)*step(fx,.62)*.03*step(.5,h1(id+3.));float an=step(abs(fx-.45),.012)*.05*step(.6,h1(id+4.));
    float m=gap*step(pp.y,hh+step1)+an*0.+step(abs(fx-.45),.010*n*.12)*step(pp.y,hh+an+step1)*step(.6,h1(id+4.));m=clamp(m,0.,1.);
    vec3 col=mix(mix(cMid,cLow,.4),cInk,.30+.70*f);
    float w=win(vec2(fx*mix(5.,9.,f),(pp.y-hz)*mix(120.,62.,f)),id+float(i)*9.);
    vec3 wc=mix(cSun,vec3(1.,.93,.82),h1(id+77.));col+=wc*w*mix(.22,.95,f)*(.35+.65*step(.4,h1(id+21.)));
    col=mix(col,mix(cLow,cMid,.4),(1.-f)*.55*smoothstep(.35,-.05,pp.y-hz));
    float hl=smoothstep(.02,.0,abs(fx-.05))*.25*f;col+=cSun*hl*.5;
    c=mix(c,col,m);
  }
  if(rfl>.5){c=c*mix(.72,.30,smoothstep(0.,.34,hz-p.y));c+=cSun*.05*fbm(vec2(p.x*7.,p.y*60.));}
  for(int k=0;k<14;k++){float f=float(k);vec2 b=vec2(h1(f+1.)*2.-1.,hz+.02+h1(f+5.)*.10);float d=length((pp-b)*vec2(1.,1.));float r=.008+.018*h1(f+8.);c+=mix(cSun,vec3(1.,.95,.9),h1(f))*smoothstep(r,r*.72,d)*.20;}
  float ra=smoothstep(.985,1.,vn(vec2(p.x*170.+p.y*24.,p.y*5.+seed)));c+=ra*.13*cLow;
  return c;
}
// 5: كوكب بحلقات
vec3 planet(vec2 p){
  vec3 c=mix(cInk*.6,cTop,smoothstep(-.5,.5,p.y));float nb=fbm(p*2.1+fbm(p*3.+seed)*1.2);c+=cMid*pow(nb,3.)*1.9;c+=cLow*pow(fbm(p*3.4+9.),5.)*2.6;
  c+=stars(p,34.)+stars(p+3.,70.)*.6;
  vec2 q=p-sun;float r=length(q);float R0=sunR;vec2 e=rot(.42)*q;float el=length(e*vec2(1.,4.6));
  float ring=smoothstep(R0*1.28,R0*1.34,el)*smoothstep(R0*2.25,R0*2.18,el);ring*=.35+.65*vn(vec2(el*95.,1.))*vn(vec2(el*31.,5.));ring*=1.-.9*smoothstep(R0*1.72,R0*1.74,el)*smoothstep(R0*1.80,R0*1.78,el);
  vec3 rc=mix(cSun,cLow,.35)*1.05;
  float back=step(0.,e.y);if(back>.5)c=mix(c,rc,ring*.85);
  if(r<R0){float z=sqrt(R0*R0-r*r)/R0;vec3 n=vec3(q/R0,z);float l=clamp(dot(n,normalize(vec3(-.75,.45,.35))),0.,1.);
    float b=fbm(vec2(e.x*2./(z+.4)+seed,e.y*17.)+fbm(vec2(e.x*7.,e.y*22.))*.9);vec3 pc=mix(cMid,cSun,smoothstep(.3,.72,b));
    c=mix(c,pc*(l*1.12+.012)+cLow*pow(1.-z,3.)*l*1.1,smoothstep(R0,R0-.003,r));}
  c+=cSun*.17*exp(-max(r-R0,0.)*9.)*smoothstep(.3,-.6,dot(normalize(q),normalize(vec2(.75,-.45))));
  if(back<.5)c=mix(c,rc,ring*.9);
  for(int i=0;i<3;i++){float f=float(i)/2.;float hh=mix(-.22,-.40,f)+.15*(rid(vec2(p.x*mix(2.2,1.2,f)+float(i)*9.+seed,2.))-.4);float m=smoothstep(.0015,-.0015,p.y-hh);vec3 col=mix(mix(cMid,cInk,.55),cInk*.6,f);col+=cSun*.18*exp(-(hh-p.y)*34.)*(1.-f*.5);col=mix(col,cLow*.6,smoothstep(.0,.2,hh-p.y)*.35*(1.-f));c=mix(c,col,m);}
  return c;
}
// 6: غابة وأشعة
vec3 forest(vec2 p){
  vec3 c=mix(cLow,cTop,smoothstep(-.3,.55,p.y));c=disk(c,p);c+=cSun*.5*exp(-length(p-sun)*2.6);
  for(int i=0;i<7;i++){float f=float(i)/6.;float n=mix(17.,3.2,f);float x=p.x*n+float(i)*5.7+seed*2.;float id=floor(x);float cx=.5+.36*(h1(id+float(i)*40.)-.5);
    float bend=(vn(vec2(p.y*2.2+id,id))-.5)*.16;float w=mix(.085,.17,h1(id+8.))*(1.+smoothstep(-.18,-.42,p.y)*1.5);w*=1.+.15*(fbm(vec2(p.y*14.,id))-.5);
    float d=abs(fract(x)-cx-bend)-w;float m=smoothstep(.012*(.3+f),-.012*(.3+f),d)*step(.18,h1(id+float(i)*13.));
    vec3 col=mix(mix(cLow,cMid,.5),cInk*.62,pow(f,.8));float bk=fbm(vec2(fract(x)*9.,p.y*26.+id));col*=.82+.36*bk;
    float rim=smoothstep(.05,0.,abs(d+.02))*step(0.,(fract(x)-cx)*(sun.x-p.x));col+=cSun*rim*.42*(1.-f*.55);
    c=mix(c,col,m);
    float lf=fbm(vec2(p.x*mix(9.,4.,f)+float(i)*3.,p.y*mix(9.,4.,f)));float cn=smoothstep(.52,.60,lf+smoothstep(.12,.55,p.y)*.42-.16);c=mix(c,mix(mix(cMid,cLow,.35),cInk*.55,pow(f,.8)),cn*.92);
    float gd=-.33-.07*f+.05*fbm(vec2(p.x*5.+float(i)*3.,f));c=mix(c,mix(mix(cMid,cLow,.3),cInk*.55,f),smoothstep(.01,-.01,p.y-gd));
    c=mix(c,mix(cLow,cSun,.25),.115*(1.-f)*(.5+fbm(vec2(p.x*2.,p.y*4.+float(i)))));
  }
  vec2 v=p-sun;float a=atan(v.x,-v.y);float ry=pow(vn(vec2(a*5.+seed,1.5))*.6+vn(vec2(a*11.+seed,4.))*.4,2.2);c+=cSun*ry*.42*exp(-length(v)*1.5)*smoothstep(.02,.4,length(v))*smoothstep(-.3,.35,-v.y+.1);
  return c;
}
float ink(vec2 p){float v=fbm(p*vec2(3.,14.)+fbm(p*5.)*1.3);return v;}
// 7: حبر وشمس
vec3 inkm(vec2 p){
  vec3 c=mix(vec3(.955,.94,.905),vec3(.90,.875,.83),fbm(p*3.));c*=.965+.05*fbm(p*90.);
  float e=length(p-sun)+.010*(fbm(p*16.)-.5)+.003*fbm(p*70.);float m=smoothstep(sunR+.0025,sunR-.0025,e);float tx=.86+.24*fbm(p*vec2(5.,28.))-.10*smoothstep(.55,.72,fbm(p*vec2(3.,60.)));c=mix(c,cSun*tx,m);
  for(int i=0;i<5;i++){float f=float(i)/4.;float hh=mix(.06,-.36,f)+.26*(rid(vec2(p.x*mix(1.9,1.2,f)+float(i)*8.3+seed*3.,1.))-.42);float up=hh-p.y;float m2=smoothstep(.002,-.002,-up);
    float br=ink(vec2(p.x*2.+up*3.,up*2.+float(i)));float dn=smoothstep(.62,.18,br*.9+up*mix(2.6,.9,f)-.12);dn=max(dn,smoothstep(.014,.0,up)*.95);vec3 col=mix(c,cInk*mix(3.2,1.,f)+(1.-f)*.18,clamp(dn,0.,1.)*mix(.5,1.,f));if(i==4)col=mix(col,cInk,smoothstep(.0,.08,up)*.96);
    c=mix(c,col,m2);c=mix(c,vec3(.94,.925,.89),m2*smoothstep(.05,.24,up)*(1.-f)*.9);}
  vec2 sg=p*26.;vec2 si=floor(sg);float sr=h2(si+2.);float sp=step(.90,h2(si))*smoothstep(.02+.10*sr,.0+.07*sr,length(fract(sg)-.5-.6*(vec2(h2(si+5.),h2(si+8.))-.5)))*step(.52,fbm(p*3.+4.));c=mix(c,cInk,sp*.85);
  return c;
}
vec3 aces(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}
vec3 shade(vec2 p){if(scene==0)return peaks(p);if(scene==1)return lighthouse(p);if(scene==2)return clouds(p);if(scene==3)return dunes(p);if(scene==4)return city(p);if(scene==5)return planet(p);if(scene==6)return forest(p);return inkm(p);}
uniform float zoom; uniform vec2 pan; uniform vec2 full;
void main(){
  vec3 c=vec3(0.);
  for(int a=0;a<4;a++){vec2 off=vec2(a%2,a/2)*.5+.25;vec2 f=gl_FragCoord.xy-.5+off+O;vec2 p=(f-.5*full)/min(full.x*.62,full.y)/zoom+pan;c+=shade(p);}
  c*=.25;vec2 u=(gl_FragCoord.xy+O)/full-.5;vec2 fc=gl_FragCoord.xy+O;
  float g=h2(fc+.37)-.5;
  if(look==0){c=mix(vec3(dot(c,vec3(.3,.59,.11))),c,1.10);c=pow(clamp(c,0.,1.6),vec3(.98));c=c/(1.+max(c-.92,0.)*.8);c*=1.-.32*dot(u,u);c+=g*.012;}
  else if(look==1){c=aces(c*1.02);float l=dot(c,vec3(.3,.59,.11));c=mix(vec3(l),c,.90);c=mix(c*vec3(.90,1.,1.10),c*vec3(1.06,1.,.93),smoothstep(.12,.62,l));c*=1.-.85*dot(u,u);c+=g*.045;}
  else {float l=dot(c,vec3(.3,.59,.11));l=clamp((l-.5)*1.28+.52,0.,1.);l+=(fbm(fc/full.x*vec2(260.))-.5)*.10;
    float k=full.x/115.;vec2 q=rot(PI/4.)*fc/k;vec2 cc=fract(q)-.5;float dot_=length(cc)*1.32;float t=sqrt(clamp(1.-l,0.,1.));float ht=smoothstep(t+.07,t-.07,dot_*1.0);
    float blk=smoothstep(.26,.20,l);float wh=smoothstep(.80,.86,l);float v=1.-max(blk,(1.-wh)*ht*.86);vec3 paper=vec3(.958,.945,.915);vec3 nk=vec3(.055,.05,.06);
    float red=smoothstep(.10,.24,c.r-max(c.g,c.b))*step(.5,cSun.r-cSun.g+.0);c=mix(nk,paper,v);c=mix(c,mix(cSun,nk,1.-v),red*.96);c+=g*.02;}
  o=vec4(clamp(c,0.,1.),1.);
}
