const {readFileSync,existsSync}=require('node:fs')
const {inflateSync}=require('node:zlib')
const assert=require('node:assert/strict')
const {channels,threshold,morph,audit,readWav,spectrum}=require('../web/core.js')
// RGB/RGBA 8-bit, non-interlaced, only for the known test fixtures.
function unpack(path){
 const bytes=readFileSync(path),w=bytes.readUInt32BE(16),h=bytes.readUInt32BE(20)
 const bpp=bytes[25]===6?4:3
 const blocks=[]
 for(let i=8;i<bytes.length;){
  const size=bytes.readUInt32BE(i)
  if(bytes.toString('ascii',i+4,i+8)==='IDAT')blocks.push(bytes.subarray(i+8,i+8+size))
  i+=12+size
 }
 const raw=inflateSync(Buffer.concat(blocks)),stride=w*bpp
 const dst=Buffer.alloc(stride*h)
 for(let y=0,at=0,p=0;y<h;y++){
  const how=raw[at++]
  for(let j=0;j<stride;j++){
   const a=j>=bpp?dst[p-bpp]:0,b=y?dst[p-stride]:0,c=y&&j>=bpp?dst[p-stride-bpp]:0
   const da=Math.abs(b-c),db=Math.abs(a-c),dc=Math.abs(a+b-2*c)
   const paeth=da<=db&&da<=dc?a:db<=dc?b:c
   dst[p++]=raw[at++]+[0,a,b,(a+b)>>1,paeth][how]
  }
 }
 return dst
}
const sample=unpack('web/sample0.png')
const mask=threshold(channels(sample,'HSV'),[[3,24],[100,255],[65,255]])
assert.equal(mask.reduce((a,b)=>a+b),165803)
if(existsSync('build/mask.png')){
 const expected=unpack('build/mask.png')
 assert.equal(expected.length,3*mask.length)
 for(let i=0;i<mask.length;i++)assert.equal(mask[i]*255,expected[i*3])
 console.log('OpenCV pixel comparison PASS', mask.length)
}
const m=Uint8Array.of(1,1,0,0,1,1,1,0,0,0,1,0)
const brute=(arr,r,d)=>arr.map((_,i)=>{
 let v=d?0:1
 for(let y=Math.max(0,Math.floor(i/4)-r);y<=Math.min(2,Math.floor(i/4)+r);y++)
 for(let x=Math.max(0,i%4-r);x<=Math.min(3,i%4+r);x++)v=(d?Math.max:Math.min)(v,arr[y*4+x])
 return v
})
for(const n of [1,2,5]){
 const e=brute(m,n,false),d=brute(m,n,true),o=brute(e,n,true),c=brute(d,n,false)
 ;[m,e,d,o,c,d.map((x,i)=>x-e[i]),m.map((x,i)=>x-o[i]),c.map((x,i)=>x-m[i])].forEach((v,i)=>assert.deepEqual(morph(m,4,3,i,3,n),v))
}
assert.deepEqual(audit('A B A','A B A'),[])
assert.equal(audit('A B C D','C B X B').length,5)
const bytes=Buffer.alloc(44+8192)
bytes.write('RIFF');bytes.writeUInt32LE(bytes.length-8,4);bytes.write('WAVEfmt ',8)
bytes.writeUInt32LE(16,16);bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(1,22)
bytes.writeUInt32LE(16000,24);bytes.writeUInt32LE(32000,28);bytes.writeUInt16LE(2,32)
bytes.writeUInt16LE(16,34);bytes.write('data',36);bytes.writeUInt32LE(8192,40)
for(let i=0;i<4096;i++)bytes.writeInt16LE(Math.round(16384*Math.sin(Math.PI*i/8)),44+i*2)
const {data,rate}=readWav(bytes.buffer),s=spectrum(data,rate,4096)
assert.equal(s.peak,1000);assert(Math.abs(s.rms-.35355)<.0001)
assert.throws(()=>readWav(bytes.buffer.slice(0,100)))
console.log('PASS HSV, morphology, WAV, FFT, event sequences')
