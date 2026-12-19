// Pure DSP utilities shared by the worker and regression tests.
export function waveform(samples, bins=1200){
  const count=Math.max(1,Math.min(Number.isFinite(bins)?Math.max(1,Math.floor(bins)):1200,samples.length||1)), result=[];
  for(let i=0;i<count;i++){const start=Math.floor(i*samples.length/count),end=Math.floor((i+1)*samples.length/count);let lo=0,hi=0;for(let j=start;j<end;j++){const v=samples[j];if(Number.isFinite(v)){lo=Math.min(lo,v);hi=Math.max(hi,v)}}result.push([lo,hi])}
  return result;
}
export function dominantChannel(channels){
  const energy=channels.map(ch=>{// AUDIT: Sparse stride sampling aliases periodic waveforms; use full finite energy.
    let sum=0;for(const x of ch)if(Number.isFinite(x))sum+=x*x;return sum});
  return channels[energy.indexOf(Math.max(...energy))];
}
// Audible low-level, swept-frequency calibration signal, not a music clip.
export function calibrationSignal(rate){
  const n=Math.round(rate*.085),out=new Float32Array(n);
  for(let i=0;i<n;i++){const t=i/rate,env=Math.sin(Math.PI*i/(n-1))**2;out[i]=env*Math.sin(2*Math.PI*(680*t+8400*t*t));}
  return out;
}
export function findCalibration(samples,rate,scheduledOffset){
  // Downsample to ~6 kHz; normalized correlation rejects unrelated room noise.
  if(!samples?.length||!Number.isFinite(rate)||rate<8000||rate>384000||!Number.isFinite(scheduledOffset))return null;
  const dec=Math.max(1,Math.floor(rate/6000)),ds=a=>{const b=new Float32Array(Math.floor(a.length/dec));for(let i=0;i<b.length;i++){for(let j=0;j<dec;j++)b[i]+=a[i*dec+j]/dec}return b};
  const x=ds(samples),needle=ds(calibrationSignal(rate)),r=rate/dec;
  const beg=Math.max(0,Math.floor((scheduledOffset-.02)*r)),end=Math.min(x.length-needle.length,Math.ceil((scheduledOffset+.52)*r));
  let best=-1,index=-1,energy=0;for(const v of needle)energy+=v*v;
  for(let i=beg;i<=end;i++){let dot=0,power=0;for(let j=0;j<needle.length;j++){const a=x[i+j];dot+=a*needle[j];power+=a*a}const score=power>1e-6?Math.abs(dot)/Math.sqrt(power*energy):0;if(score>best){best=score;index=i}}
  const ms=(index/r-scheduledOffset)*1000;
  return best>=.50&&ms>=-8&&ms<=500?{ms:Math.max(0,Math.round(ms)),confidence:best}:null;
}
export function mediaTime(t,offset=0,scale=1,lead=0){return (t-offset)/scale+lead}
export function timelineTime(t,offset=0,scale=1,lead=0){return (t-lead)*scale+offset}
export function validLoop(a,b,duration){return Number.isFinite(a)&&Number.isFinite(b)&&a>=0&&b<=duration+.001&&b-a>=.2}
