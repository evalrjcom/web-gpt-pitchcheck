import {tuningReading,advanceStrobe,vibratoMetrics,phraseMetrics} from './vocal-pro.js';
import {NAMES,toMidi,toHz,noteName,detectPitch,stableRange,stats,estimateKey,nearestFrame,lowerBound,makeMelody,clamp} from './pitch.js';
import {waveform,dominantChannel,calibrationSignal,findCalibration,validLoop,mediaTime,timelineTime} from './audio-tools.js';
import {createSpectrumStudio} from './spectrum-ui.js';
import {analyzeSpectrum,liveSpectrum} from './spectrum.js';
import {saveProject,listProjects,getProject,deleteProject} from './project-store.js';
const $=id=>document.getElementById(id);
const on=(id,event,fn)=>$(id).addEventListener(event,fn);
document.querySelector('.skip-link').addEventListener('click',e=>{e.preventDefault();$('main').focus()});
let livePitchFrames=[],strobePhase=0,strobeTime=0,proReading=null,lastVibrato=0;
const state={ref:[],take:[],range:[],refDuration:0,takeDuration:0,takeScale:1,takeMediaLead:0,refUrl:null,takeUrl:null,takeBlob:null,refName:'',takeName:'',audio:null,stream:null,analyser:null,source:null,recorder:null,recording:false,startingRecord:false,finalizing:false,busyMic:false,micGeneration:0,recordGeneration:0,recordStart:0,freeStart:0,lastFrame:0,position:0,viewStart:0,viewDuration:16,target:null,octave:4,lastPitch:null,analysisToken:0,tab:'studio',lastScore:null,ear:{answer:null,correct:0,total:0}};
Object.assign(state,{refBlob:null,refWave:[],takeWave:[],fileWorker:null,fileReject:null,micWorker:null,micWorklet:null,micPending:false,calibration:null,dualPending:false});
const refAudio=new Audio(),takeAudio=new Audio();
let spectrumStudio=null;
const spectrumValues={ref:null,take:null};
function setSpectrum(kind,value){spectrumValues[kind]=value;spectrumStudio?.set(kind,value)}
refAudio.preload=takeAudio.preload='metadata';
const defaults={a4:440,tolerance:25,floor:65,latency:80,device:''};
const settings={...defaults};
const safeGet=(k,fallback)=>{try{return JSON.parse(localStorage.getItem(k))??fallback}catch{return fallback}};
const safeSet=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v));return true}catch{return false}};
// AUDIT: Preserve valid zero latency and reject corrupt persisted settings.
const saved=safeGet('pitchcheck-settings',{});
const limits={a4:[415,466],tolerance:[25,100],floor:[45,100],latency:[0,500]};
function settingValue(id,value){
  if(id==='device')return typeof value==='string'?value:'';
  const n=value==null||value===''?NaN:Number(value);
  if(!Number.isFinite(n))return defaults[id];
  if(id==='floor')return [45,65,100].includes(n)?n:defaults[id];
  if(id==='tolerance')return [25,50,100].includes(n)?n:defaults[id];
  return clamp(n,...limits[id]);
}
for(const id of Object.keys(defaults)){settings[id]=settingValue(id,saved?.[id]??defaults[id]);if(id!=='device')$(id).value=settings[id]}
const busy=()=>state.recording||state.startingRecord||state.finalizing||state.calibrationStarting||!!state.calibration;
const historyEntries=()=>{const value=safeGet('pitchcheck-history',[]);return Array.isArray(value)?value.filter(x=>x&&typeof x.name==='string'&&typeof x.date==='string').map(x=>({...x,score:Number.isFinite(x.score)?x.score:null,mae:Number.isFinite(x.mae)?x.mae:null})):[]};
const offset=()=>clamp(Number($('offset').value)||0,-10,10);
const speed=()=>Number($('speed').value);
const player=()=>state.recording?refAudio:($('listenTrack').value==='take'?takeAudio:refAudio);
// AUDIT: A seek position must not extend the track duration.
const mediaDuration=()=>Math.max(0,state.refDuration,state.takeDuration+offset());
const duration=()=>Math.max(mediaDuration(),state.recording?currentTime():0,1);
const currentTime=()=>state.recording?(state.refUrl?refAudio.currentTime:Math.max(0,(performance.now()-state.recordStart)/1000)):!player().paused?(player()===takeAudio?Math.max(0,(player().currentTime-state.takeMediaLead)*state.takeScale+offset()):player().currentTime):state.position;
let toastTimer;
function toast(message){$('toast').textContent=message;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,4200)}
function formatTime(n){n=Math.max(0,n||0);return Math.floor(n/60)+':'+String(Math.floor(n%60)).padStart(2,'0')}
function audioContext(){if(!state.audio){const C=window.AudioContext||window.webkitAudioContext;if(!C)throw Error('Web Audio is not supported in this browser.');state.audio=new C()}return state.audio}
async function resumeAudio(){const ctx=audioContext();if(ctx.state==='suspended'||ctx.state==='interrupted')await ctx.resume();return ctx}
function switchTab(tab){if(!['studio','spectrum','practice','range','history'].includes(tab))tab='studio';if(tab!=='spectrum')spectrumStudio?.stop();const changed=state.tab!==tab;state.tab=tab;if(changed)window.scrollTo({top:0,behavior:'instant'});document.querySelectorAll('.view').forEach(el=>el.classList.toggle('active',el.id===tab));document.querySelectorAll('.nav').forEach(el=>{el.classList.toggle('active',el.dataset.tab===tab);el.setAttribute('aria-current',el.dataset.tab===tab?'page':'false')});if(tab==='history'){renderHistory();renderProjects()}if(tab==='range')renderRange();if(tab==='spectrum')spectrumStudio?.enter();if(tab==='studio'){drawProTuner(state.lastPitch);updateStats();updateTransport();draw()}}
document.querySelectorAll('.nav').forEach(b=>b.addEventListener('click',()=>{location.hash=b.dataset.tab;switchTab(b.dataset.tab)}));
window.addEventListener('hashchange',()=>switchTab(location.hash.slice(1)));
function setSource(kind,blob,name,frames,seconds,wave=[],spectrum=null){
  setSpectrum(kind,spectrum);
  const audio=kind==='ref'?refAudio:takeAudio, key=kind==='ref'?'refUrl':'takeUrl';
  audio.pause();if(state[key])URL.revokeObjectURL(state[key]);
  state[key]=URL.createObjectURL(blob);audio.src=state[key];audio.volume=Number($(kind==='ref'?'volume':'takeVolume').value);audio.playbackRate=speed();audio.loop=$('loop').checked&&!state.recording;
  state[kind]=frames;state[kind+'Duration']=seconds;state[kind+'Name']=name;state[kind+'Wave']=wave;state[kind+'WaveDuration']=seconds;state[kind+'Blob']=blob;
  if(kind==='take'){state.takeScale=1;state.takeMediaLead=0;$('offset').value='0';takeAudio.playbackRate=speed();$('listenTrack').value='take'}if(kind==='ref'){$('referenceName').textContent=name;$('listenTrack').value='ref'}else{$('takeName').textContent=name;state.takeBlob=blob;$('downloadTake').disabled=false}
  state.position=0;state.viewStart=0;$('abLoop').checked=false;$('loopA').value=0;$('loopB').value=mediaDuration().toFixed(2);updateStats();draw();updateTransport();
}
// v1.1: Worker-backed file analysis. Termination is an actual cancellation,
// not just a discarded callback; fallback yields batches on older browsers.
function cancelFile(){state.analysisToken++;state.fileWorker?.terminate();state.fileWorker=null;state.fileReject?.(Error('Analysis canceled'));state.fileReject=null;$('progress').hidden=true}
async function mapSamples(samples,rate,floor,token){
  if(typeof Worker!=='undefined'){
    let worker;
    try{worker=new Worker(new URL('./pitch-worker.js',import.meta.url),{type:'module'})}catch{}
    if(worker){
      state.fileWorker=worker;
      try{return await new Promise((resolve,reject)=>{
        state.fileReject=reject;
        worker.onmessage=({data:m})=>{if(m.id!==token)return;if(m.type==='progress')$('progressBar').value=m.value;else if(m.type==='file')resolve(m);else if(m.type==='error')reject(Error(m.error))};
        worker.onerror=e=>reject(Error(e.message||'Analysis worker failed'));
        worker.postMessage({type:'file',id:token,samples,rate,floor},[samples.buffer]);
      })}finally{worker.terminate();if(state.fileWorker===worker){state.fileWorker=null;state.fileReject=null}}
    }
  }
  const frameLen=2**Math.ceil(Math.log2(rate*.085)),window=new Float32Array(frameLen),hop=Math.round(rate*.04),points=[];
  for(let center=0,i=0;center<samples.length;center+=hop,i++){
    if(token!==state.analysisToken)throw Error('Analysis canceled');
    const start=center-(frameLen>>1),from=Math.max(0,start),to=Math.min(samples.length,start+frameLen);window.fill(0);if(to>from)window.set(samples.subarray(from,to),from-start);
    points.push({t:center/rate,...detectPitch(window,rate,floor)});if(i%16===0){$('progressBar').value=center/samples.length;await new Promise(r=>setTimeout(r,0))}
  }
  return {points,wave:waveform(samples),spectrum:analyzeSpectrum(samples,rate)};
}
async function analyzeFile(file,kind){
  if(!file)return;if(busy()){toast('Finish recording before loading another track.');return}
  if(file.size>100*1024*1024){toast('Choose an audio file under 100 MB.');return}
  pausePlayback();cancelFile();const token=state.analysisToken;$('progress').hidden=false;$('progressText').textContent='Decoding '+file.name;$('progressBar').value=0;
  try{
    const ctx=audioContext(),buffer=await ctx.decodeAudioData(await file.arrayBuffer());if(token!==state.analysisToken)return;
    if(!buffer.length||buffer.duration>900||buffer.length*buffer.numberOfChannels>64e6)throw Error('Audio is limited to 15 minutes and 64 million decoded samples per track.');
    const samples=dominantChannel(Array.from({length:buffer.numberOfChannels},(_,i)=>buffer.getChannelData(i))).slice();
    $('progressText').textContent='Mapping melody · '+file.name;
    const result=await mapSamples(samples,buffer.sampleRate,settings.floor,token);
    if(token!==state.analysisToken)return;
    setSource(kind,file,file.name,result.points,buffer.duration,result.wave,result.spectrum);toast(result.points.some(p=>p.hz>0)?'Pitch map is ready.':'No clear melody detected.');
  }catch(err){if(token===state.analysisToken)toast('Audio analysis failed: '+err.message)}
  finally{if(token===state.analysisToken)$('progress').hidden=true}
}
on('referencePick','click',()=> $('referenceInput').click());
on('takePick','click',()=> $('takeInput').click());
on('referenceInput','change',e=>{analyzeFile(e.target.files[0],'ref');e.target.value=''});
on('takeInput','change',e=>{analyzeFile(e.target.files[0],'take');e.target.value=''});
on('cancelAnalysis','click',()=>{cancelFile();toast('Analysis canceled.')});
function loadMelody(name,intervals,root=60,bpm=85){if(busy()){toast('Finish recording first.');return}pausePlayback();cancelFile();const notes=intervals.map(x=>Array.isArray(x)?{midi:x[0]==null?null:root+x[0],beats:x[1]}:{midi:root+x,beats:1});if(notes.some(n=>n.midi!=null&&toHz(n.midi,settings.a4)<settings.floor)){toast('Choose a higher starting note or lower the pitch floor in Settings.');return}const data=makeMelody(notes,bpm,settings.a4);setSource('ref',data.blob,name,data.frames,data.duration);populateWave('ref',data.blob);state.target=null;renderKeyboard();updateStats();location.hash='studio';switchTab('studio');toast('Reference ready. Play it or record your own vocal.')}
on('demoBtn','click',()=>loadMelody('Sunrise · original melody',[[0,1],[2,1],[4,1],[7,1],[4,1],[2,1],[0,2],[null,.5],[5,1],[7,1],[9,1],[7,1],[4,1],[2,1],[0,2]],60,90));
function pausePlayback(){state.position=currentTime();refAudio.pause();takeAudio.pause();updateTransport()}
const isBoth=()=>$('listenTrack').value==='both'&&!!state.refUrl&&!!state.takeUrl&&!state.recording;
const loopBounds=()=>{const a=Number($('loopA').value),b=Number($('loopB').value);return $('abLoop').checked&&validLoop(a,b,mediaDuration())?{a,b}:null};
function applyLoop(){const native=$('loop').checked&&!state.recording&&!isBoth()&&!loopBounds();refAudio.loop=takeAudio.loop=native}
function syncTake(force=false){
  if(!isBoth()||refAudio.paused){if(isBoth())takeAudio.pause();return}
  const desired=mediaTime(refAudio.currentTime,offset(),state.takeScale,state.takeMediaLead);
  if(refAudio.currentTime<offset()||desired<0||desired>=takeAudio.duration){takeAudio.pause();return}
  if(force||Math.abs(takeAudio.currentTime-desired)>.12)takeAudio.currentTime=desired;
  takeAudio.playbackRate=speed()/state.takeScale;
  if(takeAudio.paused&&!state.dualPending){state.dualPending=true;takeAudio.play().catch(()=>{}).finally(()=>state.dualPending=false)}
}
async function startPlayback(){
  if(busy())return;const a=player();if(!a.getAttribute('src')){toast('Load audio or choose a practice melody first.');return}
  if($('listenTrack').value==='both'&&!isBoth()){toast('Load both audio tracks before synchronized playback.');return}
  const bounds=loopBounds();if(bounds&&(state.position<bounds.a||state.position>=bounds.b))state.position=bounds.a;
  let t=a===takeAudio?mediaTime(state.position,offset(),state.takeScale,state.takeMediaLead):state.position;
  try{if(Number.isFinite(a.duration)){if(t>=a.duration-.02)t=a===takeAudio?state.takeMediaLead:0;a.currentTime=clamp(t,0,Math.max(0,a.duration-.01))}
    a.playbackRate=a===takeAudio?speed()/state.takeScale:speed();applyLoop();await a.play();syncTake(true);updateTransport()
  }catch(e){toast('Playback could not start: '+e.message)}
}
function maintainPlayback(){
  if(state.recording||player().paused)return;
  const loop=loopBounds();if(loop&&currentTime()>=loop.b){seekTo(loop.a);syncTake(true)}
  else syncTake();
}
on('play','click',()=>player().paused?startPlayback():pausePlayback());
on('rewind','click',()=>seekTo(0));
on('stop','click',()=>{if(state.recording)stopRecord();pausePlayback();seekTo(0)});
on('listenTrack','change',()=>{refAudio.pause();takeAudio.pause();applyLoop();showPitch(null);updateTransport();draw()});
on('volume','input',()=>{refAudio.volume=Number($('volume').value)});on('takeVolume','input',()=>{takeAudio.volume=Number($('takeVolume').value)});
on('speed','change',()=>{refAudio.playbackRate=speed();takeAudio.playbackRate=speed()/state.takeScale});
on('loop','change',applyLoop);for(const id of ['abLoop','loopA','loopB'])on(id,'change',()=>{if($('abLoop').checked&&!loopBounds()){toast('Choose A and B within the track, at least 0.2 s apart.');$('abLoop').checked=false}applyLoop();draw()});for(const [id,input] of [['setA','loopA'],['setB','loopB']])on(id,'click',()=>{$(input).value=clamp(currentTime(),0,mediaDuration()).toFixed(2);$(input).dispatchEvent(new Event('change'))});
on('offset','change',()=>{syncTake(true);updateStats();draw()});
for(const a of [refAudio,takeAudio]){a.addEventListener('ended',()=>{if(a===refAudio&&state.recording)stopRecord();if(isBoth()&&a===takeAudio)return;if(isBoth()&&a===refAudio){takeAudio.pause();if($('loop').checked){state.position=0;startPlayback();return}}state.position=a===takeAudio?Math.max(0,state.takeDuration+offset()):state.refDuration;updateTransport();draw()});a.addEventListener('error',()=>{if(a.getAttribute('src'))toast('This browser could not play the audio format.')})}
function seekTo(t){if(state.recording){toast('Stop recording before seeking.');return}// AUDIT: UI scale may be one second minimum, but the seek is bounded by actual media.
  state.position=clamp(Number.isFinite(t)?t:0,0,mediaDuration());for(const [a,off] of [[refAudio,0],[takeAudio,offset()]])if(Number.isFinite(a.duration))a.currentTime=clamp((state.position-off)/(a===takeAudio?state.takeScale:1)+(a===takeAudio?state.takeMediaLead:0),0,a.duration);state.viewStart=Math.max(0,state.position-state.viewDuration*.5);syncTake(true);updateTransport();draw()}
