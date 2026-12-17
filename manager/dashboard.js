import {fmtDate,icon,avatar,more,esc,empty,ticketNo,tag,link,time,money,sum} from './ui.js'

function trend(movements,period){
  const days=Array.from({length:period},(_,i)=>{
    const date=new Date()
    date.setDate(date.getDate()-(period-1-i))
    const day=fmtDate(date),items=movements.filter(m=>m.created_at.startsWith(day))
    return {day:day.slice(5).replace('-','/'),in:items.filter(m=>m.delta>0).length,out:items.filter(m=>m.delta<0).length}
  })
  const step=Math.max(1,Math.ceil(Math.max(...days.flatMap(d=>[d.in,d.out]))/4))
  const x=i=>i*100/(period-1),y=n=>100-25*n/step
  function series(key,color){
    const points=days.map((d,i)=>[x(i)*4,y(d[key])*1.5])
    const line=points.map(([a,b],i)=>{
      if(i===0)return 'M'+a+' '+b
      const [px,py]=points[i-1],mid=(a+px)/2
      return `C${mid} ${py} ${mid} ${b} ${a} ${b}`
    }).join(' ')
    return `<svg viewBox="0 0 400 150" preserveAspectRatio="none">
      <defs><linearGradient id="grad${key}" x2="0" y2="1"><stop stop-color="${color}" stop-opacity=".17"/><stop offset="1" stop-color="${color}" stop-opacity=".01"/></linearGradient></defs>
      <path fill="url(#grad${key})" d="${line}L400 150H0Z"/><path d="${line}" stroke="${color}" stroke-width="2.3" vector-effect="non-scaling-stroke" fill="none"/></svg>
      ${period===7?days.map((d,i)=>`<i style="left:${x(i)}%;top:${y(d[key])}%;border-color:${color}"></i>`).join(''):''}`
  }
  return `<section class="panel trend">
    <header><h2>出入库趋势</h2><div class="toggle">${[7,30].map(n=>`<button data-days="${n}" class="${period===n?'on':''}">近${n}天</button>`).join('')}</div></header>
    <div class="legend"><span>入库</span><span>出库</span><small>单位 · 流水笔数</small></div>
    <div class="graph">
      ${[0,1,2,3,4].map(k=>`<div class="gridline" style="bottom:${k*25}%"><span>${k*step}</span></div>`).join('')}
      ${series('in','#195bc7')}${series('out','#e79c4b')}
      ${days.map((d,i)=>`<div class="hover" style="left:${x(i)}%;width:${100/(period-1)}%"><b class="${x(i)>65?'align':''}">${d.day}　入库 ${d.in}　出库 ${d.out}</b>
        ${period===7||i%5===0||i===29?`<span>${d.day}</span>`:''}</div>`).join('')}
    </div>
  </section>`
}

function kpi(page,id,name,value,unit,sub,symbol,index){
  return `<button class="panel kpi" data-go="${page}" data-id="${id}">
    <span class="tile tint${index}">${icon(symbol,23)}</span><span>${name}</span>
    <strong>${value}<small>${unit}</small></strong><small>${sub}</small>
  </button>`
}

export function dashboard(d,period){
  const now=new Date(),today=fmtDate(now)
  const greeting=now.getHours()<6?'夜深了':now.getHours()<12?'上午好':now.getHours()<14?'中午好':now.getHours()<18?'下午好':'晚上好'
  const incoming=d.open.filter(t=>t.status==='reported').sort((a,b)=>b.id-a.id)
  const focus=[...new Set([...incoming.slice(0,1),...d.urgent,...d.open])].slice(0,4)
  const section=(name,page,tab,content,count='')=>`<section class="panel mini">
    <header><h2>${name} ${count!==''?`<span class="tiny">${count}</span>`:''}</h2>${more(page,tab)}</header>
    ${content||empty('当前没有待处理的记录')}</section>`
  return `<section class="hero"><div class="date">${icon('CalendarDays',16)}${now.getFullYear()}年${now.getMonth()+1}月${now.getDate()}日　星期${'日一二三四五六'[now.getDay()]}</div>
    <div class="hero-greeting"><h1>${greeting}，${esc(d.user.name)}</h1><button class="btn primary" data-go="handover">${icon('ClipboardList',16)}交班简报${icon('ArrowRight',15)}</button></div>
    <div>${link('go','tickets','urgent',d.urgent.length+' 张工单超时')}，${link('go','requests','pending',d.pending.length+' 笔领用待审批')}，${link('go','inventory','replenish',d.replenish.length+' 种物资建议补货')}。</div>
  </section>
  <div class="kpis">
    ${kpi('tickets','open','未结工单',d.open.length,'张','待提交 '+incoming.length+' 张 · 超时 '+d.urgent.length+' 张','Wrench',0)}
    ${kpi('tickets','completed','完工待跟款',d.toPay.length,'张','待核对 '+money(sum(d.toPay,'cost')),'ReceiptText',1)}
    ${kpi('requests','pending','待审批领用',d.pending.length,'笔','今日申请 '+d.requests.filter(r=>r.created_at.startsWith(today)).length+' 笔','ClipboardCheck',2)}
    ${kpi('aging','stale','积压批次',d.stale.length,'批','库龄 ≥ 90 天 · '+money(d.staleValue),'Boxes',3)}
  </div>
  <div class="split">
    ${section('维修跟进','tickets','open',focus.map(t=>{
      const alarm=d.due.get(t.id),late=alarm?.level==='urgent'
      return `<button class="item" data-view="ticket" data-id="${t.id}">
        ${tag(t.status)}<span class="grow cut">${esc(t.title)}<small class="cut">${ticketNo(t)}　${esc(t.location)} · ${esc(t.owner_name)}</small></span>
        <span class="right">${late?`<strong class="orange">已超时</strong>`:`<strong class="blue">${t.status==='reported'?'新报修':'跟进时间'}</strong>`}
        <small>${time(t.status==='reported'&&!late?t.created_at:alarm?.due_at).slice(5)}</small></span>${icon('ChevronRight',15)}</button>`
    }).join(''),d.open.length)}
    ${section('待审批领用','requests','pending',d.pending.slice(0,4).map(r=>`
      <button class="item" data-view="request" data-id="${r.id}">${avatar(r.user_name,r.user_id)}
        <span class="grow cut">${esc(r.user_name)}　<small class="inline">${time(r.created_at).slice(5)}</small>
          <small class="cut" title="${esc(d.itemText(r))}">${esc(d.itemText(r))}</small></span>
        <span class="approve">审批</span></button>`).join(''),d.pending.length)}
  </div>
  <div class="split">
    ${section('补货建议','inventory','replenish',d.replenish.slice(0,4).map(m=>`
      <button class="item" data-view="material" data-id="${m.id}"><span class="tile tint0">${icon('Package',19)}</span>
      <span class="grow cut">${esc(m.name)}<small>剩 ${m.stock} ${esc(m.unit)} · 近 30 天领用 ${m.forecast.used_30} ${esc(m.unit)}</small></span>
      <span class="right"><strong class="orange">建议补 ${m.forecast.suggested_qty} ${esc(m.unit)}</strong>
      <small>${m.forecast.days_left==null?'暂无消耗记录':'预计可用 '+m.forecast.days_left+' 天'}</small></span>${icon('ChevronRight',15)}</button>`).join(''),d.replenish.length)}
    ${trend(d.movements,period)}
  </div>`
}
