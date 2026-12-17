import {avatar,esc,icon,order,tag,statusText,stars,link,empty,field,metric,money,sum,time,byId,average,pages,stages,nextStep,batchNo,ticketNo,callbackState} from './ui.js'
import {showColumns,showDetail,showMetrics,teamDetail} from './shows.js'

const text=v=>esc(v)||'—'
const score=n=>n?n.toFixed(1):''
const who=(name,id)=>`<div class="who">${avatar(name,id)}${esc(name)}</div>`
const short=v=>`<div class="cut" title="${esc(v)}">${text(v)}</div>`
const tabs={
  shows:{all:'全部场次',awaiting:'待登记',planned:'未开演',teams:'戏班口碑'},
  tickets:{all:'全部',open:'未结',urgent:'已超时',...stages,member:'会员反馈',callback:'待回访'},
  requests:{pending:'待审批',approved:'已通过',rejected:'已驳回',all:'全部申请'},
  inventory:{inventory:'物资库存',low:'库存预警',replenish:'补货建议',movements:'出入库流水'},
  aging:{all:'在库批次',stale:'积压 ≥ 90 天',year:'满一年',recent:'不足 30 天',mid:'30 至 89 天'},
  repairs:{workers:'外协人员',repairs:'维修记录'}
}
export const firstTab=page=>Object.keys(tabs[page])[0]
const batchValue=b=>Math.round(b.unit_price*100)*b.remaining/100
const aged=(b,tab)=>({all:true,stale:b.age_days>=90,year:b.age_days>=365,recent:b.age_days<30,mid:b.age_days>=30&&b.age_days<90})[tab]
const skills=w=>w.skills.join('、')
const days=m=>m.forecast.days_left==null?'无出库记录':m.forecast.days_left+' 天'
const suggest=m=>m.forecast.suggested_qty?`<b class="orange">补 ${m.forecast.suggested_qty} ${esc(m.unit)}</b>`:'暂无需补货'
const instructions={
  inventory:'近 30 天实际出库量 ÷ 30 估算日均消耗。建议补足未来 14 天需求及预警库存，未计入在途采购或待审批申请。',
  aging:'仅统计有结余的入库批次。库龄从入库日按自然日计算，满 90 天建议优先领用，满一年请核查实物并评估调拨。',
  tickets:'维保员在手机登记派单、接单、上门、完工与结款。每阶段 24 小时未推进提醒，预约更晚按预约时间提醒。'
}

function summary(page,d){
  if(page==='shows')return showMetrics(d)
  const approved=d.requests.filter(r=>r.status==='approved')
  const durations=d.requests.filter(r=>r.decided_at).map(r=>(Date.parse(r.decided_at.replace(' ','T'))-Date.parse(r.created_at.replace(' ','T')))/60000)
  const avg=durations.length?Math.round(durations.reduce((v,n)=>v+n,0)/durations.length):null
  const values={
    requests:[['申请总数',d.requests.length],['待审批',d.pending.length],['已通过',approved.length],['平均审批用时',avg===null?'—':avg<1?'不足 1 分钟':avg+' 分钟']],
    inventory:[['物资种类',d.materials.length],['库存预警',d.low.length],['建议补货',d.replenish.length+' 种'],['在库金额',money(sum(d.materials,'stock_value'))]],
    repairs:[['外协人数',d.people.length],['完成维修',d.repairs.length],['累计维修费用',money(sum(d.repairs,'cost'))],['综合均分',score(average(d.reviews))||'—']],
    aging:[['在库批次',d.onHand.length],['积压批次',d.stale.length],['其中满一年',d.onHand.filter(b=>aged(b,'year')).length],['积压金额',money(d.staleValue)]],
    tickets:[['未结工单',d.open.length],['超时待办',d.urgent.length],['完工待跟款',d.toPay.length],['待核对金额',money(sum(d.toPay,'cost'))]]
  }
  return values[page].map(v=>metric(...v)).join('')
}

