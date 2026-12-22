// Original procedural test fixtures. Run with Node 20+.
import {deflateSync,crc32} from 'node:zlib'
import {writeFileSync} from 'node:fs'
function png(w,h,fn){
 const u=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b}
 const chunk=(s,data)=>{const t=Buffer.concat([Buffer.from(s),data]);return Buffer.concat([u(data.length),t,u(crc32(t))])}
 const raw=Buffer.alloc(h*(4*w+1));let p=0
 for(let j=0;j<h;j++){p++;for(let i=0;i<w;i++){
 let [r,g,b,a=255]=fn(i,j);for(let v of [r,g,b,a])raw[p++]=Math.min(255,Math.max(0,Math.round(v)))
 }}
 return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',Buffer.concat([u(w),u(h),Buffer.from([8,6,0,0,0])])),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))])
}
const {sin,cos,atan2,hypot,exp,abs,PI}=Math
let seed=5765
function rnd(){seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296-.5}
for(let index=0;index<3;index++){
 const parts=[
 [300,285,199,18,1],[690,174,125,0,0],[682,535,162,15,1],
 [288,635,105,0,0],[888,341,60,9,0],[55,517,51,0,0],[486,66,42,0,0]
 ].map(([x,y,r,n,c],i)=>[x+index*(i%2?12:-9),y+index*8,r,n,c?index+1:0])
 const buf=png(960,780,(x,y)=>{
 const bg=35+14*sin(x*.004+y*.005)+rnd()*10+4*sin(y*1.4+x*.16)
 let out=[bg*.72,bg*.85,bg]
 for(let [cx,cy,R,n,col] of parts){
 let X=x-cx,Y=y-cy,dist=hypot(X,Y)
 if(dist>R+55)continue
 let a=atan2(Y,X),r=dist/R,rot=index*.31+cx
 let sd=hypot(X-5,Y-13)-R*(n?.955:1)
 if(sd<42)out=out.map(v=>v*(1-.87*exp(-Math.max(0,sd)/12)))
 let teeth=t=>n?.93+.07*Math.max(-1,Math.min(1,cos(n*t+rot)*2)):1
 let hole=n?.235:.46
 let ring=(u,v)=>{
 let t=atan2(v,u),d=hypot(u,v)/R,edge=Math.min(teeth(t)-d,d-hole)
 if(n)for(let k=0;k<6;k++){let q=rot+k*PI/3;edge=Math.min(edge,hypot(u/R-.565*cos(q),v/R-.565*sin(q))-.102)}
 return edge*R
 }
 let edge=ring(X,Y),spec=.52+.21*cos(2*a+1.4)+.18*cos(4*a-1)+.08*cos(8*a+.8)
 let color=v=>col===1?[v*1.27,v*.52-13,v*.09]:col===2?[v*.06,v*.73,v*1.14]:col===3?[v*.25,v*1.07,v*.66]:[v*.91,v*.96,v*1.02]
 let light=105+spec*166+sin(dist*2.6)*6+sin(dist*8.31)*3+rnd()*12-40*x/960
 if(edge<0){
 if(r<1.09 && (ring(X-1,Y-5)>0||ring(X-2,Y-10)>0||ring(X-3,Y-15)>0)){
 out=color(20+spec*60+20*sin(8*a)+rnd()*8)
 }else if(r<.8)out=out.map(v=>v*.46)
 continue
 }
 if(n){
 if(r>.33&&r<.758)light*=.87
 for(let z of [.29,.33,.745,.77])if(abs(r-z)*R<1.8)light+=(r>z?1:-1)*55
 }else{
 light+=40*(spec-.3)
 if(r>.605&&r<.857){
 light=20+rnd()*12
 let b=PI*2/12,k=Math.round(a/b)*b,dx=X/R-.731*cos(k),dy=Y/R-.731*sin(k)
 if(hypot(dx,dy)<.119)light=44+176*exp(-90*((dx+.044)**2+(dy+.06)**2))+119*exp(-510*((dx-.035)**2+(dy-.065)**2))
 }
 for(let z of [.51,.58,.88,.961])if(abs(r-z)*R<1.6)light+=(r>z?1:-1)*73
 }
 out=color(light)
 if(edge<2.8){
 let bright=ring(X+.65,Y+.8)>edge
 out=out.map(v=>bright?v*.65+112:v*.44)
 }
 }
 return out
 })
 writeFileSync(new URL('../web/sample'+index+'.png',import.meta.url),buf)
}
const icon=png(64,64,(x,y)=>{
 let a=atan2(y-32,x-32),r=hypot(x-32,y-32),z=(a+PI)*3/PI%1
 return r>30?[0,0,0,0]:r>10&&r<29&&abs(z-.035*(r-10))>.06?[69,223,195]:[15,24,35]
})
const head=Buffer.from('00000100010040400000010020000000000016000000','hex')
head.writeUInt32LE(icon.length,14)
writeFileSync(new URL('../web/icon.ico',import.meta.url),Buffer.concat([head,icon]))
