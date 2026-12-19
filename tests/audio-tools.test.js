import test from 'node:test';import assert from 'node:assert/strict';
import {waveform,dominantChannel,calibrationSignal,findCalibration,mediaTime,timelineTime,validLoop} from '../audio-tools.js';
import {detectPitch} from '../pitch.js';
test('waveform preserves positive and negative peaks',()=>assert.deepEqual(waveform(Float32Array.from([-.8,.5,-.25,.75]),2).map(x=>x.map(v=>Math.round(v*100))),[[-80,50],[-25,75]]));
test('dominant channel tolerates inverted stereo',()=>{const a=Float32Array.from([1,-1,1]),b=a.map(x=>-x);assert.equal(dominantChannel([a,b]),a)});
for(const ms of [0,35,125,350])test('calibration recovers '+ms+' ms synthetic round-trip',()=>{const rate=48000,offset=.35,sig=calibrationSignal(rate),capture=new Float32Array(rate*1.25);const start=Math.round((offset+ms/1000)*rate);for(let i=0;i<sig.length;i++)capture[start+i]=sig[i]*.12;const r=findCalibration(capture,rate,offset);assert.ok(r);assert.ok(Math.abs(r.ms-ms)<=2);assert.ok(r.confidence>.95)});
test('calibration rejects silence',()=>assert.equal(findCalibration(new Float32Array(60000),48000,.35),null));
test('timeline/media conversions round trip',()=>{for(const rate of [.5,1,1.25])assert.ok(Math.abs(timelineTime(mediaTime(3,1,rate,.15),1,rate,.15)-3)<1e-12)});
test('A/B loop bounds reject reversed and too short selections',()=>{assert.ok(validLoop(.2,.8,4));assert.ok(!validLoop(2,1,4));assert.ok(!validLoop(0,.1,4));assert.ok(!validLoop(0,5,4))});
for(const f of [110,220,440])test('harmonic-rich fundamental '+f+' Hz',()=>{const sr=48000,x=Float32Array.from({length:8192},(_,i)=>.18*Math.sin(2*Math.PI*f*i/sr)+.55*Math.sin(4*Math.PI*f*i/sr)+.1*Math.sin(6*Math.PI*f*i/sr));const r=detectPitch(x,sr);assert.ok(Math.abs(1200*Math.log2(r.hz/f))<25,JSON.stringify(r))});
test('dominant channel does not alias a periodic signal at sparse stride',()=>{
 const a=new Float32Array(100000);for(let i=1;i<a.length;i+=2)a[i]=1;
 const b=new Float32Array(a.length).fill(.1);assert.equal(dominantChannel([a,b]),a);
});
test('waveform ignores nonfinite samples and clamps invalid bin count',()=>assert.deepEqual(waveform(Float32Array.of(NaN,Infinity,-.5,.5),1.5),[[-.5,.5]]));
test('calibration rejects malformed parameters without allocating',()=>{assert.equal(findCalibration(new Float32Array(20),NaN,.35),null);assert.equal(findCalibration(new Float32Array(20),48000,NaN),null)});
