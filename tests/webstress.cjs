'use strict'
const assert=require('node:assert/strict')
const {matchImages}=require('../web/core.js')
const opt={angle:180,scaleRange:.5,invert:true,mode:0,count:4,threshold:.65,contrast:18}
const {readFileSync,existsSync}=require('node:fs')
const {inflateSync}=require('node:zlib')
// RGB/RGBA 8-bit, non-interlaced, only for the known test fixtures.
function unpack(path){
 const bytes=readFileSync(path),w=bytes.readUInt32BE(16),h=bytes.readUInt32BE(20)
 const bpp=bytes[25]===6?4:bytes[25]===0?1:3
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
 return {w,h,data:dst}
}
if(process.argv[2]==='large'){
 const scene=unpack('build/large-scene.png'),tile=unpack('build/large-template.png')
 const truth=[[2048,2048,-159,.75],[5632,4096,86.8,1.21],[7334,7334,176.2,.55],[1018,6101,-16,1.49]]
 const t=performance.now(),hits=matchImages(scene,tile,opt).hits
 console.log('large',scene.w,scene.h,performance.now()-t,hits)
 assert.equal(hits.length,4)
 for(const [x,y,a,s] of truth)assert(hits.some(q=>Math.hypot(q.x-x,q.y-y)<2&&Math.abs(((q.a-a+540)%360)-180)<3&&Math.abs(q.s-s)<.05))
 process.exit(0)
}
function fixtureRun(prefix){
 const cache=new WeakMap(),summary=[]
 const path='build/stress-'+prefix+'/'
 const lines=readFileSync(path+(prefix==='fixtures'?'truth':'targets')+'.csv','utf8').trim().split(/\r?\n/).slice(1)
 const truth=new Map()
 for(const line of lines){
  const [w,id,slot,reverse,x,y,a,s]=line.split(',').map(Number),key=w+'-'+id
  if(!truth.has(key))truth.set(key,[])
  truth.get(key).push({x,y,a,s,reverse})
 }
 for(const w of [640,1280]){
  const times=[],err=[],aerr=[],serr=[]
  let fp=0,miss=0,full=0,rev=0,cold,lastTile
  const n=Math.min(48,Number(process.argv[3]||48))
  for(let i=0;i<n;i++){
   const id=n===48?i:Math.floor(i*48/n),key=w+'-'+id,expected=truth.get(key)
   if(!expected)throw Error('Missing truth '+key)
   const scene=unpack(path+key+'-scene.png')
   const tile=unpack(path+key+'-template.png')
   if(!lastTile||!lastTile.data.equals(tile.data))lastTile=tile
   const start=performance.now()
   const found=matchImages(scene,lastTile,opt,cache).hits
   const elapsed=performance.now()-start
   if(!i)cold=elapsed
   times.push(elapsed)
   const used=new Set()
   let tp=0
   for(const p of expected){
    for(const q of found){
     const xy=Math.hypot(q.x-p.x,q.y-p.y),da=Math.abs(((q.a-p.a+540)%360)-180),ds=100*Math.abs(p.s-q.s)
     if(!used.has(q)&&xy<=2&&da<=3&&ds<=5){
      used.add(q);tp++;rev+=p.reverse
      err.push(xy);aerr.push(da);serr.push(ds);break
     }
    }
   }
   fp+=found.length-tp;miss+=4-tp;full+=tp===4
   if(tp<4)console.log(key,'tp',tp,'fp',found.length-tp)
   summary.push([w,id,elapsed.toFixed(3),tp,found.length-tp,4-tp])
  }
  const pct=(a,p)=>Number(a.slice().sort((x,y)=>x-y)[Math.ceil(a.length*p)-1]?.toFixed(3))
  console.log({w,n,first:cold,p50:pct(times,.5),p95:pct(times,.95),under100:times.filter(t=>t<=100).length,tp:err.length,fp,miss,full,rev,xy95:pct(err,.95),angle95:pct(aerr,.95),scale95:pct(serr,.95)})
 }
 require('node:fs').writeFileSync(path+'web.csv','width,id,ms,tp,fp,miss\n'+summary.map(row=>row.join(',')).join('\n')+'\n')
}
if(process.argv[2]&&!Number.isInteger(Number(process.argv[2]))){
 if(!/^[\w-]+$/.test(process.argv[2]))throw Error('Invalid test run name')
 fixtureRun(process.argv[2])
 process.exit(0)
}
const make=(w,h,fn)=>({w,h,data:Uint8Array.from({length:w*h},(_,i)=>fn(i%w,Math.floor(i/w)))})
function shape(x,y){
 x+=56;y+=48
 if(x>=70&&x<99&&y>=42&&y<61)return 239
 if(x>=12&&x<87&&y>=13&&y<77)return (x-38)**2+(y-37)**2<=225?38:186
 return 26
}
const tile=make(112,96,(x,y)=>shape(x-55.5,y-47.5))
function test(w,h,k){
 let seed=k
 const random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296)
 const model=[]
 const data=new Uint8Array(w*h).fill(128)
 for(let i=0;i<4;i++){
  const x=w*(.25+.5*(i%2))+random()*9,y=h*(.25+.5*(i>>1))+random()*9
  const a=random()*360-180,s=.5+(i+random())/4
  const b=Math.sin(a*Math.PI/180),c=Math.cos(a*Math.PI/180)
  model.push({x,y,a,s})
  for(let Y=Math.floor(y)-100;Y<y+100;Y++)for(let X=Math.floor(x)-100;X<x+100;X++){
   const u=((X-x)*c+(Y-y)*b)/s,v=(-(X-x)*b+(Y-y)*c)/s
   const gray=shape(u,v)
   if(gray!==26)data[Y*w+X]=i%2?255-gray:gray
  }
 }
 const t0=performance.now()
 const hits=matchImages({w,h,data},tile,opt).hits
 const ms=performance.now()-t0
 let errs=model.map(p=>{
  const found=hits.find(q=>Math.hypot(q.x-p.x,q.y-p.y)<2)
  return found?[+(Math.hypot(found.x-p.x,found.y-p.y)).toFixed(2),+(Math.abs(found.a-p.a)).toFixed(1)]:null
 })
 return [ms,errs,hits.length]
}
const sample=unpack('web/sample0.png').data
const gearFrame=make(960,780,(x,y)=>{const i=(y*960+x)*4;return (sample[i]*9798+sample[i+1]*19235+sample[i+2]*3735+16384)>>15})
const gearTile=make(432,440,(x,y)=>gearFrame.data[(y+70)*960+x+84])
const gear=matchImages(gearFrame,gearTile,{...opt,angle:30,scaleRange:0,count:1,invert:false}).hits
console.log('sample',gear)
assert(gear.length===1&&Math.hypot(gear[0].x-299.5,gear[0].y-289.5)<.15)
const frames=Number(process.argv[2]||20)
for(const [w,h] of [[640,480],[1280,720]]){
 const cold=test(w,h,1)[0]
 const times=[],pos=[],angles=[]
 for(let i=0;i<frames;i++){
  const [ms,errors]=test(w,h,103151*(i+2))
  times.push(ms)
  for(const err of errors)if(err){pos.push(err[0]);angles.push(err[1])}
 }
 const percentile=(arr,q)=>arr.sort((a,b)=>a-b)[Math.ceil(arr.length*q)-1]
 console.log(w,h,'first',Math.round(cold),'p50',Math.round(percentile(times,.5)),'p95',Math.round(percentile(times,.95)),'found',pos.length,'/',frames*4,'xy p95',percentile(pos,.95),'angle p95',percentile(angles,.95))
 assert(pos.length>=frames*4*.90)
}
