import {measureLoudness} from './loudness.js';
import {resonancePeaks} from './vocal-pro.js';
// Dependency-free FFT, averaged spectral energy, and recording-level metering.
// This is sample-peak/RMS analysis, not LUFS, true-peak or a voice identity model.
export const FREQ_MIN=20,FREQ_MAX=20000,BINS=100;
export const BANDS=[
  {name:'Rumble',lo:20,hi:80,description:'Low noise and plosives'},
  {name:'Body',lo:80,hi:250,description:'Weight and fundamental'},
  {name:'Warmth',lo:250,hi:500,description:'Warmth or boxiness'},
  {name:'Midrange',lo:500,hi:2000,description:'Vowel and word definition'},
  {name:'Presence',lo:2000,hi:5000,description:'Clarity and forwardness'},
  {name:'Sibilance',lo:5000,hi:8000,description:'S sounds and brightness'},
  {name:'Air',lo:8000,hi:20000,description:'Upper harmonics and air'}
];
const EPS=1e-16;
export const dbPower=p=>10*Math.log10(Math.max(EPS,p));
export const dbAmplitude=a=>20*Math.log10(Math.max(1e-8,a));
export const logFrequency=i=>FREQ_MIN*(FREQ_MAX/FREQ_MIN)**(i/BINS);
// Per-worker FFT plans reuse scratch buffers and avoid trigonometry in the hot loop.
const plans=new Map();
function fftPlan(n){
 if(plans.has(n))return plans.get(n);
 const rev=new Uint32Array(n),window=new Float64Array(n),stages=[];
 for(let i=0,j=0;i<n;i++){rev[i]=j;window[i]=.5-.5*Math.cos(2*Math.PI*i/(n-1));let bit=n>>1;while(bit&&(j&bit)){j^=bit;bit>>=1}j^=bit}
 for(let len=2;len<=n;len*=2){const re=new Float64Array(len/2),im=new Float64Array(len/2);for(let j=0;j<len/2;j++){re[j]=Math.cos(-2*Math.PI*j/len);im[j]=Math.sin(-2*Math.PI*j/len)}stages.push({len,re,im})}
 const p={rev,window,stages,r:new Float64Array(n),im:new Float64Array(n)};if(plans.size>=8)plans.delete(plans.keys().next().value);plans.set(n,p);return p;
}
export function fftPower(input,rate,n=4096,offset=0){
  if(!Number.isFinite(rate)||rate<=0||!Number.isInteger(n)||n<32||n>32768||(n&(n-1))||!Number.isInteger(offset)||offset<0||!input?.length)throw Error('Invalid FFT parameters');
  // AUDIT: Window actual samples of short clips, then zero-pad; avoid attenuating their first milliseconds.
  const length=Math.min(n,Math.max(0,input.length-offset));if(!length)throw Error('Empty FFT window');
  const {r,im,rev,window,stages}=fftPlan(n);im.fill(0);let windowPower=0;
  for(let i=0;i<n;i++){const w=i>=length?0:length<3?1:length===n?window[i]:.5-.5*Math.cos(2*Math.PI*i/(length-1));windowPower+=w*w;const x=input[offset+i];r[rev[i]]=(Number.isFinite(x)?x:0)*w}
  for(const {len,re,im:tw} of stages)for(let i=0;i<n;i+=len)for(let j=0;j<len/2;j++){const a=i+j,b=a+len/2,br=r[b]*re[j]-im[b]*tw[j],bi=r[b]*tw[j]+im[b]*re[j];r[b]=r[a]-br;im[b]=im[a]-bi;r[a]+=br;im[a]+=bi}
  const powers=new Float64Array(n/2+1);for(let i=0;i<powers.length;i++)powers[i]=(r[i]**2+im[i]**2)*(i===0||i===n/2?1:2)/(n*windowPower);
  return {powers,binHz:rate/n};
}
function aggregate(powers,binHz){
  const bins=Array(BINS).fill(0),bands=Array(BANDS.length).fill(0);let total=0,moment=0,dominantHz=0,max=-1;
  for(let i=1;i<powers.length;i++){const f=i*binHz;if(f<FREQ_MIN||f>FREQ_MAX)continue;const p=powers[i];total+=p;moment+=p*f;if(p>max){max=p;dominantHz=f}
    const j=Math.min(BINS-1,Math.floor(BINS*Math.log(f/FREQ_MIN)/Math.log(FREQ_MAX/FREQ_MIN)));bins[j]+=p;
    const b=BANDS.findIndex((r,k)=>f>=r.lo&&(f<r.hi||k===BANDS.length-1&&f<=r.hi));if(b>=0)bands[b]+=p;
  }
  // Interpolate empty narrow log bins at low frequencies to avoid sparse visual spikes.
  const counts=Array(BINS).fill(0);for(let i=1;i<powers.length;i++){const f=i*binHz;if(f<FREQ_MIN||f>FREQ_MAX)continue;counts[Math.min(BINS-1,Math.floor(BINS*Math.log(f/FREQ_MIN)/Math.log(FREQ_MAX/FREQ_MIN)))]++}
  const maxHz=Math.min(FREQ_MAX,(powers.length-1)*binHz);
  const line=bins.map((p,i)=>counts[i]?dbPower(p/counts[i]):null);
  for(let i=0;i<line.length;i++)if(line[i]===null&&logFrequency(i+.5)<=maxHz){let a=i-1,b=i+1;while(a>=0&&line[a]===null)a--;while(b<line.length&&line[b]===null)b++;if(a>=0&&b<line.length)line[i]=line[a]+(line[b]-line[a])*(i-a)/(b-a);else if(b<line.length)line[i]=line[b];else if(a>=0)line[i]=line[a]}
  // AUDIT: Never fabricate FFT display bins above the source Nyquist limit.
  for(let i=0;i<line.length;i++)if(logFrequency(i+.5)>maxHz)line[i]=null;
  return {line,bands:bands.map(p=>total>EPS?100*p/total:0),centroid:total>EPS?moment/total:0,dominantHz:total>EPS?dominantHz:0,energy:total,maxHz};
}
export function levelMetrics(samples){
  let sum=0,peak=0,clipped=0,count=0;
  for(const x of samples){if(!Number.isFinite(x))continue;sum+=x*x;peak=Math.max(peak,Math.abs(x));if(Math.abs(x)>=.999)clipped++;count++}
  const rms=count?Math.sqrt(sum/count):0;
  return {rms:dbAmplitude(rms),peak:dbAmplitude(peak),crest:rms>EPS?dbAmplitude(peak/rms):null,clipping:count?100*clipped/count:0,samples:count,silent:rms<1e-5};
}
export function liveSpectrum(samples,rate,n=4096){
  const offset=Math.max(0,samples.length-n),{powers,binHz}=fftPower(samples,rate,n,offset);
  return {...aggregate(powers,binHz),...levelMetrics(samples),resonances:resonancePeaks(samples,rate)};
}
export function analyzeSpectrum(samples,rate,{maxFrames=280}={}){
  if(!Number.isInteger(maxFrames)||maxFrames<1||maxFrames>1000||!samples?.length)throw Error('Invalid spectrum input');
  const n=4096,span=Math.max(0,samples.length-n),frames=Math.max(1,Math.min(maxFrames,Math.ceil(samples.length/(n/2)))),sum=new Float64Array(n/2+1),spectrogram=[];
  for(let i=0;i<frames;i++){
    const at=Math.round(span*i/Math.max(1,frames-1)),{powers,binHz}=fftPower(samples,rate,n,at);
    for(let j=0;j<sum.length;j++)sum[j]+=powers[j]/frames;
    // Limit spectrogram resolution so large source files stay cheap to display/store.
    const p=aggregate(powers,binHz);spectrogram.push(p.line.map((x,j)=>x===null||logFrequency(j+.5)>p.maxHz?null:Math.max(-120,Math.round(x))));
  }
  return {...aggregate(sum,rate/n),...levelMetrics(samples),spectrogram,duration:samples.length/rate,rate,loudness:measureLoudness(samples,rate),resonances:resonancePeaks(samples.subarray(Math.max(0,Math.floor(samples.length/2)-4096),Math.max(1,Math.floor(samples.length/2))),rate)};
}
export function bandDelta(take,reference){
  return BANDS.map((b,i)=>({name:b.name,delta:!take?.silent&&!reference?.silent&&take?.maxHz>=b.hi&&reference?.maxHz>=b.hi&&take?.bands?.[i]>0.01&&reference?.bands?.[i]>0.01?10*Math.log10(take.bands[i]/reference.bands[i]):null}));
}
export function encodeWav(buffer,{normalize=false}={}){
  // AUDIT: Reject malformed or oversized buffers before allocating RIFF/PCM output.
  const channels=buffer.numberOfChannels,frames=buffer.length,rate=buffer.sampleRate;
  if(!Number.isInteger(channels)||channels<1||channels>32||!Number.isInteger(frames)||frames<1||!Number.isInteger(rate)||rate<1||rate>384000||frames*channels*2>256*1024*1024)throw Error('Unsupported WAV dimensions or output exceeds 256 MiB');
  const data=Array.from({length:channels},(_,i)=>buffer.getChannelData(i));if(data.some(ch=>ch.length!==frames))throw Error('Invalid WAV channel length');
  let peak=0;for(const ch of data)for(const x of ch)if(Number.isFinite(x))peak=Math.max(peak,Math.abs(x));
  const target=10**(-1/20),gain=peak>0?(normalize?target/peak:Math.min(1,target/peak)):1;
  const out=new ArrayBuffer(44+frames*channels*2),v=new DataView(out);
  const str=(offset,s)=>{for(let i=0;i<s.length;i++)v.setUint8(offset+i,s.charCodeAt(i))};
  str(0,'RIFF');v.setUint32(4,out.byteLength-8,true);str(8,'WAVE');str(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,channels,true);v.setUint32(24,buffer.sampleRate,true);v.setUint32(28,buffer.sampleRate*channels*2,true);v.setUint16(32,channels*2,true);v.setUint16(34,16,true);str(36,'data');v.setUint32(40,out.byteLength-44,true);
  let o=44;for(let i=0;i<frames;i++)for(const ch of data){const x=Math.max(-1,Math.min(1,(Number.isFinite(ch[i])?ch[i]:0)*gain));v.setInt16(o,Math.round(x*32767),true);o+=2}
  return new Blob([out],{type:'audio/wav'});
}