// 每列由表头、导出/检索值、可选的显示模板组成。导出始终使用当前筛选的完整结果。
function columns(d,page,tab){
  if(page==='shows')return showColumns(d,tab)
  const timeCol=['时间',r=>r.created_at,r=>time(r.created_at)]
  const status=['状态',r=>statusText[r.status],r=>tag(r.status)]
  const worker=r=>byId(d.workers,r.worker_id)
  const mat=r=>d.material(r.material_id)
  if(page==='tickets'){
    const rows=({all:d.tickets,urgent:d.urgent,open:d.open,member:d.members,callback:d.callbacks})[tab]||d.tickets.filter(t=>t.status===tab)
    const late=t=>d.due.get(t.id)?.level==='urgent'
    return ['ticket',rows,'单号、报修人、位置、问题',[
      ['工单号',ticketNo,t=>ticketNo(t)+(t.source==='member'?'<small class="blue">会员 · '+callbackState(t)+'</small>':'')],['报修事项',t=>t.title,t=>short(t.title)+'<small class="cut">'+esc(t.location)+'</small>'],
      ['位置',t=>t.location,false],['报修人',t=>t.reporter_name],['维保员',t=>t.owner_name],status,
      ['跟进时间',t=>d.due.get(t.id)?.due_at,t=>t.status==='closed'?'—':`<span class="${late(t)?'orange':''}">${time(d.due.get(t.id)?.due_at)}${late(t)?'<small>已超时</small>':''}</span>`],
      ['维修费用',t=>t.cost,t=>t.cost==null?'—':money(t.cost)],
      ['类别',t=>t.category,false],['描述',t=>t.description,false],['报修时间',t=>t.created_at,false],
      ['来源',t=>t.source==='member'?'会员反馈':'员工发现',false],['会员回访',callbackState,false],['回访时间',t=>t.callback?.created_at,false],
      ['内部单号',t=>t.external_no,false],['维修人员',t=>worker(t)?.name,false],['维修方案',t=>t.plan,false],
      ['预约时间',t=>t.scheduled_at,false],['到场时间',t=>t.arrived_at,false],['完工时间',t=>t.completed_at,false],
      ['结清时间',t=>t.closed_at,false],['结款记录',t=>t.finance_note,false],['当前超时',t=>late(t)?'是':'否',false],
      ['跟进记录',t=>t.events.filter(e=>e.action==='follow').map(e=>e.created_at+' '+e.note).join(' / '),false]
    ],r=>r.category]
  }
  if(page==='aging')return ['batch',d.onHand.filter(b=>aged(b,tab)),'物资、批次号、经办人',[
    ['入库批次',b=>batchNo(b.id)],['物资名称',b=>mat(b).name],['入库日期',b=>b.created_at.slice(0,10)],
    ['库龄（天）',b=>b.age_days,b=>`<b class="${b.age_days>=90?'orange':'blue'}">${b.age_days} 天</b>`],
    ['批次结余',b=>b.remaining,b=>b.remaining+' '+esc(mat(b).unit)],['单价',b=>b.unit_price,b=>money(b.unit_price)],
    ['结余金额',batchValue,b=>money(batchValue(b))],['入库数量',b=>b.qty,false],['单位',b=>mat(b).unit,false],['经办人',b=>b.user_name,false]
  ],b=>mat(b).category]
  if(page==='requests')return ['request',d.requests.filter(r=>tab==='all'||r.status===tab),'申请人、单号、用途、物资',[
    ['申请单号',order],['申请人',r=>r.user_name,r=>who(r.user_name,r.user_id)],['领用物资',d.itemText,r=>short(d.itemText(r))],
    ['用途',r=>r.purpose,r=>short(r.purpose)],['提交时间',...timeCol.slice(1)],status,
    ['部门',r=>r.department,false],['审批人',r=>r.decided_by,false],['审批时间',r=>r.decided_at,false],['意见',r=>r.comment,false]
  ]]
  if(tab==='movements')return ['movement',d.movements,'物资、经办人、出入库事由',[
    timeCol,['物资名称',r=>mat(r).name],['类型',r=>r.delta>0?'入库':'出库',r=>tag(r.delta>0?'in':'out')],
    ['变动量',r=>r.delta,r=>`<b class="${r.delta>0?'blue':'orange'}">${r.delta>0?'+':''}${r.delta} ${esc(mat(r).unit)}</b>`],
    ['金额',r=>r.amount,r=>money(r.amount)],['经办人',r=>r.user_name],['事由',r=>r.note,r=>short(r.note)],['单位',r=>mat(r).unit,false]
  ],r=>r.delta>0?'入库':'出库']
  if(page==='inventory'){
    const rows=tab==='low'?d.low:tab==='replenish'?d.replenish:d.materials
    return ['material',rows,'物资名称或分类',[
      ['物资名称',m=>m.name],['分类',m=>m.category],['当前库存',m=>m.stock,m=>`<b class="${m.stock<=m.threshold?'orange':''}">${m.stock} ${esc(m.unit)}</b>`],
      ['预警线',m=>m.threshold],['近30天领用',m=>m.forecast.used_30],['预计可用',days],['建议补货量',m=>m.forecast.suggested_qty,suggest],
      ['在库金额',m=>m.stock_value,m=>money(m.stock_value)],['单位',m=>m.unit,false],['最近出库',m=>m.last_out_at,false],
      ['最近入库单价',m=>m.unit_price,false],['最长库龄',m=>m.oldest_days,false],['积压量',m=>m.stale_qty,false],['有领用的天数',m=>m.forecast.active_days,false]
    ],r=>r.category]
  }
  if(tab==='workers')return ['worker',d.people,'姓名、电话、专长',[
    ['维修人员',w=>w.name,w=>who(w.name,w.id)],['技能',skills],['联系电话',w=>w.phone],['维修次数',w=>w.events.length],
    ['评价数',w=>w.scores.length],['综合分',w=>score(w.avg),w=>stars(w.avg)],['专长',w=>w.note,false]
  ],r=>r.skills]
  const rate=r=>average(d.ratings('repair',[r]))
  return ['repair',d.repairs,'维修事项、人员、场地',[
    ['日期',r=>r.date],['维修事项',r=>r.title],['维修人员',r=>worker(r).name],['分类',r=>r.category],['场地',r=>r.location],
    ['费用',r=>r.cost,r=>money(r.cost)],['综合分',r=>score(rate(r)),r=>stars(rate(r))],['完工记录',r=>r.note,false],['登记人',r=>r.user_name,false]
  ],r=>r.category]
}
export function records(d,s,exporting=false){
  const {page,tab,query,filter}=s
  const [view,list,hint,cols,getCategory]=columns(d,page,tab)
  const rows=list.filter(r=>(!filter||[getCategory?.(r)].flat().includes(filter))&&(!query||cols.some(([,val])=>String(val(r)??'').toLowerCase().includes(query.trim().toLowerCase()))))
  if(exporting)return [pages[page][0]+'-'+tabs[page][tab],[cols.map(c=>c[0]),...rows.map(r=>cols.map(c=>c[1](r)))]]
  const choices=getCategory?[...new Set(list.flatMap(getCategory))]:[]
  const available=cols.filter(c=>c[2]!==false)
  const size=10,last=Math.max(1,Math.ceil(rows.length/size))
  const explainer=page==='shows'?(tab==='teams'?
    '按各场纸票汇总后的平均星级排序，同分时票多者在前，无票不排名。样本较少时请结合场次和员工评价判断。':
    '管理员在手机端新建场次，工作人员开演后登记现场服务、收费和纸票。观众与员工评分分开统计。'):instructions[page]
  s.num=Math.min(s.num,last)
  const start=(s.num-1)*size
  return `<div class="title"><h1>${pages[page][0]}</h1><button class="btn" data-action="download" ${rows.length?'':'disabled'}>${icon('Download',16)}导出 CSV</button></div>
    <div class="panel summary">${summary(page,d)}</div>
    <section class="panel records">
      <header class="filters">
        <div class="tabs">${Object.entries(tabs[page]).map(([k,v])=>`<button data-tab="${k}" class="${k===tab?'on':''}">${v}</button>`).join('')}</div>
        <div class="controls">${getCategory?`<select aria-label="筛选分类" id="filter"><option value="">全部${tab==='movements'?'类型':'分类'}</option>${choices.map(o=>`<option ${filter===o?'selected':''}>${esc(o)}</option>`).join('')}</select>`:''}
        <label class="search">${icon('Search',16)}<input type="search" id="query" placeholder="${hint}" value="${esc(query)}"></label></div>
      </header>
      ${explainer?`<div class="explainer">${icon('CircleHelp',15)} ${explainer}</div>`:''}
      <div class="table-wrap"><table><thead><tr>${available.map(c=>`<th>${c[0]}</th>`).join('')}<th>操作</th></tr></thead>
      <tbody>${rows.slice(start,start+size).map(r=>`<tr data-view="${view}" data-id="${r.id}">
        ${available.map(([,val,show])=>`<td>${show?show(r):short(val(r))}</td>`).join('')}
        <td>${link('view',view,r.id,view==='request'&&r.status==='pending'?'审批':'详情')}</td></tr>`).join('')}</tbody></table></div>
      ${rows.length?'':empty(page==='shows'&&!d.shows?.length?'请管理员在手机端新建演出场次':undefined)}<footer><span>共 ${rows.length} 条</span>
        <button class="btn" aria-label="上一页" data-num="${s.num-1}" ${s.num===1?'disabled':''}>${icon('ChevronLeft',16)}</button>
        ${s.num} / ${last}<button class="btn" aria-label="下一页" data-num="${s.num+1}" ${s.num===last?'disabled':''}>${icon('ChevronRight',16)}</button>
      </footer></section>`
}

