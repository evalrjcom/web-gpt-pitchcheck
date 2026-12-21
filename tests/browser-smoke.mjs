import { chromium,firefox,webkit } from 'playwright';
import assert from 'node:assert/strict';
import { makeMelody } from '../pitch.js';
import { mkdtemp,writeFile,readFile,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join,extname } from 'node:path';
import { createServer } from 'node:http';
const dir=await mkdtemp(join(tmpdir(),'pitchcheck-'));
const reference=join(dir,'ref.wav'),mic=join(dir,'mic.wav'),short=join(dir,'short.wav');
await writeFile(short,Buffer.from(await makeMelody([{midi:69,beats:.5}],120,440,48000).blob.arrayBuffer()));
for(const [path,notes] of [[reference,[69,71,72,69]],[mic,[69,69,69,69]]]){
  const sample=makeMelody(notes.map(midi=>({midi,beats:2})),120,440,48000);
  await writeFile(path,Buffer.from(await sample.blob.arrayBuffer()));
}
const allowed=new Set(['/index.html','/styles.css','/app.js','/pitch.js','/vocal-pro.js','/loudness.js','/spectrum.js','/spectrum-ui.js','/audio-tools.js','/pitch-worker.js','/mic-worklet.js','/project-store.js','/sw.js','/manifest.webmanifest','/icon.svg','/icon-192.png','/icon-512.png']);
const mime={'.html':'text/html','.css':'text/css','.js':'text/javascript','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json'};
const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://127.0.0.1').pathname.replace(/^\/$/,'/index.html');
  if(!allowed.has(path)){res.writeHead(404);res.end();return}
  try{const data=await readFile(new URL('..'+path,import.meta.url));res.setHeader('Content-Type',mime[extname(path)]);res.end(data)}catch{res.writeHead(500);res.end()}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let browser;const engine=process.env.PITCHCHECK_BROWSER||'chromium';
