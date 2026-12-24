// From the repository root after build.cmd. This is an allowlist, never harvest
// the output directory: operators may save private templates next to the EXE.
import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'

const out='build/msi-stage', app='dist/VisionLab'
const qt=process.env.QT_ROOT || 'E:/qt5.14/5.14.2/msvc2017_64'
const docs=process.env.QT_DOCS || path.resolve(qt,'../../Docs/Qt-5.14.2')
const src=process.env.QT_SRC || path.resolve(qt,'../Src')
const text=p=>fs.readFileSync(p,'utf8')
const assets=new Map()
function save(name,body){
 assets.set(name,'\uFEFF'+body.replace(/^\uFEFF/,'').trimEnd().replace(/\r?\n/g,'\r\n')+'\r\n')
}
save('guide.txt',text('installer/guide.txt'))
for(const lic of ['LGPLv3','GPLv3'])save(lic+'.txt',text(path.join(src,'LICENSE.'+lic)))
const apache=text('build/opencv-license-4.7.0.txt')
if(!apache.includes('Apache License')||!apache.includes('END OF TERMS AND CONDITIONS'))throw Error('Missing OpenCV license')
save('OpenCV.txt',apache)
function decode(s){
 return s.replace(/<[^>]+>/g,'').replace(/&#x([0-9a-f]+);/ig,(_,x)=>String.fromCodePoint(parseInt(x,16)))
  .replace(/&#(\d+);/g,(_,x)=>String.fromCodePoint(Number(x))).replaceAll('&quot;','"')
  .replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&nbsp;',' ').replaceAll('&amp;','&').trim()
}
const notices=[]
for(const sub of ['qtcore','qtgui','qtwidgets','qtsvg','qtimageformats']){
 const dir=path.join(docs,sub)
 for(const name of fs.readdirSync(dir).filter(s=>s.includes('-attribution-')&&s.endsWith('.html')).sort()){
  const page=text(path.join(dir,name))
  const title=decode(page.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1]||name)
  const terms=Array.from(page.matchAll(/<pre\b[^>]*>([\s\S]*?)<\/pre>/ig),m=>decode(m[1])).filter(Boolean)
  if(terms.length)notices.push([title,...terms].join('\n\n'))
 }
}
if(notices.length<10)throw Error('Third-party notices missing')
save('Qt-Notices.txt',notices.join('\n\n========================================\n\n'))
save('Components.txt',[
 'VisionLab 0.2.1 | Windows x64',
 'VisionLab source and build instructions: https://github.com/hjlxjx/-',
 '',
 'Qt 5.14.2 (Core, GUI, Widgets, SVG and plugins)',
 'Copyright (C) The Qt Company Ltd. and contributors.',
 'Dynamic linking under GNU LGPL version 3. See LGPLv3.txt and GPLv3.txt.',
 'These libraries can be replaced with compatible builds. Modification and reverse engineering for debugging such modifications are permitted.',
 'Qt source: https://download.qt.io/archive/qt/5.14/5.14.2/single/qt-everywhere-src-5.14.2.zip',
 'Qt dependencies: Qt-Notices.txt',
 '',
 'OpenCV 4.7.0-dev | Copyright OpenCV contributors | Apache License 2.0, see OpenCV.txt',
 'https://github.com/opencv/opencv/tree/4.7.0',
 '',
 'Microsoft Visual C++ 2015–2019 x64 runtime | Copyright Microsoft Corporation.',
].join('\n'))
const files=[
 'VisionLab.exe','Qt5Core.dll','Qt5Gui.dll','Qt5Widgets.dll','Qt5Svg.dll','opencv_world470.dll',
 'concrt140.dll','msvcp140.dll','msvcp140_1.dll','msvcp140_2.dll','msvcp140_atomic_wait.dll',
 'msvcp140_codecvt_ids.dll','vccorlib140.dll','vcruntime140.dll','vcruntime140_1.dll',
 'platforms/qwindows.dll','styles/qwindowsvistastyle.dll','iconengines/qsvgicon.dll',
 ...['gif','icns','ico','jpeg','svg','tga','tiff','wbmp','webp'].map(s=>'imageformats/q'+s+'.dll')
].map(name=>[name,app+'/'+name])
files.push(['使用说明.txt',out+'/guide.txt'])
for(const name of ['Components','Qt-Notices','LGPLv3','GPLv3','OpenCV'])files.push(['licenses/'+name+'.txt',out+'/'+name+'.txt'])
const group=new Map(),refs=[],manifest=[]
const hash=(s)=>createHash('sha256').update(s).digest('hex')
for(const [name,source] of files){
 const data=source.startsWith(out+'/') ? Buffer.from(assets.get(path.basename(source))) : fs.readFileSync(source)
 if(/\.(dll|exe)$/i.test(name)&&data.toString('ascii',0,2)!=='MZ')throw Error(source+' is not a PE file')
 const parts=name.split('/'),file=parts.pop(),folder=parts.join('/')
 const id=hash('VisionLab 0.2 / '+name).slice(0,32)
 const guid=[id.slice(0,8),id.slice(8,12),'4'+id.slice(13,16),'8'+id.slice(17,20),id.slice(20)].join('-')
 const comp='C'+id
 const fileId=name==='VisionLab.exe'?'LabExe':'F'+id
 const content='<Component Id="'+comp+'" Guid="'+guid+'" Win64="yes">\n'+
  ' <File Id="'+fileId+'" Name="'+file+'" Source="'+source.replaceAll('/','\\')+'" />\n'+
  ' <RegistryValue Root="HKCU" Key="Software\\VisionLab\\Desktop\\Files" Name="'+fileId+'" Type="integer" Value="1" KeyPath="yes" />\n'+
  '</Component>'
 if(!group.has(folder))group.set(folder,[])
 group.get(folder).push(content)
 refs.push('<ComponentRef Id="'+comp+'" />')
 manifest.push({name,bytes:data.length,sha256:hash(data)})
}
const tree=Array.from(group,([dir,items])=>dir?'<Directory Id="D_'+dir+'" Name="'+dir+'">\n'+items.join('\n')+'\n</Directory>':items.join('\n')).join('\n')
const xml=text('installer/VisionLab.wxs').replace('<!-- PAYLOAD -->',()=>tree).replace('<!-- COMPONENTS -->',()=>refs.join('\n'))
assets.set('VisionLab.wxs',xml)
assets.set('manifest.json',JSON.stringify(manifest,null,2))
// Emit a single JSON object for the Windows build script to stage in UTF-8.
process.stdout.write(JSON.stringify({texts:Object.fromEntries(assets),icon:fs.readFileSync('web/icon.ico','base64')}))
