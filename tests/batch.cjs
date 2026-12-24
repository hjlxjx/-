// UI-independent unit test. Exercise the actual queue state transitions with
// small in-memory File doubles. Browser rendering is tested in smoke.html.
const fs=require('node:fs')
const vm=require('node:vm')
const assert=require('node:assert/strict')
const code=fs.readFileSync('web/app.js','utf8')
const controls=new Map()
function element(){
 return {dataset:{},classList:{toggle(){}},append(){},replaceChildren(){},setAttribute(k,v){this[k]=v},
  getContext(){return {clearRect(){},drawImage(){}}}}
}
function $(name){
 if(!controls.has(name))controls.set(name,element())
 return controls.get(name)
}
let stopped=false,displayed
const ctx={$,document:{createElement:element},AbortController,performance,
 URL:{createObjectURL:f=>f,revokeObjectURL(){}},
 Image:class{
  width=96;height=80
  async decode(){this.naturalWidth=this.src.broken?0:this.width}
 },matchDialog:element(),all:()=>[],editing:null,busy:false,templateReady:true,staged:null,
 stopMatch(){},showSize(){},reportMatch(){},matchOptions:()=>({}),setTarget(){},
 displayHits:r=>{displayed=r},
 searchCurrent:async()=>{
  if(stopped){ctx.api.stopBatch();return null}
  return {hits:ctx.api.selected().file.positive?[{}]:[],computeMs:1}
 }}
vm.runInNewContext(code.slice(code.indexOf('// A batch item owns'),code.indexOf('function displayHits('))+
 '\nthis.api={setQueue,selectItem,stopBatch,clearQueue,invalidateBatch,rows:()=>queue,selected:()=>currentItem}',ctx)
const {api}=ctx,run=$('batchNow')
const colors=()=>Array.from(api.rows(),item=>item.button.dataset.state)
async function test(){
 await api.setQueue([{name:'positive',positive:true},{name:'bad',broken:true},{name:'negative'}])
 assert.equal(api.rows().length,3)
 assert.equal(run.disabled,false)
 await run.onclick()
 assert.deepEqual(colors(),['hit','error','miss'])
 assert.equal($('matchProgress').textContent,'3 / 3　匹配 1　未匹配 1　异常 1')
 await api.selectItem(api.rows()[0]);assert.equal(displayed.hits.length,1)
 await api.selectItem(api.rows()[2]);assert.equal(displayed.hits.length,0)
 api.invalidateBatch();assert.deepEqual(colors(),['pending','pending','pending'])
 stopped=true;await run.onclick()
 assert.deepEqual(colors(),['pending','pending','pending'])
 assert.ok(api.rows().every(item=>!item.button.disabled))
 stopped=false;await run.onclick()
 assert.deepEqual(colors(),['hit','error','miss'])
 api.clearQueue();assert.equal(run.disabled,true)
 console.log('PASS batch states, error isolation, preview, invalidation, stop and rerun')
}
test().catch(e=>{console.error(e);process.exitCode=1})