const details=pairs=>`<div class="details">${pairs.map(pair=>field(...pair)).join('')}</div>`
const ref=(kind,id,title,note='')=>`<button class="item detail-link" data-view="${kind}" data-id="${id}"><span class="grow">${esc(title)}<small>${esc(note)}</small></span>${icon('ChevronRight',15)}</button>`

function ratingBox(reviews){
  if(!reviews.length)return '<h3>评价记录</h3>'+empty('暂未收到评价')
  const labels=['综合','专业程度','维修效果','沟通能力']
  return `<h3>评价记录 <small>共 ${reviews.length} 条</small></h3><div class="rating-grid">${labels.map((label,i)=>metric(label,stars(average(reviews,i)))).join('')}</div>
  ${reviews.map(r=>`<article><div class="who">${avatar(r.user_name,r.user_id)}${esc(r.user_name)} ${stars(r.scores[0])}<small>${time(r.created_at)}</small></div>
    <p>${esc(r.comment)||'未填写文字评价'}</p><small>${r.scores.slice(1).map((n,i)=>labels[i+1]+' '+n).join('　')}</small></article>`).join('')}`
}

const actions={report:'现场报修',dispatch:'提交派单',accept:'确认接单',arrive:'上门维修',complete:'完工验收',settle:'确认结清',follow:'催办跟进',callback:'会员回访'}
const photo=(label,id)=>id?`<button class="photo" data-view="photo" data-id="${id}"><img data-src="${id}" alt="${label}"><span>${label} ↗</span></button>`:''
const batchRef=(d,b)=>ref('batch',b.id,batchNo(b.id)+' · 余 '+b.remaining+' '+d.material(b.material_id).unit+' · '+money(batchValue(b)),time(b.created_at)+' 入库 · 库龄 '+b.age_days+' 天')

