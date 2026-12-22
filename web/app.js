'use strict';
const $=id=>document.getElementById(id), all=q=>Array.from(document.querySelectorAll(q))
const icons={
 scan:'M8 3H3v5M16 3h5v5M3 16v5h5M16 21h5v-5M3 12h18 M8 9l4-2 4 2M8 15l4 2 4-2',
 wave:'M2 12h2m2-6v12m4-15v18m4-14v10m4-8v6m3-3h1',
 flow:'M3 4h6v6H3z M15 14h6v6h-6z M12 7h5v4M7 13v4h5',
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
 'H 采用 OpenCV 的 0–179 范围。其他通道均为 0–255。可拖动两端滑块或输入上下限。滚轮放大、拖动平移、双击复位。导出的是当前结果视图的原始分辨率 PNG。',
 '声学分析   /   导入 16 位 PCM WAV，分析第一通道。拖动窗口位置，查看当前片段的 RMS 和频谱。峰值频率取最大非直流频点。',
 'SOP 校验   /   对比标准与实测步骤文本，支持重复工序。此处不做视频动作识别。',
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
  if(img.width*img.height>20000000||Math.max(img.width,img.height)>16384)return toast('图片过大，请选择 2000 万像素以内、单边不超过 16384 的图片')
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
 for(const f of files)if(/image\/(png|jpeg|bmp|webp)/.test(f.type))images.push({name:f.name,url:URL.createObjectURL(f)})
 if(start===images.length)return toast('请导入 PNG、JPG、BMP 或 WebP 图片')
 thumbs();load(start)
}
$('upload').onclick=()=>$('files').click()
$('files').onchange=e=>{importImages(e.target.files);e.target.value=''}
document.ondragover=e=>e.preventDefault()
document.ondrop=e=>{
 e.preventDefault()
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
 out.putImageData(dst,0,0)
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
function transform(){
 const a=$('original'),ratio=Math.min(a.clientWidth/w,a.clientHeight/h)*zoom
 const bound=(x,m)=>Math.sign(x)*Math.min(Math.abs(x),Math.max(0,m/2))
 dx=bound(dx,ratio*w-a.clientWidth);dy=bound(dy,ratio*h-a.clientHeight)
 for(const c of [a,$('result')]){
  c.style.transform='translate('+dx+'px,'+dy+'px) scale('+zoom+')'
  c.style.imageRendering=ratio>1?'pixelated':'auto'
 }
 $('zoom').textContent=Math.round(zoom*100)+'%'
}
function fit(){zoom=1;dx=dy=0;transform()}
function scale(f){zoom=Math.max(1,Math.min(20,zoom*f));transform()}
$('fit').onclick=fit;$('in').onclick=()=>scale(1.25);$('out').onclick=()=>scale(.8)
all('.stage').forEach((el,j)=>{
 el.onwheel=e=>{e.preventDefault();scale(e.deltaY<0?1.25:.8)}
 el.ondblclick=fit
 function locate(e,sample){
  if(!rgba)return
  const r=el.getBoundingClientRect(),s=Math.min(r.width/w,r.height/h)*zoom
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
function check(){
 const issues=audit($('standard').value,$('actual').value)
 $('verdict').textContent=issues.length?'发现 '+issues.length+' 项问题':'通过 · 步骤与顺序一致'
 $('verdict').style.color=issues.length?'#ffbc74':'#4ce1c1'
 $('errors').hidden=!issues.length;$('errors').textContent=issues.join('\n')
}
$('standard').oninput=$('actual').oninput=check
$('sync').onclick=()=>{for(const id of ['standard','actual'])$(id).value=$(id).defaultValue;check()}
check();thumbs();load(0)
