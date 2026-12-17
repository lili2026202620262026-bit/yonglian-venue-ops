export const $ = (s,root=document)=>root.querySelector(s)
export const esc = s=> String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
export const icon = (name,size=18)=>`<svg class="ico" aria-hidden="true" width="${size}" height="${size}"><use href="./vendor/icons.svg#${name}"/></svg>`
export const avatar = (name,id=0)=>`<span class="avatar tint${id%5}">${esc(name.slice(0,1))}</span>`
export const fmtDate = (d=new Date())=>[d.getFullYear(),d.getMonth()+1,d.getDate()].map(n=>String(n).padStart(2,'0')).join('-')
export const time = s=> s?.slice(0,16)??'—'
export const money = n=>'¥'+Number(n).toLocaleString('zh-CN',{maximumFractionDigits:2})
export const order = r=>'LY'+r.created_at.slice(2,10).replaceAll('-','')+String(r.id).padStart(4,'0')
export const ticketNo = t=>'WX'+String(t.id).padStart(5,'0')
export const batchNo = id=>'RK'+String(id).padStart(5,'0')
export const stages={reported:'待提交',dispatched:'待接单',accepted:'待上门',onsite:'维修中',completed:'待跟款',closed:'已结清'}
export const callbackState=t=>t.source!=='member'?'':t.callback?'已回访':['completed','closed'].includes(t.status)?'待回访':'完工后回访'
export const nextStep={reported:'提交内部派单系统并登记单号',dispatched:'联系外协，确认接单、方案和时间',accepted:'核实上门情况，未到场请催办',onsite:'现场验收并上传完工照片',completed:'跟进财务，确认结清后登记结果',closed:'已记录财务结清结果'}
export const statusText = {pending:'待审批',approved:'已通过',rejected:'已驳回',low:'库存预警',ok:'正常',in:'入库',out:'出库',stale:'积压',...stages}
export const tag = s=>`<span class="tag ${s}">${statusText[s]}</span>`
export const stars = n=>n?`<span class="stars">${icon('Star',15)} ${n.toFixed(1)}</span>`:'<span class="muted">暂无评价</span>'
export const link = (what,key,id,text)=>`<button class="link" data-${what}="${key}" data-id="${id}">${text}</button>`
export const more = (key,id='')=>link('go',key,id,'查看全部'+icon('ChevronRight',14))
export const empty = msg=>`<div class="empty">${icon('Inbox',35)}${msg||'暂无匹配记录'}</div>`
export const sum = (rows,key)=>rows.reduce((n,r)=>n+r[key],0)
export const average = (reviews,i=0)=>reviews.length?reviews.reduce((n,r)=>n+r.scores[i],0)/reviews.length:0
export const byId = (list,id)=>list.find(e=>e.id===Number(id))
export const metric = (label,value)=>`<div class="metric"><span>${label}</span><strong>${value}</strong></div>`
export const field = (label,value)=>`<div class="field"><span>${label}</span><div>${value||'—'}</div></div>`
export function prepare(data){
  const {requests,materials,workers,tickets,repairs,reviews,batches,reminders}=data
  const material = id=>byId(materials,id)
  const itemText = r=>r.items.map(i=>material(i.material_id).name+' × '+i.qty+material(i.material_id).unit).join('、')
  const ratings = (type,events)=>{
    const ids=new Set(events.map(e=>e.id))
    return reviews.filter(r=>r.type===type&&ids.has(r.target_id))
  }
  function profile(obj,type,events){
    const scores=ratings(type,events)
    return {...obj,events,scores,avg:average(scores)}
  }
  const rank=(a,b)=>b.avg-a.avg||b.scores.length-a.scores.length
  const people=workers.map(w=>profile(w,'repair',repairs.filter(r=>r.worker_id===w.id))).sort(rank)
  const due=new Map(reminders.filter(r=>r.type==='ticket').map(r=>[r.target_id,r]))
  const open=tickets.filter(t=>t.status!=='closed')
  const urgent=open.filter(t=>due.get(t.id)?.level==='urgent')
  const onHand=batches.filter(b=>b.remaining>0).sort((a,b)=>b.age_days-a.age_days)
  const stale=onHand.filter(b=>b.age_days>=90)
  const staleValue=stale.reduce((n,b)=>n+b.remaining*b.unit_price,0)
  const replenish=materials.filter(m=>m.forecast?.suggested_qty>0)
    .sort((a,b)=>(a.forecast.days_left??Infinity)-(b.forecast.days_left??Infinity))
  const members=tickets.filter(t=>t.source==='member')
  const callbacks=members.filter(t=>callbackState(t)==='待回访').sort((a,b)=>a.completed_at.localeCompare(b.completed_at))
  return {...data,staleValue,replenish,material,itemText,ratings,people,due,urgent,open,onHand,stale,members,callbacks,
    toPay:open.filter(t=>t.status==='completed'),
    pending:requests.filter(r=>r.status==='pending'),
    low:materials.filter(m=>m.stock<=m.threshold)}
}
export const pages={
  home:['工作概览','LayoutDashboard'],
  handover:['交班简报','ClipboardList'],
  tickets:['维修工单','Wrench'],
  repairs:['外协档案','Users'],
  requests:['领用审批','ClipboardCheck'],
  inventory:['库存台账','Boxes'],
  aging:['库龄分析','ChartNoAxesCombined'],
  shows:['戏楼演出','Drama']
}
export const brand=`<div class="brand"><img src="../logo.svg" alt="" width="42"><div>永联文体<small>场馆管理端</small></div></div>`
export const connect=`<button class="btn connect" data-action="connect">${icon('Smartphone',17)} 手机端连接</button>`

export function qrCode(url){
  const qr=new window.QRCode(0,0)
  qr.addData(url)
  qr.make()
  const n=qr.getModuleCount()
  let path=''
  for(let y=0;y<n;y++) for(let x=0;x<n;x++) if(qr.isDark(y,x)) path+='M'+x+' '+y+'h1v1h-1z'
  return `<svg viewBox="-4 -4 ${n+8} ${n+8}" shape-rendering="crispEdges" class="qr" aria-label="扫码打开手机端"><path d="${path}" fill="#102F59"/></svg>`
}

export function csvFile(name,rows){
  const encode=value=>{
    const str=String(value??'')
    const safe=typeof value==='string' && /^[\s]*[=+@-]/.test(str)?"'"+str:str
    return '"'+safe.replaceAll('"','""')+'"'
  }
  const content='\uFEFF'+rows.map(r=>r.map(encode).join(',')).join('\r\n')
  const a=document.createElement('a')
  a.download='永联文体-'+name+'-'+fmtDate()+'.csv'
  a.href=URL.createObjectURL(new Blob([content],{type:'text/csv;charset=utf-8;'}))
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),3000)
}
