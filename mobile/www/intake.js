'use strict';

// The pasted text stays in this draft. Only the reviewed form fields create a ticket.
function intakePanel(r) {
  return `<section class="card intake">
    <div class="between">
      <label for="intakeText">${icon('spark',18)} 一句话智能填单</label>
      ${window.YL_DEMO ? btn('试用示例',action('intakeSample'),'link') : ''}
    </div>
    <textarea id="intakeText" rows="2" maxlength="500" placeholder="粘贴反馈，如「会员说二楼球馆空调漏水」">${esc(r.intakeText)}</textarea>
    <div class="between"><small>请勿填写姓名、联系方式</small>
      ${btn('识别并填入',action('intake'),'primary')}</div>
    <div id="intakeResult" aria-live="polite">${intakeResult(r)}</div>
  </section>`;
}

function intakeResult(r) {
  const a=r.intake;
  if (!a) return '';
  if (r.intakeText?.trim()!==a.text) return '<small class="warn">原文已修改。请重新识别，或直接核对下方表单。</small>';
  const matches=a.matches.map(t=>find('tickets',t.id)).filter(t=>t&&!['completed','closed'].includes(t.status));
  const history=a.cases.filter(c=>find('repairs',c.id));
  const missing=['location','title','category'].some(id=>!a[id]);
  return `<strong>${icon('check',16)} ${missing?'请补齐未识别的字段':'已填入，请核对后提交'}</strong>
    ${a.reasons.length?`<small>${a.reasons.map(esc).join(' · ')}</small>`:''}
    ${matches.length?`<div class="intake-alert">
      <b>${icon('warn',15)} 可能已报修，先查看工单</b>
      ${matches.map(t=>btn(`<span class="content">${code(t)} · ${esc(t.title)}<small>${esc(t.location)} · ${statusName[t.status]}</small></span>${icon('next',15)}`,jump('ticket',t.id),'row wide')).join('')}
      <label><input id="distinctIssue" type="checkbox" required>已核实为另一处故障</label></div>`:''}
    ${history.map(c=>btn(`<span class="content cut">历史案例 · ${esc(c.title)}</span>${icon('next',15)}`,jump('repair',c.id),'link wide')).join('')}`;
}

function highlightCategory() {
  const selected=$('#category').value;
  document.querySelectorAll('.preset').forEach(b=>b.classList.toggle('on',b.dataset.value===selected));
}

async function extractReport(r,sample=false) {
  const input=$('#intakeText');
  const text=sample?'会员反馈：羽毛球馆二楼空调漏水，地面有积水':input.value.trim();
  if (!text) {toast('请先输入故障描述');return;}
  const fields=['location','title','category','description','source'];
  const edited=fields.some(name=>{
    const current=$('#'+name).value;
    return current && current!==(r.intake?.[name] || (name==='source'?'staff':''));
  });
  if ((edited || (sample && input.value.trim() && input.value.trim()!==text)) &&
      !window.confirm('重新识别将覆盖已编辑的报修信息，继续吗？')) return;
  const result=await api('intake',{text});
  // A matching ticket may have been created since the last background refresh.
  if (result.matches.some(t=>!find('tickets',t.id)) || result.cases.some(c=>!find('repairs',c.id))) {
    await loadState();
  }
  if (r!==route()) return;
  r.intakeText=input.value=text;
  r.intake={...result,text};
  fields.forEach(name=>{ $('#'+name).value=result[name] || (name==='source'?'staff':''); });
  highlightCategory();
  $('#intakeResult').innerHTML=intakeResult(r);
  $('main').scrollTop=0;
}

function pendingCallback(i) {
  return i.source==='member' && !i.callback && ['completed','closed'].includes(i.status);
}

function memberPanel(i) {
  if (i.source!=='member') return '';
  if (i.callback) return `<section class="card member-reply">
    <div class="between"><b>${icon('check',16)} 已回访会员</b><small>${timeText(i.callback.created_at)}</small></div>
    <p>${esc(i.callback.user_name)} · ${esc(i.callback.note)}</p></section>`;
  if (!pendingCallback(i)) return '';
  const mine=i.reporter_id===db.user.id;
  return `<div class="card between member-todo"><div class="content"><b>会员待回访</b>
    <small>${mine?'请告知会员维修结果并登记':'待报修人 '+esc(i.reporter_name)+' 回复会员'}</small></div>
    ${mine?btn('登记回访',jump('callback',i.id),'primary'):''}</div>`;
}
