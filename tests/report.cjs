'use strict'
// Run after tests/run-suite.cmd. The dev preview only writes under build/.
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const root = path.resolve(__dirname, '..')
const file = name => path.join(root, 'build', name)
const groups = {
  clean:'常规', rotation180:'旋转 ±180°', scale:'尺度 0.75–1.25', lighting:'亮度及对比度',
  noise:'高斯噪声', blur:'高斯模糊', occlude15:'15% 宽遮挡条', occlude35:'35% 宽遮挡条',
  reverse:'反相', clutter:'背景干扰', two:'双目标', negative:'无目标杂波',
  distractor:'异类零件', near:'近似零件', large:'1280 × 720', wide:'长条模板',
  border:'边界裁切', mixed:'多种退化叠加'
}
const negative = new Set(['negative','distractor','near'])
const required = ['id','part','width','height','template','truth','hits','tp','fp','miss',
                  'dxypx','angledeg','scalePct','ms','minScore','seed']
const sum = (rows, key) => rows.reduce((v,r) => v + r[key], 0)
const fmt = (value, digits=1) => Number.isFinite(value) ? value.toFixed(digits) : '—'
const pct = (n,d) => d ? fmt(100*n/d)+'%' : '—'
const rate = (n,d) => d ? n+'/'+d+' ('+pct(n,d)+')' : '—'
const quantile = (rows,key,q) => {
  const v=rows.map(r=>r[key]).sort((a,b)=>a-b)
  return v[Math.ceil(q*v.length)-1]
}
const q95 = (rows,key,digits=3) => fmt(quantile(rows,key,.95),digits)
const select = (rows,g) => rows.filter(r=>r.group===g)

function load(name){
  // The C++ writer emits one unquoted group key followed by numeric or empty cells.
  const csv = fs.readFileSync(file(name+'.csv'),'utf8').trimEnd()
  const [head,...lines] = csv.split(/\r?\n/)
  const keys = head.split(',')
  const size = name==='holdout' ? 64 : 8
  const seeds = new Set(), ids = new Set()
  const rows = lines.map((line,i)=>{
    const fields=line.split(',')
    const where=name+'.csv line '+(i+2)
    assert.equal(fields.length,keys.length,where+' incomplete row')
    const r=Object.fromEntries(keys.map((key,j)=>[key,j===0?fields[j]:fields[j]===''?null:Number(fields[j])]))
    assert(Object.hasOwn(groups,r.group),where+' unknown scenario')
    for(const k of required)assert(Number.isFinite(r[k]),where+' invalid '+k)
    for(const k of ['id','part','truth','tp','fp','hits','miss','seed'])
      assert(Number.isInteger(r[k])&&r[k]>=0,where+' invalid '+k)
    const id=r.group+'/'+r.id
    assert(r.id<size&&!ids.has(id)&&!seeds.has(r.seed),where+' repeated or invalid ID')
    ids.add(id);seeds.add(r.seed)
    assert(r.ms>=0&&r.part<8,where+' invalid timing or family')
    assert.equal(r.truth,negative.has(r.group)?0:r.group==='two'?2:1,where+' ground truth')
    assert.equal(r.tp+r.miss,r.truth,where+' truth count')
    assert.equal(r.tp+r.fp,r.hits,where+' detection count')
    if(r.tp){
      for(const [k,max] of [['dxypx',2],['angledeg',3],['scalePct',5]])
        assert(r[k]>=0&&r[k]<=max,where+' inconsistent '+k)
    }else assert(r.dxypx===-1&&r.angledeg===-1&&r.scalePct===-1,where+' errors without hit')
    if(name==='holdout'){
      assert.equal(r.error,0,where+' matcher exception or stale CSV')
      for(const [prefix,n] of [['gt',r.truth],['pred',r.hits]]){
        for(let j=1;j<=n;j++)for(const field of ['X','Y','Angle','Scale'])
          assert(Number.isFinite(r[prefix+j+field]),where+' missing pose')
      }
    }
    return r
  })
  for(const g of Object.keys(groups)){
    const subset=select(rows,g)
    assert.equal(subset.length,size,'Missing or partial '+name+' group '+g)
    if(name==='holdout')for(let i=0;i<8;i++)
      assert.equal(subset.filter(r=>r.part===i).length,size/8,'Unbalanced family '+i+' in '+g)
  }
  return {rows,seeds,csv}
}

