'use strict';

function field(label,name,content,extra='') {
  return `<div class="form-row"><div class="between"><label for="${name}">${label}</label>${extra}</div>${content}</div>`;
}
function input(label,name,hint,attrs='maxlength="80"',value='') {
  return field(label,name,`<input id="${name}" name="${name}" value="${esc(value)}" required placeholder="${hint}" ${attrs}>`);
}
function textArea(label,name,hint,required=true) {
  return field(label+(required?'':'（选填）'),name,`<textarea name="${name}" id="${name}" maxlength="500" rows="3" placeholder="${hint}" ${required?'required':''}></textarea>`);
}
function dropdown(label,name,hint,options,selected,extra='',required=true) {
  return field(label,name,`<select name="${name}" id="${name}" ${required?'required':''}><option value="">${hint}</option>
    ${options.map(([id,text])=>`<option value="${id}" ${id===selected?'selected':''}>${esc(text)}</option>`).join('')}</select>`,extra);
}
const amount = (label,name)=>input(label+'（元）',name,'免费请填写 0','type="number" inputmode="decimal" min="0" max="99999999.99" step="0.01"');
const note = ()=>textArea('备注','note','补充相关信息',false);
const box = body=>`<section class="card form">${body}</section>`;
function categoryField(label,options) {
  return input(label,'category','输入分类，或选择下方常用分类','maxlength="40"')+
    `<div class="presets">${options.map(x=>btn(esc(x),action('preset',x),'chip preset')).join('')}</div>`;
}
function starInput(index,value) {
  return [1,2,3,4,5].map(n=>`<button type="button" ${action('star',index+':'+n)} class="${n<=value?'lit':''}" aria-label="${dimensions[route().kind][index]} ${n} 星" aria-pressed="${n===value}">${icon('star',25,true)}</button>`).join('');
}
function updateStock() {
  const m=material($('#material_id')?.value);
  const qty=Number($('#qty').value), price=Number($('#unit_price').value);
  const unit=m?.unit || $('#unit')?.value || '';
  $('#stockTotal').textContent=cash(Math.round(price*100)*qty/100);
  $('#stockSummary').textContent=m?`${m.category} · 现有 ${m.stock} ${unit}，入库后 ${m.stock+qty} ${unit}`:'';
}
function parseSkills(text) {
  return [...new Set(text.split(/[,，、；;\n]/).map(v=>v.trim()).filter(Boolean))];
}
function markSkills() {
  const selected=parseSkills($('#skills').value);
  document.querySelectorAll('.skill').forEach(button=>button.classList.toggle('on',selected.includes(button.dataset.value)));
}
function toggleSkill(name) {
  const input=$('#skills');
  const list=new Set(parseSkills(input.value));
  if (list.has(name)) list.delete(name); else list.add(name);
  input.value=[...list].join('、');
  markSkills();
}
function skillsField(values=[]) {
  return input('维修技能（可多选）','skills','输入技能，用顿号分隔','maxlength="500"',values.join('、'))+
    `<div class="presets">${skills.map(x=>btn(esc(x),action('skill',x),'chip preset skill')).join('')}</div>`;
}
function workerSelect(label,id) {
  return dropdown(label,'worker_id','请选择人员',db.workers.map(i=>[i.id,i.name+' · '+i.skills.join('、')]),id,btn('新增人员',jump('newWorker'),'link','plus'));
}
function timeField(label,name,min) {
  const lower=timeText(min).replace(' ','T');
  // The device and the laptop may cross a minute boundary at different times.
  return input(label,name,'选择日期和时间',`type="datetime-local" min="${lower}"`,[dateTimeNow(),lower].sort().pop());
}
function advanceForm(r) {
  const i=find('tickets',r.id);
  const summary=`<div class="card"><div class="between"><b>${esc(i.title)}</b>${statusTag(i.status)}</div><small>${code(i)} · ${esc(i.location)}</small></div>`;
  const titles={
    dispatch:['登记提交','已在内部系统提交'],
    accept:['登记接单','生成工程单'],
    arrive:['确认到场','已到场，开始维修'],
    complete:['登记完工','保存完工记录'],
    settle:['登记已结清','确认财务已结清'],
    follow:['记跟进','保存跟进记录']
  };
  let body='';
  switch (r.step) {
    case 'dispatch':
      body=`<div class="notice">请先到集团内部系统提交派单，回来后填写单号。${btn('复制工单内容',action('copy'),'link','list')}</div>`+
        box(input('内部派单号','external_no','输入内部系统返回的单号'));
      break;
    case 'accept':
      body=box(workerSelect('接单人员',r.worker)+textArea('维修方案','plan','填写第三方确认的维修方案')+timeField('预约上门时间','scheduled_at',i.stage_at));
      break;
    case 'arrive':
      body=info([['外协人员',find('workers',i.worker_id).name],['上门时间',timeText(i.scheduled_at)],['维修方案',i.plan]])+
        '<div class="notice">确认后将记录当前到场时间。人员未到场时可返回工单记跟进。</div>';
      break;
    case 'complete':
      body=box(workerSelect('实际维修人员',i.worker_id)+timeField('实际完工时间','completed_at',i.arrived_at)+
        amount('维修费用','cost')+photoInput('done')+textArea('验收说明','note','记录完成情况和现场复测结果',false));
      break;
    case 'settle':
      body=info([['实际费用',cash(i.cost)],['完工时间',timeText(i.completed_at)]])+
        '<div class="notice">请向财务核实付款结果。本操作仅记录已结清事实，不会转账。</div>'+
        box(textArea('财务办理结果','note','记录付款时间和凭证号等信息'));
      break;
    case 'follow':
      body=box(textArea('本次跟进','note','例如：已电话催办，师傅确认下午到场'))+
        '<p class="hint">保存后保留当前工单状态，提醒仍然有效。</p>';
      break;
  }
  return [titles[r.step][0],summary+body,titles[r.step][1]];
}
function editView(r) {
  let title,body,submit,red=false;
  switch (r.page) {
    case 'checkout':
      title='确认领用';submit='提交申请';
      body=`<div class="card flush">${Object.keys(cart).map(id=>materialRow(material(id))).join('')}</div>`
        +box(textArea('领用用途','purpose','例如：补充前台日用品'))
        +info([['申请人',db.user.name+' · '+db.user.department]]);
      break;
    case 'decision': {
      const i=find('requests',r.id);
      red=r.status==='rejected';
      title=red?'驳回申请':'通过申请';submit=red?'确认驳回':'确认通过并出库';
      body=info([['申请人',i.user_name],['领用物资',itemText(i)],['用途',i.purpose]])+
        box(textArea(red?'驳回理由':'审批意见','comment',red?'请填写原因，便于申请人调整':'填写审批意见',red))+
        (red?'':'<p class="hint">确认后系统将按领用清单自动扣减库存。</p>');
      break;
    }
    case 'stock': {
      title='物资入库';submit='确认入库';
      if (!db.materials.length) r.newItem=true;
      const product=r.newItem?
        input('物资名称','name','填写新品名称')+categoryField('物资分类',[...new Set(db.materials.map(m=>m.category))])+
        input('计量单位','unit','例如：个、把、瓶','maxlength="12"')+
        input('预警数量','threshold','库存低于或等于此数量时提醒','type="number" inputmode="numeric" min="0" max="99999" step="1"'):
        dropdown('入库物资','material_id','请选择物资',db.materials.map(m=>[m.id,m.name+' · '+m.unit]),r.id);
      body=(db.materials.length?`<div class="segments">${btn('已有物资',action('stockMode',0),r.newItem?'':'selected')}${btn('新增物资',action('stockMode',1),r.newItem?'selected':'')}</div>`:'<div class="notice">请先登记第一种物资和本次实际入库数量。</div>')+
        box(product+input('入库数量','qty','输入数量','type="number" inputmode="numeric" min="1" max="99999" step="1"')+
        amount('入库单价','unit_price')+'<div class="amount"><div class="between">本批总价<strong id="stockTotal"></strong></div><small id="stockSummary"></small></div>'+
        photoInput('stock')+textArea('入库说明','note','采购来源、单据编号等信息',false));
      break;
    }
    case 'newWorker':
      title='新增外协人员';submit='保存档案';
      body=box(input('姓名','name','填写姓名','maxlength="40"')+
        input('联系电话','phone','输入手机号或固定电话','type="tel" minlength="5" maxlength="25"')+skillsField()+note());
      break;
    case 'skills': {
      const i=find('workers',r.id);
      title='维护人员技能';submit='保存技能';
      body=info([['外协人员',i.name],['联系电话',i.phone]])+box(skillsField(i.skills));
      break;
    }
    case 'report':
      title='发起报修';submit='提交给设备维保员';
      body=intakePanel(r)+box(
        `<div class="report-source between"><label for="source">报修来源</label>
          <select name="source" id="source"><option value="staff">员工发现</option><option value="member">会员反馈</option></select></div>`+
        input('故障位置','location','例如：健身房休息区')+
        input('故障标题','title','例如：空调出风量小')+
        categoryField('故障类型',skills)+photoInput('fault')+
        textArea('情况说明','description','补充故障现象或影响范围',false));
      break;
    case 'callback': {
      const i=find('tickets',r.id);
      title='登记会员回访';submit='确认已回访';
      body=info([['工单',code(i)],['故障',i.title],['地点',i.location],['完工时间',timeText(i.completed_at)]])+
        '<div class="notice">请先向会员反馈维修结果，再登记回访情况。系统不会自动发送消息。</div>'+
        box(textArea('回访记录','note','填写回复方式和结果，请勿记录会员姓名、电话等隐私'));
      break;
    }
    case 'advance':
      [title,body,submit]=advanceForm(r);
      break;
    case 'showRecord':
      [title,body,submit]=showRecordForm(r);
      break;
    case 'newShow':
      title='新建演出';submit='创建演出场次';body=newShowForm();
      break;
    case 'rate': {
      const show=r.kind==='show',i=find(show?'shows':'repairs',r.id);
      title=show?'戏班评价':'维修评价';submit='提交评价';
      body=`<div class="card"><h2>${esc(i.title)}</h2><small>${esc(show?i.team:find('workers',i.worker_id).name)} · ${i.date}</small></div>`+
        box(dimensions[r.kind].map((label,n)=>`<div class="between scoring"><b>${label}</b><div class="stars">${starInput(n,r.scores[n])}</div></div>`).join('')+
          '<small>点击星星打分，1 星最低，5 星最高。</small>')+
        box(textArea('评价内容','comment',show?'分享表演亮点、现场互动与配合情况':'分享维修效果、服务体验等',false))+
        '<p class="hint">评价对内部员工可见，每人每次可评价一次。</p>';
      break;
    }
  }
  return main(title,`<form id="editor">${body}</form>`,'',`<button type="submit" form="editor" class="primary ${red?'red':''}">${submit}</button>`);
}

