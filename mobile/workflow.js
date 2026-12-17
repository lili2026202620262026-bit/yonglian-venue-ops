'use strict';

const code=i=>'WX'+String(i.id).padStart(5,'0');
const nextSteps={
  reported:['dispatch','登记提交','将维修单提交至集团内部系统，回来登记单号。'],
  dispatched:['accept','登记接单','联系外协人员，确认维修方案和预约时间。'],
  accepted:['arrive','确认到场','核对人员是否按约到场，未到场请及时催办。'],
  onsite:['complete','登记完工','现场验收后，记录实际人员、费用和完工照片。'],
  completed:['settle','登记已结清','请跟进财务付款，核实已付后登记结果。']
};
const eventName={report:'发起报修',dispatch:'已提交内部系统',accept:'外协接单',arrive:'到场维修',complete:'完工验收',settle:'财务已结清',follow:'跟进记录',callback:'会员回访'};
const skills=['空调','水电','音响灯光','场馆设施','其他'];
const skillTags=i=>i.skills.map(k=>`<span class="tag">${esc(k)}</span>`).join(' ');

function reminderCard(i) {
  const urgent=i.level==='urgent';
  const target={ticket:'ticket',low:'product',stale:'product',request:'request'}[i.type];
  const ico={ticket:'workers',low:'warn',stale:'timer',request:'review'}[i.type];
  return `<button class="card wide" ${jump(target,i.target_id)}>
    <span class="between"><b>${icon(ico,17)} ${esc(i.title)}</b>
    <span class="tag ${urgent?'urgent':''}">${urgent?'紧急':'待办'}</span></span>
    <span class="two">${esc(i.body)}</span>
    ${i.due_at?`<small>提醒时间　${timeText(i.due_at)}</small>`:''}</button>`;
}
function ticketReminder(i) {
  return db.reminders.find(x=>x.type==='ticket' && x.target_id===i.id);
}
function ticketCard(i) {
  const alert=ticketReminder(i);
  const urgent=alert?.level==='urgent';
  return `<button class="card wide" ${jump('ticket',i.id)}>
    <span class="between"><b>${esc(i.title)}</b>${statusTag(i.status)}</span>
    <span class="location">${icon('pin',14)} ${esc(i.location)}　·　${esc(i.category)}</span>
    <small>${code(i)} · ${esc(i.reporter_name)} · ${timeText(i.created_at)}</small>
    ${i.source==='member'?`<span class="tag ${pendingCallback(i)?'pending':''}">${i.callback?'会员已回访':pendingCallback(i)?'会员待回访':'会员反馈'}</span>`:''}
    ${urgent?`<span class="urgent-text">${icon('timer',15)} 已等待 ${alert.days} 天，请及时跟进</span>`:''}
  </button>`;
}
function ticketView(r) {
  const i=find('tickets',r.id), worker=find('workers',i.worker_id);
  const alert=ticketReminder(i), urgent=alert?.level==='urgent';
  const can=tech() && nextSteps[i.status];
  const stages=[...Object.keys(nextSteps),'closed'];
  const step=stages.indexOf(i.status);
  const detail=[['故障位置',i.location],['故障类型',i.category],['报修人',i.reporter_name],['报修时间',timeText(i.created_at)],['维保负责人',i.owner_name]];
  if (i.description) detail.push(['情况说明',i.description]);
  const schedule=[];
  if (i.external_no) schedule.push(['内部单号',i.external_no]);
  if (i.plan) schedule.push(['维修方案',i.plan],['预约上门',timeText(i.scheduled_at)]);
  if (i.arrived_at) schedule.push(['到场时间',timeText(i.arrived_at)]);
  if (i.completed_at) schedule.push(['完工时间',timeText(i.completed_at)],['实际费用',cash(i.cost)]);
  if (i.finance_note) schedule.push(['财务结果',i.finance_note]);
  const logs=i.events.slice().reverse().map(e=>`<li><div class="between"><b>${esc(eventName[e.action]||e.action)}</b><small>${timeText(e.created_at)}</small></div>
    <small>${esc(e.user_name)}</small>${e.note?`<p>${esc(e.note)}</p>`:''}</li>`).join('');
  const labels=['报修','提交','接单','到场','完工','结清'];
  const images=photoLink(i.photo_id,'报修现场')+photoLink(i.done_photo_id,'完工现场');
  const review=i.repair_id?btn('查看完工记录与评价',jump('repair',i.repair_id),'card logout wide','star'):'';
  return main('维修工单',`
    <section class="card">
      <div class="between"><span class="muted">${code(i)}${i.source==='member'?' · 会员反馈':''}</span>${statusTag(i.status)}</div>
      <h2 class="subject">${esc(i.title)}</h2>
      <div class="track">${labels.map((label,n)=>`<span class="${n<=step?'passed':''}">${icon('check',13)}${label}</span>`).join('')}</div>
      ${can?`<div class="notice ${urgent?'urgent':''}"><b>${urgent?'已超时，请尽快跟进':'下一步'}</b> ${nextSteps[i.status][2]}
        ${alert?.due_at?`<small>提醒时间　${timeText(alert.due_at)} · 未处理将每天提醒</small>`:''}</div>`:''}
    </section>
    ${memberPanel(i)}
    ${can && i.status==='reported'?`<div class="card flush">${btn('复制工单内容',action('copy'),'link','list')}</div>`:''}
    ${worker?`<div class="card flush">${menu(worker.name+' · '+worker.phone,'me',jump('worker',worker.id))}</div>`:''}
    ${images?`<div class="photos">${images}</div>`:''}
    ${review}
    ${can && i.status==='dispatched'?'<div id="matches" aria-live="polite">正在匹配可联系的师傅…</div>':''}
    ${schedule.length?section('工程单')+info(schedule):''}
    ${section('报修信息')+info(detail)}
    ${section('跟进记录')}<ol class="card timeline">${logs}</ol>
  `,'',can?btn('记跟进',action('task','follow'),'soft')+btn(nextSteps[i.status][1],action('task',nextSteps[i.status][0])):'');
}