on('seek','input',e=>seekTo(Number(e.target.value)));
function updateTransport(){
  const t=currentTime();if(!player().paused||state.recording)state.position=t;
  $('clock').textContent=formatTime(t)+' / '+formatTime(Math.max(mediaDuration(),state.recording?t:0));$('seek').max=Math.max(.001,mediaDuration(),state.recording?t:0);$('seek').value=Math.min(t,Number($('seek').max));$('seek').disabled=state.recording||mediaDuration()===0;
  $('play').textContent=player().paused?'▶':'Ⅱ';$('play').setAttribute('aria-label',player().paused?'Play selected audio':'Pause audio');$('play').disabled=busy();$('record').disabled=state.startingRecord||state.finalizing;$('stop').disabled=state.startingRecord||state.finalizing;$('resetSession').disabled=busy();$('offset').disabled=busy();
  $('record').classList.toggle('recording',state.recording);$('record').setAttribute('aria-pressed',String(state.recording));$('record').setAttribute('aria-label',state.recording?'Finish recording':'Record vocal');$('record').innerHTML='<span></span> '+(state.recording?'Finish':'Record');
  $('abLoop').disabled=$('loopA').disabled=$('loopB').disabled=$('setA').disabled=$('setB').disabled=busy();$('speed').disabled=busy();$('listenTrack').disabled=busy();$('loop').disabled=busy();
}
async function refreshDevices(){if(!navigator.mediaDevices?.enumerateDevices)return;try{const devices=await navigator.mediaDevices.enumerateDevices();const select=$('device');select.replaceChildren(new Option('Default microphone',''));let n=1;for(const d of devices.filter(d=>d.kind==='audioinput'))select.add(new Option(d.label||'Microphone '+n++,d.deviceId));select.value=settings.device;if(select.selectedIndex<0)select.value=''}catch{}}
// v1.1: AudioWorklet supplies timestamped windows at a stable 40 ms cadence.
// A separate worker estimates pitch; only one outstanding window is allowed.
async function attachMicPipeline(ctx,generation){
  if(!ctx.audioWorklet||typeof AudioWorkletNode==='undefined'||typeof Worker==='undefined')return false;
  let node,worker;
  try{
    await ctx.audioWorklet.addModule(new URL('./mic-worklet.js',import.meta.url));
    if(generation!==state.micGeneration)return false;
    node=new AudioWorkletNode(ctx,'pitch-capture');worker=new Worker(new URL('./pitch-worker.js',import.meta.url),{type:'module'});
    state.micWorklet=node;state.micWorker=worker;state.micPending=false;
    worker.onmessage=({data:m})=>{
      if(generation!==state.micGeneration)return;
      if(m.type==='pitch'){state.micPending=false;if(!state.calibration&&!state.calibrationStarting){acceptMicPitch({hz:m.hz,clarity:m.clarity,db:m.db},m.t);}}
      else if(m.type==='calibration'&&state.calibration?.id===m.id)finishCalibration(m.result);
      else if(m.type==='error'){state.micPending=false;if(state.calibration?.id===m.id)finishCalibration(null)}
    };
    worker.onerror=()=>{if(generation===state.micGeneration){if(state.calibration)finishCalibration(null);detachMicPipeline();toast('Using compatibility microphone mode.')}};
    node.port.onmessage=({data:m})=>{
      if(generation!==state.micGeneration)return;
      if(m.type==='frame'&&!state.micPending&&!state.calibration){state.micPending=true;worker.postMessage({type:'pitch',id:generation,samples:m.samples,rate:ctx.sampleRate,floor:settings.floor,t:performance.now()-(ctx.currentTime-m.time)*1000},[m.samples.buffer])}
      if(m.type==='calibration'&&state.calibration?.id===m.id){worker.postMessage({type:'calibration',id:m.id,samples:m.samples,rate:ctx.sampleRate,offset:state.calibration.scheduled-m.start},[m.samples.buffer])}
    };
    state.source.connect(node);node.connect(ctx.destination);return true;
  }catch{node?.disconnect();worker?.terminate();state.micWorklet=null;state.micWorker=null;return false}
}
function detachMicPipeline(){state.micWorklet?.port.close();state.micWorklet?.disconnect();state.micWorker?.terminate();state.micWorklet=null;state.micWorker=null;state.micPending=false}
async function enableMic(){
  if(state.stream)return true;if(state.busyMic)return false;state.busyMic=true;const generation=++state.micGeneration;
  if(!navigator.mediaDevices?.getUserMedia){toast('Microphone requires HTTPS or localhost and a supported browser.');state.busyMic=false;return false}
  try{
    const ctx=await resumeAudio();livePitchFrames=[];if(document.hidden||generation!==state.micGeneration)return false;const audio={echoCancellation:false,noiseSuppression:false,autoGainControl:false};if(settings.device)audio.deviceId={exact:settings.device};
    const stream=await navigator.mediaDevices.getUserMedia({audio});if(generation!==state.micGeneration||document.hidden){stream.getTracks().forEach(t=>t.stop());return false}state.stream=stream;state.source=ctx.createMediaStreamSource(state.stream);state.analyser=ctx.createAnalyser();state.analyser.fftSize=2**Math.ceil(Math.log2(ctx.sampleRate*.085));state.source.connect(state.analyser);state.liveAnalyser=ctx.createAnalyser();state.liveAnalyser.fftSize=8192;state.source.connect(state.liveAnalyser);state.micBuffer=new Float32Array(state.analyser.fftSize);state.freeStart=performance.now()-(state.take.at(-1)?.t||0)*1000-40;state.lastFrame=0;await attachMicPipeline(ctx,generation);if(generation!==state.micGeneration)return false;
    for(const track of state.stream.getAudioTracks())track.addEventListener('ended',()=>{if(state.stream===stream){disableMic();toast('Microphone disconnected.')}},{once:true});
    $('micBadge').classList.add('live');$('micBadge').textContent='Live';$('micBtn').textContent='◉ Disable microphone';$('rangeMic').textContent='Stop range test';$('micHelp').textContent='Listening locally. Your mic is never sent to the speakers.';refreshDevices();return true;
  }catch(e){if(state.stream){state.stream.getTracks().forEach(t=>t.stop());state.stream=null}state.source?.disconnect();state.source=null;state.analyser=null;detachMicPipeline();toast('Microphone unavailable: '+e.message);return false}finally{state.busyMic=false}
}
function disableMic(){livePitchFrames=[];stopLiveSpectrumWorker();++state.micGeneration;if(state.calibration)finishCalibration(null,false);detachMicPipeline();if(state.recording)stopRecord();state.source?.disconnect();const stream=state.stream;state.stream=null;spectrumStudio?.micOff();stream?.getTracks().forEach(t=>t.stop());state.source=null;state.analyser=null;state.liveAnalyser=null;state.lastPitch=null;$('micBadge').classList.remove('live');$('micBadge').textContent='Off';$('micBtn').textContent='◉ Enable microphone';$('rangeMic').textContent='Start range test';$('levelBar').style.width='0%';$('dbLabel').textContent='— dB';$('micHelp').textContent='Use headphones when matching a reference.';showPitch(null);updateStats();draw();renderRange()}
on('micBtn','click',()=>state.stream?disableMic():enableMic());
on('rangeMic','click',()=>state.stream?disableMic():enableMic());
on('rangeReset','click',()=>{state.range=[];renderRange()});
// AUDIT: Serialize permission/start/finalization and guard asynchronous recorder
// callbacks with a generation token. An old recorder cannot replace a new take.
async function startRecord(){
  if(busy())return;cancelFile();state.startingRecord=true;updateTransport();
  try{
    if(!await enableMic())return;
    pausePlayback();const generation=++state.recordGeneration;
    setSpectrum('take',null);state.take=[];state.takeWave=[];state.takeWaveDuration=0;state.takeDuration=0;state.takeScale=state.refUrl?speed():1;state.takeMediaLead=0;
    state.takeName='Microphone take';$('takeName').textContent='Recording microphone…';state.takeBlob=null;$('downloadTake').disabled=true;
    if(state.takeUrl){takeAudio.removeAttribute('src');takeAudio.load();URL.revokeObjectURL(state.takeUrl);state.takeUrl=null}
    $('listenTrack').value='ref';$('offset').value='0';state.position=0;state.viewStart=0;state.recordStart=performance.now();state.recording=true;
    let started=performance.now();
    if(typeof MediaRecorder!=='undefined'){
      try{
        const chunks=[],rec=new MediaRecorder(state.stream);state.recorder=rec;
        rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
        rec.onstop=()=>{
          if(generation!==state.recordGeneration)return;
          if(chunks.length){
            const blob=new Blob(chunks,{type:rec.mimeType||chunks[0].type});
            state.takeBlob=blob;state.takeUrl=URL.createObjectURL(blob);populateWave('take',blob);takeAudio.src=state.takeUrl;
            takeAudio.volume=Number($('takeVolume').value);takeAudio.playbackRate=speed()/state.takeScale;takeAudio.loop=$('loop').checked;
            $('downloadTake').disabled=false;
          }else{
            // AUDIT: A very short capture may encode no audio; report it instead of waiting silently.
            toast('Recording was too short to encode audio. Hold a note longer and try again.');
          }
          state.recorder=null;state.finalizing=false;updateTransport();
        };
        rec.onerror=()=>{if(generation!==state.recordGeneration)return;++state.recordGeneration;state.recorder=null;state.finalizing=false;stopRecord();updateTransport();toast('Audio recording failed; retained pitch readings.');};
        rec.start(200);started=performance.now();
      }catch(e){state.recorder=null;toast('Audio recording unavailable; pitch tracking continues.')}
    }else toast('Audio recording unsupported; pitch tracking continues.');
    if(state.refUrl){
      refAudio.loop=false;refAudio.currentTime=0;refAudio.playbackRate=speed();
      try{
        await refAudio.play();
        if(!state.recording||generation!==state.recordGeneration){refAudio.pause();return}
        // Recorder begins before HTML media playback; compensate its leading audio.
        state.takeMediaLead=Math.max(0,(performance.now()-started)/1000-refAudio.currentTime/state.takeScale);
      }catch(e){stopRecord();toast('Reference playback failed.');return}
    }
  }finally{state.startingRecord=false;updateTransport()}
}
function stopRecord(){
  if(!state.recording)return;
  state.takeDuration=state.refUrl?Math.min(state.refDuration,refAudio.currentTime):Math.min(900,Math.max(0,(performance.now()-state.recordStart)/1000));
  state.position=state.takeDuration;state.recording=false;refAudio.pause();refAudio.loop=$('loop').checked;
  $('takeName').textContent='Microphone take · '+formatTime(state.takeDuration);
  if(state.recorder){
    // Even an inactive recorder can still have a queued final dataavailable/stop event.
    state.finalizing=true;if(state.recorder.state!=='inactive')try{state.recorder.stop()}catch{++state.recordGeneration;state.finalizing=false;state.recorder=null}
  }
  updateStats();updateTransport();draw();toast('Take finished. Review the timeline or save your results.');
}
on('record','click',()=>state.recording?stopRecord():startRecord());
function download(blob,name){const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),10000)}
on('downloadTake','click',()=>{if(state.takeBlob){const type=state.takeBlob.type;const ext=type.includes('wav')?'wav':type.includes('mp4')||type.includes('aac')?'m4a':type.includes('mpeg')?'mp3':type.includes('ogg')?'ogg':type.includes('flac')?'flac':'webm';download(state.takeBlob,state.takeBlob instanceof File?state.takeBlob.name:'pitchcheck-take.'+ext)}});
function drawProTuner(p){
 const ref=$('tunerMode').value==='reference'?nearestFrame(state.ref,currentTime(),.12):null;
 const target=ref?.hz>0?toMidi(ref.hz,settings.a4):state.target;
 proReading=p?.hz>0?tuningReading(p.hz,settings.a4,target):null;
 const r=proReading; $('proTarget').textContent=r?noteName(r.note)+' target':'—';
 $('proCents').textContent=r?(r.cents>=0?'+':'')+r.cents.toFixed(1)+'¢':'—';
 $('proTuneStatus').textContent=!r?'Waiting for voice':Math.abs(r.cents)<=3?'In tune':r.cents<0?'Flat':'Sharp';
 $('proNeedle').style.left=(r?clamp(50+r.cents,0,100):50)+'%';
 $('strobeDisplay').classList.toggle('active',!!r);
 $('strobeDisplay').classList.toggle('tuned',!!r&&Math.abs(r.cents)<=3);
}
on('tunerMode','change',()=>drawProTuner(state.lastPitch));
function drawVibrato(){
 const f=state.stream?livePitchFrames:state.take,m=vibratoMetrics(f,settings.a4);
 for(const [id,v,suffix] of [['vibRate',m?.rate,' Hz'],['vibDepth',m?.depth,'¢'],['vibStability',m?.stability,'¢'],['vibRegularity',m?.regularity==null?null:m.regularity*100,'%']])$(id).textContent=Number.isFinite(v)?v.toFixed(id==='vibRate'?1:0)+suffix:'—';
}
function showPitch(p){drawProTuner(p);const valid=p&&p.hz>0;state.lastPitch=valid?p:null;$('currentNote').textContent=valid?noteName(toMidi(p.hz,settings.a4)):'—';$('currentHz').textContent=valid?p.hz.toFixed(1)+' Hz':'— Hz';document.querySelectorAll('.key').forEach(k=>k.classList.toggle('detected',valid&&Math.round(toMidi(p.hz,settings.a4))===Number(k.dataset.midi)))}
function micFrame(now){
  if(state.micWorklet||state.calibration||state.calibrationStarting||!state.analyser||now-state.lastFrame<40)return;state.lastFrame=now;state.analyser.getFloatTimeDomainData(state.micBuffer);const p=detectPitch(state.micBuffer,state.audio.sampleRate,settings.floor);acceptMicPitch(p,now-state.micBuffer.length/state.audio.sampleRate*500);
}
function acceptMicPitch(p,now){
  livePitchFrames.push({t:now/1000,...p});if(livePitchFrames.length>100)livePitchFrames.shift();
  $('dbLabel').textContent=Math.max(-100,Math.round(p.db))+' dB';$('levelBar').style.width=clamp((p.db+60)*100/60,0,100)+'%';showPitch(p);
  if(state.tab==='range'){state.range.push({t:now/1000,...p});if(state.range.length>45000)state.range.shift()}
  if(state.recording&&now>=state.recordStart){
    let t=state.refUrl?refAudio.currentTime-(settings.latency+Math.max(0,performance.now()-now))/1000*speed():(now-state.recordStart-settings.latency)/1000;
    if(t>=0&&(!state.take.length||t>state.take.at(-1).t)){state.take.push({t,...p});state.takeDuration=t}
    if((!state.refUrl&&t>=900)||now-state.recordStart>=1800000)stopRecord();
  }else if(!state.refUrl&&!state.takeName&&!state.takeUrl&&state.tab==='studio'){
    const t=(now-state.freeStart)/1000;if(t>=0&&t<=900&&(!state.take.length||t>state.take.at(-1).t)){state.take.push({t,...p});state.takeDuration=t;state.position=t}
  }
}
function updateStats(){
  const pm=phraseMetrics(state.take,state.ref,settings.a4,offset());$('phraseNotes').textContent=state.take.length?pm.notes:'—';$('phraseMatched').textContent=pm.referenceNotes?pm.matched+'/'+pm.referenceNotes:'—';$('phraseTiming').textContent=pm.onsetError==null?'—':Math.round(pm.onsetError)+' ms';$('phraseBias').textContent=pm.bias==null?'—':(pm.bias>0?'+':'')+Math.round(pm.bias)+' ms';
  const s=stats(state.take,state.ref,{...settings,offset:offset(),target:state.target,takeScale:state.takeScale});state.lastScore=s;$('matchScore').textContent=s.score==null?'—':Math.round(s.score);$('scoreBar').style.width=(s.score||0)+'%';$('matchMode').textContent=state.ref.length?'Against reference melody':state.target!==null?'Target '+noteName(state.target):'Nearest equal-tempered note';$('rangeMetric').textContent=s.range?noteName(s.range.low)+' – '+noteName(s.range.high):'—';$('rangeSpan').textContent=s.range?s.range.high-s.range.low+' semitones':'Hold notes to measure';$('errorMetric').textContent=s.mae==null?'—':s.mae.toFixed(1)+'¢';$('coverageMetric').textContent=s.coverage==null?'—':Math.round(s.coverage)+'%';$('voicedMetric').textContent=state.take.length?s.voiced.toFixed(1)+' s':'—';$('keyMetric').textContent=estimateKey(state.ref.length?state.ref:state.take,settings.a4);$('analysisStatus').textContent=state.ref.length||state.take.length?(state.recording?'Recording':'Pitch map ready'):'Waiting for audio';$('chartHint').textContent=state.ref.length?'Reference: '+state.refName:state.take.length?'Your vocal pitch over time':'Load a reference or enable your mic to begin.';$('saveSession').disabled=!s.range&&s.score==null;$('exportCsv').disabled=!state.ref.length&&!state.take.length;
}
function renderRange(){
  const range=stableRange(state.range,settings.a4);$('rangeLow').textContent=range?noteName(range.low):'—';$('rangeHigh').textContent=range?noteName(range.high):'—';$('rangeWidth').textContent=range?(range.high-range.low)+' st':'—';
  const holder=$('voiceTypes');holder.replaceChildren();for(const [name,lo,hi] of [['Bass',40,64],['Baritone',45,67],['Tenor',48,72],['Contralto',53,77],['Mezzo-soprano',57,81],['Soprano',60,84]]){
    const overlap=range?100*Math.max(0,Math.min(range.high,hi)-Math.max(range.low,lo)+1)/(range.high-range.low+1):0;const row=document.createElement('div');row.className='voice-row';const n=document.createElement('b');n.textContent=name;const span=document.createElement('span');span.textContent=noteName(lo)+'–'+noteName(hi);const bar=document.createElement('div');bar.className='thinbar';const fill=document.createElement('div');fill.style.width=overlap+'%';bar.append(fill);const pct=document.createElement('span');pct.textContent=range?Math.round(overlap)+'%':'—';row.append(n,span,bar,pct);holder.append(row)}
}
const canvas=$('pitchCanvas'),g=canvas.getContext('2d');
function draw(){
  if(state.tab!=='studio'||!canvas.clientWidth)return;const w=canvas.clientWidth,h=canvas.clientHeight,ratio=Math.min(window.devicePixelRatio||1,2);if(canvas.width!==Math.round(w*ratio)||canvas.height!==Math.round(h*ratio)){canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio)}g.setTransform(ratio,0,0,ratio,0,0);
  const t=currentTime(),dur=duration(),zoom=$('zoom').value;
  state.viewDuration=zoom==='all'?Math.max(8,dur):Number(zoom);if($('follow').checked){if(t>state.viewStart+state.viewDuration*.8)state.viewStart=Math.max(0,t-state.viewDuration*.7);if(t<state.viewStart)state.viewStart=Math.max(0,t-state.viewDuration*.2)}if(zoom==='all')state.viewStart=0;
  const start=state.viewStart,end=start+state.viewDuration,left=47,right=w-12,bottom=h-24,top=7;
  let low=48,high=72;const sets=[state.ref,state.take];
  for(const arr of sets){for(let i=lowerBound(arr,start-11);i<arr.length&&arr[i].t<=end+11;i++){const p=arr[i];if(!p.hz)continue;const m=toMidi(p.hz,settings.a4);low=Math.min(low,Math.floor(m)-1);high=Math.max(high,Math.ceil(m)+1)}}
  if(state.target!=null){low=Math.min(low,state.target-2);high=Math.max(high,state.target+2)}
  low=clamp(low,20,92);high=clamp(high,low+12,100);const dy=(bottom-top)/(high-low+1),x=t=>left+(t-start)/(end-start)*(right-left),y=m=>bottom-(m-low+.5)*dy;
  g.clearRect(0,0,w,h);g.fillStyle='#121722';g.fillRect(0,0,w,h);g.font='10px system-ui';g.textBaseline='middle';
  for(let n=low;n<=high;n++){const yy=y(n),pc=((n%12)+12)%12,black=[1,3,6,8,10].includes(pc);g.fillStyle=black?'#151b27':'#191f2c';g.fillRect(left,yy-dy/2,right-left,dy);g.fillStyle=black?'#1e2633':'#35404f';g.fillRect(0,yy-dy/2,left-1,dy);g.strokeStyle=pc===0?'#465064':'#252d3b';g.beginPath();g.moveTo(0,yy-dy/2);g.lineTo(right,yy-dy/2);g.stroke();if(dy>11||pc===0||pc===7){g.fillStyle=pc===0?'#e5e8ed':'#a1aabb';g.fillText(noteName(n),8,yy)}}
  const tick=state.viewDuration<=8?1:state.viewDuration<=16?2:state.viewDuration<=32?4:Math.max(1,Math.ceil(state.viewDuration/8));
  for(let v=Math.ceil(start/tick)*tick;v<=end;v+=tick){g.strokeStyle='#323b4c';g.beginPath();g.moveTo(x(v),top);g.lineTo(x(v),bottom);g.stroke();g.fillStyle='#8692a6';g.fillText(formatTime(v),x(v)+3,bottom+12)}
  g.save();g.beginPath();g.rect(left,top,right-left,bottom-top);g.clip();
  const trace=(arr,isRef)=>{let prev=null;const off=isRef?0:offset();for(let i=lowerBound(arr,start-off-.15);i<arr.length;i++){const p=arr[i],tt=p.t+off;if(tt<start-.15)continue;if(tt>end+.15)break;if(!p.hz){prev=null;continue}const m=toMidi(p.hz,settings.a4);let color=isRef?'#a69cfb':'#c8f568';if(!isRef){const ref=state.ref.length?nearestFrame(state.ref,tt):null;const target=ref?.hz?toMidi(ref.hz,settings.a4):state.ref.length?null:state.target??Math.round(m);if(target!==null&&Math.abs(m-target)*100>settings.tolerance)color='#ff9e91'}g.strokeStyle=color;g.fillStyle=color;g.lineWidth=isRef?2.8:2;g.lineCap='round';if(prev&&tt-prev.t<.14){g.beginPath();g.moveTo(x(prev.t),y(prev.m));g.lineTo(x(tt),y(m));g.stroke()}else{g.beginPath();g.arc(x(tt),y(m),isRef?1.8:1.5,0,Math.PI*2);g.fill()}prev={t:tt,m}}};
  if(state.target!==null){g.setLineDash([5,5]);g.strokeStyle='#c8f56880';g.beginPath();g.moveTo(left,y(state.target));g.lineTo(right,y(state.target));g.stroke();g.setLineDash([])}
  trace(state.ref,true);trace(state.take,false);
  if(!state.ref.length&&!state.take.some(p=>p.hz)){g.fillStyle='#222b3bE8';const cw=Math.min(270,right-left-16);const xx=left+(right-left-cw)/2;g.fillRect(xx,h/2-34,cw,68);g.textAlign='center';g.font='600 13px system-ui';g.fillStyle='#d7dce7';g.fillText('Your pitch appears here',xx+cw/2,h/2-8);g.font='11px system-ui';g.fillStyle='#9da9ba';g.fillText('Start a microphone or load audio',xx+cw/2,h/2+12);g.textAlign='left'}
  if(t>=start&&t<=end){g.strokeStyle='#f5f7fa';g.lineWidth=1.2;g.beginPath();g.moveTo(x(t),top);g.lineTo(x(t),bottom);g.stroke();g.fillStyle='#f5f7fa';g.beginPath();g.moveTo(x(t)-5,top);g.lineTo(x(t)+5,top);g.lineTo(x(t),top+6);g.fill()}
  g.restore();drawWave();
}
canvas.addEventListener('pointerdown',e=>{const r=canvas.getBoundingClientRect();seekTo(state.viewStart+clamp((e.clientX-r.left-47)/(r.width-59),0,1)*state.viewDuration)});
on('zoom','change',()=>{state.viewStart=0;draw()});if(typeof ResizeObserver!=='undefined')new ResizeObserver(draw).observe(canvas);else window.addEventListener('resize',draw);
function tone(midi,length=.65,delay=0){return resumeAudio().then(ctx=>{const osc=ctx.createOscillator(),gain=ctx.createGain(),t=ctx.currentTime+delay;osc.type='sine';osc.frequency.value=toHz(midi,settings.a4);gain.gain.setValueAtTime(0,t);gain.gain.linearRampToValueAtTime(.16,t+.025);gain.gain.setValueAtTime(.16,t+Math.max(.03,length-.08));gain.gain.linearRampToValueAtTime(0,t+length);osc.connect(gain).connect(ctx.destination);osc.start(t);osc.stop(t+length+.01);osc.onended=()=>{osc.disconnect();gain.disconnect()}}).catch(e=>toast(e.message))}
function renderKeyboard(){
  const keyboard=$('keyboard');keyboard.replaceChildren();const root=(state.octave+1)*12;
  const add=(pc,black,index)=>{const b=document.createElement('button');b.className='key'+(black?' black':'');b.textContent=NAMES[pc];b.dataset.midi=root+pc;b.setAttribute('aria-label','Play '+noteName(root+pc));if(black)b.style.left=((index+1)/7*100)+'%';b.classList.toggle('active',state.target===root+pc);b.addEventListener('click',()=>{state.target=root+pc;drawProTuner(state.lastPitch);tone(state.target);renderKeyboard();updateStats();draw()});keyboard.append(b)};
  [0,2,4,5,7,9,11].forEach((pc,i)=>add(pc,false,i));[[1,0],[3,1],[6,3],[8,4],[10,5]].forEach(([pc,i])=>add(pc,true,i));$('octLabel').textContent='C'+state.octave+'–B'+state.octave;
}
on('octDown','click',()=>{state.octave=Math.max(1,state.octave-1);renderKeyboard()});on('octUp','click',()=>{state.octave=Math.min(6,state.octave+1);renderKeyboard()});on('clearTarget','click',()=>{state.target=null;drawProTuner(state.lastPitch);renderKeyboard();updateStats();draw()});renderKeyboard();
const drills=[
  ['↗','Single-note hold','Hold a reference note steadily and observe drift.',[[0,4]]],
  ['♪','Five-note scale','Ascending and descending stepwise intonation.',[0,2,4,5,7,5,4,2,0]],
  ['♬','Octave leap','Practice large, controlled pitch jumps.',[0,12,0,7,0,12,0]],
  ['⇄','Interval ladder','Match thirds, fourths, fifths and sixths.',[0,4,0,5,0,7,0,9,0]],
  ['∿','Arpeggio','Connect the notes of a chord smoothly.',[0,4,7,12,7,4,0]],
  ['♫','Melody challenge','A longer original phrase for accuracy and timing.',[0,4,2,5,7,5,9,7,4,2,0]]
];
for(let m=36;m<=81;m++)$('rootNote').add(new Option(noteName(m),m));$('rootNote').value=60;
for(const [symbol,name,description,intervals] of drills){const el=document.createElement('article');el.className='panel exercise-card';const icon=document.createElement('div');icon.className='exercise-symbol';icon.textContent=symbol;const title=document.createElement('h2');title.textContent=name;const p=document.createElement('p');p.className='hint';p.textContent=description;const b=document.createElement('button');b.className='secondary';b.textContent='Load exercise ↗';b.addEventListener('click',()=>{const seq=$('pattern').value==='minor'?intervals.map(x=>Array.isArray(x)?x:x===4?3:x===9?8:x):intervals;loadMelody(name,seq,Number($('rootNote').value),clamp(Number($('bpm').value)||85,40,180))});el.append(icon,title,p,b);$('exerciseList').append(el)}
on('earPlay','click',async()=>{const root=55+Math.random()*17,delta=[.25,.5,1,2,4][Math.floor(Math.random()*5)]*(Math.random()<.5?-1:1);state.ear.answer=delta>0?'Higher':'Lower';$('earLower').disabled=$('earHigher').disabled=$('earPlay').disabled=true;await tone(root,.45);await tone(root+delta,.45,.65);setTimeout(()=>{$('earPlay').disabled=false;$('earLower').disabled=$('earHigher').disabled=false},1150)});
function earAnswer(answer){if(!state.ear.answer)return;const correct=answer===state.ear.answer;state.ear.total++;if(correct)state.ear.correct++;$('earResult').textContent=(correct?'Correct!':'The second tone was '+state.ear.answer.toLowerCase()+'.')+' · '+state.ear.correct+' correct / '+state.ear.total+' attempts';state.ear.answer=null;$('earLower').disabled=$('earHigher').disabled=true}
on('earLower','click',()=>earAnswer('Lower'));on('earHigher','click',()=>earAnswer('Higher'));
on('saveSession','click',()=>{const s=state.lastScore;if(!s||s.score==null&&!s.range){toast('Record or upload vocal audio first.');return}const history=historyEntries();history.unshift({id:Date.now(),date:new Date().toISOString(),name:state.refName||state.takeName||'Free singing',score:s.score,coverage:s.coverage,mae:s.mae,range:s.range?noteName(s.range.low)+'–'+noteName(s.range.high):'—'});toast(safeSet('pitchcheck-history',history.slice(0,100))?'Session saved in this browser.':'Could not save local history.')});
function renderHistory(){
  const list=$('historyList');list.replaceChildren();const h=historyEntries();if(!Array.isArray(h)||!h.length){const p=document.createElement('p');p.className='hint';p.textContent='No sessions yet. Analyze a take in Studio, then select Save results.';list.append(p);return}for(const s of h){const row=document.createElement('div');row.className='history-entry';for(const [value,label] of [[s.name,new Date(s.date).toLocaleString()],[s.score==null?'—':Math.round(s.score)+'%','Pitch match'],[s.mae==null?'—':s.mae.toFixed(1)+'¢','Mean error'],[s.range,'Range']]){const el=document.createElement('div'),b=document.createElement('b'),small=document.createElement('small');b.textContent=value;small.textContent=label;el.append(b,small);row.append(el)}const remove=document.createElement('button');remove.className='secondary small';remove.textContent='Delete';remove.addEventListener('click',()=>{safeSet('pitchcheck-history',h.filter(x=>x.id!==s.id));renderHistory()});row.append(remove);list.append(row)}
}
on('clearHistory','click',()=>{if(confirm('Delete all saved session results from this browser?')){safeSet('pitchcheck-history',[]);renderHistory()}});
on('exportCsv','click',()=>{if(!state.ref.length&&!state.take.length){toast('No analysis to export yet.');return}const rows=['track,time_s,frequency_hz,note,clarity,dbfs'];for(const [name,arr,off] of [['reference',state.ref,0],['vocal',state.take,offset()]])for(const p of arr)rows.push([name,(p.t+off).toFixed(3),p.hz?p.hz.toFixed(2):'',p.hz?noteName(toMidi(p.hz,settings.a4)):'',p.clarity.toFixed(3),Number.isFinite(p.db)?p.db.toFixed(1):''].join(','));download(new Blob([rows.join('\n')],{type:'text/csv;charset=utf-8'}),'pitchcheck-analysis.csv')});
on('resetSession','click',()=>{if(state.ref.length||state.take.length){if(!confirm('Clear both tracks and the current analysis?'))return}if(busy()){toast('Finish recording first.');return}cancelFile();pausePlayback();spectrumStudio?.clear();spectrumValues.ref=spectrumValues.take=null;for(const [a,key] of [[refAudio,'refUrl'],[takeAudio,'takeUrl']]){if(state[key])URL.revokeObjectURL(state[key]);state[key]=null;a.removeAttribute('src');a.load()}Object.assign(state,{ref:[],take:[],referenceName:'',refName:'',takeName:'',refDuration:0,takeDuration:0,takeScale:1,takeMediaLead:0,takeBlob:null,refBlob:null,refWave:[],takeWave:[],freeStart:performance.now(),position:0,viewStart:0,target:null});$('referenceName').textContent='No reference loaded';$('takeName').textContent='Ready to sing';$('downloadTake').disabled=true;$('offset').value='0';$('abLoop').checked=false;$('loopA').value=0;$('loopB').value=0;$('listenTrack').value='ref';showPitch(null);renderKeyboard();updateStats();draw();updateTransport()});
on('settingsOpen','click',()=>{$('settings').showModal();refreshDevices()});
for(const id of Object.keys(defaults))on(id,'change',()=>{
  settings[id]=settingValue(id,$(id).value);$(id).value=settings[id];safeSet('pitchcheck-settings',settings);
  updateStats();renderRange();draw();
});
document.addEventListener('keydown',e=>{if(e.code==='Space'&&!['INPUT','SELECT','BUTTON','TEXTAREA'].includes(e.target.tagName)&&state.tab==='studio'&&!busy()&&!$('settings').open){e.preventDefault();player().paused?startPlayback():pausePlayback()}});
// AUDIT: Stop microphone and playback when the page is hidden/backgrounded.
window.addEventListener('pagehide',()=>{spectrumStudio?.stop();disableMic();pausePlayback()});
document.addEventListener('visibilitychange',()=>{if(document.hidden){spectrumStudio?.stop();disableMic();pausePlayback()}});
// v1.1: Draw compact stereo-independent waveform lanes against the pitch viewport.
async function populateWave(kind,blob){
  try{
    const b=await audioContext().decodeAudioData(await blob.arrayBuffer());if(state[kind+'Blob']!==blob)return;
    const samples=dominantChannel(Array.from({length:b.numberOfChannels},(_,i)=>b.getChannelData(i)));
    state[kind+'Wave']=waveform(samples);state[kind+'WaveDuration']=b.duration;draw();
    const summary=await summarizeSpectrum(samples,b.sampleRate);
    if(state[kind+'Blob']===blob)setSpectrum(kind,summary);
  }catch{/* Some recorder containers cannot be decoded; pitch data remains usable. */}
}
async function summarizeSpectrum(samples,rate){
  if(typeof Worker==='undefined')return analyzeSpectrum(samples,rate);
  let worker;try{worker=new Worker(new URL('./pitch-worker.js',import.meta.url),{type:'module'})}catch{return analyzeSpectrum(samples,rate)}const copy=samples.slice();let timer;
  try{return await new Promise((resolve,reject)=>{timer=setTimeout(()=>reject(Error('Spectrum analysis timed out')),120000);worker.onmessage=({data:m})=>m.type==='spectrum'?resolve(m.result):m.type==='error'?reject(Error(m.error)):null;worker.onerror=e=>reject(Error(e.message));worker.postMessage({type:'spectrum',id:1,samples:copy,rate},[copy.buffer])})}finally{clearTimeout(timer);worker.terminate()}
}
function drawWave(){
  const c=$('waveCanvas'),w=c.clientWidth,h=c.clientHeight;if(!w||!h)return;const dpr=Math.min(devicePixelRatio||1,2);
  if(c.width!==Math.round(w*dpr)||c.height!==Math.round(h*dpr)){c.width=Math.round(w*dpr);c.height=Math.round(h*dpr)}
  const ctx=c.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);ctx.fillStyle='#141a25';ctx.fillRect(0,0,w,h);
  const left=47,right=w-12,x=t=>left+(t-state.viewStart)/state.viewDuration*(right-left);
  ctx.save();ctx.beginPath();ctx.rect(left,0,right-left,h);ctx.clip();
  const loop=loopBounds();if(loop){ctx.fillStyle='#c8f56820';ctx.fillRect(x(loop.a),0,x(loop.b)-x(loop.a),h)}
  for(const [kind,color,y] of [['ref','#a69cfb',h*.25],['take','#c8f568',h*.75]]){
    const wave=state[kind+'Wave']||[],dur=state[kind+'WaveDuration']||state[kind+'Duration'];ctx.fillStyle=color;ctx.strokeStyle='#3a4355';ctx.beginPath();ctx.moveTo(left,y);ctx.lineTo(right,y);ctx.stroke();
    for(let i=0;i<wave.length;i++){
      const media=i/wave.length*dur,t=kind==='take'?timelineTime(media,offset(),state.takeScale,state.takeMediaLead):media;
      const xx=x(t);if(xx<left-2||xx>right)continue;const [lo,hi]=wave[i];ctx.fillRect(xx,y-hi*h*.21,Math.max(1,(right-left)*dur/wave.length/state.viewDuration),Math.max(1,(hi-lo)*h*.21))
    }
  }
  ctx.fillStyle='#f5f7fa';const px=x(currentTime());ctx.fillRect(px,0,1,h);ctx.restore();
  ctx.font='10px system-ui';ctx.fillStyle='#a69cfb';ctx.fillText('REF',8,h*.25+3);ctx.fillStyle='#c8f568';ctx.fillText('TAKE',8,h*.75+3);
}
on('waveCanvas','pointerdown',e=>{const r=e.target.getBoundingClientRect();seekTo(state.viewStart+clamp((e.clientX-r.left-47)/(r.width-59),0,1)*state.viewDuration)});
if(typeof ResizeObserver!=='undefined')new ResizeObserver(drawWave).observe($('waveCanvas'));
// v1.1: Explicit acoustic round-trip calibration, with confidence rejection.
// AUDIT: Explicit shutdown must not recurse through calibration-owned mic cleanup.
function finishCalibration(result,releaseMic=true){
  const c=state.calibration;if(!c)return;state.calibration=null;clearTimeout(c.timer);state.micWorklet?.port.postMessage({type:'cancel'});
  try{c.source?.stop()}catch{}$('calibrate').disabled=false;
  if(result){settings.latency=result.ms;$('latency').value=result.ms;safeSet('pitchcheck-settings',settings);$('calibrationStatus').textContent='Measured '+result.ms+' ms (confidence '+Math.round(result.confidence*100)+'%). Repeat after changing devices.';toast('Latency updated: '+result.ms+' ms')}
  else $('calibrationStatus').textContent='No reliable acoustic match. Use speakers, reduce background noise, or set latency manually.';
  if(releaseMic&&!c.hadMic&&state.stream)disableMic();updateTransport();
}
on('calibrate','click',async()=>{
  if(busy()){toast('Finish recording before calibration.');return}
  const hadMic=!!state.stream;state.calibrationStarting=true;$('calibrate').disabled=true;updateTransport();
  try{
    pausePlayback();if(!await enableMic()||!state.micWorklet){$('calibrationStatus').textContent='Automatic calibration requires AudioWorklet support and microphone access.';if(!hadMic)disableMic();return}
    const ctx=state.audio,scheduled=ctx.currentTime+.35,id=Date.now(),signal=calibrationSignal(ctx.sampleRate);
    const buffer=ctx.createBuffer(1,signal.length,ctx.sampleRate);buffer.copyToChannel(signal.map(x=>x*.18),0);
    const source=ctx.createBufferSource();source.buffer=buffer;source.connect(ctx.destination);
    state.calibration={id,scheduled,hadMic,source,timer:setTimeout(()=>finishCalibration(null),3000)};
    $('calibrationStatus').textContent='Listening for calibration tone…';state.micWorklet.port.postMessage({type:'calibrate',id});source.start(scheduled);updateTransport();
  }catch(e){$('calibrationStatus').textContent='Calibration unavailable: '+e.message;if(state.calibration)finishCalibration(null);else if(!hadMic)disableMic()}
  finally{state.calibrationStarting=false;if(!state.calibration)$('calibrate').disabled=false;updateTransport()}
});
// v1.1: Explicit project saves retain both original blobs plus analysis;
// no recording is persisted automatically. The project can be deleted locally.
on('saveProject','click',async()=>{
  if(busy()||!state.ref.length&&!state.take.length){toast('Finish a session or load audio first.');return}
  const title=state.refName||state.takeName||'Free singing';
  try{
    await saveProject({id:crypto.randomUUID?.()||String(Date.now()),title,date:new Date().toISOString(),ref:state.ref,take:state.take.slice(),refBlob:state.refBlob,takeBlob:state.takeBlob,refName:state.refName,takeName:state.takeName,refDuration:state.refDuration,takeDuration:state.takeDuration,refWave:state.refWave,takeWave:state.takeWave,refWaveDuration:state.refWaveDuration,takeWaveDuration:state.takeWaveDuration,takeScale:state.takeScale,takeMediaLead:state.takeMediaLead,offset:offset(),a4:settings.a4,refSpectrum:spectrumValues.ref,takeSpectrum:spectrumValues.take});
    toast('Project saved locally. Find it in History.');
  }catch(e){toast('Could not save project: '+e.message)}
});
async function renderProjects(){
  const holder=$('projectList');holder.textContent='Loading…';
  try{const projects=await listProjects();holder.replaceChildren();if(!projects.length){holder.textContent='No saved projects.';return}
    for(const p of projects.sort((a,b)=>b.date.localeCompare(a.date))){
      const row=document.createElement('div');row.className='project-row';const label=document.createElement('div');label.textContent=p.title+' · '+new Date(p.date).toLocaleString();
      const actions=document.createElement('div');actions.className='track-actions';const load=document.createElement('button'),remove=document.createElement('button');
      load.className=remove.className='secondary small';load.textContent='Open';remove.textContent='Delete';
      load.onclick=async()=>{if(busy()){toast('Finish the ongoing recording first.');return}if((state.ref.length||state.take.length)&&!confirm('Replace current session with this saved project?'))return;try{const full=await getProject(p.id);if(full&&!busy())restoreProject(full);else toast('Project is unavailable.')}catch(e){toast(e.message)}};
      remove.onclick=async()=>{if(confirm('Delete this saved project and its audio from this device?'))try{await deleteProject(p.id);renderProjects()}catch(e){toast(e.message)}};
      actions.append(load,remove);row.append(label,actions);holder.append(row)
    }
  }catch(e){holder.textContent='Project storage unavailable: '+e.message}
}
function restoreProject(p){
  cancelFile();pausePlayback();
  for(const [kind,audio] of [['ref',refAudio],['take',takeAudio]]){
    if(state[kind+'Url'])URL.revokeObjectURL(state[kind+'Url']);state[kind+'Url']=null;audio.removeAttribute('src');audio.load();
    state[kind+'Blob']=p[kind+'Blob']||null;state[kind]=p[kind]||[];state[kind+'Duration']=p[kind+'Duration']||0;state[kind+'Name']=p[kind+'Name']||'';state[kind+'Wave']=p[kind+'Wave']||[];state[kind+'WaveDuration']=p[kind+'WaveDuration']||state[kind+'Duration'];setSpectrum(kind,p[kind+'Spectrum']||null);if(!p[kind+'Spectrum']?.loudness&&state[kind+'Blob'])populateWave(kind,state[kind+'Blob']);
    if(state[kind+'Blob']){state[kind+'Url']=URL.createObjectURL(state[kind+'Blob']);audio.src=state[kind+'Url']}
  }
  refAudio.volume=Number($('volume').value);takeAudio.volume=Number($('takeVolume').value);state.takeScale=p.takeScale||1;state.takeMediaLead=p.takeMediaLead||0;state.position=state.viewStart=0;state.target=null;
  $('referenceName').textContent=state.refName||'No reference loaded';$('takeName').textContent=state.takeName||'Ready to sing';$('downloadTake').disabled=!state.takeBlob;$('offset').value=p.offset||0;$('listenTrack').value=state.refUrl?'ref':'take';$('abLoop').checked=false;$('loopA').value=0;$('loopB').value=mediaDuration().toFixed(2);
  settings.a4=settingValue('a4',p.a4);$('a4').value=settings.a4;renderKeyboard();location.hash='studio';switchTab('studio');toast('Local project opened.');
}
if('serviceWorker' in navigator && window.isSecureContext)navigator.serviceWorker.register('./sw.js').catch(()=>{});
let lastUI=0,lastStats=0;
// The live analyzer reads the existing silent analyser tap independently of pitch detection.
let lastSpectrumFrame=0,liveWorker=null,livePending=false,liveGeneration=0,liveWorkerFailed=false,liveJobTimer=null;
function stopLiveSpectrumWorker(){clearTimeout(liveJobTimer);liveWorker?.terminate();liveWorker=null;livePending=false;liveGeneration++;liveWorkerFailed=false}
on('liveQuality','change',stopLiveSpectrumWorker);
function liveFrame(now){
 const quality=$('liveQuality').value,fftSize=quality==='auto'?($('spectrumSource').value==='liveCompare'?4096:innerWidth<650?2048:4096):Number(quality),interval=quality==='auto'&&innerWidth<650?100:fftSize===8192?100:50;
 if(livePending||now-lastSpectrumFrame<interval)return;
 lastSpectrumFrame=now;
 // Keep at least 4096 samples for level meters, grow to 8192 for detailed FFT.
 const needed=Math.max(state.micBuffer.length,fftSize);
 if(state.liveAnalyser.fftSize!==needed)state.liveAnalyser.fftSize=needed;
 if(!state.liveBuffer||state.liveBuffer.length!==state.liveAnalyser.fftSize)state.liveBuffer=new Float32Array(state.liveAnalyser.fftSize);
 state.liveAnalyser.getFloatTimeDomainData(state.liveBuffer);
 if(!liveWorker&&!liveWorkerFailed&&typeof Worker!=='undefined'){
  try{liveWorker=new Worker(new URL('./pitch-worker.js',import.meta.url),{type:'module'});
   liveWorker.onmessage=({data:m})=>{clearTimeout(liveJobTimer);livePending=false;if(m.id!==liveGeneration)return;if(m.type==='liveSpectrum'&&state.stream&&state.tab==='spectrum'&&spectrumStudio.wantsLive())spectrumStudio.set('live',m.result,m.t);else if(m.type==='error'){stopLiveSpectrumWorker();liveWorkerFailed=true}};
   liveWorker.onerror=()=>{stopLiveSpectrumWorker();liveWorkerFailed=true};
  }catch{liveWorkerFailed=true}
 }
 if(liveWorker){const copy=state.liveBuffer.slice();livePending=true;liveJobTimer=setTimeout(()=>{stopLiveSpectrumWorker();liveWorkerFailed=true},2000);liveWorker.postMessage({type:'liveSpectrum',id:liveGeneration,t:now,samples:copy,rate:state.audio.sampleRate,fftSize},[copy.buffer])}
 else spectrumStudio.set('live',liveSpectrum(state.liveBuffer,state.audio.sampleRate,fftSize),now);
}

