'use strict';
// 8-bit OpenCV convention. Fixed point lookup tables avoid hue drift near boundaries.
const divS=Array.from({length:256},(_,i)=>i?Math.round(255*4096/i):0)
const divH=Array.from({length:256},(_,i)=>i?Math.round(180*4096/(6*i)):0)
function channels(rgba,space){
 const dst=new Uint8Array(rgba.length/4*3)
 for(let i=0,j=0;i<rgba.length;i+=4,j+=3){
  const r=rgba[i],g=rgba[i+1],b=rgba[i+2]
  if(space==='RGB'){dst[j]=r;dst[j+1]=g;dst[j+2]=b;continue}
  if(space==='灰度'){dst[j]=(9798*r+19235*g+3735*b+16384)>>15;continue}
  const v=Math.max(r,g,b),d=v-Math.min(r,g,b)
  const h=v===r?g-b:v===g?b-r+d*2:r-g+d*4
  const t=(h*divH[d]+2048)>>12
  dst[j]=t<0?t+180:t;dst[j+1]=(d*divS[v]+2048)>>12;dst[j+2]=v
 }
 return dst
}
function threshold(src,limits){
 const out=new Uint8Array(src.length/3)
 const [[a,b],[c,d],[e,f]]=limits
 for(let i=0,j=0;i<out.length;i++,j+=3)
  out[i]=+(src[j]>=a&&src[j]<=b&&src[j+1]>=c&&src[j+1]<=d&&src[j+2]>=e&&src[j+2]<=f)
 return out
}
// Separable rectangular binary extrema. Ignore off-image pixels (neutral border).
function morph(m,w,h,op,k,n){
 if(!op)return m
 const rad=((k-1)>>1)*n,tmp=new Uint8Array(m.length)
 function pass(input,out,len,lines,step,stride,dilate){
  const r=Math.min(rad,len-1)
  for(let l=0;l<lines;l++){
   let base=l*stride,sum=0
   for(let i=0;i<r;i++)sum+=input[base+i*step]
   for(let i=0;i<len;i++){
    if(i+r<len)sum+=input[base+(i+r)*step]
    if(i>r)sum-=input[base+(i-r-1)*step]
    out[base+i*step]=dilate?+(sum>0):+(sum===Math.min(i+r,len-1)-Math.max(0,i-r)+1)
   }
  }
 }
 function run(src,dilate){
  const out=new Uint8Array(src.length)
  pass(src,tmp,w,h,1,w,dilate);pass(tmp,out,h,w,w,1,dilate)
  return out
 }
 const er=a=>run(a,false),di=a=>run(a,true)
 if(op===1)return er(m)
 if(op===2)return di(m)
 if(op===3)return di(er(m))
 if(op===4)return er(di(m))
 const a=op===5?di(m):op===6?m.slice():er(di(m)),b=op===5?er(m):op===6?di(er(m)):m
 for(let i=0;i<a.length;i++)a[i]-=b[i]
 return a
}
function audit(standard,actual){
 const split=s=>s.trim().split(/[,，、>→\s]+/).filter(Boolean)
 const spec=split(standard),seen=new Set(),errors=[]
 if(!spec.length)return ['请先输入标准步骤']
 let last=-1
 split(actual).forEach((name,j)=>{
  const i=spec.findIndex((x,t)=>x===name&&!seen.has(t))
  const reason=i<0?(spec.includes(name)?'重复':'额外'):i<last?'乱序':''
  if(i>=0){seen.add(i);last=Math.max(i,last)}
  if(reason)errors.push('实测第 '+(j+1)+' 步   ·   '+reason+'   ·   '+name)
 })
 spec.forEach((name,i)=>{if(!seen.has(i))errors.push('标准第 '+(i+1)+' 步   ·   漏步   ·   '+name)})
 return errors
}
function readWav(buf){
 const v=new DataView(buf),u=i=>v.getUint32(i,true),s=i=>v.getUint16(i,true)
 if(v.getUint32(0)!==0x52494646||v.getUint32(8)!==0x57415645)throw Error()
 let rate,ch,start,len
 for(let i=12;i+8<=v.byteLength;){
  const id=v.getUint32(i),size=u(i+4)
  if(i+size+8>v.byteLength)throw Error()
  if(id===0x666d7420&&size>=16){
   if(s(i+8)!==1||s(i+22)!==16)throw Error()
   ch=s(i+10);rate=u(i+12)
  }
  if(id===0x64617461){start=i+8;len=size}
  i+=8+size+(size%2)
 }
 if(!start||!rate||rate>768000||!ch||ch>32||len<64*ch)throw Error()
 const data=new Float32Array(Math.floor(len/(2*ch)))
 for(let i=0;i<data.length;i++)data[i]=v.getInt16(start+2*ch*i,true)/32768
 return {data,rate}
}
function spectrum(data,rate,n){
 const r=new Float64Array(n),im=new Float64Array(n),count=data.length
 let sum=0
 for(let i=0;i<count;i++){r[i]=data[i]*(.5-.5*Math.cos(2*Math.PI*i/(count-1)));sum+=data[i]**2}
 for(let i=1,j=0;i<n;i++){
  let bit=n>>1
  for(;j&bit;bit>>=1)j^=bit
  j|=bit
  if(i<j)[r[i],r[j]]=[r[j],r[i]]
 }
 for(let len=2;len<=n;len*=2)for(let i=0;i<n;i+=len)for(let j=0;j<len/2;j++){
  let a=i+j,b=a+len/2,x=Math.cos(-2*Math.PI*j/len),y=Math.sin(-2*Math.PI*j/len)
  let t=r[b]*x-im[b]*y,u=r[b]*y+im[b]*x
  r[b]=r[a]-t;im[b]=im[a]-u;r[a]+=t;im[a]+=u
 }
 const bins=new Float64Array(n/2+1)
 let peak=0
 for(let i=0;i<bins.length;i++){
  bins[i]=20*Math.log10(Math.max(1e-6,Math.hypot(r[i],im[i])*(i&&i!==n/2?4:2)/(count-1)))
  if(i&&bins[i]>-120&&(!peak||bins[i]>bins[peak]))peak=i
 }
 return {peak:peak*rate/n,bins,rms:Math.sqrt(sum/count)}
}
if(typeof module!=='undefined')module.exports={channels,threshold,morph,audit,readWav,spectrum}
