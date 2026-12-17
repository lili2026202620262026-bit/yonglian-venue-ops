'use strict';

const views = {
  shows:showsView,show:showView,showTeam:showTeamView,
  accounts:r=>accountView(r), password:r=>passwordView(r),
  home:homeView, me:meView, materials:listView, requests:listView, approval:listView, movements:listView,
  workers:listView, alerts:listView, inventory:listView, request:requestView, worker:workerView,
  repair:targetView, ticket:ticketView, product:productView, batch:batchView, reviews:myReviews
};

function settingsLink() {
  return nativeApp?`<a class="settings" href="/mobile/_server_settings">${icon('server',16)}服务器设置${icon('next',14)}</a>`:'';
}
function loginView() {
  return `<div class="welcome">
    <div class="identity"><h1>${brand(40)}永联文体</h1><p>员工移动工作台</p></div>
    <section class="login card">
      <h2>账号登录</h2>
      <form id="login">
        <label class="field">${icon('me')}<input name="username" aria-label="账号" autocapitalize="off" autocomplete="username" required placeholder="请输入账号"></label>
        <label class="field">${icon('lock')}<input id="password" name="password" aria-label="密码" autocomplete="current-password" type="password" required placeholder="请输入密码">
          <button aria-label="切换密码显示" type="button" ${action('password')}>${icon('eye')}</button>
        </label>
        <button class="primary wide">登录</button>
      </form>
      ${window.YL_DEMO?`<div class="divider">演示快捷登录</div>
      <div class="row">
      ${[['staff','姚小满','前台员工'],['tech','张工','设备维保员'],['admin','顾明远','仓库管理员']].map(([account,name,role],i)=>`<button class="quick" ${action('demo',account)}>${avatar(name,i)}<span>${role}<small>${name}</small></span></button>`).join('')}
      </div>`:''}
    </section>
    ${settingsLink()}
  </div>`;
}

