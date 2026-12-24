const match=require('../web/core.js').matchImages
const assert=require('node:assert/strict')
const opt={angle:30,scaleRange:.16,count:1,threshold:.65,contrast:18,invert:false}
const make=(w,h,fn)=>({w,h,data:Uint8Array.from({length:w*h},(_,i)=>fn(i%w,Math.floor(i/w)))})
function shape(x,y){
 x+=55.5;y+=47.5
 if(x>=70&&x<99&&y>=42&&y<61)return 239
 if(x>=12&&x<87&&y>=13&&y<77)return (x-38)**2+(y-37)**2<=225?38:186
 return 26
}
const tile=make(112,96,(x,y)=>shape(x-55.5,y-47.5))
const target=(x,y,cx,cy,a,s)=>{
 const c=Math.cos(a*Math.PI/180),b=Math.sin(a*Math.PI/180)
 return shape((c*(x-cx)+b*(y-cy))/s,(-b*(x-cx)+c*(y-cy))/s)
}
for(let mode=0;mode<3;mode++){
 const o={...opt,mode,threshold:[.65,.82,.9][mode]}
 const test=make(640,480,(x,y)=>target(x,y,310.3,227.4,17.6,1.09))
 const start=performance.now(),res=match(test,tile,o).hits
 console.log(mode,'ms',Math.round(performance.now()-start),res)
 assert(res.length===1)
 const p=res[0]
 assert(Math.hypot(p.x-310.3,p.y-227.4)<2&&Math.abs(p.a-17.6)<3&&Math.abs(p.s-1.09)<.05)
 assert.equal(match(make(256,256,()=>22),tile,o).hits.length,0)
}
const targets=make(400,240,(x,y)=>Math.max(target(x,y,99.5,95.5,0,1),target(x,y,300.5,150.5,0,1)))
assert.equal(match(targets,tile,{...opt,angle:0,scaleRange:0,count:2,mode:0}).hits.length,2)
console.log('PASS browser algorithms, scale, rotation, negative and two targets')

for(let mode=0;mode<3;mode++){
 const settings={...opt,angle:0,scaleRange:0,mode}
 const scene=make(280,220,(x,y)=>target(x,y,127.5,111.5,0,1))
 const mask=make(112,96,(x,y)=>x>81&&y<65?0:255).data
 const a=match(scene,{...tile,mask},settings)
 const changed=tile.data.map((value,i)=>mask[i]?value:255-value)
 const b=match(scene,{...tile,mask,data:changed},settings)
 assert.equal(a.hits.length,1)
 assert(Math.hypot(a.hits[0].x-127.5,a.hits[0].y-111.5)<1)
 assert.deepEqual(b.hits,a.hits)
 assert.throws(()=>match(scene,{...tile,mask:mask.fill(0)},settings),/有效像素/)
}
console.log('PASS ignored template pixels, all three modes')