async function copyTicket(id) {
  const i=find('tickets',id);
  const text=[code(i),i.title,i.location,i.category,i.description,'报修人 '+i.reporter_name,'报修时间 '+i.created_at].filter(Boolean).join('\n');
  try {
    let copied=false;
    if (navigator.clipboard?.writeText) {
      try { await navigator.clipboard.writeText(text);copied=true; } catch {}
    }
    if (!copied) {
      const el=document.createElement('textarea');
      el.value=text;
      document.body.append(el);
      el.select();
      try { copied=document.execCommand('copy'); } finally { el.remove(); }
      if (!copied) throw new Error();
    }
    toast('已复制，请到集团内部系统提交');
  } catch {toast('复制不可用，请手动录入工单信息');}
}

async function showMatches(id) {
  const target=$('#matches');
  try {
    const {category,workers}=await api('tickets/'+id+'/suggestions');
    if (!target.isConnected) return;
    const matched=workers.filter(w=>find('workers',w.id));
    if (!matched.length) {
      target.innerHTML='<p class="hint">暂无匹配人员，可在登记接单时手动选择。</p>';
      return;
    }
    target.innerHTML=section('可联系的外协人员 · '+esc(category))+
      '<small class="match-hint">按技能、过往维修和评价匹配，实际派工以内部系统为准。</small>'+
      matched.map(w=>{
        const person=find('workers',w.id);
        return `<div class="card match">
          <button ${action('suggestedWorker',w.id)} class="row">
            ${avatar(person.name,w.id)}
            <span class="content"><b>${esc(person.name)}</b><span class="score">${rating(workerReviews(w.id))}</span></span>
          </button>
          ${btn('选用',action('useWorker',w.id),'soft')}
          <small class="cut">${w.example?'曾处理 · '+esc(w.example):'技能 · '+esc(person.skills.join('、'))}</small>
        </div>`;
      }).join('');
  } catch {
    target.innerHTML='<p class="hint">暂时无法匹配，在登记接单时仍可手动选人。</p>';
  }
}