try{
  browser=await ({chromium,firefox,webkit}[engine]).launch({headless:true,...(engine==='chromium'?{args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--use-file-for-fake-audio-capture='+mic]}:{})});
  const ctx=await browser.newContext({viewport:{width:1440,height:1000},...(engine==='chromium'?{permissions:['microphone']}:{}) ,acceptDownloads:true});
  const p=await ctx.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.goto('http://127.0.0.1:'+server.address().port);
  await p.waitForFunction(()=>document.querySelector('#saveSession').disabled);
  // UX regression: every workspace fits narrow, phone and tablet screens.
  for(const width of [320,390,768,1440]){
    await p.setViewportSize({width,height:844});
    for(const tab of ['Studio','Spectrum','Practice','Vocal range','History']){
      await p.getByRole('button',{name:tab,exact:true}).click();
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),width+'px '+tab+' overflow');
      if(width<=820)assert.ok(await p.evaluate(()=>Math.abs(document.querySelector('nav').getBoundingClientRect().bottom-innerHeight)<2),'mobile navigation must stay at viewport bottom');
    }
  }
  await p.setViewportSize({width:1440,height:1000});
  await p.getByRole('button',{name:'Studio',exact:true}).click();
  assert.ok(await p.locator('#referencePick').isEnabled());
  assert.ok(await p.locator('#takePick').isEnabled());

  await p.locator('#referenceInput').setInputFiles(reference);
  await p.waitForFunction(()=>document.querySelector('#referenceName').textContent==='ref.wav');
  await p.locator('#takeInput').setInputFiles(reference);
  await p.waitForFunction(()=>document.querySelector('#takeName').textContent==='ref.wav');
  assert.ok(Number(await p.locator('#matchScore').innerText())>=95);
  // Studio engineering view: verify real metrics, reference comparison and WAV rendering.
  await p.getByRole('button',{name:'Spectrum',exact:true}).click();
  await p.waitForFunction(()=>document.querySelector('#specRms').textContent.includes('dBFS'));
  assert.equal(await p.locator('.spectrum-band').count(),7);
  assert.equal(await p.locator('#singerComparison tr').count(),4);
  assert.ok(await p.locator('#spectrumCanvas').isVisible());
  assert.match(await p.locator('#specLufs').innerText(),/LUFS/);
  assert.ok(await p.locator('#matchEQ').isEnabled());
  await p.locator('#matchEQ').click();
  assert.equal(await p.locator('#mixPresence').inputValue(),'0');
  if(engine!=='chromium'){
    await p.getByRole('button',{name:'Studio',exact:true}).click();
    assert.ok(await p.locator('#strobeDisplay').isVisible());
    await p.setViewportSize({width:390,height:844});
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
    assert.deepEqual(errors,[]);
    console.log('PASS: '+engine+' file decode, scoring, spectrum, reference EQ, strobe layout');
  }else{
  await p.locator('#renderPolished').click();
  await p.waitForFunction(()=>!document.querySelector('#exportPolished').disabled);
  const [polished]=await Promise.all([p.waitForEvent('download'),p.locator('#exportPolished').click()]);
  assert.equal(polished.suggestedFilename(),'pitchcheck-studio-preview.wav');
  // A slider input invalidates the rendered WAV immediately, not only on release.
  await p.locator('#mixPresence').evaluate(e=>{e.value='3';e.dispatchEvent(new Event('input',{bubbles:true}))});
  assert.ok(await p.locator('#exportPolished').isDisabled());
  await p.getByRole('button',{name:'Studio',exact:true}).click();
  // Verify the actual wave canvas and A-B bounded synchronized playback.
  assert.ok(await p.locator('#waveCanvas').isVisible());
  await p.locator('.playback-details summary').click();
  assert.equal(await p.locator('#listenTrack').isVisible(),false);
  await p.locator('.playback-details summary').click();
  await p.locator('#listenTrack').selectOption('both');
  await p.locator('#loopA').fill('0.2');await p.locator('#loopB').fill('0.8');await p.locator('#abLoop').check();
  await p.locator('#play').click();await p.waitForTimeout(1500);
  assert.ok(Number(await p.locator('#seek').inputValue())<1.0);
  await p.locator('#stop').click();await p.locator('#abLoop').uncheck();
  await p.locator('#saveProject').click();await p.getByRole('button',{name:'History',exact:true}).click();
  await p.locator('#projectList .project-row').first().waitFor();
  p.once('dialog',d=>d.accept());await p.locator('#projectList').getByRole('button',{name:'Open',exact:true}).click();
  await p.waitForFunction(()=>document.querySelector('#referenceName').textContent==='ref.wav'&&location.hash==='#studio');
  assert.ok(Number(await p.locator('#matchScore').innerText())>=95);
  // AUDIT: Persisting zero latency must survive a reload; restore the test setting
  // afterward without losing the newly uploaded session.
  await p.locator('#settingsOpen').click();
  await p.locator('#latency').fill('0');await p.locator('#latency').press('Tab');
  assert.equal(await p.locator('#latency').inputValue(),'0');
  await p.locator('#settings').getByRole('button',{name:'Close settings'}).click();
  await p.locator('#seek').fill('9999');
  assert.ok(Number(await p.locator('#seek').inputValue())<=4.01);
  await p.locator('#rewind').click();
  await p.locator('#play').click();
  await p.waitForFunction(()=>document.querySelector('#play').textContent==='Ⅱ');
  await p.locator('#stop').click();
  await p.locator('#saveSession').click();
  await p.getByRole('button',{name:'History',exact:true}).click();
  assert.equal(await p.locator('.history-entry').count(),1);
  await p.getByRole('button',{name:'Practice',exact:true}).click();
  await p.getByRole('button',{name:'Load exercise ↗'}).first().click();
  assert.match(await p.locator('#referenceName').innerText(),/Single-note/);
  await p.locator('#record').click();
  // Read both live values in the same frame: fake audio has short gaps between notes.
  await p.waitForFunction(()=>document.querySelector('#currentNote').textContent==='A4'&&document.querySelector('#proCents').textContent.includes('¢'),{},{timeout:10000});
  // Allow actual audio packets to encode before finishing; a zero-duration take
  // correctly has no downloadable audio.
  await p.waitForFunction(()=>document.querySelector('#clock').textContent.startsWith('0:01'));
  await p.locator('#record').click();
  await p.waitForFunction(()=>!document.querySelector('#record').disabled);
  assert.equal(await p.locator('#downloadTake').isDisabled(),false);
  assert.ok(Number.parseFloat(await p.locator('#voicedMetric').innerText())>0);
  await p.getByRole('button',{name:'Spectrum',exact:true}).click();
  await p.locator('#spectrumSource').selectOption('live');
  await p.waitForFunction(()=>parseFloat(document.querySelector('#specDominant').textContent)>0);
  assert.equal(await p.locator('#heatSource').inputValue(),'live');
  assert.ok(await p.locator('#liveToolbar').isVisible());
  await p.locator('#liveQuality').selectOption('8192');
  await p.waitForTimeout(300);
  assert.ok(parseFloat(await p.locator('#specDominant').innerText())>0);
  await p.locator('#liveFreeze').click();
  assert.equal(await p.locator('#liveFreeze').getAttribute('aria-pressed'),'true');
  const frozen=await p.locator('#specRms').innerText();await p.waitForTimeout(300);
  assert.equal(await p.locator('#specRms').innerText(),frozen);
  await p.locator('#liveReset').click();
  await p.locator('#liveFreeze').click();
  await p.locator('#spectrumSource').selectOption('liveCompare');
  assert.equal(await p.locator('#bandDeltaLabel').innerText(),'Live / ref');
  assert.equal(await p.locator('#singerTakeHeading').innerText(),'Live microphone');
  await p.waitForFunction(()=>document.querySelector('#singerComparison tr:nth-child(2) td:last-child').textContent===document.querySelector('#specRms').textContent);
  await p.setViewportSize({width:390,height:844});
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  await p.setViewportSize({width:1440,height:1000});
  await p.locator('#specMic').click();
  await p.waitForFunction(()=>document.querySelector('#specDominant').textContent==='—');
  await p.locator('#specMic').click();
  await p.waitForFunction(()=>parseFloat(document.querySelector('#specDominant').textContent)>0);
  await p.getByRole('button',{name:'Studio',exact:true}).click();
  const [csv]=await Promise.all([p.waitForEvent('download'),p.locator('#exportCsv').click()]);
  assert.equal(csv.suggestedFilename(),'pitchcheck-analysis.csv');
  await p.getByRole('button',{name:'Vocal range',exact:true}).click();
  await p.waitForFunction(()=>document.querySelector('#rangeLow').textContent==='A4');
  await p.locator('#rangeMic').click();
  await p.getByRole('button',{name:'Studio',exact:true}).click();
  await p.setViewportSize({width:390,height:844});
  await p.waitForTimeout(200);
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  // AUDIT: No stale recorder callback, stale take, or inherited offset after reset.
  await p.locator('#offset').fill('2');await p.locator('#offset').press('Tab');
  p.once('dialog',d=>d.accept());
  await p.locator('#resetSession').click();
  assert.equal(await p.locator('#offset').inputValue(),'0');
  assert.equal(await p.locator('#takeName').innerText(),'Ready to sing');
  assert.equal(await p.locator('#downloadTake').isDisabled(),true);
  await p.locator('#takeInput').setInputFiles(short);
  await p.waitForFunction(()=>document.querySelector('#takeName').textContent==='short.wav');
  await p.locator('#seek').fill('9999');
  assert.ok(Number(await p.locator('#seek').inputValue())<=.251);
  await p.reload();
  await p.locator('#settingsOpen').click();
  assert.equal(await p.locator('#latency').inputValue(),'0');
  await p.locator('#settings').getByRole('button',{name:'Close settings'}).click();
  await p.waitForFunction(()=>!!navigator.serviceWorker.controller);
  await ctx.setOffline(true);await p.reload();await p.locator('#demoBtn').click();
  assert.match(await p.locator('#referenceName').innerText(),/Sunrise/);
  await ctx.setOffline(false);
  assert.deepEqual(errors,[]);
  console.log('PASS: upload, scoring, transport, history, drills, microphone/recording, CSV, range, mobile layout, no runtime errors');
  }
}finally{await browser?.close();server.close();await rm(dir,{recursive:true,force:true})}