function shortcut(text,ico,act,color=0,count=0) {
  return `<button class="shortcut" ${act}><span class="symbol hue${color}">${icon(ico,24)}${count?`<i>${count}</i>`:''}</span>${text}</button>`;
}
function section(title,more='',act='') {
  return `<div class="heading"><h2>${title}</h2>${more?btn(more+icon('next',14),act,'link'):''}</div>`;
}
function homeView() {
  const now=new Date(), hr=now.getHours(), label=hr<6?'夜深了':hr<11?'早上好':hr<14?'中午好':hr<18?'下午好':'晚上好';
  const date=`${now.getMonth()+1}月${now.getDate()}日　星期${'日一二三四五六'[now.getDay()]}`;
  const pending=db.requests.filter(x=>x.status==='pending');
  const own=db.requests.filter(i=>i.user_id===db.user.id);
  const mine=db.tickets.filter(i=>i.reporter_id===db.user.id);
  const waiting=mine.filter(pendingCallback);
  const urgent=db.reminders.filter(i=>i.level==='urgent');
  const low=db.materials.filter(i=>i.stock<=i.threshold);
  const stale=db.materials.filter(i=>i.stale_qty>0);
  const suggested=db.materials.filter(i=>i.forecast?.suggested_qty>0);
  const quickReport=shortcut('发起报修','camera',jump('report'),0);
  const quickClaim=shortcut('物资领用','materials',jump('materials'),2);
  let links,mainContent='';
  if (tech()) {
    links=quickReport+shortcut('维修工单','list',jump('workers'),1)+shortcut('外协档案','me',jump('workers','people'),2)+shortcut('跟款提醒','money',action('scope','completed'),3);
    const total=status=>db.tickets.filter(x=>x.status===status).length;
    const first=db.tickets.filter(i=>i.status==='reported').sort((a,b)=>b.id-a.id)[0];
    mainContent=section('维保待办','全部提醒',action('alerts'))+
      `<div class="card queue">${Object.keys(nextSteps).map(key=>`<button ${action('scope',key)}><strong>${total(key)}</strong><small>${statusName[key]}</small></button>`).join('')}</div>`+
      (first?section('最新报修','全部工单',jump('workers'))+ticketCard(first):'')+
      section('超时提醒','查看全部',action('alerts','urgent'))+
      (urgent.slice(0,3).map(reminderCard).join('')||empty('暂无超时工单'));
  } else if (admin()) {
    links=shortcut('领用审批','review',jump('approval'),1,pending.length)+shortcut('物资入库','stock',jump('stock'),0)+shortcut('库存台账','materials',jump('inventory'),2)+quickReport;
    mainContent=section('仓库待办','全部提醒',action('alerts'))+
      `<div class="card flush">
        ${reminder('review',1,pending.length+' 份领用申请待审批',pending.length?pending[0].user_name+' · '+pending[0].purpose:'暂无待审批申请',jump('approval'),'去审批')}
        ${reminder('truck',0,'建议补货 '+suggested.length+' 种物资','按近 30 天消耗估算未来 14 天需求',jump('inventory',3),'看建议')}
        ${reminder('warn',3,low.length+' 种物资库存偏低',low.map(i=>i.name).join('、')||'库存充足',jump('inventory',1),'查看')}
        ${reminder('timer',2,stale.length+' 种物资有积压','库存批次已满 90 天',jump('inventory',2),'查看')}
      </div>`+
      section('最近入库','出入库记录',jump('movements'))+
      (db.batches.slice(0,1).map(batchCard).join('')||empty('暂未入库'));
  } else {
    links=quickReport+quickClaim+shortcut('我的报修','workers',action('scope','mine'),1)+shortcut('我的申请','list',jump('requests'),3);
    mainContent=section('我的报修','全部报修',action('scope','mine'))+
      (mine.slice(0,2).map(ticketCard).join('')||`<div class="card flush">${reminder('camera',0,'发现设备故障？','记录现场情况，交给设备维保员',jump('report'),'去报修')}</div>`)+
      section('领用进度','我的申请',jump('requests'))+
      (own.slice(0,2).map(requestCard).join('')||empty('暂无领用申请'));
  }
  return main(`${brand(30)}永联文体`,`
    <div class="hero">
      <span>${date}</span><h2>${label}，${esc(db.user.name)}</h2>
      <div class="org">${esc(db.user.department)} · ${roleLabel()}</div>
    </div>
    <div class="card shortcuts">${links}</div>
    ${theatreEntry()}
    ${waiting.length?`<div class="card flush member-todo">
      ${reminder('phone',3,'待我回访 · '+waiting.length+' 单',waiting[0].location+' · '+waiting[0].title,action('scope','callback'),'查看')}</div>`:''}
    ${mainContent}
  `,`<div class="row"><button class="sync" aria-label="同步数据" ${action('sync')}>${icon('sync',19)}</button>
    ${tech()||admin()?`<button class="notify" aria-label="工作提醒" ${action('alerts')}>${icon('bell',22)}${db.reminders.length?`<i>${db.reminders.length}</i>`:''}</button>`:`<button aria-label="我的" ${jump('me')}>${avatar(db.user.name)}</button>`}</div>`);
}
function reminder(ico,color,title,sub,act,label) {
  return `<button class="line" ${act}><span class="mini hue${color}">${icon(ico)}</span>
    <span class="content"><b>${esc(title)}</b><small class="cut">${esc(sub)}</small></span><span class="pill">${label}</span></button>`;
}
function menu(name,ico,act) {
  return `<button class="line menu" ${act}>${icon(ico,20)}<span class="content">${esc(name)}</span>${icon('next',16)}</button>`;
}
function meView() {
  const user=db.user;
  const requests=db.requests.filter(i=>i.user_id===user.id);
  const reviews=personalReviews();
  return main('我的',`
    <section class="card profile">
      <div class="row">${avatar(user.name,admin()?1:0)}<div><h2>${esc(user.name)} <span class="tag">${roleLabel()}</span></h2><small>${esc(user.department)} · ${esc(user.username)}</small></div></div>
      <div class="stats">${[[requests.length,'我的申请',jump('requests')],[db.tickets.filter(x=>x.reporter_id===user.id).length,'我的报修',action('scope','mine')],[reviews.length,'我的评价',jump('reviews')]].map(([count,text,act])=>`<button ${act}>${count}<small>${text}</small></button>`).join('')}</div>
    </section>
    <div class="card flush">
      ${menu('我的领用申请','list',jump('requests'))}
      ${admin()?menu('领用审批','review',jump('approval'))+menu('物资入库','stock',jump('stock')):''}
      ${menu('出入库记录','log',jump('movements'))}
      ${menu('我的评价','star',jump('reviews'))}
        ${menu('戏楼演出','theatre',jump('shows'))}
      ${menu('我的报修','workers',action('scope','mine'))}
      ${admin()||tech()?menu('工作提醒','bell',action('alerts')):''}
      ${admin()?menu('账号管理','me',jump('accounts')):''}
      ${menu('修改密码','lock',jump('password'))}
      ${navigator.userAgent.includes('YonglianAndroid/2.0')?`<a href="/mobile/_alerts" class="line menu">${icon('bell')}<span class="content">系统提醒设置</span>${icon('next',16)}</a>`:''}
    </div>
    ${btn('退出并切换账号',action('logout'),'card logout wide','switch')}
    ${settingsLink()}
  `);
}