async function submitEdit(r,data) {
  Object.keys(data).forEach(k=>{data[k]=data[k].trim();});
  for (const input of $('#editor').elements) {
    if (input.required && input.name && !data[input.name]) {
      input.focus();
      toast('请完整填写必填项');return;
    }
  }
  const toDetail = page=>id=>replace(page,{id});
  switch (r.page) {
    case 'checkout': {
      const items=Object.entries(cart).map(([key,qty])=>({material_id:Number(key),qty}));
      if (!items.length) {toast('请先选择物资');return;}
      return commit('requests',{...data,items},toDetail('request'),'申请已提交，等待审批');
    }
    case 'decision':
      return commit('requests/'+r.id+'/decision',{...data,status:r.status},pop,r.status==='approved'?'已通过，出库成功':'已驳回申请');
    case 'stock': {
      if (!r.photo) {toast('请上传到货照片');return;}
      const product=r.newItem?{threshold:Number(data.threshold)}:{material_id:Number(data.material_id)};
      return commit('stock',{...data,...product,qty:Number(data.qty),unit_price:Number(data.unit_price),photo:r.photo},id=>{
        replace('batch',{id:find('movements',id).batch_id});
      },'物资已入库');
    }
    case 'skills':return commit('workers/'+r.id+'/skills',{skills:parseSkills(data.skills)},pop,'已更新维修技能');
    case 'newWorker':
      return commit('workers',{...data,skills:parseSkills(data.skills)},id=>{
        const parent=routes[routes.length-2];
        if (parent.page==='advance') {
          parent.draft.worker_id=String(id);pop();
        } else replace('worker',{id});
      },'已建立外协档案');
    case 'report':
      if (r.intakeText?.trim() && r.intakeText.trim()!==r.intake?.text &&
          !window.confirm('上方原文尚未重新识别。确认只提交下方已填的报修信息吗？')) return;
      return commit('tickets',{...data,photo:r.photo},toDetail('ticket'),'报修已提交给设备维保员');
    case 'callback':
      return commit('tickets/'+r.id+'/callback',{note:data.note},()=>{
        pop();$('main').scrollTop=0;
      },'会员回访已记录');
    case 'advance':
      if (r.step==='complete' && !r.photo) {toast('请上传完工照片');return;}
      for (const name of ['completed_at','scheduled_at']) if (data[name]) data[name]=data[name].replace('T',' ');
      if (data.worker_id) data.worker_id=Number(data.worker_id);
      if ('cost' in data) data.cost=Number(data.cost);
      return commit('tickets/'+r.id+'/advance',{...data,action:r.step,photo:r.photo},()=>{
        pop();$('main').scrollTop=0;
      },r.step==='follow'?'跟进记录已保存':eventName[r.step]);
    case 'newShow':
      return commit('shows',{...data,fee:Number(data.fee)},toDetail('show'),'演出场次已创建');
    case 'showRecord':
      return saveShowRecord(r,data);
    case 'rate': {
      const blank=r.scores.indexOf(0);
      if (blank!==-1) {toast('请为「'+dimensions[r.kind][blank]+'」打分');return;}
      return commit('reviews',{...data,type:r.kind,target_id:r.id,scores:r.scores},()=>{
        pop();$('main').scrollTop=0;
      },'评价已提交');
    }
  }
}