function tick(now){micFrame(now);if(state.tab==='studio'){strobePhase=advanceStrobe(strobePhase,proReading,(now-(strobeTime||now))/1000);if(!matchMedia('(prefers-reduced-motion: reduce)').matches)$('strobeDisplay').style.setProperty('--strobe',(strobePhase*24)+'px');if(now-lastVibrato>=500){lastVibrato=now;drawVibrato()}}strobeTime=now;if(state.tab==='spectrum'){
  if(state.analyser&&state.audio?.state==='running'&&!state.calibration&&!state.calibrationStarting&&spectrumStudio?.wantsLive()&&state.liveAnalyser){
    liveFrame(now);
  }
  spectrumStudio?.draw();
}maintainPlayback();if(state.recording&&now-state.recordStart>=(state.refUrl?1800000:900000))stopRecord();if(now-lastUI>=160){lastUI=now;if(state.tab==='range'&&state.stream&&now-lastStats>500){lastStats=now;renderRange()}if(state.tab==='studio'){updateTransport();if(state.stream||!player().paused){if(state.stream&&now-lastStats>500){lastStats=now;updateStats()}if(!state.stream){const a=player(),f=nearestFrame(a===takeAudio?state.take:state.ref,(a.currentTime-(a===takeAudio?state.takeMediaLead:0))*(a===takeAudio?state.takeScale:1));showPitch(f)}draw()}}}requestAnimationFrame(tick)}
spectrumStudio=createSpectrumStudio({visible:()=>state.tab==='spectrum',toggleMic:()=>state.stream?disableMic():enableMic(),micActive:()=>!!state.stream,takeBlob:()=>state.takeBlob,busy,notify:toast,pause:pausePlayback,audioContext,download});
updateStats();renderRange();updateTransport();switchTab(location.hash.slice(1)||'studio');requestAnimationFrame(tick);
