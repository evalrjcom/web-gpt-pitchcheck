import test from 'node:test';import assert from 'node:assert/strict';
import {detectPitch,toMidi,toHz,noteName,stableRange,stats,estimateKey,nearestFrame,makeMelody} from '../pitch.js';
const signal=(hz,sr=48000,seconds=.1,harmonics=false)=>Float32Array.from({length:Math.round(sr*seconds)},(_,n)=>.5*Math.sin(2*Math.PI*hz*n/sr)+(harmonics?.25*Math.sin(4*Math.PI*hz*n/sr):0));
test('note / frequency conversion',()=>{assert.equal(noteName(69),'A4');assert.equal(noteName(60),'C4');assert.equal(toMidi(440),69);assert.equal(toHz(69),440)});
for(const sr of [44100,48000,96000])for(const hz of [65.4,82.41,110,261.63,440,880,1200])test('detect '+hz+'Hz at '+sr,()=>{const p=detectPitch(signal(hz,sr,.1,true),sr);const cents=Math.abs(1200*Math.log2(p.hz/hz));assert.ok(cents<18,JSON.stringify({p,cents}));assert.ok(p.clarity>.8)});
test('reject silence and white noise',()=>{assert.equal(detectPitch(new Float32Array(4096),48000).hz,0);let seed=7;const noise=Float32Array.from({length:4096},()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32-.5});assert.equal(detectPitch(noise,48000).hz,0)});
const frames=(midi,n=4,start=0)=>Array.from({length:n},(_,i)=>({t:start+i*.04,hz:toHz(midi),clarity:1,db:-15}));
test('range rejects one-off outlier',()=>assert.deepEqual(stableRange([...frames(60),...frames(72,4,.16),...frames(84,1,.32)]),{low:60,high:72}));
test('match scoring, exact and octave errors',()=>{const ref=frames(60),take=frames(60);assert.equal(stats(take,ref).score,100);assert.equal(stats(frames(72),ref).score,0);assert.equal(stats(take,ref).coverage,100);assert.equal(stats(take,[]).score,100)});
test('silence and out-of-reference do not get perfect scores',()=>{assert.equal(stats([],frames(60)).score,null);assert.equal(stats(frames(60,4,10),frames(60)).score,null);assert.equal(nearestFrame(frames(60),2),null)});
test('take offset aligns the comparison',()=>assert.equal(stats(frames(60,4,1),frames(60),{offset:-1}).score,100));
test('key estimator avoids single-note guesses',()=>assert.equal(estimateKey(frames(60,50)),'—'));
test('original melody creates playable WAV with expected timestamps',async()=>{const d=makeMelody([{midi:60,beats:1},{midi:64,beats:1}],120);assert.equal(d.duration,1);assert.equal(d.blob.type,'audio/wav');const data=new DataView(await d.blob.arrayBuffer());assert.equal(data.getUint32(24,true),24000);assert.equal(d.frames[0].hz,toHz(60));assert.equal(d.frames.find(x=>x.t>=.5).hz,toHz(64))});

// Regression tests added by v1.0.1 audit.
test('invalid or nonfinite detector inputs fail closed',()=>{
  for(const args of [[new Float32Array(0),48000],[new Float32Array(4096),0],[new Float32Array(4096),48000,0],[new Float32Array(4096).fill(NaN),48000]]) {
    const p=detectPitch(...args);assert.equal(p.hz,0);assert.ok(Number.isFinite(p.db));
  }
});
test('range rejects repeated isolated excursions separated by silence',()=>{
  const a=frames(60), b=[{t:.2,hz:toHz(84),clarity:1},{t:.24,hz:0,clarity:0},{t:.28,hz:toHz(84),clarity:1},{t:.55,hz:toHz(84),clarity:1}];
  assert.deepEqual(stableRange([...a,...b]),{low:60,high:60});
});
test('reference coverage is independent of microphone cadence',()=>{
  const ref=frames(60,100),take=Array.from({length:80},(_,i)=>({t:i*.05,hz:toHz(60),clarity:1}));
  const result=stats(take,ref);assert.equal(result.score,100);assert.ok(result.coverage>=99);
  assert.ok(Math.abs(result.voiced-4)<.1);
});
test('voiced time excludes long capture gaps and accounts for tempo scaling',()=>{
  const p=[{t:0,hz:440,clarity:1},{t:.02,hz:440,clarity:1},{t:10,hz:440,clarity:1}];
  const s=stats(p,[],{takeScale:.5});assert.ok(s.voiced<=.25);
});
test('default chromatic tuner distinguishes a 40-cent error from matched pitch',()=>{
  assert.equal(stats(frames(60.4)).score,0);
  assert.equal(stats(frames(60.15)).score,100);
});
test('silence in take reduces coverage rather than counting as in tune',()=>{
  const ref=frames(60,100),take=ref.map((p,i)=>i>40&&i<90?{...p,hz:0}:p);
  const s=stats(take,ref);assert.equal(s.score,100);assert.ok(s.coverage>=48&&s.coverage<=55);
});
test('melody rejects invalid tempo, notes, and excessive lengths',()=>{
  for(const [notes,bpm] of [[[{midi:60,beats:1}],0],[[{midi:60,beats:-1}],80],[[{midi:NaN,beats:1}],80],[[{midi:60,beats:2000}],60]])assert.throws(()=>makeMelody(notes,bpm),RangeError);
});
test('rest frames are explicitly unvoiced and exact sample duration is returned',()=>{
  const d=makeMelody([{midi:null,beats:1},{midi:60,beats:1}],91);
  assert.equal(d.frames[0].hz,0);assert.equal(d.frames[0].clarity,0);
  assert.equal(Math.round(d.duration*24000),Math.round(120/91*24000));
});
test('range rejects duplicate timestamps and unknown clarity',()=>{
 const p={t:0,hz:440,clarity:1};
 assert.equal(stableRange([p,p,p]),null);
 assert.equal(stableRange([0,.04,.08].map(t=>({t,hz:440,clarity:NaN}))),null);
});
