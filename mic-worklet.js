// Audio render thread: fixed cadence, bounded ring buffer, no heavy DSP.
class PitchCapture extends AudioWorkletProcessor{
  constructor(){super();this.size=2**Math.ceil(Math.log2(sampleRate*.085));this.ring=new Float32Array(this.size);this.write=0;this.total=0;this.next=this.size;this.hop=Math.round(sampleRate*.04);this.capture=null;
    this.port.onmessage=({data})=>{if(data.type==='calibrate')this.capture={id:data.id,samples:new Float32Array(Math.round(sampleRate*1.25)),write:0,start:null};if(data.type==='cancel')this.capture=null}}
  process(inputs){
    const ch=inputs[0]?.[0];if(!ch)return true;
    for(let i=0;i<ch.length;i++){
      this.ring[this.write]=ch[i];this.write=(this.write+1)%this.size;this.total++;
      if(this.capture){const c=this.capture;if(c.start===null)c.start=(currentFrame+i)/sampleRate;c.samples[c.write++]=ch[i];if(c.write===c.samples.length){this.port.postMessage({type:'calibration',id:c.id,start:c.start,samples:c.samples},[c.samples.buffer]);this.capture=null}}
      if(this.total>=this.next){this.next+=this.hop;const samples=new Float32Array(this.size);samples.set(this.ring.subarray(this.write));samples.set(this.ring.subarray(0,this.write),this.size-this.write);this.port.postMessage({type:'frame',time:(currentFrame+i+1-this.size/2)/sampleRate,samples},[samples.buffer])}
    }
    return true; // Output is intentionally silent; microphone is never monitored.
  }
}
registerProcessor('pitch-capture',PitchCapture);
