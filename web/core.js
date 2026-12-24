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
if(typeof module!=='undefined')module.exports={channels,threshold,morph,readWav,spectrum}

'use strict'
// Self-contained for execution in a worker as well as in Node. Angles are clockwise.
function matchImages(image,tile,opt,cache=null){
 const {mode,angle,scaleRange,count,threshold,contrast,invert}=opt
 const pi=Math.PI/180
 if(!opt.block){
  let n=0,sum=0,sq=0
  if(tile.mask&&tile.mask.length!==tile.data.length)throw Error('模板掩膜尺寸错误')
  for(let i=0;i<tile.data.length;i++)if(!tile.mask||tile.mask[i]){
   const v=tile.data[i];n++;sum+=v;sq+=v*v
  }
  if(n<8)throw Error('模板有效像素过少，请恢复部分区域')
  if(sq-sum*sum/n<n&&mode!==2)throw Error('模板灰度变化不足')
 }
 if(Math.min(tile.w,tile.h,image.w,image.h)<12)throw Error('模板和搜索图的宽高至少 12 像素')
 if(tile.w*tile.h>4000000)throw Error('模板请限制在 400 万像素以内')
 // Only previews are downsampled. Overlapping sensor-space windows keep
 // the temporary working set independent of the full frame dimensions.
 if(!opt.block){
  const minSide=Math.min(tile.w,tile.h)
  const step=mode?Math.max(192,Math.min(2048,Math.floor(minSide*4))):2048
  if(image.w*image.h>step*step*1.4){
   const halo=Math.ceil(.5*Math.hypot(tile.w,tile.h)*(1+scaleRange)+minSide*.15+8)
   const hits=[]
   let outline=[]
   for(let y=0;y<image.h;y+=step)for(let x=0;x<image.w;x+=step){
    const left=Math.max(0,x-halo),top=Math.max(0,y-halo)
    const w=Math.min(image.w,x+step+halo)-left,h=Math.min(image.h,y+step+halo)-top
    const data=new Uint8Array(w*h)
    let lo=255,hi=0
    for(let j=0;j<h;j++){
     const i=left+(top+j)*image.w
     data.set(image.data.subarray(i,i+w),j*w)
    }
    if(!mode){
     for(let j=0;j<data.length;j++){lo=Math.min(lo,data[j]);hi=Math.max(hi,data[j]);if(hi-lo>=contrast)break}
     if(hi-lo<contrast*.30)continue
    }
    const r=matchImages({w,h,data},tile,{...opt,block:true},null)
    if(!outline.length)outline=r.outline
    for(const p of r.hits){
     p.x+=left;p.y+=top
     if(p.x>=x-2&&p.x<x+step+2&&p.y>=y-2&&p.y<y+step+2)keep(hits,p,count,minSide*.5,false)
    }
   }
   return {hits,outline}
  }
 }
 const reflect=(x,n)=>x<0?-x:x<n?x:2*n-2-x
 // Cache only immutable image derivatives. Pose hypotheses are recomputed.
 function down(f){
  if(!cache)return reduceLevel(f)
  if(!cache.has(f))cache.set(f,{})
  const entry=cache.get(f),key=mode?'photo':'edge'
  return entry[key]||(entry[key]=reduceLevel(f))
 }
 // Mask propagation uses the same footprint as the intensity pyramid.
 function shrinkMask(src,w,h,step,a,b){
  const data=new Uint8Array(w*h)
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   let ok=255
   for(let j=Math.max(0,y*step-a);j<=Math.min(src.h-1,y*step+b)&&ok;j++)
    for(let i=Math.max(0,x*step-a);i<=Math.min(src.w-1,x*step+b);i++)if(!src.mask[j*src.w+i]){ok=0;break}
   data[y*w+x]=ok
  }
  return data
 }
 function reduceLevel(f){
  if(!mode){
   // Area averaging leaves the reduced pixel center at (2x+.5,2y+.5).
   const rw=f.w,rh=f.h,w=rw>>1,h=rh>>1,data=new Float32Array(w*h),r=f.data
   for(let j=0,k=0;j<h;j++){
    const end=j*rw*2+w*2
    for(let i=j*rw*2;i<end;i+=2)data[k++]=(r[i]+r[i+1]+r[i+rw]+r[i+rw+1])*.25
   }
   return {w,h,data,mask:f.mask&&shrinkMask(f,w,h,2,0,1)}
  }

  const fw=f.w,fh=f.h,r=f.data,w=(fw+1)>>1,h=(fh+1)>>1,data=new Float32Array(w*h),tmp=new Float32Array(w*fh)
  for(let y=0;y<fh;y++){
   const o=y*fw,k=y*w
   tmp[k]=(r[o+2]+4*r[o+1]+3*r[o])/8
   for(let i=1;i<w-1;i++){
    const j=o+i*2
    tmp[k+i]=(r[j-2]+r[j+2]+4*(r[j-1]+r[j+1])+6*r[j])/16
   }
   const x=w*2-2
   tmp[k+w-1]=(r[o+x-2]+4*r[o+x-1]+6*r[o+x]+4*r[o+reflect(x+1,fw)]+r[o+reflect(x+2,fw)])/16
  }
  for(let j=0;j<h;j++){
   const y=j*2,a=reflect(y-2,fh)*w,b=reflect(y-1,fh)*w,c=y*w,d=reflect(y+1,fh)*w,e=reflect(y+2,fh)*w
   for(let x=0;x<w;x++)data[j*w+x]=(tmp[a+x]+tmp[e+x]+4*(tmp[b+x]+tmp[d+x])+6*tmp[c+x])/16
  }
  return {w,h,data,mask:f.mask&&shrinkMask(f,w,h,2,2,2)}
 }
 function gradients(f,model=null,candidates=null){
  if(mode)return
  const {w,h,data:g}=f
  const cols=(w+31)>>5,rows=(h+31)>>5
  let saved=cache&&cache.get(f)
  if(!saved){saved={};if(cache)cache.set(f,saved)}
  if(saved.contrast!==contrast){
   saved.contrast=contrast;saved.ready=new Uint8Array(cols*rows)
   f.X=new Float32Array(w*h);f.Y=new Float32Array(w*h);f.M=new Float32Array(w*h)
  }
  const {X,Y,M}=f
  const active=new Uint8Array(cols*rows)
  // At the finer levels evaluate only blocks touched by surviving poses.
  if(model&&candidates){
   for(const p of candidates){
    const r=Math.ceil(.5*Math.hypot(model.w,model.h)*(p.s+ds)+10)
    const l=Math.max(0,(p.x*2-r)>>5),t=Math.max(0,(p.y*2-r)>>5)
    const right=Math.min(cols,((p.x*2+r)>>5)+1),bottom=Math.min(rows,((p.y*2+r)>>5)+1)
    for(let j=t;j<bottom;j++)active.fill(1,j*cols+l,j*cols+right)
   }
  }else active.fill(1)
  const min2=contrast*contrast*.2025
  for(let row=0;row<rows;row++)for(let col=0;col<cols;col++){
   if(!active[row*cols+col]||saved.ready[row*cols+col])continue
   saved.ready[row*cols+col]=1
   const bottom=Math.min(h-1,(row+1)*32),right=Math.min(w-1,(col+1)*32)
   const left=col?col*32:1
   for(let y=row?row*32:1;y<bottom;y++)for(let i=y*w+left,end=y*w+right;i<end;i++){
    const u=(g[i+1-w]-g[i-1-w]+2*(g[i+1]-g[i-1])+g[i+1+w]-g[i-1+w])*.25
    const v=(g[i+w-1]-g[i-w-1]+2*(g[i+w]-g[i-w])+g[i+w+1]-g[i-w+1])*.25
    const magnitude=u*u+v*v
    if(magnitude<min2)continue
    const m=M[i]=Math.sqrt(magnitude),z=1/(m>contrast?m:contrast)
    X[i]=u*z;Y[i]=v*z
   }
  }
 }
 function features(t,limit){
  const {w,h,X,Y,M,data}=t,pts=[]
  const valid=mode?t.mask:t.mask&&(t.edgeMask||(t.edgeMask=shrinkMask(t,w,h,1,2,2)))
  const size=mode&&valid?valid.reduce((n,v)=>n+(v?1:0),0):w*h
  const step=mode?Math.max(1,Math.floor(Math.sqrt(size/limit))):1
  const first=mode?Math.floor(step/2):1
  for(let y=first;y<h-(mode?0:1);y+=step)for(let x=first;x<w-(mode?0:1);x+=step){
   const i=y*w+x
   if(valid&&!valid[i])continue
   if(!mode){
    if(M[i]<contrast)continue
    const d=Math.round(X[i])+Math.round(Y[i])*w
    if(M[i]<M[i+d]||M[i]<=M[i-d])continue
   }
   pts.push({x:x-(w-1)*.5,y:y-(h-1)*.5,u:mode?data[i]:X[i],v:mode?0:Y[i]})
  }
  return pts.length<=limit?pts:Array.from({length:limit},(_,i)=>pts[Math.floor((i+.5)*pts.length/limit)])
 }
 function keep(list,p,n,r,separate){
  if(list.length===n&&p.score<=list[n-1].score)return
  for(let i=0;i<list.length;i++){
   const b=list[i]
   if((p.x-b.x)**2+(p.y-b.y)**2<r*r&&(!separate||Math.abs(b.a-p.a)<18)){
    if(p.score<=b.score)return
    list.splice(i,1);break
   }
  }
  let i=list.length
  while(i&&list[i-1].score<p.score)i--
  list.splice(i,0,p)
  if(list.length>n)list.pop()
 }
 function sample(buf,i,w,dx,dy){
  return (buf[i]+(buf[i+1]-buf[i])*dx)*(1-dy)+(buf[i+w]+(buf[i+1+w]-buf[i+w])*dx)*dy
 }
 function evaluator(f,model){
  const n=model.length,{w,h,X,Y,data}=f
  const mean=mode===1?model.reduce((a,b)=>a+b.u,0)/n:0
  const variance=mode===1?model.reduce((a,b)=>a+(b.u-mean)**2,0):0
  const U=new Float64Array(n),V=new Float64Array(n),px=new Float64Array(n),py=new Float64Array(n)
  function rotate(a,s){
   const c=Math.cos(a*pi),b=Math.sin(a*pi)
   for(let i=0;i<n;i++){
    const p=model[i]
    px[i]=(c*p.x-b*p.y)*s;py[i]=(b*p.x+c*p.y)*s
    U[i]=mode?p.u-mean:c*p.u-b*p.v;V[i]=b*p.u+c*p.v
   }
  }
  function score(dot,sum,sq){
   if(mode===1){
    const d=variance*(sq-sum*sum/n)
    return d>1e-5?Math.min(1,(invert?Math.abs(dot):dot)/Math.sqrt(d)):-2
   }
   return mode===2?1-Math.sqrt(dot/n)/255:Math.min(1,dot/n)
  }
  function subpixel(x,y){
   let sum=0,sq=0,dot=0
   for(let j=0;j<n;j++){
    const xx=x+px[j],yy=y+py[j]
    if(xx<-.001||yy<-.001||xx>w-.999||yy>h-.999){if(!mode)continue;return -2}
    const i=Math.min(xx|0,w-2),k=Math.min(yy|0,h-2),at=k*w+i,dx=xx-i,dy=yy-k
    if(!mode){
     const v=U[j]*sample(X,at,w,dx,dy)+V[j]*sample(Y,at,w,dx,dy)
     dot+=invert?Math.abs(v):v
    }else{
     const v=sample(data,at,w,dx,dy)
     if(mode===1){sum+=v;sq+=v*v;dot+=v*U[j]}
     else dot+=(v-U[j])**2
    }
   }
   return score(dot,sum,sq)
  }
  function scan(t,a,s,stride,beam,cap,radius){
   rotate(a,s)
   const off=new Int32Array(n),fx=t.w%2?0:.5,fy=t.h%2?0:.5
   let xmin=0,xmax=0,ymin=0,ymax=0
   for(let j=0;j<n;j++){
    const x=Math.round(px[j]+fx),y=Math.round(py[j]+fy)
    off[j]=x+y*w;xmin=Math.min(xmin,x);xmax=Math.max(xmax,x);ymin=Math.min(ymin,y);ymax=Math.max(ymax,y)
   }
   for(let y=-ymin;y<h-ymax;y+=stride)for(let x=-xmin;x<w-xmax;x+=stride){
    const base=y*w+x
    let dot=0,sum=0,sq=0
    if(!mode){
     for(let j=0;j<n;j++){
      const i=base+off[j],v=X[i]*U[j]+Y[i]*V[j]
      dot+=invert?Math.abs(v):v
     }
    }else if(mode===1){
     for(let j=0;j<n;j++){const v=data[base+off[j]];sum+=v;sq+=v*v;dot+=v*U[j]}
    }else for(let j=0;j<n;j++)dot+=(data[base+off[j]]-U[j])**2
    const value=score(dot,sum,sq)
    if(value>.08&&(beam.length<cap||value>beam[cap-1].score))keep(beam,{x:x+fx,y:y+fy,a,s,score:value},cap,radius,true)
   }
  }
  function refine(start,da,ds,rounds){
   let best={...start,score:-2},step=1
   for(let r=0;r<rounds;r++,step*=.5,da*=.5,ds*=.5){
    for(let axis=0;axis<3;axis++){
     if((axis===1&&!da)||(axis===2&&!ds))continue
     const center=best,range=axis?1:0
     for(let k=-range;k<=range;k++){
      const a=center.a+(axis===1?k*da:0),s=center.s+(axis===2?k*ds:0)
      if(Math.abs(a)>angle+1e-6||Math.abs(s-1)>scaleRange+1e-6)continue
      rotate(a,s)
      const e=axis?0:1
      for(let j=-e;j<=e;j++)for(let i=-e;i<=e;i++){
       const x=center.x+i*step,y=center.y+j*step,value=subpixel(x,y)
       if(value>best.score)best={x,y,a,s,score:value}
      }
     }
    }
   }
   return best
  }
  return {scan,refine,rotate,subpixel}
 }
 function polish(f,t,m,p,ev){
  if(p.score>.99999||p.score<Math.max(.36,threshold-.12))return p
  const original=p
  function at(f,a,x,y){
   if(x<0||y<0||x>=f.w-1||y>=f.h-1)return 0
   return sample(a,(y|0)*f.w+(x|0),f.w,x-(x|0),y-(y|0))
  }
  function peak(l,v,r){
   const d=2*v-l-r
   return d<=1e-6?0:Math.max(-.5,Math.min(.5,.5*(r-l)/d))
  }
  const fit=m.length>384?features(t,384):m
  const g=new Float64Array(9),J=new Float64Array(4)
  for(let iter=0;iter<5;iter++){
   const c=Math.cos(p.a*pi),b=Math.sin(p.a*pi),H=new Float64Array(20)
   let n=0
   for(let i=0;i<4;i++)H[i*6]=.001
   for(const q of fit){
    const u=q.u*c-q.v*b,v=q.u*b+q.v*c,tx=q.x+(t.w-1)*.5,ty=q.y+(t.h-1)*.5
    const bias=peak(at(t,t.M,tx-q.u,ty-q.v),at(t,t.M,tx,ty),at(t,t.M,tx+q.u,ty+q.v))
    const x=p.s*(q.x*c-q.y*b+u*bias),y=p.s*(q.x*b+q.y*c+v*bias)
    for(let j=-4;j<=4;j++)g[j+4]=at(f,f.M,p.x+x+j*u,p.y+y+j*v)
    let best=4,res=0
    for(let j=-3;j<=3;j++){
     if(g[j+4]<contrast*.65||g[j+4]<g[j+3]||g[j+4]<g[j+5])continue
     const r=j+peak(g[j+3],g[j+4],g[j+5])
     if(Math.abs(r)>=best)continue
     const X=p.x+x+r*u,Y=p.y+y+r*v,dot=at(f,f.X,X,Y)*u+at(f,f.Y,X,Y)*v
     if((invert?Math.abs(dot):dot)<.80)continue
     best=Math.abs(r);res=r
    }
    if(best>=3.5)continue
    const weight=1/(1+res*res*.65)
    J[0]=u;J[1]=v;J[2]=angle?x*v-y*u:0;J[3]=scaleRange?x*u+y*v:0
    for(let i=0;i<4;i++){
     H[i*5+4]+=weight*res*J[i]
     for(let j=0;j<4;j++)H[i*5+j]+=weight*J[i]*J[j]
    }
    n++
   }
   if(n<12||n<Math.floor(fit.length/5))break
   for(let i=0;i<4;i++){
    const diag=H[i*6]
    for(let k=i;k<5;k++)H[i*5+k]/=diag
    for(let r=0;r<4;r++)if(r!==i){
     const e=H[r*5+i]
     for(let k=i;k<5;k++)H[r*5+k]-=e*H[i*5+k]
    }
   }
   const clip=(v,m)=>Math.max(-m,Math.min(m,v))
   p={x:p.x+clip(H[4],1),y:p.y+clip(H[9],1),a:clip(p.a+clip(H[14]/pi,1.5),angle),s:1+clip(p.s*(1+clip(H[19],.025))-1,scaleRange)}
   if(Math.hypot(H[4],H[9],H[14],H[19])<.003)break
  }
  ev.rotate(p.a,p.s);p.score=ev.subpixel(p.x,p.y)
  return p.score>=original.score-.035&&p.score>=threshold?p:original
 }
 // Geometric hashing. The two edge normals relative to their chord
 // give a translation-, scale- and rotation-invariant descriptor.
 function shapeSeeds(f,t,beam,cap,radius){
  const dots=features(t,80)
  const scene=features(f,1800)
  if(scene.length<6)return 0
  const {w,h,X,Y}=f
  const binWidth=Math.PI/18, bins=invert?18:36
  const quant=z=>Math.floor(z/binWidth+72.5)%bins
  const index=Array.from({length:bins*bins},()=>[])
  const short=Math.min(t.w,t.h)
  let seed=2718,maxR=0,minR=Infinity
  const next=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return Math.floor(seed*n/4294967296)}
  const distinct=new Set()
  for(let i=0;i<2200&&distinct.size<32;i++){
   const a=next(dots.length),b=next(dots.length)
   const A=dots[a],B=dots[b],dx=B.x-A.x,dy=B.y-A.y,r=dx*dx+dy*dy
   if(r<.14*short*short)continue
   const key=Math.min(a,b)*128+Math.max(a,b)
   if(distinct.has(key))continue
   distinct.add(key)
   const arg=Math.atan2(dy,dx)
   const j=quant(Math.atan2(A.v,A.u)-arg),k=quant(Math.atan2(B.v,B.u)-arg)
   const data={x:(A.x+B.x)/2,y:(A.y+B.y)/2,dx:dx/r,dy:dy/r,inv:1/r}
   maxR=Math.max(r,maxR);minR=Math.min(r,minR)
   for(let u=-1;u<=1;u++)for(let v=-1;v<=1;v++)index[(j+u+bins)%bins*bins+(k+v+bins)%bins].push(data)
  }
  if(!distinct.size)return 0
  const cx=(w-1)/2,cy=(h-1)/2
  for(const p of scene)p.theta=Math.atan2(p.v,p.u)
  const s0=1-scaleRange,s1=1+scaleRange
  const minS=(s0-.15)**2,maxS=(s1+.15)**2
  const cosLimit=Math.cos(Math.min(angle+10,180)*pi)
  const cosA=Math.cos(angle*pi),sinA=Math.sin(angle*pi)
  minR*=minS;maxR*=maxS
  const maxDy=Math.sqrt(maxR)
  // Uniformly interleave edge samples to make the first rejection cheap.
  const n=Math.min(44,dots.length),px=new Float64Array(n),py=new Float64Array(n),U=new Float64Array(n),V=new Float64Array(n)
  for(let i=0;i<n;i++){
   const p=dots[Math.floor(((i*.61803398875)%1)*dots.length)]
   px[i]=p.x;py[i]=p.y;U[i]=p.u;V[i]=p.v
  }
  for(let i=0;i<scene.length;i+=Math.max(1,Math.ceil(scene.length/180))){
   const A=scene[i]
   for(let j=0;j<scene.length;j++){
    const B=scene[j],dy=B.y-A.y
    if(dy>maxDy)break
    const dx=B.x-A.x,d2=dx*dx+dy*dy
    if(d2<minR||d2>maxR)continue
    const arg=Math.atan2(dy,dx)
    const pairs=index[quant(A.theta-arg)*bins+quant(B.theta-arg)]
    for(let k=0;k<pairs.length;k++){
     const pair=pairs[k],s2=d2*pair.inv
     if(s2<minS||s2>maxS)continue
     const raw=Math.sqrt(s2),s=Math.min(s1,Math.max(s0,raw))
     let c=(dx*pair.dx+dy*pair.dy)/raw
     if(c<cosLimit)continue
     let b=(dy*pair.dx-dx*pair.dy)/raw
     if(c<cosA){c=cosA;b=b<0?-sinA:sinA}
     const u=c*s,v=b*s
     const x=cx+(A.x+B.x)/2-u*pair.x+v*pair.y
     const y=cy+(A.y+B.y)/2-v*pair.x-u*pair.y
     if(x<0||x>=w||y<0||y>=h)continue
     const cutoff=beam.length===cap?beam[cap-1].score:.22
     let sum=0,q=0
     for(;q<n;q++){
      const xx=(x+px[q]*u-py[q]*v+.5)|0,yy=(y+px[q]*v+py[q]*u+.5)|0
      if(xx<0||xx>=w||yy<0||yy>=h)break
      const at=yy*w+xx
      const dot=X[at]*(c*U[q]-b*V[q])+Y[at]*(b*U[q]+c*V[q])
      sum+=invert?Math.abs(dot):dot
      if(q===5&&sum<Math.max(2.3,6*cutoff-1.5))break
     }
     if(q===n&&sum>cutoff*n){
      const a=Math.max(-angle,Math.min(angle,Math.atan2(b,c)/pi))
      keep(beam,{x,y,a,s,score:sum/n},cap,radius,true)
     }
    }
   }
  }
  return beam.length
 }
 const tiles=[tile],images=[image],hits=[]
 let t=tile,f=image
 while(Math.min(t.w,t.h)>=32&&Math.min(f.w,f.h)>=20){
  tiles.push(t=down(t));images.push(f=down(f))
 }
 const cap=Math.max(12,count*5),na=Math.ceil(angle/6),ns=Math.ceil(scaleRange/.08)
 let da=na?angle/na:0,ds=ns?scaleRange/ns:0,top=tiles.length-1,beam=[],outline=[]
 for(let level=top;level>=0;level--){
  t=tiles[level];f=images[level]
  gradients(t);gradients(f,t,level===top?null:beam)
  const m=features(t,level?220:1400)
  if(m.length<8){
   if(level>0&&!beam.length){top--;continue}
   throw Error('可用边缘过少，请降低边缘阈值或重新框选')
  }
  const radius=Math.min(t.w,t.h)*.3
  if(level===top){
   const budget=f.w*f.h*(na*2+1)*(ns*2+1)
   if(!mode&&(budget>280000||angle>=35||scaleRange>.06))shapeSeeds(f,t,beam,cap,radius)
   if(mode||(!beam.length&&budget<=400000)){
   const sparse=features(t,56),coarse=evaluator(f,sparse.length>=8?sparse:m)
   for(let ia=-na;ia<=na;ia++)for(let is=-ns;is<=ns;is++){
    coarse.scan(t,ia*da,1+is*ds,budget>450000?2:1,beam,cap,radius)
   }
   }
  }
  const next=[],ev=evaluator(f,!level&&!mode&&m.length>240?features(t,240):m)
  for(let p of beam){
   if(level!==top){
    const dx=((mode?! (t.w%2):t.w%2)?.5:0)*p.s,dy=((mode?! (t.h%2):t.h%2)?.5:0)*p.s,c=Math.cos(p.a*pi),b=Math.sin(p.a*pi)
    p={...p,x:p.x*2+(mode?0:.5)+dx*c-dy*b,y:p.y*2+(mode?0:.5)+dx*b+dy*c}
   }
   const best=ev.refine(p,da*.5,ds*.5,level?2:mode?5:4)
   if(best.score>=(mode?0:Math.max(.15,threshold-.44)))keep(next,best,cap,radius,true)
  }
  beam=next;da*=.5;ds*=.5
  if(!mode&&level>0&&beam.length>count*2){
   const selected=[]
   for(const p of beam){
    let neighbors=0
    for(const q of selected)if((p.x-q.x)**2+(p.y-q.y)**2<radius**2)neighbors++
    if(neighbors<2)selected.push(p)
    if(selected.length>=Math.max(6,count*3))break
   }
   beam=selected
  }
  if(!level&&!mode){
   outline=m
   const full=evaluator(f,m)
   beam=beam.map((p,i)=>{
    full.rotate(p.a,p.s);p.score=full.subpixel(p.x,p.y)
    return i<count*2?polish(f,t,m,p,full):p
   })
  }
 }
 for(const p of beam)if(p.score>=threshold)keep(hits,p,count,Math.min(t.w,t.h)*.5,false)
 return {hits,outline}
}
if(typeof module!=='undefined')module.exports.matchImages=matchImages

