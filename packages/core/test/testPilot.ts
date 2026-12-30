// A scripted pilot for tests: flies an aircraft through a mission's objectives with the sticks
// alone, at any assist level, so a test can prove that each can be done. No example of good flying.
import { rotate } from '../src/math.ts';
import { NEUTRAL } from '../src/input.ts';

const G=9.81, DEG=Math.PI/180;
const cl=(v:number,lo=-1,hi=1)=>Math.max(lo,Math.min(hi,v));
const wrap=(a:number)=>Math.atan2(Math.sin(a),Math.cos(a));
const attitude=(s:any)=>{const f=rotate(s.orientation,[0,0,1]),r=rotate(s.orientation,[1,0,0]),u=rotate(s.orientation,[0,1,0]);
  return {heading:Math.atan2(f[0],f[2]),pitch:Math.asin(cl(f[1])),bank:Math.atan2(-r[1],u[1])};};
export const PLANES:any={ // m/s: rotate, cruise, approach; figures: height
  cadet:{rotate:9,cruise:14,approach:10.5,height:50,dive:18,low:5,glide:10.5},
  kestrel:{rotate:12,cruise:18,approach:13,height:60,dive:22,low:5,glide:12},
  tourer:{rotate:32,cruise:46,approach:38,height:110,dive:50,low:12,climb:2.6,ready:43,glide:35},
};
export class Airplane {
  ground:any; k:any; i=0; thr=0; stage=0; fig=''; level:string; turned=0; t=0;
  constructor(id:string,level:string,ground:any){this.ground=ground;this.k=PLANES[id];this.level=level;}
  fly(next:any,target:any,s:any,dt:number){
    this.t+=dt; const k=this.k,a=attitude(s),p=s.position,v=Math.hypot(...s.velocity),h=p[1]-this.ground(p[0],p[2]),tr=next.trigger;
    if(this.fig!==next.id){this.fig=next.id;this.stage=0;this.turned=0;}
    const far=tr.kind==='landing'&&s.onGround&&(this.start||!this.flown)&&Math.hypot(p[0]-tr.zone.center[0],p[2]-tr.zone.center[2])>tr.zone.radius; if(!s.onGround&&h>3) this.flown=true;
    if(tr.kind==='takeoff'||far||(s.onGround&&tr.kind!=='landing')) { this.i=0; const c0=this.start??={x:p[0],z:p[2],h:a.heading};
      const off=(p[0]-c0.x)*Math.cos(c0.h)-(p[2]-c0.z)*Math.sin(c0.h);
      return {...NEUTRAL,throttle:1,yaw:cl(3*wrap(c0.h-0.05*off-a.heading)-1*s.rates[1]),pitch:v>k.rotate?0.45:0,roll:cl(-a.bank*2,-.5,.5)}; }
    this.start=undefined;
    if(tr.kind==='manoeuvre') {
      const m=tr.manoeuvre;
      if(m==='turnLeft'||m==='turnRight') { if((h<k.height*0.8||v<(k.ready??0))&&this.stage===0) return this.hold(s,a,v,dt,{bank:cl(this.toHeading(a,this.hd??=a.heading),-.3,.3),climbTo:k.height,h,speed:k.cruise*0.9});
        this.stage=1; this.hd=undefined; return this.hold(s,a,v,dt,{bank:(m==='turnLeft'?-1:1)*(this.level==='trainer'?42:40)*DEG,climbTo:k.height,h,speed:k.cruise}); }
      if(this.stage===0) { const base=this.hd??=a.heading; const ready=h>k.height&&Math.abs(a.bank)<0.15&&v>k.cruise;
        if(!ready) return this.hold(s,a,v,dt,{bank:cl(this.toHeading(a,base),-.4,.4),climbTo:k.height+8,h,speed:h>k.height?k.dive:k.cruise}); this.stage=1; }
      this.turned+=dt; if(this.turned>8||h<12){this.stage=0;this.turned=0;}
      if(m==='loop') return {...NEUTRAL,throttle:1,pitch:1,roll:Math.abs(a.pitch)<1?cl(-Math.sin(a.bank)*Math.sign(Math.cos(a.bank))*.3):0};
      return {...NEUTRAL,throttle:1,roll:1,pitch:0};
    }
    if(tr.kind==='pursuit') { this.hd=undefined; const q=target.position, d=Math.hypot(q[0]-p[0],q[2]-p[2]);
      // straight at where it will be, then behind it at its speed
      const lead=d/Math.max(v,1)*0.6; const aim=[q[0]+target.velocity[0]*lead,q[1],q[2]+target.velocity[2]*lead];
      const f=[Math.sin(a.heading),Math.cos(a.heading)], ahead=(q[0]-p[0])*f[0]+(q[2]-p[2])*f[1];
      const speed=cl(tr.speed+0.25*(ahead-tr.radius*0.3),k.approach,k.cruise*1.15);
      return this.hold(s,a,v,dt,{bank:this.toward(s,v,aim,this.maxBank()),climbTo:q[1],h:p[1],speed}); }
    this.hd=undefined;
    // a pass or a landing: a circuit to a long final northwards
    const g=tr.kind==='gate'?tr.gate.position:tr.zone.center, landing=tr.kind==='landing', R=k.cruise**2/(G*Math.tan(28*DEG)), D=landing?Math.max((k.climb?3:7)*R,130):(k.climb?2.5:5)*R, x0=g[0], side=-1;
    const zone=landing?Math.min(tr.zone.radius,120):0, touch=g[2]-zone*0.6, high=Math.min(k.height,40+R*0.15);
    if(tr.zone&&tr.zone.radius>300){ return this.glide(s,a,v,h,dt,g); }
    if(landing&&s.onGround) return {...NEUTRAL,yaw:cl(-2*a.heading-0.03*(p[0]-x0)),throttle:p[2]<g[2]-zone?0.25:0};
    const wps=[[x0+side*3*R,touch-R],[x0+side*2.4*R,touch-D],[x0,touch-D-1.2*R]];
    while(this.stage<3&&Math.hypot(p[0]-wps[this.stage][0],p[2]-wps[this.stage][1])<R*0.9) this.stage++;
    if(this.stage<3) return this.hold(s,a,v,dt,{bank:this.toward(s,v,[wps[this.stage][0],0,wps[this.stage][1]],28*DEG),climbTo:high,h,speed:k.cruise*0.9});
    // on final: along the line x0
    const L=Math.max(2.2*v,20), bank=this.toward(s,v,[x0,0,p[2]+L],25*DEG);
    if(p[2]>g[2]+Math.max(zone,20)){ this.stage=0; }
    if(!landing) return this.hold(s,a,v,dt,{bank,climbTo:Math.max(k.low,k.low+(g[2]-60-p[2])*0.08),h,speed:k.cruise*0.8,sink:4});
    const slope=Math.max(0,(touch-p[2])*0.08), flare=k.rotate>25?5:1.6, wheels=k.rotate>25?1.3:0.2;
    if(h<flare+wheels) { const want=-0.25-(h-wheels)*0.22; return this.hold(s,a,v,dt,{bank:cl(bank,-.15,.15),vy:want,h,idle:true}); }
    return this.hold(s,a,v,dt,{bank,climbTo:slope+wheels,h,speed:k.approach,sink:k.approach*0.16});
  }
  flown=false; start:any; hd:any;
  /** Power off, from anywhere: round onto the runway's line, which runs north through g, and down it. */
  glide(s:any,a:any,v:number,h:number,dt:number,g:number[]){ const k=this.k,wheels=k.rotate>25?1.3:0.2; if(s.onGround) return {...NEUTRAL,yaw:cl(-1.5*a.heading)};
    const flare=k.rotate>25?12:2; if(h<flare) return this.hold(s,a,v,dt,{bank:0,vy:-0.3-(h-wheels)*0.25,h,idle:true});
    return this.hold(s,a,v,dt,{bank:this.toward(s,v,[g[0],0,s.position[2]+Math.max(50,5.5*v)],29*DEG),h,glide:k.glide,idle:true}); }
  maxBank(){return ({easy:29,trainer:40,sport:42,acro:42} as any)[this.level]*DEG;}
  toHeading(a:any,want:number){return 1.2*wrap(want-a.heading);}
  toward(s:any,v:number,q:number[],max:number){const p=s.position,dx=q[0]-p[0],dz=q[2]-p[2],L=Math.hypot(dx,dz)||1,tr=Math.atan2(s.velocity[0],s.velocity[2]);
    const e=wrap(Math.atan2(dx,dz)-tr); const acc=Math.abs(e)>1.4?Math.sign(e)*99:2*v*v/Math.max(L,1.2*v)*Math.sin(e); return cl(Math.atan(acc/G),-max,max);}
  hold(s:any,a:any,v:number,dt:number,w:any){
    const vy=w.vy??(w.glide?undefined:cl(0.35*(w.climbTo-w.h),-(w.sink??v*0.18),this.k.climb?(v<this.k.approach?(w.h>15?0:1):this.k.climb):v*0.14));
    // climb rate by pitch; when slow, the nose comes down first
    let theta; const slow=Math.max(0,(this.k.climb&&!w.sink?this.k.rotate*0.97:this.k.approach*0.93)-v)/v;
    if(vy===undefined){ const e=(v-w.glide)/w.glide; this.i=cl(this.i+0.12*e*dt,-.2,.1); theta=cl(-0.07+this.i+0.7*e,-.22,.12); }
    else { const e=(vy-s.velocity[1])/v; this.i=cl(this.i+0.8*e*dt,-.25,.3); theta=cl(this.i+1.2*e,-.45,.4)-(w.idle?0:slow*1.5); }
    if(w.idle) this.thr=0; else { const e=(w.speed-v)/this.k.cruise; this.thr=cl(this.thr+0.5*e*dt,0,1); }
    const throttle=w.idle?0:cl(this.thr+3*((w.speed-v)/this.k.cruise)+0.3,0,1);
    const near=Math.max(0,(s.stall??0)-.7); return {...NEUTRAL,...this.sticks(s,a,(w.bank??0)*Math.max(0,1-2*near),theta-0.4*near,v,dt),throttle};
  }
  ii=0;
  sticks(s:any,a:any,bank:number,pitch:number,v:number,dt:number){
    if(this.level==='easy') return {roll:cl(bank/(30*DEG)),pitch:cl(pitch/(20*DEG)),yaw:0};
    if(this.level==='trainer') return {roll:cl(bank/(45*DEG)),pitch:cl(pitch/(30*DEG)),yaw:0};
    if(this.level==='sport'&&this.k.climb) { const rm=.33*v/11, want=bank+.4*(bank-a.bank); let d=0; for(;d<.8;d+=.02) if((1-d)*2.5*(1.047*d-Math.abs(want))+d*d*rm>=0) break;
      return {roll:Math.sign(want)*d,pitch:cl(pitch/(45*DEG)+0.5*(pitch-a.pitch),-.6,.6),yaw:0}; }
    if(this.level==='sport') return {roll:cl(bank/(60*DEG)+0.3*(bank-a.bank),-.8,.8),pitch:cl(pitch/(45*DEG)+0.5*(pitch-a.pitch),-.6,.6),yaw:0};
    // acro: the surfaces themselves
    const q=-s.rates[0], r=-s.rates[2], big=this.k.rotate>25, e=pitch-a.pitch, turn=G*Math.tan(cl(a.bank,-1,1))*Math.sin(a.bank)/Math.max(v,5);
    this.ii=cl(this.ii+e*dt*(big?1.2:1.5),-.6,.8);
    const stall=1-4*Math.max(0,(s.stall??0)-.8);
    return {roll:cl((bank-a.bank)*(big?1.6:1.0)-r*(big?.7:.25)),pitch:Math.min(cl(e*(big?2:1.2)+this.ii-(q-turn)*(big?1:.25)),stall)};
  }
}
export class Rotor {
  i=[0,0,0]; stage=0; fig=''; t=0;
  id:string; level:string; ground:any;
  constructor(id:string,level:string,ground:any){this.id=id;this.level=level;this.ground=ground;}
  h0:any; hover=0; top=0; thr=0.3;
  fly(next:any,target:any,s:any,dt:number){
    this.t+=dt; const p=s.position,tr=next.trigger,h=p[1]-this.ground(p[0],p[2]),heli=this.id.startsWith('heli'),fast=heli?(this.level==='acro'?9:14):this.id==='whoop'?8:14;
    if(this.fig!==next.id){this.fig=next.id;this.stage=0;this.top=0;}
    const go=(q:number[],y:number,max=fast)=>{const dx=q[0]-p[0],dz=q[2]-p[2],d=Math.hypot(dx,dz)||1,sp=Math.min(max,(heli?0.25:0.6)*d);return this.vel(s,dt,[dx/d*sp,cl(0.8*(y-p[1]),-2,3),dz/d*sp]);};
    if(tr.kind==='takeoff') return this.vel(s,dt,[0,2,0]);
    if(tr.kind==='manoeuvre') { const need=this.id==='whoop'?25:35;
      if(this.stage===0){ this.at??=[...p]; if(h>need-2&&Math.abs(attitude(s).bank)<.1&&Math.abs(attitude(s).pitch)<.15) this.stage=1; else return go(this.at,this.ground(p[0],p[2])+need); }
      this.top+=dt; if(this.top>5||h<8){this.stage=0;this.top=0;}
      if(this.top<0.6) return {...NEUTRAL,throttle:1}; // up first
      const up=rotate(s.orientation,[0,1,0])[1];
      return {...NEUTRAL,throttle:up>0.3?.6:0.05,...(tr.manoeuvre==='loop'?{pitch:1}:{roll:1})}; }
    if(tr.kind==='pursuit'){const q=target.position,v=target.velocity;return this.vel(s,dt,[v[0]+0.5*(q[0]-p[0]),cl(0.6*(q[1]-p[1]),-2,3),v[2]+0.5*(q[2]-p[2])],22);}
    if(tr.kind==='gate'){const g=tr.gate.position; if(this.stage===0){ if(Math.hypot(p[0]-g[0],p[2]-g[2]+40)<6&&p[1]<9) this.stage=1; return go([g[0],0,g[2]-40],g[1]+5);} return go([g[0],0,g[2]+30],g[1]+5);}
    if(tr.kind==='zone'){const z=tr.zone.center; return go(z,this.ground(z[0],z[2])+(Math.hypot(z[0]-p[0],z[2]-p[2])>40?25:9));}
    // landing: over the spot, then down
    const z=tr.zone.center,d=Math.hypot(z[0]-p[0],z[2]-p[2]),v=Math.hypot(s.velocity[0],s.velocity[2]);
    if(s.onGround&&d<tr.zone.radius) return {...NEUTRAL};
    if(d>1.5+(this.stage?2:0)||v>1.2){ if(!this.stage||d>4) return go(z,this.ground(z[0],z[2])+(d>12?18:6)); }
    this.stage=1; return this.vel(s,dt,[cl(.4*(z[0]-p[0]),-1,1),h>4?-1.2:-0.7,cl(.4*(z[2]-p[2]),-1,1)]);
  }
  at:any;
  /** Sticks for a velocity wanted, nose kept north. */
  vel(s:any,dt:number,w:number[],max=16,hard=false){
    const heli=this.id.startsWith('heli'),a=attitude(s),L=this.level,v=s.velocity; const n=Math.hypot(w[0],w[2]); if(n>max){w=[w[0]*max/n,w[1],w[2]*max/n];}
    const ka=heli?0.5:1.4, lim=(heli?(L==='acro'?11:16):L==='easy'?30:hard?48:32)*DEG;
    const ex=w[0]-v[0],ez=w[2]-v[2]; if(!s.onGround){this.i[0]=cl(this.i[0]+ex*dt*(heli?.06:.3),-9,9);this.i[1]=cl(this.i[1]+ez*dt*(heli?.06:.3),-9,9);}
    const ax=ka*ex+this.i[0],az=ka*ez+this.i[1]; const ch=Math.cos(a.heading),sh=Math.sin(a.heading);
    const right=ax*ch-az*sh,fwd=ax*sh+az*ch;
    const bank=cl(Math.atan(right/G),-lim,lim),pitch=cl(-Math.atan(fwd/G),-lim,lim);
    const ev=w[1]-v[1]; let throttle,roll,pit;
    const yaw=cl(heli?(-1.2*a.heading-0.5*s.rates[1]*(L==='acro'?1.5:0)):-0.35*a.heading,-.5,.5);
    if(L==='easy'){ const e=cl(w[1]/3); throttle=0.5+0.5*(Math.abs(e)<.03?0:Math.sign(e)*Math.max(.12,Math.abs(e))); }
    else { this.thr=cl(this.thr+(heli?.05:.12)*ev*dt,0.02,.95); throttle=cl(this.thr+(heli?.06:.07)*ev,0,1); if(s.onGround&&w[1]<=0) throttle=0; }
    const A:any=heli?{easy:20,trainer:25}:{easy:30,trainer:55,sport:55};
    if(A[L]){roll=cl(bank/(A[L]*DEG));pit=cl(pitch/(A[L]*DEG));}
    else if(heli&&L==='sport'){roll=cl(2.2*(bank-a.bank)/(45*DEG));pit=cl(2.2*(pitch-a.pitch)/(45*DEG));}
    else if(heli){ const q=-s.rates[0],r=-s.rates[2]; this.b[0]=cl(this.b[0]+(bank-a.bank)*dt*.4,-.5,.5);this.b[1]=cl(this.b[1]+(pitch-a.pitch)*dt*.4,-.5,.5);
      roll=cl(.9*(bank-a.bank)-.5*r+this.b[0]);pit=cl(.9*(pitch-a.pitch)-.7*q+this.b[1]); }
    else { roll=cl(1.6*(bank-a.bank),-.6,.6);pit=cl(1.6*(pitch-a.pitch),-.6,.6); }
    return {...NEUTRAL,roll,pitch:pit,yaw:heli&&L==='acro'?this.pedal(a,s,dt):yaw,throttle};
  }
  b=[0,0]; yi=0;
  pedal(a:any,s:any,dt:number){this.yi=cl(this.yi-a.heading*dt*.3,-.8,.8);return cl(-1.2*a.heading-1.0*s.rates[1]+this.yi);}
}
