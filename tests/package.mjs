import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
const text=path=>readFileSync(path,'utf8')
const url=name=>'data:image/'+(name.endsWith('ico')?'x-icon':'png')+';base64,'+readFileSync('web/'+name).toString('base64')
mkdirSync('dist',{recursive:true})
const app=text('web/app.js').replace("'sample'+i+'.png'",()=>JSON.stringify([0,1,2].map(i=>url('sample'+i+'.png')))+'[i]')
const page=text('web/index.html')
 .replaceAll('icon.ico',url('icon.ico'))
 .replace('<link rel="stylesheet" href="style.css">',()=>'<style>'+text('web/style.css')+'</style>')
 .replace('<script src="core.js"></script><script src="app.js"></script>',()=>'<script>'+text('web/core.js')+'</script><script>'+app+'</script>')
writeFileSync('dist/VisionLab.html',page)
if(process.argv.includes('--check')){
 mkdirSync('build',{recursive:true})
 const test=text('tests/smoke.html').split('<script>')[1].split('</script>')[0].replace("document.querySelector('iframe').onload","window.onload").replace('this.contentWindow','window')
 writeFileSync('build/smoke.html',page.replace('</body>',()=>'<output id="status">PENDING</output><script>'+test+'</script></body>'))
}