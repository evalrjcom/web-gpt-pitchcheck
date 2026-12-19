import {test} from 'node:test';import assert from 'node:assert/strict';
import {fftPower,analyzeSpectrum,liveSpectrum,levelMetrics,bandDelta,encodeWav} from '../spectrum.js';
const wave=(f,amp=.5,sr=48000,n=8192)=>Float32Array.from({length:n},(_,i)=>amp*Math.sin(2*Math.PI*f*i/sr));
test('FFT resolves known 1 kHz sine within bin width',()=>{const r=fftPower(wave(1000),48000);const max=r.powers.indexOf(Math.max(...r.powers));assert.ok(Math.abs(max*r.binHz-1000)<=r.binHz)});
test('RMS and peak reflect sine amplitude',()=>{const x=wave(1000,.5,48000,48000),r=levelMetrics(x);assert.ok(Math.abs(r.rms+9.03)<.1);assert.ok(Math.abs(r.peak+6.02)<.1);assert.ok(Math.abs(r.crest-3.01)<.1)});
test('clip percentage reports saturated samples',()=>assert.equal(levelMetrics(Float32Array.of(1,-1,.2,-.2)).clipping,50));
test('spectrum recognizes presence band and spectral centroid',()=>{const r=analyzeSpectrum(wave(3500),48000);assert.ok(r.bands[4]>99);assert.ok(Math.abs(r.centroid-3500)<40);assert.ok(r.spectrogram.length>0);assert.equal(r.line.length,100)});
test('normalized band comparison is invariant to gain',()=>{const a=analyzeSpectrum(wave(3500,.3),48000),b=analyzeSpectrum(wave(3500,.6),48000);assert.ok(Math.abs(bandDelta(b,a)[4].delta)<.01);assert.ok(Math.abs(b.rms-a.rms-6.02)<.1)});
test('silence is flagged with finite level metrics',()=>{const r=liveSpectrum(new Float32Array(8192),48000);assert.ok(r.silent);assert.equal(r.centroid,0);assert.equal(r.bands.reduce((a,b)=>a+b,0),0);assert.ok(Number.isFinite(r.rms))});
test('sample peak cap and WAV channel/data header',async()=>{const a=Float32Array.of(1,-1,.5),b=Float32Array.of(.5,.5,0);const blob=encodeWav({numberOfChannels:2,length:3,sampleRate:48000,getChannelData:i=>i?a:b},{normalize:false});const view=new DataView(await blob.arrayBuffer());assert.equal(view.getUint16(22,true),2);assert.equal(view.getUint32(24,true),48000);assert.equal(view.getUint32(40,true),12);assert.ok(Math.abs(view.getInt16(46,true)/32767-10**(-1/20))<.001)});

test('live history bounds frames and tracks independent peak holds',async()=>{
 const {createLiveHistory}=await import('../spectrum.js');
 const h=createLiveHistory({seconds:1,interval:200}),a=liveSpectrum(wave(440,.5),48000),b=liveSpectrum(wave(880,.1),48000);
 h.push(a,0);h.push(b,100);assert.equal(h.snapshot().frames.length,1);
 assert.ok(h.snapshot().absolute.every((v,i)=>v===null||v>=a.line[i]&&v>=b.line[i]));
 assert.equal(Math.max(...h.snapshot().relative),0);
 for(let t=200;t<=3000;t+=100)h.push(b,t);
 assert.ok(h.snapshot().frames.length<=6);assert.ok(h.snapshot().frames.every(f=>f.time>=2000));
 h.resetPeaks();assert.equal(h.snapshot().absolute,null);assert.ok(h.snapshot().frames.length>0);
 h.clear();assert.equal(h.snapshot().frames.length,0);
});
test('live history holds no peak or heat energy for silence',async()=>{
 const {createLiveHistory}=await import('../spectrum.js');const h=createLiveHistory();
 h.push(liveSpectrum(new Float32Array(8192),48000),0);
 assert.equal(h.snapshot().absolute,null);assert.ok(h.snapshot().frames[0].line.every(x=>x===null));
});