function segments(options,active) {
  return `<div class="segments">${Object.entries(options).map(([key,title])=>btn(title,action('section',key),key===active?'selected':'')).join('')}</div>`;
}
function listView(r) {
  let title,extra='',top='',placeholder='',footer='';
  const add = (text,page) => btn(text,jump(page),'link','plus');
  switch(r.page) {
    case 'materials':
      title='物资领用';extra=admin()?btn('库存台账',jump('inventory'),'link','list'):btn('出入库记录',jump('movements'),'link','log');
      placeholder='搜索物资名称或分类';
      top=`<div class="card shortcuts compact">
        ${shortcut('我的申请','list',jump('requests'))}
        ${admin()?shortcut('领用审批','review',jump('approval'),3,db.requests.filter(i=>i.status==='pending').length)+shortcut('物资入库','stock',jump('stock'),1):''}</div>`;
      footer='<div id="cart"></div>';
      break;
    case 'requests': case 'approval':
      title=r.page==='approval'?'领用审批':'我的申请';
      if (r.filter===undefined && (r.page==='approval'||r.id===1)) r.filter='pending';
      placeholder=r.page==='approval'?'搜索申请人、物资、用途':'搜索物资、用途';break;
    case 'movements': title='出入库记录';placeholder='搜索物资、经办人或备注';break;
    case 'inventory':
      title='库存台账';placeholder='搜索物资名称或分类';
      if (r.filter===undefined) r.filter=({1:'low',2:'stale',3:'suggest'})[r.id] || '';
      top=`<div class="card shortcuts compact">${shortcut('物资入库','stock',jump('stock'))}${shortcut('出入库记录','log',jump('movements'),1)}</div>`;
      break;
    case 'alerts':
      title='工作提醒'; placeholder='搜索提醒或待办内容';
      top=tech()?'<div class="notice">每个节点满 24 小时未推进开始每日提醒。若预约上门时间更晚，从预约时间开始提醒。</div>':'';
      break;
    case 'workers': {
      r.section=r.section||'tickets';
      title='维修管理';
      extra=r.section==='people' && tech()?add('新增人员','newWorker'):add('发起报修','report');
      top=segments({tickets:'维修工单',people:'外协档案',repairs:'完工记录'},r.section);
      placeholder={tickets:'搜索工单号、位置或故障',people:'搜索姓名、手机号或技能',repairs:'搜索维修项目、地点或姓名'}[r.section];
      break;
    }
  }
  const [chips,content]=listContent(r);
  return main(title,`${top}
    <label class="search">${icon('search',18)}<input id="query" type="search" aria-label="搜索" placeholder="${placeholder}" value="${esc(r.q)}">
      <button id="clear" aria-label="清空搜索" ${action('clear')} ${r.q?'':'hidden'}>${icon('close',17)}</button>
    </label>
    <div id="filters">${chips}</div><div id="results">${content}</div>`,extra,footer);
}
function updateList(preserve=false) {
  const [chips,content]=listContent(route());
  const left=$('#filters').scrollLeft;
  const top=$('main').scrollTop;
  $('#clear').hidden=!route().q;
  $('#filters').innerHTML=chips;
  $('#filters').scrollLeft=left;
  $('#results').innerHTML=content;
  $('main').scrollTop=preserve?top:0;
  document.querySelectorAll('img[data-photo]').forEach(loadPhoto);
}
function listContent(r) {
  const key=r.section||r.page;
  const match=(...args)=>args.join(' ').toLowerCase().includes((r.q||'').trim().toLowerCase());
  let items,filters=[], draw,filterBy,none='暂无记录';
  const statusFilters=arr=>arr.map(k=>[k,statusName[k]]);
  const categories=rows=>[...new Set(rows.map(i=>i.category))].map(k=>[k,k]);
  switch (key) {
    case 'materials':
      items=db.materials.filter(i=>match(i.name,i.category));
      filters=categories(db.materials);filterBy=i=>i.category;draw=materialRow;none='暂无物资';break;
    case 'requests': case 'approval':
      items=db.requests.filter(i=>(key==='approval'||i.user_id===db.user.id) && match(i.user_name,i.purpose,itemText(i)));
      filters=statusFilters(['pending','approved','rejected']); filterBy=i=>i.status; draw=requestCard;none='暂无领用申请';break;
    case 'movements':
      items=db.movements.filter(i=>match(material(i.material_id).name,i.note,i.user_name));
      filters=[['in','入库'],['out','出库']];filterBy=i=>i.delta>0?'in':'out';draw=movementRow;break;
    case 'people':
      items=db.workers.filter(i=>match(i.name,i.phone,i.skills.join(' '),i.note));
      items.sort((a,b)=>average(workerReviews(b.id))-average(workerReviews(a.id)));
      filters=[...new Set(db.workers.slice().reverse().flatMap(i=>i.skills))].map(k=>[k,k]);
      filterBy=i=>i.skills;draw=workerCard;none='暂无外协人员';break;
    case 'tickets':
      items=db.tickets.filter(i=>match(code(i),i.title,i.location,i.category,i.description,i.reporter_name,i.external_no));
      items.sort((a,b)=>b.id-a.id);
      filters=[...(admin()||tech()?[['mine','我报修的']]:[]),['callback','待我回访'],['member','会员反馈'],...statusFilters(Object.keys(nextSteps).concat('closed'))];
      if (!admin()&&!tech() && r.filter==='mine') r.filter='';
      filterBy=i=>[i.status,i.source,i.reporter_id===db.user.id?'mine':'',pendingCallback(i)&&i.reporter_id===db.user.id?'callback':''];
      draw=ticketCard;none='还没有工单，可在右上角发起报修';break;
    case 'alerts':
      items=db.reminders.filter(i=>match(i.title,i.body));
      filters=[['urgent','紧急'],['ticket','维修工单'],...(admin()?[['request','待审批'],['low','补货'],['stale','积压']]:[])];
      filterBy=i=>[i.type,i.level];draw=reminderCard;none='暂无工作提醒';break;
    case 'inventory':
      items=db.materials.filter(i=>match(i.name,i.category));
      filters=[['suggest','建议补货'],['low','低库存'],['stale','积压']];
      filterBy=i=>[i.stock<=i.threshold?'low':'',i.stale_qty?'stale':'',i.forecast?.suggested_qty>0?'suggest':''];
      if(r.filter==='stale') items.sort((a,b)=>b.oldest_days-a.oldest_days);
      if(r.filter==='suggest') items.sort((a,b)=>(a.forecast?.days_left??Infinity)-(b.forecast?.days_left??Infinity));
      draw=productCard;none='暂无物资';break;
    case 'repairs':
      items=db.repairs.filter(i=>match(i.title,i.note,i.location,find('workers',i.worker_id).name));
      filters=[['new','待我评价'],['done','我已评价']];filterBy=i=>rated(reviews('repair',i.id))?'done':'new';draw=repairCard;none='暂无维修记录';break;
  }
  function fits(i,k) {
    const values=filterBy(i);
    return Array.isArray(values)?values.includes(k):values===k;
  }
  if (r.filter && !filters.some(([k])=>k===r.filter)) r.filter='';
  const chips=[['','全部'],...filters].map(([k,title])=>{
    const count=items.filter(i=>!k||fits(i,k)).length;
    const showCount=['requests','approval','tickets','inventory','alerts'].includes(key);
    return btn(esc(title)+(showCount?' '+count:''),action('filter',k),k===(r.filter||'')?'chip on':'chip');
  }).join('');
  if (r.filter) items=items.filter(i=>fits(i,r.filter));
  const rows=items.map(draw).join('');
  const count=key==='people' && rows ? `<p class="sort">共 ${items.length} 位维修人员 · 按综合评分排序</p>`:'';
  const content=key==='materials' && rows ? `<section class="card flush">${rows}</section>`:rows;
  const tip=key==='inventory' && r.filter==='suggest'?'<p class="sort">按预计可用天数排序，点击物资查看计算依据。</p>':'';
  return [chips,tip+(count+content || empty(r.q?'没有匹配的结果':r.filter?'该分类下暂无记录':none))];
}

