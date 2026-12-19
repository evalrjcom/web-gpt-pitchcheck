// Standalone, dependency-free pitch-analysis engine. All frequencies are in Hz.
export const NAMES = ['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'];
export const toMidi = (hz,a4=440) => 69+12*Math.log2(hz/a4);
export const toHz = (midi,a4=440) => a4*2**((midi-69)/12);
export const noteName = midi => Number.isFinite(midi) ? NAMES[((Math.round(midi)%12)+12)%12]+(Math.floor(Math.round(midi)/12)-1) : '—';
export const clamp = (n,lo,hi) => Math.max(lo,Math.min(hi,n));
export function detectPitch(input, sampleRate, floor=65, ceiling=1400) {
  // AUDIT: Validate inputs before allocating arrays or computing lag bounds.
  if (!input?.length || !Number.isFinite(sampleRate) || sampleRate<=0 ||
      !Number.isFinite(floor) || !Number.isFinite(ceiling) || floor<=0 || ceiling<=floor)
    return {hz:0,clarity:0,db:-160};
  // Box-filter decimation reduces CPU while retaining vocal fundamentals.
  const step=Math.max(1,Math.floor(sampleRate/12000)), rate=sampleRate/step;
  const n=Math.floor(input.length/step), x=new Float32Array(n);
  let mean=0,power=0;
  for(let i=0;i<n;i++){let v=0;for(let k=0;k<step;k++)v+=input[i*step+k];x[i]=v/step;mean+=x[i]}
  mean/=n;for(let i=0;i<n;i++){x[i]-=mean;power+=x[i]*x[i]}
  const rms=Math.sqrt(power/n), db=20*Math.log10(Math.max(rms,1e-8));
  if(db < -56 || !Number.isFinite(db)) return {hz:0,clarity:0,db:Number.isFinite(db)?db:-160};
  const max=Math.min(Math.ceil(rate/floor),Math.floor(n/2)-1), min=Math.max(2,Math.floor(rate/ceiling)-1);
  if(max<=min) return {hz:0,clarity:0,db};
  const d=new Float32Array(max+1);d[0]=1;let running=0;
  const width=n-max;
  // YIN difference function and cumulative-mean normalization.
  for(let tau=1;tau<=max;tau++){let sum=0;for(let j=0;j<width;j++){const diff=x[j]-x[j+tau];sum+=diff*diff}running+=sum;d[tau]=running>0?sum*tau/running:1}
  let lag=-1;
  for(let t=min;t<=max;t++){if(d[t]<.13){while(t<max && d[t+1]<d[t])t++;lag=t;break}}
  if(lag<0){let best=min;for(let t=min+1;t<=max;t++)if(d[t]<d[best])best=t;if(d[best]<.20)lag=best}
  if(lag<0) return {hz:0,clarity:0,db};
  const a=d[lag-1],b=d[lag],c=d[lag+1];let fine=lag;
  if(lag>1 && lag<max && Math.abs(a-2*b+c)>1e-9)fine=lag+clamp((a-c)/(2*(a-2*b+c)),-.5,.5);
  let hz=rate/fine,clarity=1-b;
  // Check spectral support for a missed fundamental below a strong second harmonic.
  // Hann-windowed projections avoid mistaking leakage from a pure sinusoid for a subharmonic.
  const amplitude=f=>{let re=0,im=0;const angle=2*Math.PI*f/rate;for(let i=0;i<n;i++){const v=x[i]*(.5-.5*Math.cos(2*Math.PI*i/Math.max(1,n-1)));re+=v*Math.cos(angle*i);im+=v*Math.sin(angle*i)}return Math.hypot(re,im)};
  if(hz/2>=floor && fine*2<max && clarity>.8){
    const half=hz/2,main=amplitude(hz),fundamental=amplitude(half),third=amplitude(half*3);
    const periodic=d[Math.round(fine*2)]??1;
    if(main>0 && fundamental>main*.12 && (fundamental>main*.28||third>main*.06) && periodic<.20 && periodic<=b+.05){
      hz=half;clarity=1-periodic;
    }
  }
  return hz>=floor*.99&&hz<=ceiling*1.01?{hz,clarity,db}:{hz:0,clarity:0,db};
}
// AUDIT: Binary-search helpers keep long timelines efficient and avoid false
// matches beyond the actual temporal support of either recording.
export function lowerBound(frames,t){
  let lo=0,hi=frames.length;
  while(lo<hi){const mid=(lo+hi)>>1;if(frames[mid].t<t)lo=mid+1;else hi=mid}
  return lo;
}
export function nearestFrame(frames,t,maxGap=.065){
  if(!frames.length || !Number.isFinite(t) || maxGap<0) return null;
  const i=lowerBound(frames,t),a=frames[i],b=frames[i-1];
  const p=!a?b:!b?a:Math.abs(b.t-t)<Math.abs(a.t-t)?b:a;
  return p&&Math.abs(p.t-t)<=maxGap?p:null;
}
const valid = p => Number.isFinite(p?.hz)&&p.hz>0&&Number.isFinite(p.t);
export function stableRange(frames,a4=440){
  // AUDIT: Require three consecutive readings, not three isolated glitches.
  let last=null,run=0,lastTime=-Infinity,low=Infinity,high=-Infinity;
  for(const p of frames){
    if(!valid(p)||!Number.isFinite(p.clarity)||p.clarity<.8){last=null;run=0;continue}
    const n=Math.round(toMidi(p.hz,a4));
    run=n===last && p.t>lastTime && p.t-lastTime<=.14?run+1:1;
    last=n;lastTime=p.t;
    if(run>=3){low=Math.min(low,n);high=Math.max(high,n)}
  }
  return Number.isFinite(low)?{low,high}:null;
}
export function stats(take,ref=[],{a4=440,tolerance=25,offset=0,target=null,takeScale=1}={}){
  // AUDIT: Measure voiced time from timestamps; cap gaps to avoid counting
  // backgrounded tabs as singing. The reference grid, not microphone frame
  // count, determines coverage, making it independent of display refresh rate.
  let matched=0,total=0,sum=0,voiced=0,covered=0,countRef=0;
  const scale=Number.isFinite(takeScale)&&takeScale>0?takeScale:1;
  for(let i=0;i<take.length;i++){
    const p=take[i];if(!valid(p))continue;
    const dt=take[i+1]?take[i+1].t-p.t:take[i-1]?p.t-take[i-1].t:.04*scale;
    voiced+=Math.min(.10,Math.max(0,dt/scale));
  }
  const scorePair=(p,expected)=>{
    const error=Math.abs((toMidi(p.hz,a4)-expected)*100);
    sum+=error;total++;if(error<=tolerance)matched++;
  };
  if(ref.length){
    for(const r of ref){
      if(!valid(r))continue;countRef++;
      // Sample nearest take frame at each reference time (including silence).
      const p=nearestFrame(take,r.t-offset,Math.min(.08,.055*scale+.015));
      if(!valid(p))continue;covered++;scorePair(p,toMidi(r.hz,a4));
    }
  }else{
    for(const p of take)if(valid(p)){
      const m=toMidi(p.hz,a4);scorePair(p,target??Math.round(m));
    }
  }
  return {score:total?100*matched/total:null,mae:total?sum/total:null,
    coverage:countRef?100*covered/countRef:null,voiced,range:stableRange(take,a4),compared:total};
}
export function estimateKey(points,a4=440){
  const hist=Array(12).fill(0);let count=0;
  for(const p of points)if(valid(p)){hist[((Math.round(toMidi(p.hz,a4))%12)+12)%12]++;count++}
  if(count<20||hist.filter(x=>x>0).length<3)return '—';
  const profiles=[[6.35,2.23,3.48,2.33,4.38,4.09,2.52,5.19,2.39,3.66,2.29,2.88],[6.33,2.68,3.52,5.38,2.6,3.53,2.54,4.75,3.98,2.69,3.34,3.17]];
  const corr=(a,b)=>{const ma=a.reduce((x,y)=>x+y,0)/12,mb=b.reduce((x,y)=>x+y,0)/12;let dot=0,aa=0,bb=0;for(let i=0;i<12;i++){const x=a[i]-ma,y=b[i]-mb;dot+=x*y;aa+=x*x;bb+=y*y}return dot/Math.sqrt(aa*bb||1)};
  const candidates=[];for(let root=0;root<12;root++)for(let mode=0;mode<2;mode++)candidates.push({name:NAMES[root]+(mode?' minor':' major'),score:corr(hist,Array.from({length:12},(_,i)=>profiles[mode][(i-root+12)%12]))});
  candidates.sort((a,b)=>b.score-a.score);
  return candidates[0].score>.45&&candidates[0].score-candidates[1].score>.035?candidates[0].name:'Ambiguous';
}
export function wavBlob(samples,rate){
  const buffer=new ArrayBuffer(44+samples.length*2),v=new DataView(buffer);
  const text=(o,s)=>{for(let i=0;i<s.length;i++)v.setUint8(o+i,s.charCodeAt(i))};
  text(0,'RIFF');v.setUint32(4,buffer.byteLength-8,true);text(8,'WAVE');text(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,rate,true);v.setUint32(28,rate*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);text(36,'data');v.setUint32(40,samples.length*2,true);
  for(let i=0;i<samples.length;i++)v.setInt16(44+i*2,Math.round(clamp(samples[i],-1,1)*32767),true);
  return new Blob([buffer],{type:'audio/wav'});
}
export function makeMelody(notes,bpm=85,a4=440,rate=24000){
  // AUDIT: Reject invalid or oversized exercises; use integer sample boundaries
  // and derive frame times from those same boundaries (no accumulated drift).
  if(!Array.isArray(notes)||!Number.isFinite(bpm)||bpm<=0||!Number.isFinite(a4)||a4<=0||
    !Number.isInteger(rate)||rate<8000||rate>96000||
    notes.some(n=>!n||!Number.isFinite(n.beats)||n.beats<=0||
      (n.midi!=null&&(!Number.isFinite(n.midi)||n.midi<0||n.midi>127))))
    throw new RangeError('Invalid melody parameters');
  const beat=60/bpm,seconds=notes.reduce((s,n)=>s+n.beats*beat,0);
  if(seconds>900||seconds*rate>24e6)throw new RangeError('Melody is too long');
  const boundaries=[0];let cumulative=0;
  for(const n of notes){cumulative+=n.beats*beat;boundaries.push(Math.round(cumulative*rate))}
  const samples=new Float32Array(boundaries.at(-1)),frames=[],duration=samples.length/rate;
  const hzAt=n=>n?.midi==null?0:toHz(n.midi,a4);
  for(let j=0;j<notes.length;j++){
    const start=boundaries[j],length=boundaries[j+1]-start,hz=hzAt(notes[j]);
    if(!hz)continue;
    for(let k=0;k<length;k++){const t=k/rate,env=Math.min(1,t/.035,(length-k)/rate/.06);
      samples[start+k]=.30*Math.max(0,env)*(Math.sin(2*Math.PI*hz*t)+(2*hz<rate/2?.22*Math.sin(4*Math.PI*hz*t):0)+(3*hz<rate/2?.06*Math.sin(6*Math.PI*hz*t):0))}
  }
  let index=0;
  for(let i=0;i*.04<duration;i++){
    const t=i*.04;while(index<notes.length-1&&t*rate>=boundaries[index+1])index++;
    const hz=hzAt(notes[index]);frames.push({t,hz,clarity:hz?1:0,db:hz?-14:-160});
  }
  return {blob:wavBlob(samples,rate),frames,duration};
}