function forecastSummary(m) {
  const f=m.forecast;
  if (!f) return '';
  const days=f.days_left===null?'暂无出库记录':f.days_left===0?(m.stock?'预计不足 1 天':'已无库存'):'预计可用 '+f.days_left+' 天';
  return `近 30 天出库 ${f.used_30} ${esc(m.unit)} · ${days}`;
}
function forecastPanel(m) {
  const f=m.forecast;
  if (!f) return '';
  const need=Math.ceil(f.used_30*14/30);
  const explanation=f.used_30?
    `近 30 天有 ${f.active_days} 天出库。按日均用量推算，未来 14 天约需 ${need} ${esc(m.unit)}（向上取整）。再加上预警下限 ${m.threshold}，扣除现存 ${m.stock}，所得缺口为 ${f.suggested_qty} ${esc(m.unit)}。`:
    `近 30 天无消耗，仅建议补足预警下限 ${m.threshold} ${esc(m.unit)}。`;
  return `<section class="card forecast"><div class="between"><b>${icon('truck',19)} 补货建议</b><strong>${f.suggested_qty?'建议补 '+f.suggested_qty+' '+esc(m.unit):'暂不补货'}</strong></div>
    <p>${forecastSummary(m)}</p><small>${explanation}${f.active_days<3?'样本较少，请结合活动计划复核。':''}</small></section>`;
}
function productCard(m) {
  return `<button class="card wide" ${jump('product',m.id)}>
    <span class="between"><b>${esc(m.name)}</b><strong>${m.stock} ${esc(m.unit)}</strong></span>
    ${m.forecast?.suggested_qty?`<span class="suggestion">${icon('truck',16)} 建议补 ${m.forecast.suggested_qty} ${esc(m.unit)}</span><small>${forecastSummary(m)}</small>`:''}
    <small>现存总值 ${cash(m.stock_value)} · 最老批次 ${m.oldest_days||0} 天</small>
    <small>上次出库　${timeText(m.last_out_at)||'暂无'}</small>
    ${m.stock<=m.threshold?`<span class="tag urgent">需补货 · 下限 ${m.threshold}</span>`:''}
    ${m.stale_qty?`<span class="tag open">积压 ${m.stale_qty} ${esc(m.unit)}</span>`:''}
  </button>`;
}
function batchCard(i) {
  const m=material(i.material_id);
  return `<button class="card wide" ${jump('batch',i.id)}>
    <span class="between"><b>${esc(m.name)} · 批次 #${i.id}</b><strong>${cash(i.total)}</strong></span>
    <small>入库 ${i.qty} ${esc(m.unit)} · 剩余 ${i.remaining} ${esc(m.unit)} · ${cash(i.unit_price)}/${esc(m.unit)}</small>
    <small>${timeText(i.created_at)} · ${i.remaining?'库龄 '+i.age_days+' 天':'已用完'}</small>
  </button>`;
}
function productView(r) {
  const m=material(r.id), batches=db.batches.filter(i=>i.material_id===r.id);
  const usage=db.movements.filter(i=>i.material_id===r.id && i.delta<0);
  return main('物资明细',`
    <div class="between"><h2>${esc(m.name)}</h2><strong>现存 ${m.stock} ${esc(m.unit)}</strong></div>
    ${forecastPanel(m)}
    ${m.stock<=m.threshold?`<div class="notice urgent">库存已达下限 ${m.threshold} ${esc(m.unit)}，请安排采购补货。</div>`:''}
    ${m.stale_qty?`<div class="notice">已有 ${m.stale_qty} ${esc(m.unit)} 库龄满 90 天，请核对领用需求。</div>`:''}
    ${info([['物资分类',m.category],['最近入库单价',cash(m.unit_price)],['现存总值',cash(m.stock_value)],['最老批次',(m.oldest_days||0)+' 天'],['上次出库',timeText(m.last_out_at)||'暂无']])}
    ${segments({batches:'入库批次 '+batches.length,usage:'出库记录 '+usage.length},r.section||'batches')}
    ${(r.section==='usage'?usage.map(movementRow):batches.map(batchCard)).join('')||empty('暂无记录')}
  `,'',admin()?btn('补货入库',jump('stock',m.id),'primary','stock'):'');
}
function batchView(r) {
  const i=find('batches',r.id),m=material(i.material_id);
  const links=db.movements.filter(x=>x.allocations.some(a=>a.batch_id===i.id));
  return main('入库批次',`
    <div class="between"><h2>${esc(m.name)}</h2><span class="tag">批次 #${i.id}</span></div>
    ${info([['经办人',i.user_name],['入库时间',timeText(i.created_at)],['入库数量',i.qty+' '+m.unit],['单价',cash(i.unit_price)],['入库总额',cash(i.total)],['批次剩余',i.remaining+' '+m.unit],['库龄',i.remaining?i.age_days+' 天':'已用完'],['说明',i.note||'无']])}
    <div class="photos">${photoLink(i.photo_id,'到货照片')}</div>
    ${links.length?section('出库去向')+links.map(movementRow).join(''):''}
  `,'',admin()?btn('查看物资明细',jump('product',m.id),'soft wide'):'');
}
function balanceAfter(i) {
  // Movements are returned newest first, including moves with the same timestamp.
  const later=db.movements.slice(0,db.movements.indexOf(i));
  return material(i.material_id).stock-later.reduce((s,m)=>m.material_id===i.material_id?s+m.delta:s,0);
}
function movementRow(i) {
  const m=material(i.material_id), after=balanceAfter(i);
  const allocations=i.allocations.map(a=>btn('批次 #'+a.batch_id+' × '+a.qty,jump('batch',a.batch_id),'chip')).join('');
  const request=i.request_id && find('requests',i.request_id);
  return `<article class="card"><div class="between"><b>${esc(m.name)}</b><strong class="${i.delta<0?'warn':''}">${i.delta>0?'入库 +':'出库 '}${i.delta} ${esc(m.unit)}</strong></div>
    <small>变动前 ${after-i.delta} → 结余 ${after} ${esc(m.unit)} · ${cash(i.amount)}</small>
    ${i.note?`<p>${esc(i.note)}</p>`:''}<small>${esc(i.user_name)} · ${timeText(i.created_at)}</small>
    <div class="links">${i.batch_id?btn('入库批次 #'+i.batch_id,jump('batch',i.batch_id),'chip'):allocations}
      ${request?btn('领用单 #'+request.id+' · '+esc(request.user_name),jump('request',request.id),'chip'):''}</div></article>`;
}
