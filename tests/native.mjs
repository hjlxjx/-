// The loopback page may stage one grayscale frame in a reusable C++ process.
// Only the random receipt returned to that page can subsequently reuse the frame.
import {spawn} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {createInterface} from 'node:readline'
import {fileURLToPath} from 'node:url'
import {existsSync} from 'node:fs'
const exe=fileURLToPath(new URL('../dist/VisionLab/VisionMatch.exe',import.meta.url))
let engine,receipt='',pending,idle
function dispose(){
 const child=engine
 engine=null;receipt=''
 clearTimeout(idle)
 if(child)child.kill()
 if(pending){pending.reject(Error('offline'));pending=null}
}
function start(){
 if(engine)return
 const child=engine=spawn(exe,[],{windowsHide:true,stdio:['pipe','pipe','ignore']})
 const stop=()=>{if(engine===child)dispose()}
 child.once('error',stop);child.once('exit',stop);child.stdin.on('error',stop)
 createInterface({input:child.stdout}).on('line',line=>{
  if(child!==engine||!pending)return
  pending.resolve(line);pending=null
 })
}
function accepted(header,length){
 const [w,h,tw,th,mask,mode,angle,scale,threshold,count,contrast,invert]=header
 if(w||h)return w>=12&&h>=12&&tw===0&&th===0&&length===48+w*h
 return tw>=12&&th>=12&&tw*th<=4000000&&(mask===0||mask===1)&&length===48+tw*th*(1+mask)
  &&mode>=0&&mode<=2&&angle>=0&&angle<=180&&scale>=0&&scale<=50&&threshold>=1&&threshold<=100
  &&count>=1&&count<=10&&contrast>=1&&contrast<=255&&(invert===0||invert===1)
}
export function unpackFrame(bytes){
 if(bytes.length<48)throw Error('missing header')
 const w=bytes.readInt32LE(0),h=bytes.readInt32LE(4),n=w*h
 if(w<12||h<12||n>512*1024*1024-48)throw Error('bad size')
 const blocks=Math.floor(n/32),base=48+Math.ceil(blocks/32)*4
 if(bytes.length<base)throw Error('missing flags')
 let count=0
 for(let j=0;j<blocks;j++)if(bytes[48+(j>>3)]&(1<<(j&7)))count++
 if(bytes.length!==base+count*32+(n%32))throw Error('bad packed length')
 const body=Buffer.alloc(n+48)
 bytes.copy(body,0,0,48)
 let offset=base
 for(let j=0;j<blocks;j++)if(bytes[48+(j>>3)]&(1<<(j&7))){
  bytes.copy(body,48+j*32,offset,offset+32);offset+=32
 }
 bytes.copy(body,48+blocks*32,offset)
 return body
}
export async function native(req,res,port){
 const host='127.0.0.1:'+port
 const finish=(code,data='{}')=>{res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(data)}
 if(req.headers.host!==host||req.headers['x-visionlab']!=='1')return finish(403)
 if(!existsSync(exe))return finish(404)
 if(req.method==='GET'){start();if(!pending){clearTimeout(idle);idle=setTimeout(dispose,180000)}return finish(200,'{"ready":true,"sparse":true}')}
 if(req.method!=='POST'||req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/octet-stream')return finish(403)
 const length=Number(req.headers['content-length'])
 // Bound one HTTP message. Bigger images are handled by the offline tiled engine.
 if(!Number.isSafeInteger(length)||length<48||length>512*1024*1024)return finish(413)
 let body=Buffer.allocUnsafe(length)
 try{
  let offset=0
  for await(const part of req){part.copy(body,offset);offset+=part.length}
  if(offset!==length)return finish(400)
  if(req.headers['x-gray-format']==='sparse32'){
   try{body=unpackFrame(body)}catch{return finish(400)}
  }
  const header=Array.from({length:12},(_,i)=>body.readInt32LE(i*4))
  if(!accepted(header,body.length))return finish(400)
  if(pending)return finish(429)
  const stage=header[0]>0
  if(!stage&&(!receipt||req.headers['x-frame']!==receipt))return finish(409)
  if(stage)receipt=''
  clearTimeout(idle);start()
  const cancel=()=>{if(!res.writableEnded&&pending?.res===res)dispose()}
  res.once('close',cancel)
  const line=await new Promise((resolve,reject)=>{
   pending={resolve,reject,res};engine.stdin.write(body)
  })
  res.off('close',cancel)
  idle=setTimeout(dispose,180000)
  if(stage&&line==='{}'){receipt=randomUUID();return finish(200,JSON.stringify({receipt}))}
  finish(200,line)
 }catch{if(!res.destroyed)finish(503)}
}
