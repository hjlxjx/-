'use strict';
const $=id=>document.getElementById(id), all=q=>Array.from(document.querySelectorAll(q))
const icons={
 scan:'M8 3H3v5M16 3h5v5M3 16v5h5M16 21h5v-5M3 12h18 M8 9l4-2 4 2M8 15l4 2 4-2',
 wave:'M2 12h2m2-6v12m4-15v18m4-14v10m4-8v6m3-3h1',
 help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 5 2q-2 1-2 3M12 17h.01',
 open:'M2 18V5h7l2 3h9v3M2 19l3-8h17l-3 8z',
 fit:'M8 3H3v5m13-5h5v5M3 16v5h5m8 0h5v-5',
 plus:'M4 12h16M12 4v16',minus:'M4 12h16',save:'M12 3v12M7 10l5 5 5-5M3 15v5h18v-5',
 picture:'M3 4h18v16H3zM3 16l5-5 4 4 3-3 6 6M14 8h1',
 layers:'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
 stack:'M3 7h14v14H3zM7 3h14v14',
 sliders:'M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10M7 4h4v4H7zM13 10h4v4h-4zM7 16h4v4H7z',
 reset:'M3 10a9 9 0 1 1 2 8M3 4v6h6',
 pick:'M14 7l4-4a2 2 0 0 1 3 3l-4 4m-6-4 7 7M12 8l-9 9v4h4l9-9',
 code:'M7 7l-5 5 5 5M17 7l5 5-5 5M14 4l-4 16',close:'M5 5l14 14M19 5 5 19'
}
function icon(key){return '<svg viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+icons[key]+'"/></svg>'}
all('[data-i]').forEach(el=>el.insertAdjacentHTML('afterbegin',icon(el.dataset.i)))
let timer
function toast(text){$('toast').hidden=false;$('toast').textContent=text;clearTimeout(timer);timer=setTimeout(()=>$('toast').hidden=true,3000)}
const dlg=document.querySelector('dialog')
function modal(title,body,code=false){
 $('title').textContent=title;$('body').textContent=body;$('copy').hidden=!code;dlg.showModal()
}
$('close').onclick=()=>dlg.close()
$('help').onclick=()=>modal('使用说明',[
 '视觉调试   /   拖入 PNG、JPG 或 BMP。示例会切换到对应预设，导入的图片共用当前参数。移动鼠标可查原图像素，点击「取色设阈值」后在原图点选颜色。',
 'H 采用 OpenCV 的 0–179 范围。其他通道均为 0–255。可拖动两端滑块或输入上下限。围绕指针滚轮放大，拖动平移，双击复位。「像素」直接放大到 64×，每格显示所选空间的原图值或结果值。导出的是当前结果视图的原始分辨率 PNG。',
 '声学分析   /   导入 16 位 PCM WAV，分析第一通道。拖动窗口位置，查看当前片段的 RMS 和频谱。峰值频率取最大非直流频点。',
 '文件只在本机处理，刷新页面后清除。'
].join('\n\n'))
all('nav button').forEach((btn,i)=>btn.onclick=()=>{
 all('nav button').forEach(b=>b.classList.toggle('on',b===btn))
 all('main').forEach((m,j)=>m.hidden=j!==i)
 if(i===1)plot()
 if(i===0)transform()
})
const images=['橙色','蓝色','绿色'].map((c,i)=>({name:'齿轮检测 · '+c+'.png',url:'sample'+i+'.png',demo:true}))
let current=0,space='HSV',limits,rgba,src,hsv,w,h,dst,action=0,picking=false,job=0
const ctx=$('original').getContext('2d',{willReadFrequently:true}),out=$('result').getContext('2d')
function thumbs(){
 $('total').textContent=images.length
 $('thumbs').replaceChildren()
 images.forEach((img,i)=>{
  const b=document.createElement('button'),pic=new Image()
  pic.src=img.url;pic.alt=img.name;b.title=img.name;b.onclick=()=>load(i);b.classList.toggle('on',i===current)
  b.append(pic);$('thumbs').append(b)
 })
 const add=document.createElement('button');add.innerHTML=icon('plus');add.title='添加图片'
 add.onclick=()=>$('files').click();$('thumbs').append(add)
}
function load(i){
 const t=++job,img=new Image()
 img.onload=()=>{
  if(t!==job)return
  if(img.width*img.height>20000000||Math.max(img.width,img.height)>16384){if(!matchDialog.open)matchDialog.showModal();setTarget(img,images[i].file);return}
  current=i;w=img.width;h=img.height
  for(const c of [$('original'),$('result')]){c.width=w;c.height=h}
  ctx.drawImage(img,0,0)
  rgba=ctx.getImageData(0,0,w,h).data;hsv=channels(rgba,'HSV')
  dst=out.createImageData(w,h)
  $('filename').textContent=images[i].name;$('size').textContent=w+' × '+h
  all('#thumbs button').forEach((b,j)=>b.classList.toggle('on',i===j))
  $('thumbs').children[i].scrollIntoView({block:'nearest',inline:'nearest'})
  fit();pick(false)
  if(images[i].demo||!limits)reset()
  else{src=space==='HSV'?hsv:channels(rgba,space);schedule()}
  pixel(Math.floor(w*.18),Math.floor(h*.37))
 }
 img.onerror=()=>toast('无法读取该图片')
 img.src=images[i].url
}
function importImages(files){
 const start=images.length
 for(const f of files)if(/image\/(png|jpeg|bmp|webp)/.test(f.type))images.push({name:f.name,url:URL.createObjectURL(f),file:f})
 if(start===images.length)return toast('请导入 PNG、JPG、BMP 或 WebP 图片')
 thumbs();load(start)
}
$('upload').onclick=()=>$('files').click()
$('files').onchange=e=>{importImages(e.target.files);e.target.value=''}
document.ondragover=e=>e.preventDefault()
document.ondrop=e=>{
 e.preventDefault()
 if(matchDialog.open){setQueue(Array.from(e.dataTransfer.files));return}
 if(!$('vision').hidden)importImages(e.dataTransfer.files)
 else if(!$('audio').hidden)importWav(e.dataTransfer.files[0])
}
const colors={H:'red,#ff0,#0f0,#0ff,#00f,#f0f,red',S:'#b2b2b2,#ff803d',V:'#15181d,#fff',R:'#16171c,#f44',G:'#121c13,#4ed873',B:'#101729,#4593ff',灰:'#111,#fff'}
const names={H:'色相',S:'饱和度',V:'明度',R:'红色',G:'绿色',B:'蓝色',灰:'灰度'}
const maxOf=i=>space==='HSV'&&!i?179:255
function ranges(){
 $('ranges').replaceChildren()
 const letters=space==='灰度'?'灰':space
 Array.from(letters).forEach((letter,i)=>{
  const row=document.createElement('div');row.className='range'
  row.innerHTML='<div class="line"><span>'+letter+'　'+names[letter]+'</span><div class="spacer"></div><input type="number"> – <input type="number"></div><div class="track"><b></b><b></b><i></i><i></i></div>'
  $('ranges').append(row)
  const max=maxOf(i),track=row.lastChild,inputs=row.querySelectorAll('input'),pair=limits[i]
  track.style.setProperty('--track','linear-gradient(90deg,'+colors[letter]+')')
  function paint(){
   const [a,b]=pair.map(x=>x*100/max+'%')
   track.children[0].style.right='calc(100% - '+a+')';track.children[1].style.left=b
   track.children[2].style.left=a;track.children[3].style.left=b
   inputs.forEach((el,j)=>el.value=pair[j])
  }
  function apply(j,value){
   pair[j]=Math.max(j?pair[0]:0,Math.min(j?max:pair[1],Math.round(value)))
   paint();schedule()
  }
  inputs.forEach((el,j)=>{
   el.min=0;el.max=max;el.setAttribute('aria-label',letter+(j?' 上限':' 下限'))
   el.onchange=()=>apply(j,+el.value);el.onkeydown=e=>{if(e.key==='Enter')el.blur()}
  })
  const value=e=>{const r=track.getBoundingClientRect();return (e.clientX-r.left)*max/r.width}
  let handle=0
  track.onpointerdown=e=>{
   const v=value(e);handle=+(v>(pair[0]+pair[1])/2)
   if(pair[0]!==pair[1]&&e.target.tagName==='I')handle=+(e.target===track.lastChild)
   track.setPointerCapture(e.pointerId);apply(handle,v)
  }
  track.onpointermove=e=>{if(track.hasPointerCapture(e.pointerId))apply(handle,value(e))}
  paint()
 })
}
function setup(mode){
 space=mode
 all('#spaces button').forEach(b=>b.classList.toggle('on',b.textContent===mode))
 const hue=current===1?[87,115]:current===2?[49,83]:[3,24]
 limits=mode==='HSV'?[hue,[100,255],[65,255]]:[[125,255],[0,255],[0,255]]
 src=space==='HSV'?hsv:channels(rgba,space)
 $('view').replaceChildren()
 for(const s of ['二值掩码','提取原色','彩色叠加',...Array.from(mode==='灰度'?'灰':space,c=>c+' 通道')])$('view').add(new Option(s))
 ranges();schedule()
}
function reset(){
 $('op').selectedIndex=0;$('kernel').value=3;$('iterations').value=1;$('opacity').value=55;$('color').value='#35dec1'
 pick(false);setup('HSV')
}
for(let i=1;i<=15;i+=2)$('kernel').add(new Option(i+' × '+i,i))
all('#spaces button').forEach(b=>b.onclick=()=>{if(rgba)setup(b.textContent)})
$('reset').onclick=()=>{if(rgba)reset()}
function schedule(){
 cancelAnimationFrame(action);action=requestAnimationFrame(processImage)
}
function processImage(){
 if(!rgba)return
 const start=performance.now(),op=$('op').selectedIndex,mode=$('view').selectedIndex
 const mask=morph(threshold(src,limits),w,h,op,+$('kernel').value,+$('iterations').value)
 const a=$('opacity').value/100,tint=$('color').value.slice(1).match(/../g).map(x=>parseInt(x,16))
 const d=dst.data
 let count=0
 for(let i=0,j=0;i<mask.length;i++,j+=4){
  const m=mask[i];count+=m
  if(!mode||mode>=3)d[j]=d[j+1]=d[j+2]=!mode?m*255:src[3*i+mode-3]
  else if(mode===1){d[j]=m*rgba[j];d[j+1]=m*rgba[j+1];d[j+2]=m*rgba[j+2]}
  else for(let c=0;c<3;c++)d[j+c]=rgba[j+c]*(1-m*a)+m*a*tint[c]
  d[j+3]=255
 }
 out.putImageData(dst,0,0);transform()
 $('count').textContent=$('iterations').value;$('alpha').textContent=Math.round(a*100)+'%'
 $('overlay').hidden=mode!==2;$('coverage').textContent=(100*count/mask.length).toFixed(2)+'%'
 $('time').textContent=(performance.now()-start).toFixed(1)+' ms'
}
for(const id of ['kernel','op','iterations','view','color','opacity'])$(id).oninput=schedule
$('save').onclick=()=>{
 if(!rgba)return
 processImage();$('result').toBlob(blob=>{
  const a=document.createElement('a');a.href=URL.createObjectURL(blob)
  a.download=images[current].name.replace(/\.[^.]*$/,'')+'-result.png';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
 })
}
function pick(active){picking=active;$('pick').classList.toggle('on',active);$('pick').lastChild.nodeValue=active?'请点选原图':'取色设阈值'}
$('pick').onclick=()=>pick(!picking)
function pixel(x,y,sample=false){
 const i=y*w+x,rgb=rgba.slice(i*4,i*4+3)
 $('swatch').style.background='rgb('+rgb.join(',')+')'
 $('xy').textContent='X '+x+'  Y '+y;$('rgb').textContent=rgb.join(', ');$('hsv').textContent=hsv.slice(i*3,i*3+3).join(', ')
 if(sample&&picking){
  limits=limits.map((pair,j)=>{
   if(space==='灰度'&&j)return [0,255]
   const v=src[i*3+j],delta=maxOf(j)===179?10:45
   return [Math.max(0,v-delta),Math.min(maxOf(j),v+delta)]
  })
  ranges();schedule();pick(false)
 }
}
let zoom=1,dx=0,dy=0
const stages=all('.stage')
const grids=stages.map(el=>{
 const grid=document.createElement('canvas')
 grid.className='pixelgrid';grid.hidden=true;el.append(grid);return grid
})
function basePitch(el=stages[0]){
 const r=el.getBoundingClientRect()
 return Math.min(r.width/w,r.height/h)
}
function cellValues(x,y,j){
 const p=y*w+x
 if(!j&&space==='灰度')return [String(src[p*3])]
 const a=j?dst.data:src,k=p*(j?4:3)
 if(j&&a[k]===a[k+1]&&a[k]===a[k+2])return [String(a[k])]
 return Array.from(j?'RGB':space,(name,i)=>name+' '+a[k+i])
}
function paintCells(j){
 const grid=grids[j],s=basePitch(stages[j])*zoom
 const canvas=j?$('result'):$('original')
 grid.hidden=s<10
 canvas.style.visibility=grid.hidden?'visible':'hidden'
 if(grid.hidden||!src||!dst)return
 const r=stages[j].getBoundingClientRect(),u=r.width,v=r.height,d=devicePixelRatio||1
 const ox=(u-w*s)*.5+dx,oy=(v-h*s)*.5+dy
 grid.width=Math.round(u*d);grid.height=Math.round(v*d)
 const g=grid.getContext('2d')
 g.scale(d,d);g.textAlign='center';g.textBaseline='middle'
 const size=Math.max(12,Math.min(18,Math.floor(s*.21)))
 g.font='bold '+size+'px Consolas,monospace'
 const a=j?dst.data:rgba
 const boundX=Math.min(w,Math.ceil((u-ox)/s)),boundY=Math.min(h,Math.ceil((v-oy)/s))
 for(let y=Math.max(0,Math.floor(-oy/s));y<boundY;y++){
  for(let x=Math.max(0,Math.floor(-ox/s));x<boundX;x++){
   const p=(y*w+x)*4,r=a[p],b=a[p+2],green=a[p+1]
   const left=Math.round((ox+x*s)*d)/d,top=Math.round((oy+y*s)*d)/d
   const width=Math.round((ox+(x+1)*s)*d)/d-left,height=Math.round((oy+(y+1)*s)*d)/d-top
   g.fillStyle='rgb('+r+','+green+','+b+')';g.fillRect(left,top,width,height)
   const light=.30*r+.59*green+.11*b>145
   g.fillStyle=light?'#0005':'#fff5';g.fillRect(left,top,width,1);g.fillRect(left,top,1,height)
   if(s>=52){
    g.fillStyle=light?'#101620':'white'
    const lines=cellValues(x,y,j)
    lines.forEach((line,i)=>g.fillText(line,left+width/2,top+height/2+(i-(lines.length-1)/2)*(size+2)))
   }
  }
 }
}
function transform(){
 if(!rgba||!basePitch())return
 const a=stages[0].getBoundingClientRect(),ratio=basePitch()*zoom
 const bound=(x,m)=>Math.sign(x)*Math.min(Math.abs(x),Math.max(0,m/2))
 dx=bound(dx,ratio*w-a.width);dy=bound(dy,ratio*h-a.height)
 for(const [j,c] of [$('original'),$('result')].entries()){
  c.style.transform=ratio>=10?'none':'translate('+dx+'px,'+dy+'px) scale('+zoom+')'
  c.style.imageRendering=ratio>1?'pixelated':'auto'
  paintCells(j)
 }
 $('zoom').textContent=ratio>=10?ratio.toFixed(1)+'×':Math.round(zoom*100)+'%'
 $('zoom').title='每个原图像素占 '+ratio.toFixed(2)+' 个屏幕像素'
 $('pixelView').classList.toggle('on',ratio>=52)
}
function fit(){zoom=1;dx=dy=0;transform()}
function scale(f,px=0,py=0){
 if(!rgba||!basePitch())return
 const z=Math.max(1,Math.min(128/basePitch(),zoom*f))
 dx=px-(px-dx)*z/zoom;dy=py-(py-dy)*z/zoom
 zoom=z;transform()
}
$('fit').onclick=fit;$('in').onclick=()=>scale(1.4);$('out').onclick=()=>scale(1/1.4)
$('pixelView').onclick=()=>scale(64/(basePitch()*zoom))
stages.forEach((el,j)=>{
 el.onwheel=e=>{
  e.preventDefault()
  const r=el.getBoundingClientRect()
  scale(e.deltaY<0?1.4:1/1.4,e.clientX-r.left-r.width/2,e.clientY-r.top-r.height/2)
  locate(e,false)
 }
 el.ondblclick=fit
 function locate(e,sample){
  if(!rgba)return
  const r=el.getBoundingClientRect(),s=basePitch(el)*zoom
  const x=Math.floor((e.clientX-r.left-r.width/2-dx)/s+w/2),y=Math.floor((e.clientY-r.top-r.height/2-dy)/s+h/2)
  if(x>=0&&x<w&&y>=0&&y<h)pixel(x,y,sample)
 }
 let px,py
 el.onpointerdown=e=>{el.setPointerCapture(e.pointerId);px=e.clientX;py=e.clientY;locate(e,!j)}
 el.onpointermove=e=>{
  if(el.hasPointerCapture(e.pointerId)){
   dx+=e.clientX-px;dy+=e.clientY-py;px=e.clientX;py=e.clientY;transform()
  }
  locate(e,false)
 }
})
$('code').onclick=()=>{
 if(!limits)return
 const scalar=j=>'cv::Scalar('+limits.map(pair=>pair[j]).join(', ')+')'
 const op=['','ERODE','DILATE','OPEN','CLOSE','GRADIENT','TOPHAT','BLACKHAT'][$('op').selectedIndex]
 const k=$('kernel').value
 let s='// input: CV_8UC3 BGR\ncv::Mat src, mask;\ncv::cvtColor(bgr, src, cv::COLOR_BGR2'+(space==='灰度'?'GRAY':space)+');\ncv::inRange(src, '+scalar(0)+', '+scalar(1)+', mask);'
 if(op)s+='\nauto k = cv::getStructuringElement(cv::MORPH_RECT, {'+k+', '+k+'});\ncv::morphologyEx(mask, mask, cv::MORPH_'+op+', k, {-1,-1}, '+$('iterations').value+');'
 modal('OpenCV C++ · 分割与形态学',s,true)
}
$('copy').onclick=async()=>{
 try{await navigator.clipboard.writeText($('body').textContent)}
 catch{
  const sel=getSelection();sel.selectAllChildren($('body'))
  if(!document.execCommand('copy')){$('copy').textContent='请按 Ctrl+C 复制';return}
 }
 dlg.close();toast('代码已复制')
}
let sound={rate:16000,data:Float32Array.from({length:16000},(_,i)=>.65*Math.sin(Math.PI*i/8)+.2*Math.sin(Math.PI*i*.3))}
$('sound').onclick=()=>$('wav').click()
$('wav').onchange=e=>{importWav(e.target.files[0]);e.target.value=''}
async function importWav(file){
 if(!file)return
 try{
  if(file.size>64*1024*1024)throw Error()
  sound=readWav(await file.arrayBuffer());$('track').textContent=file.name;$('position').value=0;plot()
 }catch{toast('请使用 64 MiB 以内的 16 位 PCM WAV，至少 32 个采样点')}
}
function draw(id,values,spec){
 const c=$(id),cw=c.width=c.clientWidth*2,ch=c.height=c.clientHeight*2,g=c.getContext('2d')
 g.fillStyle='#0c131d';g.fillRect(0,0,cw,ch);g.strokeStyle='#243043';g.beginPath()
 for(let i=1;i<10;i++){g.moveTo(cw*i/10,0);g.lineTo(cw*i/10,ch)}
 for(let i=1;i<4;i++){g.moveTo(0,ch*i/4);g.lineTo(cw,ch*i/4)}
 g.stroke();g.strokeStyle=spec?'#ffad5c':'#4ee1be';g.lineWidth=2;g.beginPath()
 for(let i=0;i<values.length;i++){
  let x=i/(values.length-1)*cw,y=ch*(spec?-values[i]/110:(1-values[i])/2)
  if(spec)g.moveTo(x,ch)
  g.lineTo(x,y)
 }
 g.stroke()
}
function plot(){
 const n=+$('points').value,{data,rate}=sound,start=Math.floor(Math.max(0,data.length-n)*$('position').value/100)
 const segment=data.subarray(start,start+n),{peak,bins,rms}=spectrum(segment,rate,n)
 $('summary').textContent=rate+' Hz   /   起点 '+(start/rate).toFixed(3)+' s   /   峰值频率 '+peak.toFixed(2)+' Hz   /   RMS '+rms.toFixed(4)+' FS'
 $('scale').textContent='−110 至 0 dBFS   ·   0 – '+rate/2+' Hz'
 draw('wave',segment,false);draw('freq',bins,true)
}
$('points').onchange=$('position').oninput=plot
window.onresize=()=>{if(!$('audio').hidden)plot();else if(rgba)transform()}
thumbs();load(0)


// The source and result remain independent of the displayed annotations.
const matchDialog=$('matchDialog'),scene=$('scene'),tile=$('tile')
const reportMatch=s=>$('matchStatus').textContent=s
let source=null,lastResult=null
let templateReady=false,worker=null,workerUrl='',startPoint=null,hasResult=false
let busy=false,newImage=true,newTemplate=true
// Only a same-origin loopback preview may use the local executable. A standalone
// file or a remote static host always stays inside the browser worker.
let sparseTransport=false
const nativeReady=location.protocol==='http:'&&location.hostname==='127.0.0.1'?
 fetch('/native',{headers:{'X-VisionLab':'1'}}).then(r=>r.ok?r.json():null).then(v=>{sparseTransport=!!v?.sparse;return !!v?.ready}).catch(()=>false):Promise.resolve(false)
let staged=null,activeRequest=null,previewFrame=null
// A camera's uncompressed 24-bit BMP can be converted in a single linear pass.
async function stagePixels(img,file){
 if(file&&/\.bmp$/i.test(file.name)){
  const raw=new Uint8Array(await file.arrayBuffer())
  if(raw.length>=54&&raw[0]===66&&raw[1]===77){
   const view=new DataView(raw.buffer),w=view.getInt32(18,true),height=view.getInt32(22,true),h=Math.abs(height)
   const offset=view.getUint32(10,true),stride=(w*3+3)&~3
   if(w===img.width&&h===img.height&&view.getUint32(14,true)>=40&&view.getUint16(28,true)===24&&
      view.getUint32(30,true)===0&&offset>=54&&offset+h*stride<=raw.length){
    const body=new Uint8Array(48+w*h)
    for(let y=0;y<h;y++){
     let k=offset+(height<0?y:h-y-1)*stride,i=48+y*w
     for(let x=0;x<w;x++,k+=3)body[i++]=(raw[k+2]*9798+raw[k+1]*19235+raw[k]*3735+16384)>>15
    }
    return body
   }
  }
 }
 const pixels=inputFrame(img).data,body=new Uint8Array(48+pixels.length)
 body.set(pixels,48);return body
}
function prepareFrame(img,file){
 const entry={img,file,receipt:'',pending:null,controller:new AbortController()}
 if(staged)staged.controller.abort()
 staged=entry
 entry.pending=nativeReady.then(async ready=>{
  if(!ready||entry!==staged||img.width*img.height>512*1024*1024-48)return false
  entry.loading=true;showSize()
  const start=performance.now(),body=await stagePixels(img,file),converted=performance.now()
  if(entry!==staged)return false
  new Int32Array(body.buffer,0,12).set([img.width,img.height])
  const payload=sparseTransport?packSparseFrame(body):body
  const headers={'X-VisionLab':'1','Content-Type':'application/octet-stream'}
  if(payload!==body)headers['X-Gray-Format']='sparse32'
  const res=await fetch('/native',{method:'POST',headers,body:payload,signal:entry.controller.signal})
  if(!res.ok)return false
  entry.receipt=(await res.json()).receipt
  entry.prepMs=performance.now()-start;entry.grayMs=converted-start
  if(staged===entry&&entry.receipt)showSize()
  return !!entry.receipt
 }).catch(()=>false).finally(()=>{entry.loading=false;if(staged===entry)showSize()})
 return entry
}
function showSize(){
 if(!source||editing)return
 $('frameSize').textContent=source.width+' × '+source.height+' px'+(templateReady?'  ·  模板 '+tile.width+' × '+tile.height:'')+
 (staged?.receipt?'  ·  本机 C++ 已就绪，准备 '+Math.round(staged.prepMs)+' ms（灰度 '+Math.round(staged.grayMs)+' ms）':staged?.loading?'  ·  正在准备本机匹配…':'  ·  网页计算')
}
async function runNative(opt,signal){
 let waitMs=0
 for(let i=0;i<2;i++){
  const waitStart=performance.now()
  const frame=staged?.img===source?staged:prepareFrame(source,currentItem?.file)
  if(!await frame.pending||signal.aborted)return null
  waitMs+=performance.now()-waitStart
  reportMatch('正在匹配…')
  const {w,h,data,mask}=inputFrame(tile)
  const head=new Int32Array([0,0,w,h,mask?1:0,opt.mode,opt.angle,Math.round(opt.scaleRange*100),
   Math.round(opt.threshold*100),opt.count,opt.contrast,+opt.invert])
  const buf=new Uint8Array(48+data.length+(mask?.length||0))
  buf.set(new Uint8Array(head.buffer));buf.set(data,48);if(mask)buf.set(mask,48+data.length)
  const res=await fetch('/native',{method:'POST',headers:{'X-VisionLab':'1','Content-Type':'application/octet-stream','X-Frame':frame.receipt},
    body:buf,signal})
  if(res.status===409&&i===0){reportMatch('缓存已过期，重新准备图片…');prepareFrame(source,frame.file);continue}
  if(!res.ok)return null
  const result=await res.json()
  result.native=true;result.waitMs=waitMs
  return result
 }
 return null
}
function startWorker(){
 if(worker)return
 const code=matchImages.toString()+';let image,model;const cache=new WeakMap();onmessage=e=>{try{if(e.data.image)image=e.data.image;if(e.data.model)model=e.data.model;const t=performance.now(),r=matchImages(image,model,e.data.opt,cache);r.computeMs=performance.now()-t;postMessage(r)}catch(err){postMessage({error:err.message})}}'
 workerUrl=URL.createObjectURL(new Blob([code],{type:'text/javascript'}))
 worker=new Worker(workerUrl);newImage=newTemplate=true
 worker.onerror=()=>{
  stopMatch(true)
  reportMatch('匹配线程未能启动，请检查浏览器是否支持 Web Worker')
 }
}
function stopMatch(dispose=false){
 if(activeRequest){activeRequest.abort();activeRequest=null}
 if(dispose||busy){
  if(worker)worker.terminate()
  if(workerUrl)URL.revokeObjectURL(workerUrl)
  worker=null;workerUrl=''
 }
 busy=false;$('matchNow').lastChild.nodeValue='开始匹配'
}
function clearMatch(){
 stopMatch();hasResult=false;$('hitList').textContent=''
 lastResult=null;refreshMatch()
 if(!source)return
 reportMatch('搜索图 '+source.width+' × '+source.height+' px   ·   '+(templateReady?'模板 '+tile.width+' × '+tile.height+' px':'请拖框选取模板'))
}
function setTile(img,x,y,width,height){
 selectionBox=null
 if(width<12||height<12||width*height>4000000){clearMatch();reportMatch('选区宽高至少 12 像素，面积最多 400 万像素');return}
 tile.width=width;tile.height=height
 tile.getContext('2d').drawImage(img,x,y,width,height,0,0,width,height)
 if(img===source)selectionBox=[x,y,width,height]
 templateReady=true;newTemplate=true;takeModel();invalidateBatch();clearMatch();showSize()
}
function setTarget(img,file,prepare=true){
 if(editing)finishBrush(false)
 previewFrame=null
 if(img.width*img.height>3000000){
  const factor=Math.min(1,1920/Math.max(img.width,img.height))
  previewFrame=document.createElement('canvas')
  previewFrame.width=Math.max(1,Math.round(img.width*factor))
  previewFrame.height=Math.max(1,Math.round(img.height*factor))
  previewFrame.getContext('2d').drawImage(img,0,0,previewFrame.width,previewFrame.height)
 }
 source=img;if(prepare)prepareFrame(img,file);else{if(staged)staged.controller.abort();staged=null}showSize();newImage=true;selectionBox=null;endDrag();matchZoom=1;shiftX=shiftY=0
 clearMatch()
}
$('match').onclick=()=>{
 if(!rgba)return
 matchDialog.showModal();setTarget($('original'))
 if(!templateReady&&images[current].demo){setTile(source,84,70,432,440)}
}
$('closeMatch').onclick=()=>matchDialog.close()
matchDialog.onclose=()=>{stopBatch();clearQueue();$('brushMenu').hidden=true;if(editing)finishBrush(false);if(staged)staged.controller.abort();staged=null;previewFrame=null;stopMatch(true);endDrag();source=null;lastResult=null}
$('method').onchange=()=>{
 const i=$('method').selectedIndex
 $('contrast').disabled=i!==0;$('invert').disabled=i===2;$('minScore').value=[65,82,90][i];invalidateBatch();clearMatch()
}
all('.matchParams input').forEach(control=>control.oninput=()=>{invalidateBatch();clearMatch()})
for(const [btn,id] of [['openTarget','targetFile'],['openTile','tileFile']]){
 $(btn).onclick=()=>$(id).click()
 $(id).onchange=e=>{
  if(id==='targetFile'){const files=Array.from(e.target.files);e.target.value='';setQueue(files);return}
  const file=e.target.files[0];if(!file)return
  const img=new Image(),url=URL.createObjectURL(file);e.target.value=''
  img.onload=()=>{if(id==='tileFile')setTile(img,0,0,img.width,img.height);else setTarget(img,file);URL.revokeObjectURL(url)}
  img.onerror=()=>{reportMatch('图片无法读取');URL.revokeObjectURL(url)};img.src=url
 }
}
function exportCanvas(canvas,name){
 canvas.toBlob(blob=>{
  if(!blob)return reportMatch('浏览器画布内存不足，建议使用桌面版导出')
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),5000)
 })
}
$('saveTile').onclick=()=>templateReady?exportCanvas(tile,'template.png'):reportMatch('请先建立模板')
$('saveHits').onclick=()=>{
 if(!hasResult)return reportMatch('请先执行匹配')
 const canvas=document.createElement('canvas');canvas.width=source.width;canvas.height=source.height
 try{paintMatches(canvas,lastResult);exportCanvas(canvas,'matches.png')}catch{reportMatch('浏览器画布内存不足，建议使用桌面版导出')}
}
// Keep model coordinates in original pixels, independent of display size and DPR.
let matchZoom=1,shiftX=0,shiftY=0,selectionBox=null,panStart=null,dragId=null
function matchView(){
 const w=scene.clientWidth,h=scene.clientHeight
 const fit=Math.min(w/source.width,h/source.height),k=fit*matchZoom
 const dx=Math.max(0,(source.width*k+w)/2-24),dy=Math.max(0,(source.height*k+h)/2-24)
 shiftX=Math.max(-dx,Math.min(dx,shiftX));shiftY=Math.max(-dy,Math.min(dy,shiftY))
 return {w,h,fit,k,left:(w-source.width*k)/2+shiftX,top:(h-source.height*k)/2+shiftY}
}
function describeMatch(point){
 const box=selectionBox
 $('matchReadout').textContent=(matchView().k*100).toFixed(1)+'%'+
  (point?'    X '+point[0]+'   Y '+point[1]:'')+
  (box?'    ROI   X '+box[0]+'   Y '+box[1]+'   W '+box[2]+'   H '+box[3]:'')
}
function refreshMatch(){
 if(!source||!matchDialog.open||!scene.clientWidth||!scene.clientHeight)return
 paintMatches(scene,lastResult);describeMatch()
}
function resetView(){
 matchZoom=1;shiftX=shiftY=0;refreshMatch()
}
function magnifyMatch(factor,x,y){
 const {w,h,fit,k,left,top}=matchView()
 if(!k)return
 matchZoom=Math.max(Math.min(1,1/fit),Math.min(Math.max(1,128/fit),matchZoom*factor))
 const next=matchZoom*fit
 shiftX=x-(x-left)*next/k-(w-source.width*next)/2
 shiftY=y-(y-top)*next/k-(h-source.height*next)/2
 refreshMatch()
}
new ResizeObserver(refreshMatch).observe($('matchStage'))
$('matchFit').onclick=resetView
$('matchOne').onclick=()=>{
 if(!source)return
 const {k,w,h}=matchView()
 magnifyMatch(1/k,w/2,h/2)
}
// Keep the unedited template separate from its binary mask. Only OK commits.
let editing=null,originalTile=null,modelMask=null,brushPoint=null,brushLast=null,panMoved=false
function takeModel(){
 const {width:w,height:h}=tile
 originalTile=document.createElement('canvas');originalTile.width=w;originalTile.height=h
 const data=tile.getContext('2d').getImageData(0,0,w,h)
 modelMask=new Uint8Array(w*h)
 for(let i=0;i<w*h;i++)modelMask[i]=data.data[i*4+3]>=128?255:0
 originalAlpha=modelMask.slice()
 originalTile.getContext('2d').putImageData(data,0,0)
}
function openBrush(){
 $('brushMenu').hidden=true
 if(batchRun||loadingFile)return
 if(!templateReady||editing)return reportMatch('请先框选或导入模板')
 endDrag();clearMatch()
 const layer=document.createElement('canvas')
 layer.width=tile.width;layer.height=tile.height
 editing={source,selectionBox,matchZoom,shiftX,shiftY,mask:modelMask.slice(),history:[],layer}
 matchDialog.classList.add('brushing')
 $('eraseBar').hidden=false;$('paintBack').checked=false
 $('diameter').value=Math.max(2,Math.round(Math.min(120,Math.min(tile.width,tile.height)/14)))
 source=originalTile;selectionBox=null
 refreshBrush();resetView()
 reportMatch('红色区域不参与匹配。左键涂抹，滚轮缩放，中键平移。')
}
function refreshBrush(){
 const {mask,layer}=editing,g=layer.getContext('2d')
 const data=g.createImageData(layer.width,layer.height)
 for(let i=0;i<mask.length;i++)if(!mask[i]){
  const j=i*4;data.data[j]=255;data.data[j+1]=58;data.data[j+2]=79;data.data[j+3]=150
 }
 g.putImageData(data,0,0)
 $('undoBrush').disabled=!editing.history.length
 refreshMatch()
}
function finishBrush(commit){
 if(!editing)return
 const {mask}=editing
 if(commit){
  if(mask.indexOf(255)<0)return reportMatch('模板已全部擦除，请恢复部分区域')
  modelMask=mask;newTemplate=true;invalidateBatch()
  const g=tile.getContext('2d'),data=originalTile.getContext('2d').getImageData(0,0,tile.width,tile.height)
  for(let i=0;i<mask.length;i++)data.data[4*i+3]=mask[i]
  g.putImageData(data,0,0)
 }
 ;({source,selectionBox,matchZoom,shiftX,shiftY}=editing)
 endDrag();editing=brushLast=brushPoint=null;counts()
 matchDialog.classList.remove('brushing');$('eraseBar').hidden=true
 clearMatch();showSize()
}
function rememberBrush(){
 const {history,mask}=editing
 if(history.length>=Math.min(20,Math.max(1,Math.floor(32000000/mask.length))))history.shift()
 history.push(mask.slice());$('undoBrush').disabled=false
}
function diameter(){return Math.max(1,Math.min(512,Math.round(+$('diameter').value||1)))}
function strokeBrush(point){
 const {layer,mask}=editing,restore=$('paintBack').checked
 const g=layer.getContext('2d'),r=diameter()/2
 const [a,b]=brushLast||point,[x,y]=point
 const n=Math.max(1,Math.ceil(Math.hypot(x-a,y-b)/Math.max(1,r*.4)))
 g.fillStyle='rgba(255,58,79,.59)'
 for(let step=1;step<=n;step++){
  const cx=Math.round(a+(x-a)*step/n),cy=Math.round(b+(y-b)*step/n)
  for(let j=Math.max(0,Math.ceil(cy-r));j<=Math.min(layer.height-1,Math.floor(cy+r));j++){
   const dx=Math.floor(Math.sqrt(Math.max(0,r*r-(j-cy)**2)))
   const l=Math.max(0,cx-dx),h=Math.min(layer.width,cx+dx+1)
   const row=j*layer.width
   if(restore){
    // Transparent pixels in a reloaded PNG no longer carry original colors.
    for(let i=l;i<h;i++)if(originalAlpha[row+i])mask[row+i]=255
   }else mask.fill(0,row+l,row+h)
   g.clearRect(l,j,h-l,1)
   if(!restore)g.fillRect(l,j,h-l,1)
   else for(let i=l;i<h;i++)if(!mask[row+i])g.fillRect(i,j,1,1)
  }
 }
 brushLast=point;brushPoint=point;refreshMatch()
}
let originalAlpha=null
$('editMask').onclick=$('enterBrush').onclick=openBrush
$('undoBrush').onclick=()=>{if(editing?.history.length){editing.mask=editing.history.pop();refreshBrush()}}
$('resetBrush').onclick=()=>{rememberBrush();editing.mask=originalAlpha.slice();refreshBrush()}
$('doneBrush').onclick=()=>finishBrush(true)
$('cancelBrush').onclick=()=>finishBrush(false)
$('diameter').onchange=()=>{$('diameter').value=diameter();refreshMatch()}
function brushMenu(e){
 e.preventDefault()
 if(batchRun||editing||panMoved){panMoved=false;return}
 const menu=$('brushMenu')
 menu.hidden=false
 menu.style.left=Math.max(0,Math.min(e.clientX,innerWidth-menu.offsetWidth-12))+'px'
 menu.style.top=Math.max(0,Math.min(e.clientY,innerHeight-menu.offsetHeight-12))+'px'
 $('enterBrush').focus()
}
tile.oncontextmenu=e=>{panMoved=false;brushMenu(e)}
tile.onclick=openBrush
matchDialog.addEventListener('pointerdown',e=>{if(!$('brushMenu').contains(e.target))$('brushMenu').hidden=true},true)
matchDialog.addEventListener('cancel',e=>{
 if(!$('brushMenu').hidden){e.preventDefault();$('brushMenu').hidden=true}
 else if(editing){e.preventDefault();finishBrush(false)}
})
scene.oncontextmenu=brushMenu
scene.addEventListener('wheel',e=>{
 if(!source)return
 e.preventDefault()
 const r=scene.getBoundingClientRect()
 const delta=e.deltaY*(e.deltaMode===1?30:e.deltaMode===2?120:1)
 magnifyMatch(1.35**(-Math.max(-600,Math.min(600,delta))/120),e.clientX-r.left,e.clientY-r.top)
 if(startPoint)selectionBox=selection(e)
 if(startPoint)refreshMatch()
 describeMatch(imagePoint(e))
},{passive:false})
function imagePoint(e,clip=true){
 const r=scene.getBoundingClientRect(),{k,left,top}=matchView()
 const x=Math.floor((e.clientX-r.left-left)/k),y=Math.floor((e.clientY-r.top-top)/k)
 if(!clip&&(x<0||x>=source.width||y<0||y>=source.height))return null
 return [Math.max(0,Math.min(source.width-1,x)),Math.max(0,Math.min(source.height-1,y))]
}
function selection(e){
 const [x,y]=startPoint,[u,v]=imagePoint(e)
 return [Math.min(x,u),Math.min(y,v),Math.abs(x-u)+1,Math.abs(y-v)+1]
}
scene.onpointerdown=e=>{
 if(batchRun||loadingFile||!source||dragId!==null||![0,1,2].includes(e.button))return
 panMoved=false
 if(e.button===0&&editing){
  const p=imagePoint(e,false)
  if(!p)return
  rememberBrush();strokeBrush(p)
 }else if(e.button===0){
  startPoint=imagePoint(e,false)
  if(!startPoint)return
  selectionBox=null;clearMatch()
 }else{
  panStart=[e.clientX-shiftX,e.clientY-shiftY];scene.style.cursor='grabbing'
 }
 dragId=e.pointerId
 if(e.isTrusted)scene.setPointerCapture(e.pointerId)
 e.preventDefault()
}
scene.onpointermove=e=>{
 if(batchRun||loadingFile||!source||dragId!==null&&dragId!==e.pointerId)return
 if(panStart){
  if(Math.abs(e.clientX-panStart[0]-shiftX)+Math.abs(e.clientY-panStart[1]-shiftY)>1)panMoved=true
  shiftX=e.clientX-panStart[0];shiftY=e.clientY-panStart[1];refreshMatch()
 }else if(editing){
  brushPoint=imagePoint(e,false)
  if(brushLast&&brushPoint)strokeBrush(brushPoint)
  else refreshMatch()
 }else if(startPoint){
  selectionBox=selection(e);refreshMatch()
 }
 describeMatch(imagePoint(e,false))
}
function endDrag(){
 dragId=panStart=startPoint=brushLast=null;scene.style.cursor=''
}
scene.onpointerup=e=>{
 if(e.pointerId!==dragId)return
 if(brushLast){strokeBrush(imagePoint(e));endDrag();return}
 if(startPoint){
  const box=selection(e)
  endDrag();setTile(source,...box)
 }else endDrag()
}
scene.onpointercancel=scene.onlostpointercapture=e=>{
 if(e.pointerId!==dragId)return
 if(startPoint)selectionBox=null
 endDrag();refreshMatch()
}
function inputFrame(c){
 const {width:w,height:h}=c,data=new Uint8Array(w*h)
 const slice=document.createElement('canvas')
 // Use a single read for common industrial cameras. Avoid repeatedly decoding
 // a large bitmap for every 256-row readback. Bound scratch space on larger sensors.
 if(c===$('original')&&rgba&&rgba.length===data.length*4||c===tile){
  const buf=c===tile?c.getContext('2d').getImageData(0,0,w,h).data:rgba
  for(let i=0,k=0;i<data.length;i++,k+=4)data[i]=(buf[k]*9798+buf[k+1]*19235+buf[k+2]*3735+16384)>>15
  return {w,h,data,mask:c===tile&&modelMask?.includes(0)?modelMask:undefined}
 }
 slice.width=Math.min(w,12000);slice.height=Math.min(h,Math.floor(24000000/slice.width),12000)
 const g=slice.getContext('2d',{willReadFrequently:true})
 for(let t=0;t<h;t+=slice.height)for(let l=0;l<w;l+=slice.width){
  const a=Math.min(w-l,slice.width),b=Math.min(h-t,slice.height)
  g.clearRect(0,0,a,b);g.drawImage(c,l,t,a,b,0,0,a,b)
  const buf=g.getImageData(0,0,a,b).data
  for(let y=0,k=0;y<b;y++){
   let i=(t+y)*w+l
   for(let x=0;x<a;x++,k+=4)data[i++]=(buf[k]*9798+buf[k+1]*19235+buf[k+2]*3735+16384)>>15
  }
 }
 slice.width=slice.height=1
 return {w,h,data,mask:c===tile&&modelMask?.includes(0)?modelMask:undefined}
}
function paintMatches(canvas,result){
 const g=canvas.getContext('2d'),lines=[]
 let weight=Math.max(1,source.width/1200),textSize=Math.max(13,11*weight)
 if(canvas===scene){
  const {w,h,k,left,top}=matchView(),dpr=window.devicePixelRatio||1
  if(!k)return lines
  const cw=Math.round(w*dpr),ch=Math.round(h*dpr)
  if(canvas.width!==cw||canvas.height!==ch){canvas.width=cw;canvas.height=ch}
  g.clearRect(0,0,cw,ch)
  g.save();g.scale(cw/w,ch/h);g.translate(left,top);g.scale(k,k)
  weight=1.65/k;textSize=14/k
  const x=Math.max(0,Math.floor(-left/k)),y=Math.max(0,Math.floor(-top/k))
  const r=Math.min(source.width,Math.ceil((w-left)/k)),b=Math.min(source.height,Math.ceil((h-top)/k))
  g.imageSmoothingEnabled=k<1
  if(previewFrame&&!editing&&k*dpr<=previewFrame.width/source.width){
   g.drawImage(previewFrame,0,0,source.width,source.height)
  }else g.drawImage(source,x,y,r-x,b-y,x,y,r-x,b-y)
  if(editing){
   g.drawImage(editing.layer,x,y,r-x,b-y,x,y,r-x,b-y)
   if(brushPoint){
    g.beginPath();g.arc(brushPoint[0]+.5,brushPoint[1]+.5,diameter()/2,0,Math.PI*2)
    g.strokeStyle='#111';g.lineWidth=3/k;g.stroke()
    g.strokeStyle=$('paintBack').checked?'#48ffd7':'#fff';g.lineWidth=1.5/k;g.stroke()
   }
  }
  if(k>=10){
   g.lineWidth=1/k;g.strokeStyle='#afc5de55';g.beginPath()
   for(let i=x;i<=r;i++){g.moveTo(i,y);g.lineTo(i,b)}
   for(let j=y;j<=b;j++){g.moveTo(x,j);g.lineTo(r,j)}
   g.stroke()
  }
  if(!result&&selectionBox){
   g.strokeStyle='#ffce65';g.lineWidth=2/k;g.setLineDash([9/k,6/k]);g.strokeRect(...selectionBox)
  }
 }else{
  g.save();g.drawImage(source,0,0)
 }
 if(!result){g.restore();return lines}
 result.hits.forEach(({x,y,a,s,score},i)=>{
  g.save();g.translate(x+.5,y+.5);g.rotate(a*Math.PI/180);g.scale(s,s)
  g.lineWidth=weight/s;g.strokeStyle=g.fillStyle='#48ffd7'
  g.strokeRect(-tile.width*.5,-tile.height*.5,tile.width,tile.height)
  for(const p of result.outline)g.fillRect(p.x-weight*.5,p.y-weight*.5,weight,weight)
  g.strokeStyle='#ffce65';g.beginPath();g.moveTo(0,0);g.lineTo(tile.width/3,0);g.moveTo(0,-6);g.lineTo(0,6);g.stroke()
  g.restore();g.fillStyle='#ffce65';g.font='bold '+textSize+'px sans-serif';g.fillText(i+1,x+3*weight,y-4*weight)
  lines.push((i+1)+'  '+x.toFixed(2)+' / '+y.toFixed(2)+'  '+a.toFixed(2)+'°  ×'+s.toFixed(3)+'  '+score.toFixed(3))
 })
 g.restore();return lines
}
// A batch item owns its File, a small preview, and the result, never a second
// full-size sensor canvas. Switching thumbnails replays the saved overlay.
let queue=[],currentItem=null,batchRun=null,selectionId=0,queueId=0,loadingFile=false
const batchButton=$('batchNow'),tray=$('matchQueue')
function drawThumb(item,img){
 const c=item.thumb,g=c.getContext('2d'),k=Math.min(c.width/img.width,c.height/img.height)
 const w=img.width*k,h=img.height*k
 g.clearRect(0,0,c.width,c.height);g.drawImage(img,(c.width-w)/2,(c.height-h)/2,w,h)
 item.drawn=true
}
function rowState(item,state,result=null,reason=''){
 item.state=state;item.result=result;item.message=reason
 const status={pending:'待匹配',reading:'读取中',running:'匹配中',error:'异常',hit:'匹配',miss:'未匹配'}[state]
 item.button.dataset.state=state
 item.badge.textContent=state==='hit'?'✓ '+result.hits.length+' 个':state==='miss'?'× 未匹配':status
 item.button.title=item.file.name+' · '+status+(reason?' · '+reason:'')+(result?' · '+result.computeMs.toFixed(1)+' ms':'')
 item.button.setAttribute('aria-label',item.button.title)
}
function counts(){
 const count=s=>queue.filter(e=>e.state===s).length
 const yes=count('hit'),no=count('miss'),err=count('error')
 $('matchProgress').textContent=queue.length?(yes+no+err)+' / '+queue.length+'　匹配 '+yes+'　未匹配 '+no+(err?'　异常 '+err:''):''
 batchButton.disabled=!batchRun&&(!queue.length||!templateReady||busy||loadingFile||editing!==null)
}
function invalidateBatch(){
 for(const item of queue)if(item.result||item.state==='error')rowState(item,'pending')
 counts()
}
async function fileImage(file){
 const url=URL.createObjectURL(file),img=new Image()
 try{
  img.src=url
  await img.decode()
  if(!img.naturalWidth)throw Error()
  return img
 }catch{throw Error('无法读取 '+file.name)}
 finally{URL.revokeObjectURL(url)}
}
function lockBatch(on){
 for(const control of all('.matchParams button,.matchParams input,.matchParams select,#openTarget,#openTile,#saveTile,#saveHits')){
  if(on){control.dataset.wasDisabled=control.disabled?'1':'0';control.disabled=true}
  else if('wasDisabled' in control.dataset){control.disabled=control.dataset.wasDisabled==='1';delete control.dataset.wasDisabled}
 }
 for(const item of queue)item.button.disabled=on
 batchButton.textContent=on?'停止批量':'运行批量'
 matchDialog.classList.toggle('batching',on)
 counts()
}
function focusItem(item){
 currentItem=item
 for(const row of queue)row.button.setAttribute('aria-pressed',String(item===row))
 $('matchName').textContent=item?.file.name||''
 if(item){
  const x=item.button.offsetLeft
  if(x<tray.scrollLeft)tray.scrollLeft=x
  if(x+item.button.offsetWidth>tray.scrollLeft+tray.clientWidth)tray.scrollLeft=x+item.button.offsetWidth-tray.clientWidth
 }
}
async function selectItem(item){
 if(batchRun||editing)return
 const version=++selectionId
 stopMatch();loadingFile=true;counts()
 try{
  const img=await fileImage(item.file)
  if(version!==selectionId)return
  drawThumb(item,img);focusItem(item);setTarget(img,item.file,!item.result)
  if(item.result)displayHits(item.result)
  else if(item.state==='error')reportMatch(item.message)
 }catch(err){
  if(version!==selectionId)return
  rowState(item,'error',null,err.message);reportMatch(err.message)
 }finally{if(version===selectionId){loadingFile=false;counts()}}
}
function clearQueue(){
 ++queueId;++selectionId;loadingFile=false
 queue=[];tray.replaceChildren();tray.hidden=true;focusItem(null);counts()
}
async function setQueue(files){
 if(!files.length||batchRun||editing)return
 clearQueue()
 const id=queueId
 queue=files.map(file=>{
  const button=document.createElement('button'),thumb=document.createElement('canvas')
  const badge=document.createElement('span'),name=document.createElement('small')
  thumb.width=172;thumb.height=88;name.textContent=file.name
  button.type='button';button.append(thumb,badge,name);tray.append(button)
  const item={button,thumb,badge,file}
  rowState(item,'pending');button.onclick=()=>selectItem(item)
  return item
 })
 tray.hidden=false
 tray.scrollLeft=0;counts()
 await selectItem(queue[0])
 // Decode previews sequentially. Yield to the first full-resolution match.
 for(const item of queue){
  if(id!==queueId||batchRun)return
  if(item.drawn||item.state==='error')continue
  try{
   const img=await fileImage(item.file)
   if(id!==queueId||batchRun)return
   drawThumb(item,img)
  }catch(e){
   if(id===queueId&&!batchRun)rowState(item,'error',null,e.message)
  }
  counts()
 }
}
function stopBatch(){
 if(!batchRun)return
 batchRun.abort()
 stopMatch()
 if(staged?.loading){staged.controller.abort();staged=null}
}
batchButton.onclick=async()=>{
 if(batchRun){stopBatch();return}
 if(busy||editing||!templateReady||!queue.length||loadingFile)return
 const options=matchOptions(),run=batchRun=new AbortController()
 const start=performance.now()
 invalidateBatch();lockBatch(true)
 try{
  for(const item of queue){
   if(run.signal.aborted)break
   rowState(item,'reading')
   try{
    if(currentItem!==item){
     const img=await fileImage(item.file)
     if(run.signal.aborted)break
     drawThumb(item,img);focusItem(item);setTarget(img,item.file)
    }
    if(run.signal.aborted)break
    rowState(item,'running')
    const result=await searchCurrent(options)
    if(run.signal.aborted)break
    if(!result||result.error)throw Error(result?.error||'匹配中断')
    rowState(item,result.hits.length?'hit':'miss',result)
   }catch(err){
    if(run.signal.aborted)break
    rowState(item,'error',null,err.message)
   }
   counts()
  }
 }finally{
  for(const item of queue)if(['reading','running'].includes(item.state))rowState(item,'pending')
  batchRun=null;lockBatch(false)
  if(matchDialog.open)reportMatch((run.signal.aborted?'已停止':'批量完成')+' · 总计 '+((performance.now()-start)/1000).toFixed(2)+' s · 点击缩略图查看结果')
 }
}
function displayHits(result,start){
 lastResult=result
 const lines=paintMatches(scene,result)
 $('hitList').textContent=lines.join('\n')
 if(start!=null)result.elapsed=performance.now()-start
 const wait=result.waitMs>=1?' · 等待图片 '+Math.round(result.waitMs)+' ms':''
 reportMatch('找到 '+lines.length+' 个目标 · '+(result.native?'本机 C++':'网页')+' 计算 '+result.computeMs.toFixed(1)+' ms'+wait+' · 总计 '+result.elapsed.toFixed(1)+' ms')
 hasResult=true
}
function matchOptions(){
 const val=id=>{const el=$(id);el.value=Math.max(+el.min,Math.min(+el.max,Math.round(+el.value)));return +el.value}
 return {mode:$('method').selectedIndex,angle:val('angle'),scaleRange:val('scaleRange')/100,
  threshold:val('minScore')/100,count:val('maxCount'),contrast:val('contrast'),invert:$('invert').checked}
}
function runInBrowser(opt,signal){
 return new Promise((resolve,reject)=>{
  startWorker()
  const req={opt},transfer=[]
  if(newImage){req.image=inputFrame(source);transfer.push(req.image.data.buffer)}
  if(newTemplate){req.model=inputFrame(tile);transfer.push(req.model.data.buffer)}
  signal.addEventListener('abort',()=>resolve(null),{once:true})
  worker.onerror=()=>reject(Error('匹配线程运行失败'))
  worker.onmessage=e=>resolve(e.data)
  worker.postMessage(req,transfer)
  newImage=newTemplate=false
 })
}
async function searchCurrent(opt){
 const start=performance.now()
 clearMatch()
 reportMatch(staged?.loading?'正在准备图片，完成后自动匹配…':'正在匹配…')
 busy=true;counts();$('matchNow').lastChild.nodeValue='取消匹配'
 const controller=activeRequest=new AbortController()
 const signal=controller.signal
 try{
  let result=await runNative(opt,signal).catch(()=>null)
  if(signal.aborted)return null
  if(!result){
   reportMatch('正在使用网页计算…')
   result=await runInBrowser(opt,signal)
  }
  if(signal.aborted)return null
  if(result.error)reportMatch(result.error)
  else displayHits(result,start)
  return result
 }catch(e){
  if(!signal.aborted){reportMatch(e.message);stopMatch(true)}
  return {error:e.message}
 }finally{
  if(activeRequest===controller){activeRequest=null;busy=false;stopMatch()}
  counts()
 }
}
$('matchNow').onclick=async()=>{
 if(editing||batchRun||loadingFile)return
 if(busy){stopMatch();counts();reportMatch('匹配已取消');return}
 if(!templateReady)return reportMatch('请先建立模板')
 const item=currentItem,result=await searchCurrent(matchOptions())
 if(item&&item===currentItem&&result){
  rowState(item,result.error?'error':result.hits.length?'hit':'miss',result.error?null:result,result.error)
  counts()
 }
}
// Keep an active preview's frame alive while the operator is drawing. The
// service still expires storage after the dialog closes or the page is hidden.
setInterval(()=>{
 if(matchDialog.open&&!document.hidden&&staged?.receipt&&!busy)
  fetch('/native',{headers:{'X-VisionLab':'1'}}).catch(()=>{})
},75000)
