import {esc,icon,ticketNo,tag,money,sum,stages,nextStep,fmtDate,time,more,empty,batchNo,order,callbackState} from './ui.js'

const byDeadline=d=>(a,b)=>d.due.get(a.id).due_at.localeCompare(d.due.get(b.id).due_at)
const ratio=(count,base)=>base?Math.round(100*count/base)+'%':'—'

function snapshot(d){
  const distribution=Object.entries(stages).flatMap(([status,name])=>{
    const n=d.urgent.filter(t=>t.status===status).length
    return n?[name+' '+n+' 张']:[]
  }).join('、')
  const replied=d.members.filter(t=>t.callback).length
  const eligible=replied+d.callbacks.length
  const debt=money(sum(d.toPay,'cost'))
  const zero=d.replenish.filter(m=>m.stock===0).length
  return {distribution,replied,eligible,debt,zero}
}

// 只拼接固定标签、统计数字及阶段名称。工单、联系人和物资等可自由录入的字段都不复制。
export function briefText(d,now=new Date()){
  const {distribution,replied,eligible,debt,zero}=snapshot(d)
  return [
    `场馆交班 · ${fmtDate(now)} ${now.toTimeString().slice(0,5)}${window.YL_DEMO?'（演示数据）':''}`,
    `维保组｜未结 ${d.open.length} 张，超时 ${d.urgent.length} 张${distribution?'（'+distribution+'）。请优先跟进超时最久的工单。':'。'}`,
    `财务核对｜维保员待跟款 ${d.toPay.length} 张，合计 ${debt}。`,
    `原报修人｜会员反馈已完工 ${eligible} 张，已回访 ${replied} 张，待回访 ${d.callbacks.length} 张。`,
    `仓管｜待审批 ${d.pending.length} 笔，建议补货 ${d.replenish.length} 种，其中零库存 ${zero} 种。库龄满 90 天的积压 ${d.stale.length} 批，结余 ${money(d.staleValue)}。`,
    '具体任务请登录场馆管理端查看交班简报。'
  ].join('\n')
}

function metric(page,id,label,value,note){
  return `<button data-go="${page}" data-id="${id}" class="brief-metric">
    <span>${label} ${icon('ChevronRight',14)}</span><strong>${value}</strong><small>${note}</small>
  </button>`
}

function row(view,id,badge,title,note,action,urgent=false){
  return `<button class="item" data-view="${view}" data-id="${id}">
    ${badge}<span class="grow"><strong class="cut">${esc(title)}</strong><small>${esc(note)}</small></span>
    <b class="${urgent?'orange':'blue'}">${esc(action)}</b>${icon('ChevronRight',15)}
  </button>`
}

function block(title,count,page,tab,rows,note='',none='暂无待处理事项'){
  return `<section class="panel mini">
    <header><h2>${title} <span class="tiny">${count}</span></h2>${count?more(page,tab):''}</header>
    ${note?`<div class="brief-hint">${note}</div>`:''}
    ${rows.join('')||empty(none)}
  </section>`
}

