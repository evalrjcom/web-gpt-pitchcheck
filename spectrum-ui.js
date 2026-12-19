import {BANDS,BINS,logFrequency,bandDelta,analyzeSpectrum,encodeWav} from './spectrum.js';
const $=id=>document.getElementById(id);
const fmt=(n,d=1,s='')=>Number.isFinite(n)?n.toFixed(d)+s:'—';
const color={ref:'#a69cfb',take:'#c8f568',live:'#61d9f6'};
export function createSpectrumStudio(api){
  const values={ref:null,take:null,live:null},canvas=$('spectrumCanvas'),heat=$('spectrogramCanvas'),audio=$('processedAudio');
  let lastDraw=0,dirty=true,heatValue=null,heatSize='',renderedBlob=null,renderedSource=null,previewUrl=null,processing=false,version=0;
  const set=(key,value)=>{values[key]=value;dirty=true;if(key==='take'){invalidate()}if(api.visible())draw()};
  function invalidate(){version++;renderedBlob=null;renderedSource=null;audio.pause();audio.removeAttribute('src');if(previewUrl)URL.revokeObjectURL(previewUrl);previewUrl=null;$('exportPolished').disabled=true;$('renderStatus').textContent='';}
  function plotSize(c){const w=c.clientWidth,h=c.clientHeight;if(w<40||h<30)return null;const dpr=Math.min(2,devicePixelRatio||1);if(c.width!==Math.round(w*dpr)||c.height!==Math.round(h*dpr)){c.width=Math.round(w*dpr);c.height=Math.round(h*dpr)}const ctx=c.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);return {ctx,w,h}}
  function drawSpectrum(){
    const box=plotSize(canvas);if(!box)return;const{ctx:g,w,h}=box,pad={l:48,r:15,t:16,b:27},pw=w-pad.l-pad.r,ph=h-pad.t-pad.b;
    const x=f=>pad.l+Math.log(f/20)/Math.log(1000)*pw,y=db=>pad.t+(-db/90)*ph;
    g.fillStyle='#10151f';g.fillRect(0,0,w,h);g.font='10px system-ui';g.textBaseline='middle';g.strokeStyle='#293447';
    for(const db of [0,-15,-30,-45,-60,-75,-90]){g.beginPath();g.moveTo(pad.l,y(db));g.lineTo(w-pad.r,y(db));g.stroke();g.fillStyle='#8b9aaf';g.fillText(db+'',8,y(db))}
    for(const f of [20,50,100,200,500,1000,2000,5000,10000,20000]){const xx=x(f);g.beginPath();g.moveTo(xx,pad.t);g.lineTo(xx,h-pad.b);g.stroke();g.fillStyle='#8b9aaf';g.textAlign=f===20000?'right':f===20?'left':'center';g.fillText(f>=1000?(f/1000)+'k':f,xx,h-13)}g.textAlign='left';
    const mode=$('spectrumSource').value,keys=mode==='compare'?['ref','take']:mode==='live'?['live']:[mode];let drew=false;
    for(const key of keys){const value=values[key];if(!value||value.silent)continue;const max=Math.max(...value.line.filter(Number.isFinite)),relative=$('spectrumScale').value==='relative';
      g.beginPath();let started=false;
      for(let i=0;i<value.line.length;i++){const v=value.line[i],f=logFrequency(i+.5);if(!Number.isFinite(v)||f>value.maxHz){started=false;continue}const db=Math.max(-90,Math.min(0,v-(relative?max:0)));const xx=x(f),yy=y(db);if(!started){g.moveTo(xx,yy);started=true}else g.lineTo(xx,yy)}
      g.strokeStyle=color[key];g.lineWidth=2;g.stroke();drew=true;
    }
    if(!drew){g.fillStyle='#9aa8ba';g.textAlign='center';g.font='13px system-ui';g.fillText(mode==='live'?'Enable microphone to see live spectrum':'Load reference or vocal audio',w/2,h/2);g.textAlign='left'}
  }
  function drawHeat(){
    const b=plotSize(heat);if(!b)return;const{ctx:g,w,h}=b,val=values[$('heatSource').value];const size=w+'x'+h;if(heatValue===val&&heatSize===size)return;heatValue=val;heatSize=size;const left=43,bottom=23,pw=w-left-8,ph=h-bottom-8;
    g.fillStyle='#10151f';g.fillRect(0,0,w,h);
    if(!val?.spectrogram?.length){g.fillStyle='#9aa8ba';g.font='12px system-ui';g.textAlign='center';g.fillText('Spectrogram appears after audio analysis',w/2,h/2);g.textAlign='left';return}
    const all=val.spectrogram,peak=Math.max(-120,...val.line.filter(Number.isFinite)),n=all.length;
    for(let t=0;t<n;t++)for(let i=0;i<BINS;i++){const v=all[t][i];if(v===null)continue;const u=Math.max(0,Math.min(1,(v-peak+65)/65));g.fillStyle=`hsl(${240-205*u} ${50+40*u}% ${8+55*u}%)`;g.fillRect(left+t*pw/n,8+(BINS-1-i)*ph/BINS,Math.ceil(pw/n)+.2,Math.ceil(ph/BINS)+.2)}
    g.fillStyle='#8b9aaf';g.font='10px system-ui';g.textAlign='left';for(const f of [50,200,1000,5000,20000]){const y=8+(1-Math.log(f/20)/Math.log(1000))*ph;g.fillText(f>=1000?f/1000+'k':f,8,Math.min(h-25,Math.max(10,y)))}
    for(let i=0;i<=4;i++){g.textAlign=i===4?'right':i===0?'left':'center';g.fillText((val.duration*i/4).toFixed(1)+'s',left+pw*i/4,h-8)}g.textAlign='left';
  }
  function drawMetrics(){
    const reference=values.ref,take=values.take,mode=$('spectrumSource').value,current=mode==='live'?values.live:mode==='ref'?reference:mode==='take'?take:take||reference;
    for(const [id,v] of [['specPeak',current?.peak],['specRms',current?.rms],['specCrest',current?.crest],['specCentroid',current?.centroid]])$(id).textContent=fmt(v,id==='specCentroid'?0:1,id==='specCentroid'?' Hz':id==='specCrest'?' dB':' dBFS');
    $('specClip').textContent=fmt(current?.clipping,2,'%');
    $('specModeLabel').textContent=mode==='live'?'Live microphone':current===take&&take?'Your vocal · original audio':current===reference&&reference?'Reference audio':'No audio';
    const rows=$('bandRows');rows.replaceChildren();
    for(const [i,band] of BANDS.entries()){
      const row=document.createElement('div');row.className='spectrum-band';const label=document.createElement('div');label.className='band-name';label.textContent=band.name;
      const small=document.createElement('small');small.textContent=band.lo+'–'+band.hi+' Hz';label.append(small);const bars=document.createElement('div');bars.className='band-bars';
      for(const [key,v] of [['ref',reference],['take',take]]){const line=document.createElement('div');line.className='band-line';const fill=document.createElement('i');fill.style.width=(v?.bands[i]||0)+'%';fill.style.background=color[key];line.append(fill);const amount=document.createElement('span');amount.textContent=v?fmt(v.bands[i],1,'%'):'—';line.append(amount);bars.append(line)}
      const delta=document.createElement('span'),d=bandDelta(take,reference)[i].delta;delta.className='band-delta';delta.textContent=d==null?'—':(d>0?'+':'')+fmt(d,1,' dB');row.append(label,bars,delta);rows.append(row)
    }
    const compare=$('singerComparison');compare.replaceChildren();
    for(const [label,key,suffix,d] of [['Sample peak','peak',' dBFS',1],['Average RMS','rms',' dBFS',1],['Crest factor','crest',' dB',1],['Spectral centroid','centroid',' Hz',0]]){
      const tr=document.createElement('tr');for(const value of [label,fmt(reference?.[key],d,suffix),fmt(take?.[key],d,suffix)]){const td=document.createElement('td');td.textContent=value;tr.append(td)}compare.append(tr)
    }
    const info=$('engineeringNotes');info.replaceChildren();const notes=[];
    if(!current)notes.push('Upload an isolated singer’s vocal and your take to compare tonal balance.');
    else{
      if(current.clipping>.01||current.peak>-.1)notes.push('Peak near full scale: lower the recording gain before the next take; clipping cannot reliably be undone.');
      if(current.bands[0]>8)notes.push('Substantial low-frequency energy: audition a gentle 60–100 Hz high-pass filter to reduce rumble.');
      if(reference&&take){const d=bandDelta(take,reference);if(d[4].delta!=null&&d[4].delta<-3)notes.push('Your take has less relative 2–5 kHz energy. Try a small presence boost and compare at matched loudness.');if(d[5].delta!=null&&d[5].delta>3)notes.push('Your take has more relative 5–8 kHz energy. Check harsh consonants before adding brightness.');if(take.crest>reference.crest+4)notes.push('Your take has more peak-to-average variation. Gentle compression may help even out the level.')}
      if(!notes.length)notes.push('No major flag under these simple heuristics. Listen critically; tone and dynamics depend on the song, register and mic position.');
    }
    for(const text of notes){const li=document.createElement('li');li.textContent=text;info.append(li)}
  }
  function draw(force=false){if(!api.visible())return;const now=performance.now();if(!force&&(!dirty||now-lastDraw<120))return;lastDraw=now;dirty=false;drawSpectrum();drawHeat();drawMetrics()}
  for(const id of ['spectrumSource','spectrumScale','heatSource'])$(id).addEventListener('change',()=>draw(true));
  $('specMic').addEventListener('click',async()=>{await api.toggleMic();$('spectrumSource').value='live';draw(true)});
  async function render(){
    const source=api.takeBlob();if(!source){api.notify('Record or upload your voice first.');return}if(processing||api.busy())return;
    api.pause();const token=++version;processing=true;$('renderPolished').disabled=true;$('exportPolished').disabled=true;$('renderStatus').textContent='Rendering non-destructive preview…';
    try{const context=api.audioContext();
      const input=await context.decodeAudioData(await source.arrayBuffer());if(input.duration>300)throw Error('Preview is limited to five minutes. Trim or upload a shorter take.');
      const O=window.OfflineAudioContext||window.webkitOfflineAudioContext;if(!O)throw Error('Offline audio rendering not supported.');
      const c=new O(input.numberOfChannels,input.length,input.sampleRate),src=c.createBufferSource();src.buffer=input;
      const hp=c.createBiquadFilter();hp.type='highpass';hp.frequency.value=Number($('mixHP').value);hp.Q.value=.707;
      const presence=c.createBiquadFilter();presence.type='peaking';presence.frequency.value=3500;presence.Q.value=.85;presence.gain.value=Number($('mixPresence').value);
      const air=c.createBiquadFilter();air.type='highshelf';air.frequency.value=8500;air.gain.value=Number($('mixAir').value);
      const comp=c.createDynamicsCompressor();comp.threshold.value=Number($('mixThreshold').value);comp.ratio.value=3;comp.knee.value=12;comp.attack.value=.015;comp.release.value=.15;
      src.connect(hp).connect(presence).connect(air).connect(comp).connect(c.destination);src.start(0);
      const output=await c.startRendering();if(token!==version||api.takeBlob()!==source)return;
      renderedBlob=encodeWav(output,{normalize:$('mixNormalize').checked});renderedSource=source;
      if(previewUrl)URL.revokeObjectURL(previewUrl);previewUrl=URL.createObjectURL(renderedBlob);audio.src=previewUrl;$('exportPolished').disabled=false;$('renderStatus').textContent='Preview ready · original take unchanged · sample peak capped at −1 dBFS';
    }catch(e){if(token===version)$('renderStatus').textContent=e.message}
    finally{processing=false;$('renderPolished').disabled=false}
  }
  $('renderPolished').addEventListener('click',render);
  $('exportPolished').addEventListener('click',()=>{if(renderedBlob&&renderedSource===api.takeBlob())api.download(renderedBlob,'pitchcheck-studio-preview.wav')});
  audio.addEventListener('play',api.pause);for(const id of ['mixHP','mixPresence','mixAir','mixThreshold','mixNormalize'])$(id).addEventListener('change',invalidate);
  for(const id of ['mixHP','mixPresence','mixAir','mixThreshold'])$(id).addEventListener('input',()=>$(id+'Value').textContent=$(id).value+(id==='mixHP'?' Hz':' dB'));
  if(typeof ResizeObserver!=='undefined')new ResizeObserver(()=>draw(true)).observe(canvas);else window.addEventListener('resize',()=>draw(true));
  return {set,draw,stop:()=>audio.pause(),micOff:()=>{values.live=null;dirty=true;draw(true)},clear:()=>{values.ref=values.take=values.live=null;invalidate();draw(true)}};
}
