// Standalone, dependency-free pitch-analysis engine. All frequencies are in Hz.
export const NAMES = ['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'];
export const toMidi = (hz,a4=440) => 69+12*Math.log2(hz/a4);
export const toHz = (midi,a4=440) => a4*2**((midi-69)/12);
export const noteName = midi => Number.isFinite(midi) ? NAMES[((Math.round(midi)%12)+12)%12]+(Math.floor(Math.round(midi)/12)-1) : '—';
export const clamp = (n,lo,hi) => Math.max(lo,Math.min(hi,n));
export function detectPitch(input, sampleRate, floor=65, ceiling=1400) {
  // Box-filter decimation reduces CPU while retaining vocal fundamentals.
  const step=Math.max(1,Math.floor(sampleRate/12000)), rate=sampleRate/step;
  const n=Math.floor(input.length/step), x=new Float32Array(n);
  let mean=0,power=0;
  for(let i=0;i<n;i++){let v=0;for(let k=0;k<step;k++)v+=input[i*step+k];x[i]=v/step;mean+=x[i]}
  mean/=n;for(let i=0;i<n;i++){x[i]-=mean;power+=x[i]*x[i]}
  const rms=Math.sqrt(power/n), db=20*Math.log10(Math.max(rms,1e-8));
  if(db < -56 || !Number.isFinite(db)) return {hz:0,clarity:0,db};
  const max=Math.min(Math.floor(rate/floor),Math.floor(n/2)-1), min=Math.max(2,Math.floor(rate/ceiling));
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
  if(lag>min && lag<max && Math.abs(a-2*b+c)>1e-9)fine=lag+clamp((a-c)/(2*(a-2*b+c)),-.5,.5);
  const hz=rate/fine;
  return hz>=floor*.99&&hz<=ceiling*1.01?{hz,clarity:1-b,db}:{hz:0,clarity:0,db};
}
export function nearestFrame(frames,t,maxGap=.065){
  if(!frames.length) return null;
  let lo=0,hi=frames.length-1;
  while(lo<hi){const mid=(lo+hi)>>1;if(frames[mid].t<t)lo=mid+1;else hi=mid}
  const a=frames[lo],b=frames[lo-1],p=b&&Math.abs(b.t-t)<Math.abs(a.t-t)?b:a;
  return Math.abs(p.t-t)<=maxGap?p:null;
}
export function stableRange(frames,a4=440){
  const counts=new Map();
  for(const p of frames)if(p.hz>0&&p.clarity>=.8){const n=Math.round(toMidi(p.hz,a4));counts.set(n,(counts.get(n)||0)+1)}
  const stable=[...counts].filter(([,count])=>count>=3).map(([note])=>note);
  return stable.length?{low:Math.min(...stable),high:Math.max(...stable)}:null;
}
export function stats(take,ref=[],{a4=440,tolerance=50,offset=0,target=null}={}){
  let matched=0,total=0,sum=0,voiced=0;const covered=new Set();
  const countRef=ref.filter(p=>p.hz>0).length;
  for(const p of take){
    if(!(p.hz>0))continue;voiced++;
    const m=toMidi(p.hz,a4);let expected;
    if(ref.length){const r=nearestFrame(ref,p.t+offset);if(!r||!r.hz)continue;expected=toMidi(r.hz,a4);covered.add(r.t)}
    else expected=target??Math.round(m);
    const error=Math.abs((m-expected)*100);sum+=error;total++;if(error<=tolerance)matched++;
  }
  return {score:total?100*matched/total:null,mae:total?sum/total:null,coverage:countRef?100*covered.size/countRef:null,voiced:voiced*.04,range:stableRange(take,a4),compared:total};
}
export function estimateKey(points,a4=440){
  const hist=Array(12).fill(0);let count=0;
  for(const p of points)if(p.hz>0){hist[((Math.round(toMidi(p.hz,a4))%12)+12)%12]++;count++}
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
  const beat=60/bpm, duration=notes.reduce((s,n)=>s+n.beats*beat,0), samples=new Float32Array(Math.ceil(duration*rate)),frames=[];
  let cursor=0;
  for(const n of notes){const length=Math.round(n.beats*beat*rate),hz=n.midi==null?0:toHz(n.midi,a4);for(let k=0;k<length&&cursor+k<samples.length;k++){const t=k/rate,env=Math.min(1,t/.035,(length-k)/rate/.06);if(hz)samples[cursor+k]=.30*Math.max(0,env)*(Math.sin(2*Math.PI*hz*t)+.22*Math.sin(4*Math.PI*hz*t)+.06*Math.sin(6*Math.PI*hz*t))}cursor+=length}
  let t=0,index=0,boundary=notes[0]?.beats*beat||0;
  while(t<duration){while(t>=boundary&&index<notes.length-1){index++;boundary+=notes[index].beats*beat}const n=notes[index];frames.push({t,hz:n?.midi==null?0:toHz(n.midi,a4),clarity:1,db:-14});t+=.04}
  return {blob:wavBlob(samples,rate),frames,duration};
}