// Bounded time-based waterfall and independent absolute/relative peak hold.
export function createLiveHistory({seconds=20,interval=200}={}){
  if(!Number.isFinite(seconds)||seconds<=0||seconds>120||!Number.isFinite(interval)||interval<20)throw Error('Invalid live history limits');
  let frames=[],absolute=null,relative=null,last=-Infinity,latest=-Infinity;
  return {
    push(value,now){
      if(!Number.isFinite(now)||now<latest||value?.line?.length!==BINS)return;latest=now;
      const peak=Math.max(-160,...value.line.filter(Number.isFinite));
      if(!value.silent){
        const a=value.line.map((v,i)=>Number.isFinite(v)&&logFrequency(i+.5)<=value.maxHz?v:null),r=a.map(v=>v===null?null:v-peak);
        const merge=(old,line)=>line.map((v,i)=>v===null?old?.[i]??null:Math.max(v,old?.[i]??-Infinity));
        absolute=merge(absolute,a);relative=merge(relative,r);
      }
      frames=frames.filter(f=>now-f.time<=seconds*1000);
      if(now-last>=interval){frames.push({time:now,line:value.silent?Array(BINS).fill(null):value.line.map((v,i)=>Number.isFinite(v)&&logFrequency(i+.5)<=value.maxHz?v:null)});last=now;}
    },
    snapshot:()=>({frames,absolute,relative,seconds}),
    resetPeaks(){absolute=relative=null;},
    clear(){frames=[];absolute=relative=null;last=latest=-Infinity;}
  };
}