function ticketView(d,t){
  const w=byId(d.workers,t.worker_id),due=d.due.get(t.id),late=due?.level==='urgent'
  const info=[['报修位置',esc(t.location)],['报修人',esc(t.reporter_name)+'　'+time(t.created_at)],['维修类别',esc(t.category)],['故障描述',text(t.description)],['维保员',esc(t.owner_name)]]
  if(t.source==='member'){
    const reply=t.callback
    info.unshift(['会员反馈',reply?`已回访 · ${esc(reply.user_name)}　${time(reply.created_at)}\n${esc(reply.note)}`:callbackState(t)+' · 由原报修人在手机端登记，独立于结款'])
  }
  if(t.external_no)info.push(['内部单号',esc(t.external_no)])
  if(w)info.push([t.completed_at?'实际维修人':'接单人',link('view','worker',w.id,esc(w.name))],['维修方案',text(t.plan)],['预约时间',time(t.scheduled_at)])
  if(t.arrived_at)info.push(['到场时间',time(t.arrived_at)])
  if(t.completed_at)info.push(['完工时间',time(t.completed_at)],['维修费用',money(t.cost)])
  if(t.closed_at)info.push(['结清时间',time(t.closed_at)],['财务结果',text(t.finance_note)])
  return [t.title,`<div class="subhead">${ticketNo(t)} ${tag(t.status)}${link('action','print','','打印工单')}</div>
    ${due?`<div class="notice ${late?'warn':''}"><b>${late?'已超时':'下次提醒'} · ${time(due.due_at)}</b><div>${nextStep[t.status]}</div></div>`:''}
    ${details(info)}
    <div class="photos">${photo('故障现场',t.photo_id)}${photo('完工验收',t.done_photo_id)}</div>
    <h3>处理记录 <small>共 ${t.events.length} 条</small></h3>
    <ol class="timeline">${t.events.map(e=>`<li><b>${actions[e.action]||'跟进'}</b><small>${time(e.created_at)}　${esc(e.user_name)}</small><p>${esc(e.note)}</p></li>`).join('')}</ol>
    ${t.repair_id?ref('repair',t.repair_id,'查看维修记录和评价'):''}`]
}