// Lossless loopback transport for sparse gray frames. A bitmap precedes
// the literal 32-byte blocks. The last partial block always travels verbatim.
function packSparseFrame(body){
 const n=body.length-48
 if(n<65536||body.byteOffset%4)return body
 const blocks=Math.floor(n/32),words=new Uint32Array(body.buffer,body.byteOffset+48,blocks*8)
 const bitmapBytes=Math.ceil(blocks/32)*4
 let count=0
 const flags=new Uint8Array(bitmapBytes)
 for(let j=0,i=0;j<blocks;j++,i+=8){
  if(words[i]|words[i+1]|words[i+2]|words[i+3]|words[i+4]|words[i+5]|words[i+6]|words[i+7]){
   flags[j>>3]|=1<<(j&7);count++
  }
 }
 if(count>blocks*.80)return body
 const base=48+bitmapBytes
 const packed=new Uint8Array(base+count*32+(n%32))
 packed.set(body.subarray(0,48));packed.set(flags,48)
 const out=new Uint32Array(packed.buffer,base,count*8)
 let o=0
 for(let j=0,i=0;j<blocks;j++,i+=8)if(flags[j>>3]&(1<<(j&7))){
  for(let k=0;k<8;k++)out[o++]=words[i+k]
 }
 packed.set(body.subarray(48+blocks*32),base+count*32)
 return packed
}
if(typeof module!=='undefined')module.exports.packSparseFrame=packSparseFrame
