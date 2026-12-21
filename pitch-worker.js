import {detectPitch} from './pitch.js';
import {waveform,findCalibration} from './audio-tools.js';
import {analyzeSpectrum,liveSpectrum} from './spectrum.js';
self.onmessage=({data:m})=>{
  try{
    if(m.type==='pitch'){
      const result=detectPitch(m.samples,m.rate,m.floor);
      self.postMessage({type:'pitch',id:m.id,t:m.t,...result});return;
    }
    if(m.type==='calibration'){
      self.postMessage({type:'calibration',id:m.id,result:findCalibration(m.samples,m.rate,m.offset)});return;
    }
    if(m.type==='liveSpectrum'){self.postMessage({type:'liveSpectrum',id:m.id,t:m.t,result:liveSpectrum(m.samples,m.rate,m.fftSize)});return}
    if(m.type==='spectrum'){self.postMessage({type:'spectrum',id:m.id,result:analyzeSpectrum(m.samples,m.rate)});return}
    if(m.type==='file'){
      const {samples,rate,floor,id}=m,frameLen=2**Math.ceil(Math.log2(rate*.085)),window=new Float32Array(frameLen),hop=Math.round(rate*.04),points=[];
      for(let center=0,i=0;center<samples.length;center+=hop,i++){
        const start=center-(frameLen>>1);window.fill(0);
        const from=Math.max(0,start),to=Math.min(samples.length,start+frameLen);
        if(to>from)window.set(samples.subarray(from,to),from-start);
        points.push({t:center/rate,...detectPitch(window,rate,floor)});
        if(i%32===0)self.postMessage({type:'progress',id,value:center/samples.length});
      }
      self.postMessage({type:'file',id,points,wave:waveform(samples),spectrum:analyzeSpectrum(samples,rate)});
    }
  }catch(e){self.postMessage({type:'error',id:m.id,error:e.message})}
};