const material = id => find('materials',id);
const itemText = i => i.items.map(x=>material(x.material_id).name+' × '+x.qty).join('、');
function stepper(m) {
  const n=cart[m.id]||0;
  const checkout=route().page==='checkout';
  return `<div class="stepper">
    ${n?`<button aria-label="减少${esc(m.name)}" ${action('qty',-m.id)}>${icon('minus',17)}</button>${checkout?`<input type="number" aria-label="${esc(m.name)}数量" inputmode="numeric" data-qty="${m.id}" min="1" max="${m.stock}" value="${n}" required>`:`<b>${n}</b>`}`:''}
    <button aria-label="增加${esc(m.name)}" class="more" ${action('qty',m.id)} ${n>=m.stock?'disabled':''}>${icon('plus',17)}</button>
  </div>`;
}
function materialRow(m) {
  const ico=/运动|健身|体育|球/.test(m.category+m.name)?'sport':/维修|工具/.test(m.category)?'workers':'materials';
  return `<div class="line">
    <span class="mini hue${m.id%4}">${icon(ico,21)}</span>
    <div class="content"><b>${esc(m.name)}</b><small class="${m.stock<=m.threshold?'warn':''}">${esc(m.category)} · 库存 ${m.stock} ${esc(m.unit)}${m.stock<=m.threshold?' · 偏低':''}</small></div>
    ${stepper(m)}</div>`;
}
function showCart() {
  const kinds=Object.keys(cart).length;
  const area=$('#cart').parentElement;
  area.hidden=!kinds;
  if (kinds) $('#cart').innerHTML=`<span>${icon('cart')}已选 ${kinds} 种物资</span>${btn('填写申请'+icon('arrow',18),jump('checkout'))}`;
}
function requestCard(i) {
  const user=route().page==='approval'?i.user_name+' · '+i.department:timeText(i.created_at);
  return `<button class="card wide" ${jump('request',i.id)}>
    <span class="between"><span>${esc(user)}</span>${statusTag(i.status)}</span>
    <b class="two">${esc(itemText(i))}</b><small class="cut">用途　${esc(i.purpose)}</small>
    ${route().page==='approval'?`<small>${timeText(i.created_at)}</small>`:''}
  </button>`;
}
function info(rows) {
  return `<dl class="card">${rows.map(([label,text])=>`<div><dt>${label}</dt><dd>${esc(text)}</dd></div>`).join('')}</dl>`;
}
function requestView(r) {
  const i=find('requests',r.id);
  const can=admin() && i.status==='pending';
  const items=i.items.map(({material_id,qty})=>{
    const m=material(material_id);
    const change=db.movements.find(x=>x.request_id===i.id && x.material_id===m.id);
    const after=change?balanceAfter(change):m.stock;
    const balance=change?`出库前 ${after+qty} · 剩余 ${after} ${esc(m.unit)}`:`当前库存 ${m.stock} ${esc(m.unit)}`;
    return `<div class="line"><span class="content">${esc(m.name)}<small class="${can && qty>m.stock?'warn':''}">${balance}</small></span><strong>× ${qty} ${esc(m.unit)}</strong></div>`;
  }).join('');
  const decision=i.status!=='pending'?section('审批记录')+info([['审批人',i.decided_by],['审批时间',timeText(i.decided_at)],['审批意见',i.comment||'已通过，物资已出库']]):'';
  return main('领用详情',`
    <div class="between"><h2>领用单 #${i.id}</h2>${statusTag(i.status)}</div>
    ${info([['申请人',i.user_name+' · '+i.department],['申请时间',timeText(i.created_at)],['领用用途',i.purpose]])}
    ${section('领用清单 · '+i.items.length+' 种')}
    <div class="card flush">${items}</div>${decision}`,'',
    can?btn('驳回',action('decision','rejected'),'soft danger')+btn('通过并出库',action('decision','approved')):'');
}
const reviews = (kind,id) => db.reviews.filter(i=>i.type===kind && i.target_id===id);
const rated = rows => rows.some(i=>i.user_id===db.user.id);
const average = (rows,n=0) => rows.length ? rows.reduce((s,i)=>s+i.scores[n],0)/rows.length : 0;
function workerReviews(id) {
  const targets=new Set(db.repairs.filter(i=>i.worker_id===id).map(i=>i.id));
  return db.reviews.filter(i=>i.type==='repair' && targets.has(i.target_id));
}
function rating(rows) {
  return rows.length?`<span class="rating">${icon('star',15,true)}${average(rows).toFixed(1)} <span>${rows.length} 条评价</span></span>`:'<span class="muted">暂无评价</span>';
}
function workerCard(i) {
  const count=db.repairs.filter(x=>x.worker_id===i.id).length;
  return `<button class="card wide row" ${jump('worker',i.id)}>
    ${avatar(i.name,i.id)}
    <span class="content"><b>${esc(i.name)} ${skillTags(i)}</b>
      <small>${esc(i.phone)} · ${count} 次维修</small>
      <span class="score">${rating(workerReviews(i.id))}</span>
    </span>${icon('next',17)}</button>`;
}
function repairCard(i) {
  const rows=reviews('repair',i.id), worker=find('workers',i.worker_id);
  return `<button class="card wide" ${jump('repair',i.id)}>
    <span class="between"><b>${esc(i.title)}</b><span class="muted">${cash(i.cost)}</span></span>
    <small>${esc(worker.name)} · ${esc(i.location)} · ${i.date}</small>
    <span class="bottom-row">${rating(rows)}<span class="${rated(rows)?'muted':'link'}">${rated(rows)?'已评价':'去评价'} ${icon('next',14)}</span></span>
  </button>`;
}
function scorePanel(kind,rows) {
  if (!rows.length) return '';
  return `<section class="card panel">
    <div class="total"><b>${average(rows).toFixed(1)}</b><span>综合评分</span><small>${rows.length} 条评价</small></div>
    <div class="content">${dimensions[kind].slice(1).map((label,n)=>{
      const score=average(rows,n+1);
      return `<div class="meter">${label}<span><i style="width:${score*20}%"></i></span>${score.toFixed(1)}</div>`;
    }).join('')}</div></section>`;
}
function reviewCard(i,link=false) {
  const target=find(i.type==='show'?'shows':'repairs',i.target_id);
  const mine=i.user_id===db.user.id;
  return `<article class="card">
    <div class="row">${avatar(i.user_name,i.user_id)}<div class="content"><b>${esc(i.user_name)}${mine?' <span class="tag">我</span>':''}</b><small>${timeText(i.created_at)}</small></div>
      <span class="stars-small" aria-label="${i.scores[0]} 星">${[1,2,3,4,5].map(n=>icon('star',15,n<=i.scores[0])).join('')}</span></div>
    ${i.comment?`<p>${esc(i.comment)}</p>`:''}
    <small class="subscores">${dimensions[i.type].slice(1).map((d,n)=>d+' '+i.scores[n+1]).join('　')}</small>
    ${link?btn(esc(target.title)+icon('next',15),jump(i.type,target.id),'bottom-row wide'):''}
  </article>`;
}
function workerView(r) {
  const i=find('workers',r.id);
  const rows=workerReviews(i.id), repairs=db.repairs.filter(x=>x.worker_id===i.id);
  const tel=i.phone.replace(/[^0-9+]/g,'');
  return main('人员档案',`
    <section class="card"><div class="row">${avatar(i.name,i.id)}<div class="content">
      <h2>${esc(i.name)} ${skillTags(i)}</h2>
      <a class="tel" href="tel:${tel}">${icon('phone',16)}${esc(i.phone)}</a></div></div>
      ${i.note?`<p>${esc(i.note)}</p>`:''}</section>
    ${scorePanel('repair',rows)}
    ${segments({records:'维修记录 '+repairs.length,comments:'全部评价 '+rows.length},r.section||'records')}
    ${r.section==='comments'?rows.map(x=>reviewCard(x,true)).join('')||empty('暂无评价'):repairs.map(repairCard).join('') || empty('暂无完工记录')}
  `,'',tech()?(r.ticket?btn('选择此人',action('useWorker',i.id)):btn('维护人员技能',jump('skills',i.id),'primary','edit')):'');
}
function targetView(r) {
  const i=find('repairs',r.id), rows=reviews('repair',r.id);
  const worker=find('workers',i.worker_id);
  const done=rated(rows);
  const data=[['维修地点',i.location],['维修日期',i.date],['维修费用',cash(i.cost)],['维修备注',i.note||'无'],['登记人',i.user_name]];
  return main('完工记录',`
    <div class="between"><h2>${esc(i.title)}</h2><span class="tag">${esc(i.category||worker.category)}</span></div>
    <div class="card flush">${menu(worker.name+' · 查看外协档案','workers',jump('worker',worker.id))}
      ${i.ticket_id && find('tickets',i.ticket_id)?menu('查看原工单','list',jump('ticket',i.ticket_id)):''}</div>
    ${info(data)}
    ${section('维修评价 · '+rows.length)}
    ${scorePanel(r.page,rows)}
    ${rows.map(x=>reviewCard(x)).join('')||empty('暂无评价')}
  `,'',done?`<span class="done">${icon('check',17)} 已完成本次评价</span>`:btn('评价本次维修',action('rate','repair'),'primary','star'));
}
function myReviews() {
  const rows=personalReviews();
  return main('我的评价',rows.map(i=>reviewCard(i,true)).join('') || empty('暂无评价'));
}