export function handover(d){
  const {distribution,replied,eligible,debt,zero}=snapshot(d)
  const ordered=[...d.open].sort(byDeadline(d))
  const lead=ordered[0],urgent=d.urgent.length
  const task=urgent?'优先处理 '+urgent+' 张超时工单':d.callbacks.length?'请原报修人跟进会员回访':
    zero?'优先核实 '+zero+' 种缺货物资':d.pending.length?'请仓管核对待批领用':lead?'请维保员按提醒时间跟进':
    d.replenish.length?'请仓管复核补货计划':d.stale.length?'请仓管盘点积压批次':'当前没有待交接事项'
  const detail=urgent?distribution:`未结工单 ${ordered.length} 张　待回访 ${d.callbacks.length} 张　待审批 ${d.pending.length} 笔`
  const members=[...d.callbacks,...d.members.filter(t=>callbackState(t)==='完工后回访'),...d.members.filter(t=>t.callback)]
  const stock=[...d.replenish].sort((a,b)=>Number(b.stock===0)-Number(a.stock===0))
  return `<section class="brief-banner">
    <div><div class="brief-label">${icon('ClipboardList',16)}交班简报 <span>${fmtDate()} · ${window.YL_DEMO?'演示数据':'当前台账'}</span></div>
    <h1>${task}</h1><p>${detail.split('、').map(s=>'<span>'+s+'</span>').join('、')}</p></div>
    <div class="brief-copy"><button class="btn" data-action="copy-handover">${icon('Copy',16)}复制交班摘要</button>
    <small>仅复制岗位、数量和金额</small></div>
  </section>
  <div class="panel brief-metrics">
    ${metric('tickets','urgent','未结工单超时率',ratio(urgent,ordered.length),`超时 ${urgent} / 未结 ${ordered.length} 张`)}
    ${metric('tickets','completed','完工待跟款',debt,`维保员核对 ${d.toPay.length} 张完工单`)}
    ${metric('tickets','member','会员回访率',ratio(replied,eligible),`已回访 ${replied} / 已完工 ${eligible} 张`)}
    ${metric('aging','stale','积压结余',money(d.staleValue),`满 90 天 ${d.stale.length} / 在库 ${d.onHand.length} 批`)}
  </div>
  <div class="split handover-focus">
    ${block('维保跟进',ordered.length,'tickets','open',ordered.slice(0,4).map(t=>{
      const alarm=d.due.get(t.id),late=alarm.level==='urgent'
      return row('ticket',t.id,tag(t.status),t.location+' · '+t.title,
        ticketNo(t)+' · '+t.owner_name+'　'+nextStep[t.status],(late?'超时 ':'提醒 ')+time(alarm.due_at).slice(5),late)
    }),ordered.length?'按跟进时限排序。阶段满 24 小时提醒，预约更晚按预约时间。':'','当前没有未结工单')}
    ${block('仓管补货',stock.length,'inventory','replenish',stock.slice(0,4).map(m=>{
      const f=m.forecast
      const hint=f.days_left==null?'无消耗样本，按下限补足':'预计可用 '+f.days_left+' 天'
      return row('material',m.id,`<span class="tile tint0">${icon('Package',18)}</span>`,m.name,
        `剩 ${m.stock} ${m.unit} · ${hint}`,`建议补 ${f.suggested_qty} ${m.unit}`,m.stock<=m.threshold)
    }),stock.length?(zero?'其中 '+zero+' 种已用尽。':'')+'按近 30 天领用量估算，请核对在途采购。':'','没有建议补货的物资')}
    ${block('会员反馈',members.length,'tickets','member',members.slice(0,3).map(t=>
      row('ticket',t.id,tag(t.status),t.title,ticketNo(t)+' · 原报修人 '+t.reporter_name+' · '+t.location,
        callbackState(t),callbackState(t)==='待回访')),
      members.length?`${d.callbacks.length?`<button class="link" data-go="tickets" data-id="callback">待回访 ${d.callbacks.length} 张 ${icon('ChevronRight',14)}</button>　`:''}完工后由原报修人回复会员，结款状态单独跟踪。`:'','暂无会员反馈，完工后由原报修人登记回访')}
    ${block('仓管盘点',d.stale.length,'aging','stale',d.stale.slice(0,3).map(b=>
      row('batch',b.id,`<span class="tile tint1">${icon('Boxes',18)}</span>`,d.material(b.material_id).name,
        `${batchNo(b.id)} · 余 ${b.remaining} ${d.material(b.material_id).unit} · ${money(b.unit_price*b.remaining)}`,
        '库龄 '+b.age_days+' 天',b.age_days>=365)),
      d.stale.length?'优先盘点库龄最长的批次，核查可用性后再领用或调拨。':'','暂无积压批次')}
    ${block('仓管审批',d.pending.length,'requests','pending',d.pending.slice(-3).reverse().map(r=>
      row('request',r.id,tag('pending'),d.itemText(r),order(r)+' · '+time(r.created_at)+' 申请','去审批')),
      d.pending.length?'按申请先后核对实物，审批通过即出库。':'','已无待审批申请')}
    ${block('完工核款',d.toPay.length,'tickets','completed',[...d.toPay].sort(byDeadline(d)).slice(0,3).map(t=>
      row('ticket',t.id,tag('completed'),t.title,`${ticketNo(t)} · ${t.owner_name} · ${time(t.completed_at)} 完工`,money(t.cost))),
      d.toPay.length?'请维保员核对财务结果，在手机端登记结清。':'','没有待核对的完工单')}
  </div>`
}