function stats(rows){
  const ok=rows.filter(r=>r.tp>0)
  const tp=sum(rows,'tp'),fp=sum(rows,'fp'),truth=sum(rows,'truth')
  const fast=rows.filter(r=>r.ms<=100).length
  return {n:rows.length,truth,tp,fp,miss:truth-tp,fast,recall:rate(tp,truth),
    precision:rate(tp,tp+fp),center:q95(ok,'dxypx'),angle:q95(ok,'angledeg'),
    scale:q95(ok,'scalePct'),p50:fmt(quantile(rows,'ms',.5)),p95:q95(rows,'ms',1),
    max:fmt(quantile(rows,'ms',1)),perfect:rows.filter(r=>r.truth===r.tp&&!r.fp&&!r.error).length}
}
function table(head,items){
  return [head,head.map((_,i)=>i?'---:':'---'),...items].map(a=>'| '+a.join(' | ')+' |').join('\n')
}
function report(test,dev){
  const rows=test.rows,s=stats(rows)
  const pos=rows.filter(r=>r.truth>0),neg=rows.filter(r=>!r.truth)
  const hard=select(rows,'near'),other=neg.filter(r=>r.group!=='near')
  const accepts=a=>rate(a.filter(r=>r.fp>0).length,a.length)
  const metrics=table(['场景','帧','正确目标 / 真值','误检数','漏检数','P50 ms','P95 ms','≤100 ms 的帧','中心 P95 px','角度 P95 °','尺度 P95 百分点'],
    Object.entries(groups).map(([id,label])=>{
      const q=stats(select(rows,id))
      return [label,q.n,q.recall,q.fp,q.miss,q.p50,q.p95,pct(q.fast,q.n),q.center,q.angle,['scale','mixed'].includes(id)?q.scale:'—']
    }))
  const worst=Object.entries(groups).filter(([g])=>!negative.has(g)).map(([g,label])=>({label,...stats(select(rows,g))}))
    .sort((a,b)=>a.tp/a.truth-b.tp/b.truth)[0]
  const late=rows.filter(r=>r.ms>100)
  const failed=rows.filter(r=>r.fp||r.miss||r.error)
  const examples=[]
  for(const [group,name] of Object.entries(groups)){
    const subset=select(failed,group)
    if(!subset.length)continue
    const r=subset.sort((a,b)=>b.miss-a.miss||b.fp-a.fp||b.ms-a.ms)[0]
    examples.push([name,r.id,r.seed,r.part,r.truth,r.tp,r.fp,r.miss,fmt(r.ms)])
  }
  const nFastCorrect=rows.filter(r=>r.ms<=100&&r.tp===r.truth&&!r.fp&&!r.error).length
  const headline=dev?'开发集预览':'留出集'
  const conditions=rows[0].threshold??.65
  const sections=[
    '# VisionLab 形状匹配 · '+headline,
    '这次 C++ 测试使用 '+s.n+' 张程序生成的灰度图，覆盖 18 组场景。含目标的 '+pos.length+' 张图中，共有 '+s.truth+' 个目标，正确检出 '+s.tp+' 个。误检共 '+s.fp+' 次，其中 '+sum(neg,'fp')+' 次出现在无目标图中。',
    '**100 ms 内全对的帧占 '+rate(nFastCorrect,s.n)+'。** 单帧搜索耗时中位数为 '+s.p50+' ms，P95 为 '+s.p95+' ms，最慢 '+s.max+' ms。共有 '+late.length+' 帧超过 100 ms，'+failed.length+' 帧出现漏检或误检。',
    '多数图片为 384 × 288，只有大图组为 1280 × 720。各组单独改变参数，不能据此推断同时开启全角度、大尺度、极性翻转和多目标时的速度。这里没有产线数据，也未与 HALCON 在同一机器上对照测试。',
    '## 检出和拒绝能力',
    table(['指标','数量与比例'],[
      ['目标召回率',s.recall],['返回结果精确率',s.precision],
      ['所有目标及位姿都正确且无误报的帧',rate(s.perfect,s.n)],
      ['负样本误接受率',accepts(neg)],['其中，杂波和异类零件',accepts(other)],
      ['其中，局部改动的近似零件',accepts(hard)]]),
    '近似零件组在原型上添加缺口或修改孔位。这里只要返回位置就记为误接受。若相似外形仍可用于定位，判断零件是否合格还需要检查局部结构。正样本中召回率最低的是「'+worst.label+'」组，正确检出 '+worst.recall+'。',
    '## 逐场景表现',
    metrics,
    '各项 P95 取升序排列后第 ⌈0.95 × N⌉ 个样本。误差只统计有正确检出的帧，同一帧有多个正确结果时取各项最大误差。漏检、误检未计入误差分位数，表中横线表示该项无样本或未开放尺度搜索。',
    '## 结果判定与耗时口径',
    '- 每个预测与尚未占用的最近真值比较。中心欧氏距离不超过 2 px、角度环形误差不超过 3°、尺度绝对差不超过 0.05 时才算命中。错误位姿可能同时产生一次漏检和一次误检。',
    '- 默认最低分 '+fmt(conditions,2)+'、角度 ±30°、固定尺度、保留极性、最多一个目标。旋转组放宽至 ±180°，尺度组和混合组放宽至 0.75–1.25 倍，反相组允许极性反转，双目标组最多返回两个目标。',
    '- 遮挡条宽度按模板宽计算，实际遮挡的边缘比例因形状和角度而异。混合组叠加亮度变化、噪声、模糊、背景干扰、局部遮挡和尺度变化。',
    '- 先用首帧预热一次，随后每张图调用一次 vl::search。统计涵盖该调用中的模型处理、搜索和细化，不含合成图像、文件读取、界面绘制。系统调度及 CPU 负载会影响耗时。',
    dev?'本页只用于检查开发集，不作为留出集结论。':'开发集和留出集使用不同种子，但共享轮廓族和合成规则。留出集只检验这一生成分布下的泛化能力。'
  ]
  if(examples.length)sections.push(
    '## 复查失败样本',
    '每个有错误的场景各列一帧。使用 CSV 的 group 和 id 查表，可按 seed 在相同工具链重建。',
    table(['场景','id','seed','轮廓','真值数','命中','误检','漏检','ms'],examples)
  )
  sections.push(
    '## 示例与复现',
    '每组展示第 0 张图。绿色方框表示模型返回的位姿，包含误检。',
    '![各组样本和匹配框](./'+headlineFile(dev)+'-examples.png)',
    '[逐帧测试记录](./'+headlineFile(dev)+'.csv)',
    dev?'开发集预览写入 build/report-dev。':
      '从 Windows 项目目录按顺序运行下列命令。开发集用于调参，参数确定后再测留出集。脚本和编译环境见 [测试入口](../run-suite.cmd) 与 [项目说明](../../README.md)。',
    dev?'':'```powershell\n.\\tests\\run-suite.cmd dev\n.\\tests\\run-suite.cmd holdout\nnode tests/report.cjs\n```',
    'CSV 中 gt1、gt2 和 pred1、pred2 分别记录真值和预测。原点是图像左上角像素中心，角度单位为度且顺时针为正。scalePct 为尺度差乘 100。没有正确结果时三项误差均为 -1。minScore 是本帧已返回结果的最低分，threshold 为搜索门槛。'
  )
  return sections.filter(Boolean).join('\n\n')+'\n'
}

function headlineFile(dev){return dev?'dev':'holdout'}
function main(){
  assert(process.argv.length===2||(process.argv.length===3&&process.argv[2]==='--dev'),
    'Run node tests/report.cjs [--dev]')
  const preview=process.argv[2]==='--dev'
  const dev=load('dev')
  const test=preview?dev:load('holdout')
  if(!preview)for(const seed of test.seeds)assert(!dev.seeds.has(seed),'dev / holdout seed overlap')
  const name=headlineFile(preview)
  const image=fs.readFileSync(file(name+'-examples.png'))
  assert.equal(image.subarray(0,8).toString('hex'),'89504e470d0a1a0a','Missing or malformed example image')
  const dir=preview?file('report-dev'):path.join(__dirname,'results')
  const doc=report(test,preview)
  fs.mkdirSync(dir,{recursive:true})
  fs.writeFileSync(path.join(dir,name+'.csv'),test.csv+'\n')
  fs.writeFileSync(path.join(dir,name+'-examples.png'),image)
  fs.writeFileSync(path.join(dir,'shape-report.md'),doc)
  console.log('Report',path.join(dir,'shape-report.md'),stats(test.rows))
}
if(require.main===module)main()
module.exports={load,stats,report}
