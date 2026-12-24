import {native} from './native.mjs'
// Loopback preview. Only serve files belonging to this app.
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
const routes=new Map(['web/index.html','web/style.css','web/core.js','web/app.js','web/icon.ico','web/sample0.png','web/sample1.png','web/sample2.png','tests/smoke.html','build/smoke.html','dist/VisionLab.html'].map(f=>['/'+f,f]))
const port=Number(process.argv[2]||8765)
const server=createServer(async(req,res)=>{
 if(req.url==='/native')return native(req,res,port)
 const path=routes.get(req.url==='/'?'/web/index.html':req.url)
 if(req.url==='/'){res.writeHead(302,{Location:'/web/index.html'});res.end();return}
 if(!path||req.method!=='GET'){res.writeHead(404);res.end();return}
 try{
  const data=await readFile(new URL('../'+path,import.meta.url))
  const mime={html:'text/html; charset=utf-8',css:'text/css',js:'text/javascript',png:'image/png',ico:'image/x-icon'}
  res.writeHead(200,{'Content-Type':mime[path.split('.').pop()],'Cache-Control':'no-store'})
  res.end(data)
 }catch{res.writeHead(404);res.end()}
})
server.listen(port,'127.0.0.1',()=>console.log('VisionLab http://127.0.0.1:'+port+'/'))
