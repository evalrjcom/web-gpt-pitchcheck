// Original vocal coaching DSP. Metrics are estimates, not judgments of singing ability.
import {toMidi,clamp} from './pitch.js';
export function tuningReading(hz,a4=440,target=null){
 if(!Number.isFinite(hz)||hz<=0||!Number.isFinite(a4)||a4<=0)return null;
 const midi=toMidi(hz,a4),note=Number.isFinite(target)?target:Math.round(midi);
 return {note,cents:100*(midi-note),hz,targetHz:a4*2**((note-69)/12)};
}
// Phase accumulation models the beat of the detected and target frequencies.
export function advanceStrobe(phase,reading,dt){
 if(!reading||!Number.isFinite(dt)||dt<0)return phase;
 return ((phase+clamp(reading.hz-reading.targetHz,-18,18)*Math.min(dt,.1))%1+1)%1;
}
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
export function vibratoMetrics(frames,a4=440){
 // Use the most recent contiguous confident note; reject note jumps and gaps.
 const end=frames.at(-1);if(!end||!(end.hz>0)||end.clarity<.75)return null;
 const points=[];const center=toMidi(end.hz,a4);
 for(let i=frames.length-1;i>=0;i--){const p=frames[i],next=points.at(-1);
  if(!(p.hz>0)||p.clarity<.75||end.t-p.t>3||Math.abs(toMidi(p.hz,a4)-center)>1.8||(next&&next.t-p.t>.12))break;
  points.push(p);
 }
 points.reverse();if(points.length<24)return null;
 const first=points[0].t,duration=end.t-first;if(duration<1)return null;
 const ys=points.map(p=>1200*Math.log2(p.hz/a4)),avg=mean(ys);
 const ts=points.map(p=>p.t-first),mt=mean(ts),den=ts.reduce((s,t)=>s+(t-mt)**2,0);
 const slope=den?ts.reduce((s,t,i)=>s+(t-mt)*(ys[i]-avg),0)/den:0;
 const residual=ys.map((y,i)=>y-avg-slope*(ts[i]-mt)),rms=Math.sqrt(mean(residual.map(x=>x*x)));
 let best={rate:0,strength:0,depth:0};
 for(let rate=3;rate<=9.001;rate+=.05){let re=0,im=0;for(let i=0;i<ts.length;i++){const a=2*Math.PI*rate*ts[i];re+=residual[i]*Math.cos(a);im+=residual[i]*Math.sin(a)}const depth=2*Math.hypot(re,im)/ts.length,strength=rms>0?depth/(Math.SQRT2*rms):0;if(strength>best.strength)best={rate,depth,strength}}
 return {stability:rms,drift:slope,rate:best.strength>=.65&&best.depth>=8?best.rate:null,depth:best.strength>=.65&&best.depth>=8?best.depth:null,regularity:best.depth>=8?Math.min(1,best.strength):null,duration};
}
export function segmentNotes(frames,a4=440){
 const notes=[];let current=null;
 function finish(){if(current&&current.count>=3&&current.end-current.start>=.075)notes.push({...current,cents:current.sum/current.count});current=null}
 for(const p of frames){if(!(p.hz>0)||!Number.isFinite(p.t)||p.clarity<.65){finish();continue}const midi=toMidi(p.hz,a4),note=Math.round(midi);
 if(!current||note!==current.note||p.t-current.end>.12||p.t<=current.end){finish();current={note,start:p.t,end:p.t,count:0,sum:0}}
 current.end=p.t;current.count++;current.sum+=(midi-note)*100;
 }finish();return notes;
}
export function phraseMetrics(take,ref,a4=440,offset=0){
 const a=segmentNotes(take,a4),b=segmentNotes(ref,a4);let j=0,errors=[];
 for(const r of b){while(j<a.length&&a[j].start+offset<r.start-.3)j++;let best=-1;
 for(let k=j;k<a.length&&a[k].start+offset<=r.start+.3;k++)if(a[k].note===r.note&&(best<0||Math.abs(a[k].start+offset-r.start)<Math.abs(a[best].start+offset-r.start)))best=k;
 if(best>=0){errors.push((a[best].start+offset-r.start)*1000);j=best+1}}
 return {notes:a.length,referenceNotes:b.length,matched:errors.length,onsetError:errors.length?mean(errors.map(Math.abs)):null,bias:errors.length?mean(errors):null};
}
export function referenceEQ(take,reference){
 // Broad, conservative compensation rather than an identity or style model.
 if(!take||!reference||take.silent||reference.silent)return null;
 const correction=i=>{const a=take.bands[i],b=reference.bands[i];return a>.1&&b>.1&&Math.min(take.maxHz,reference.maxHz)>=(i===6?20000:5000)?Math.round(clamp(5*Math.log10(b/a),-3,3)*2)/2:0};
 return {presence:correction(4),air:correction(6)};
}
// LPC spectral-envelope peaks on an ~8 kHz downsampled window; only indicative
// resonance candidates, especially unreliable for high-pitched or noisy voices.
export function resonancePeaks(samples,rate){
 const step=Math.max(1,Math.round(rate/8000)),sr=rate/step,n=Math.min(480,Math.floor(samples.length/step));if(n<120)return [];
 const x=new Float64Array(n),start=samples.length-n*step;
 let energy=0,prev=0;
 for(let i=0;i<n;i++){let v=0;for(let j=0;j<step;j++)v+=samples[start+i*step+j]/step;energy+=v*v;x[i]=(v-.95*prev)*(.54-.46*Math.cos(2*Math.PI*i/(n-1)));prev=v}
 if(energy/n<1e-7)return [];
 const order=12,r=new Float64Array(order+1),a=new Float64Array(order+1);a[0]=1;
 for(let k=0;k<=order;k++)for(let i=k;i<n;i++)r[k]+=x[i]*x[i-k];
 let e=r[0];if(e<1e-10)return [];
 for(let k=1;k<=order;k++){let acc=r[k];for(let j=1;j<k;j++)acc+=a[j]*r[k-j];const c=clamp(-acc/e,-.995,.995),old=a.slice();for(let j=1;j<k;j++)a[j]=old[j]+c*old[k-j];a[k]=c;e*=1-c*c;if(e<1e-12)break}
 const envelope=[];for(let f=150;f<=Math.min(3500,sr*.45);f+=25){let re=1,im=0;for(let k=1;k<=order;k++){let q=2*Math.PI*f*k/sr;re+=a[k]*Math.cos(q);im-=a[k]*Math.sin(q)}envelope.push({f,db:-10*Math.log10(re*re+im*im+1e-12)})}
 return envelope.filter((p,i)=>i>1&&i<envelope.length-2&&p.db>envelope[i-1].db&&p.db>envelope[i+1].db&&p.db-Math.min(envelope[i-2].db,envelope[i+2].db)>.15).map(p=>p.f).slice(0,3);
}