export function detail(d,kind,id){
  const get=list=>byId(list,id)
  if(kind==='show')return showDetail(get(d.shows))
  if(kind==='team')return teamDetail(d,get(d.shows).team)
  const moves=list=>list.map(m=>ref('movement',m.id,(m.delta>0?'+':'')+m.delta+' '+d.material(m.material_id).unit+' · '+m.note,m.user_name+'　'+time(m.created_at))).join('')
  if(kind==='ticket')return ticketView(d,get(d.tickets))
  if(kind==='photo')return ['查看照片',`<img class="photo-full" data-src="${id}" alt="照片">`]
  if(kind==='request'){
    const r=get(d.requests),todo=r.status==='pending'
    const blocked=r.items.some(i=>i.qty>d.material(i.material_id).stock)
    return [todo?'领用审批':'申请详情',`<div class="subhead">${order(r)}${tag(r.status)}</div>
      ${details([['申请人',who(r.user_name,r.user_id)+' '+esc(r.department)],['提交时间',time(r.created_at)],['领用用途',text(r.purpose)]])}
      <h3>领用清单</h3><div class="list">${r.items.map(i=>{
        const m=d.material(i.material_id)
        return `<div class="item">${icon('Package')}<span class="grow">${esc(m.name)}
          <small class="${todo&&m.stock<i.qty?'orange':''}">现有 ${m.stock} ${esc(m.unit)} ${todo?' · '+(m.stock<i.qty?'库存不足':('通过后剩 '+(m.stock-i.qty)+' '+esc(m.unit))):''}</small></span>
          <b>× ${i.qty} ${esc(m.unit)}</b></div>`
      }).join('')}</div>
      ${todo?`<h3><label for="comment">审批意见</label></h3><textarea id="comment" maxlength="500" rows="3" placeholder="驳回时请说明原因"></textarea>
      <div class="error" role="alert">${blocked?'库存不足，请先在移动端补货入库，或驳回申请。':''}</div>
      <footer><button data-decision="rejected" data-id="${id}" class="btn danger">驳回</button>
      <button data-decision="approved" data-id="${id}" class="btn primary" ${blocked?'disabled':''}>${icon('Check',17)}同意并出库</button></footer>`:
      '<h3>审批记录</h3>'+details([['审批人',esc(r.decided_by)],['处理时间',time(r.decided_at)],['审批意见',text(r.comment)]])+moves(d.movements.filter(o=>o.request_id===r.id))}`]
  }
  if(kind==='material'){
    const m=get(d.materials),f=m.forecast,u=esc(m.unit),held=d.onHand.filter(b=>b.material_id===m.id)
    const hint=f.used_30?`近 30 天有 ${f.active_days} 天出库，共领用 ${f.used_30} ${u}，按日均 ${(f.used_30/30).toFixed(2)} ${u} 估算。${f.active_days<3?'出库天数较少，请核对近期活动计划。':''}`:'近 30 天无出库记录，暂无消耗预测，仅按预警线补足。'
    return [m.name,details([['分类',text(m.category)],['当前库存',m.stock+' '+u+'　'+tag(m.stock<=m.threshold?'low':'ok')],['预警线',m.threshold+' '+u],['在库金额',money(m.stock_value)],['最近领用',time(m.last_out_at)],['积压量',m.stale_qty+' '+u]])+
      `<h3>补货建议</h3><div class="notice"><b>${suggest(m)}${f.days_left==null?'':' · 预计可用 '+days(m)}</b><p>${hint}</p><p>建议量按 14 天预计用量加预警线，减去现有库存，向上取整。</p></div>
      <h3>在库批次 · 先进先出</h3>${held.map(b=>batchRef(d,b)).join('')||empty('暂无结余')}
      <h3>出入库记录</h3>${moves(d.movements.filter(o=>o.material_id===m.id))||empty()}`]
  }
  if(kind==='batch'){
    const b=get(d.batches),m=d.material(b.material_id),u=esc(m.unit)
    return [batchNo(b.id)+' · '+m.name,details([['入库时间',time(b.created_at)],['经办人',text(b.user_name)],['入库数量',b.qty+' '+u],
      ['单价',money(b.unit_price)],['入库金额',money(b.total)],['批次结余',b.remaining+' '+u+' · '+money(batchValue(b))],['当前库龄',b.remaining?b.age_days+' 天':'已出清'],['入库说明',text(b.note)]])+
      `<div class="photos">${photo('入库凭证',b.photo_id)}</div>`+ref('material',m.id,'查看物资库存与补货建议')+
      '<h3>本批次出库记录</h3>'+(d.movements.flatMap(o=>o.allocations.filter(a=>a.batch_id===b.id).map(a=>ref('movement',o.id,'领用 '+a.qty+' '+m.unit+' · '+o.note,time(o.created_at)))).join('')||empty('暂无领用记录'))]
  }
  if(kind==='movement'){
    const m=get(d.movements),mat=d.material(m.material_id)
    const parts=m.allocations.map(a=>ref('batch',a.batch_id,batchNo(a.batch_id)+' · 扣减 '+a.qty+' '+mat.unit,'单价 '+money(byId(d.batches,a.batch_id).unit_price))).join('')
    return ['出入库明细',details([['物资',text(mat.name)],['变动量',tag(m.delta>0?'in':'out')+'　'+Math.abs(m.delta)+' '+esc(mat.unit)],[m.delta>0?'入库金额':'出库成本',money(m.amount)],['经办人',text(m.user_name)],['登记时间',time(m.created_at)],['事由',text(m.note)]])+
      (m.batch_id?ref('batch',m.batch_id,'查看批次与入库凭证',batchNo(m.batch_id)):'')+(parts?'<h3>先入先出扣减明细</h3>'+parts:'')+
      (m.request_id?ref('request',m.request_id,'查看关联领用单',order(byId(d.requests,m.request_id))):'')]
  }
  if(kind==='worker'){
    const p=get(d.people)
    return [p.name,details([['维修技能',text(skills(p))],['联系电话',text(p.phone)],['人员备注',text(p.note)]])+
      '<h3>合作记录</h3>'+(p.events.map(e=>ref('repair',e.id,e.title,e.date+'　'+e.location)).join('')||empty())+ratingBox(p.scores)]
  }
  if(kind==='repair'){
    const r=get(d.repairs),w=byId(d.workers,r.worker_id)
    return [r.title,details([['维修日期',r.date],['维修场地',text(r.location)],['维修费用',money(r.cost)],['完工记录',text(r.note)],['登记人',text(r.user_name)]])+ref('worker',w.id,w.name,skills(w)+' · 查看外协档案')+
      (r.ticket_id?ref('ticket',r.ticket_id,'查看原始工单和验收照片'):'')+ratingBox(d.ratings('repair',[r]))]
  }
}
