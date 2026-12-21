// Mono K-weighted file loudness estimates (BS.1770-style gating).
// Not certified: audio is the dominant channel, intersample peak uses cubic interpolation.
const db=x=>x>0?-0.691+10*Math.log10(x):null;
const mean=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:0;
function coefficients(rate){
 const k=Math.tan(Math.PI*1681.974450955533/rate),q=.7071752369554196,vh=10**(3.999843853973347/20),vb=vh**.4996667741545416,d=1+k/q+k*k;
 const shelf=[(vh+vb*k/q+k*k)/d,2*(k*k-vh)/d,(vh-vb*k/q+k*k)/d,2*(k*k-1)/d,(1-k/q+k*k)/d];
 const h=Math.tan(Math.PI*38.13547087602444/rate),hq=.5003270373238773,hd=1+h/hq+h*h;
 return [shelf,[1,-2,1,2*(h*h-1)/hd,(1-h/hq+h*h)/hd]];
}
export function measureLoudness(samples,rate){
 if(!samples?.length||!Number.isFinite(rate)||rate<8000||rate>192000)return null;
 const [a,b]=coefficients(rate),hop=Math.round(rate*.1),chunks=[];let power=0,n=0,x1=0,x2=0,y1=0,y2=0,z1=0,z2=0,peak=0;
 const finite=x=>Number.isFinite(x)?x:0;
 for(let i=0;i<samples.length;i++){
  const x=finite(samples[i]),y=a[0]*x+a[1]*x1+a[2]*x2-a[3]*y1-a[4]*y2,z=b[0]*y+b[1]*y1+b[2]*y2-b[3]*z1-b[4]*z2;
  x2=x1;x1=x;y2=y1;y1=y;z2=z1;z1=z;power+=z*z;n++;peak=Math.max(peak,Math.abs(x));
  // Four-times cubic interpolation; explicitly an estimate rather than certified true peak.
  if(i>=1&&i+2<samples.length){const p=finite(samples[i-1]),q=finite(samples[i+1]),r=finite(samples[i+2]),c=.5*(q-p),d=p-2.5*x+2*q-.5*r,e=.5*(r-p)+1.5*(x-q);
   for(let t=.25;t<1;t+=.25)peak=Math.max(peak,Math.abs(x+t*(c+t*(d+t*e))));}
  if(n===hop){chunks.push(power/n);power=0;n=0}
 }
 const blocks=(size,step)=>{let out=[];for(let i=0;i+size<=chunks.length;i+=step){let sum=0;for(let j=0;j<size;j++)sum+=chunks[i+j];out.push(sum/size)}return out};
 const abs=blocks(4,1).filter(x=>db(x)!==null&&db(x)>=-70),gate=mean(abs)*.1,integrated=db(mean(abs.filter(x=>x>=gate)));
 const short=blocks(30,10),valid=short.filter(x=>db(x)!==null&&db(x)>=-70),relative=mean(valid)*.01,range=valid.filter(x=>x>=relative).map(db).sort((a,b)=>a-b);
 const percentile=p=>range[Math.floor((range.length-1)*p)];
 return {integrated,shortTerm:short.length?db(short.at(-1)):null,range:range.length>=3?percentile(.95)-percentile(.1):null,intersamplePeak:peak>0?20*Math.log10(peak):null};
}
