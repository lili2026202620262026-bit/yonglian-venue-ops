'use strict';

const $ = selector => document.querySelector(selector);
const app = $('#app');
const nativeApp = navigator.userAgent.includes('YonglianAndroid');
const tabs = {home:'工作台', materials:'物资', workers:'维修', me:'我的'};
const statusName = {pending:'待审批', approved:'已通过', rejected:'已驳回', reported:'待提交', dispatched:'待接单', accepted:'待上门', onsite:'维修中', completed:'待跟款', closed:'已结清'};
const dimensions = {repair:['综合评分','专业程度','维修效果','沟通能力'],show:['综合评分','表演水平','互动氛围','守时配合']};
const secondary = window.self !== window.top && location.search === '?slot=tech';
const storage = secondary ? sessionStorage : localStorage;
const key = secondary ? 'yl.rehearsal.tech' : 'yl.mobile.login';
let token = storage.getItem(key), db, online = true, busy = false, pendingSync = false;
let routes = [{page:'home'}], cart = {}, messageTimer, snapshot = '', fetchVersion=0;
const route = () => routes[routes.length-1];
const admin = () => db.user.role === 'admin';
const tech = () => db.user.role === 'tech';
const roleLabel = () => admin() ? '仓库管理员' : tech() ? '设备维保员' : '前台员工';
const dateTimeNow = () => {
  const now=new Date();
  return new Date(now-now.getTimezoneOffset()*60000).toISOString().slice(0,16);
};
const find = (list,id) => db[list].find(i=> i.id === Number(id));
const esc = v => String(v ?? '').replace(/[<>&"']/g, c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[c]));
const cash = value => '¥' + Number(value).toLocaleString('zh-CN',{maximumFractionDigits:2});
const timeText = t => (t || '').slice(0,16);
const today = () => {
  const d = new Date();
  return new Date(d - d.getTimezoneOffset()*60000).toISOString().slice(0,10);
};
const action = (name,v='') => `data-do="${name}" data-value="${esc(v)}"`;
const btn = (text, act, cls='primary', ico='') => `<button type="button" class="${cls}" ${act}>${ico?icon(ico,17):''}${text}</button>`;
const jump = (page,id='') => action('go',page+':'+id);
const statusTag = status => `<span class="tag ${status}">${statusName[status]}</span>`;
const avatar = (name,id=0) => `<span class="avatar hue${Number(id)%4}">${esc(name.slice(0,1))}</span>`;
const empty = text => `<div class="empty">${icon('empty',34)}${text}</div>`;
const nav = active => `<nav>${Object.entries(tabs).map(([key,name])=>`<button class="${active===key?'active':''}" ${action('tab',key)}>${icon(key,22)}${name}</button>`).join('')}</nav>`;
const main = (title, body, extra='', footer='') => {
  const page = route().page;
  const sub = routes.length>1;
  const backButton = sub ? btn('',action('back'),'back','back').replace('type=', 'aria-label="返回" type=') : '';
  return `<header class="${sub?'sub':''}">${backButton}<h1>${title}</h1>${extra}</header>
    <button id="offline" ${action('sync')} ${online?'hidden':''}>连接中断，显示上次数据 · 点击重试</button>
    <main>${body}</main>
    <footer>${footer?`<div class="foot-action">${footer}</div>`:''}${!sub?nav(page):''}</footer>`;
};

function toast(value) {
  const el = $('#message');
  el.textContent = value;
  el.className = 'show';
  clearTimeout(messageTimer);
  messageTimer = setTimeout(()=>{el.className='';},2600);
}
function setBusy(value) {
  busy = value;
  app.inert = value;
  app.classList.toggle('busy', value);
}
function connect(value) {
  online = value;
  if ($('#offline')) $('#offline').hidden = value;
}
async function api(path, data) {
  const auth = token;
  const controller = new AbortController();
  const timer = setTimeout(()=>controller.abort(),data?.photo ? 30000 : 10000);
  try {
    const res = await fetch('/api/'+path,{
      method:data?'POST':'GET', cache:'no-store', signal:controller.signal,
      headers:{'Content-Type':'application/json', ...(auth?{Authorization:'Bearer '+auth}:{})},
      body:data? JSON.stringify(data):undefined
    });
    const json = await res.json();
    connect(true);
    if (res.status===401 && path!=='login' && auth===token) resetLogin();
    if (!res.ok) throw new Error(json.error || '操作失败，请重试');
    return json;
  } catch(err) {
    if (['AbortError','TypeError','SyntaxError'].includes(err.name)) {
      connect(false);
      throw new Error('连接失败，请检查热点和服务地址');
    }
    throw err;
  } finally { clearTimeout(timer); }
}
function resetLogin() {
  token=null; db=null; snapshot=''; cart={};
  storage.removeItem(key);
  releaseImages();
  $('#zoom')?.remove();
  if (navigator.userAgent.includes('YonglianAndroid/2.0')) location.href='/mobile/_alerts_logout';
  openTab('home');
}
async function login(username,password) {
  const res = await api('login',{username,password,client:'mobile'});
  token = res.token;
  storage.setItem(key,token);
  try {
    await loadState();
    openTab('home');
  } catch(err) { resetLogin(); throw err; }
}
async function loadState(background=false) {
  const auth = token;
  const version=++fetchVersion;
  const json = await api('state');
  if (version!==fetchVersion || auth!==token || (background && busy)) return false;
  const raw = JSON.stringify(json);
  if (snapshot===raw) return false;
  db=json;
  snapshot=raw;
  return true;
}
async function refresh(manual=false) {
  if (!token || !db || pendingSync || busy || document.hidden || $('#zoom')) return;
  const prev=db;
  const previous=new Set(prev.reminders.map(i=>i.key+'/'+i.level));
  pendingSync=true;
  try {
    if (await loadState(true)) {
      // Keep the active editor, file inputs, composition and keyboard intact.
      if ($('#query:focus')) updateList(true);
      else if (!$('form, input:focus, textarea:focus')) render(true);
      else if ($('#stockTotal')) updateStock();
      if (!manual) {
        const first=db.reminders.find(i=>!previous.has(i.key+'/'+i.level));
        const changed=(a,b)=>a.id===b.id && a.status!==b.status;
        const ticket=db.tickets.find(i=>i.reporter_id===db.user.id && prev.tickets.some(t=>changed(t,i)));
        const request=db.requests.find(i=>i.user_id===db.user.id && prev.requests.some(t=>changed(t,i)));
        if (first) toast('新提醒 · '+first.title);
        else if (ticket) toast(code(ticket)+' · '+(pendingCallback(ticket)?'已完工，请回访会员':statusName[ticket.status]));
        else if (request) toast('领用单 #'+request.id+' · '+statusName[request.status]);
      }
    }
    if (manual) toast('数据已同步');
  } catch(err) {
    if (manual || !token) toast(err.message);
  } finally {pendingSync=false;}
}
async function commit(path,data,next,msg) {
  const res = await api(path,data);
  if (path==='requests') cart={};
  try {
    await loadState();
  } catch(err) {
    if (token) openTab('home');
    toast('已保存，重新连接后查看');
    return;
  }
  next(res.id);
  toast(msg);
}
async function perform(fn) {
  if (busy) return;
  setBusy(true);
  try {await fn();}
  catch (err) {toast(err.message);}
  finally {setBusy(false);}
}

function capture() {
  route().top = $('main')?.scrollTop || 0;
  if ($('#editor')) route().draft = Object.fromEntries(new FormData($('#editor')));
}
function render(restore=false) {
  const r=route();
  if (!db) {app.innerHTML=loginView();return;}
  if (restore) capture();
  const html=views[r.page] ? views[r.page](r) : editView(r);
  app.innerHTML=html;
  if (r.draft && $('#editor')) {
    Object.entries(r.draft).forEach(([name,value])=>{
      const input=$('#editor').elements.namedItem(name);
      if (input && input.type!=='file') input.value=value;
    });
  }
  if ($('main')) $('main').scrollTop = r.top || 0;
  const active=$('#filters .on');
  if (active) $('#filters').scrollLeft=active.offsetLeft-$('#filters').offsetLeft-24;
  if (r.page==='materials') showCart();
  if (r.page==='report') highlightCategory();
  if (r.page==='showRecord') updateVotes();
  if ($('#matches')) showMatches(r.id);
  document.querySelectorAll('img[data-photo]').forEach(loadPhoto);
  if ($('#stockTotal')) updateStock();
  if (r.page==='newWorker' || r.page==='skills') markSkills();
}
function openTab(page, values={}) {
  routes = [{page,...values}];
  render();
}
function push(page, values={}) {
  capture();
  if (!nativeApp && routes.length===1 && !history.state?.inside) history.pushState({inside:true},'');
  routes.push({page,...values});
  render();
}
function replace(page, values={}) {
  routes[routes.length-1]={page,...values};
  render();
}
function pop() {
  if (routes.length<=1) return false;
  routes.pop();
  render();
  return true;
}
window.handleAppBack = () => {
  if (busy) return true;
  if ($('#zoom')) {$('#zoom').remove();return true;}
  if (pop()) return true;
  if (route().page!=='home') {openTab('home');return true;}
  return false;
};
if (!nativeApp) window.addEventListener('popstate',()=>{
  if (window.handleAppBack() && routes.length>1) history.pushState({inside:true},'');
});

app.addEventListener('click',event=>{
  const el=event.target.closest('[data-do]');
  if (!el || busy) return;
  event.preventDefault();
  $('#message').className='';
  const v=el.dataset.value, r=route(), id=Number(v);
  switch (el.dataset.do) {
    case 'back': pop(); break;
    case 'go': {
      const [page,value]=v.split(':');
      if (tabs[page]) openTab(page,value ? {section:value} : {});
      else push(page,{id:Number(value)||0});
      break;
    }
    case 'tab': openTab(v);break;
    case 'section': Object.assign(r,{section:v,q:'',filter:'',top:0}); render();break;
    case 'filter': r.filter=v; updateList(); break;
    case 'sync': refresh(true);break;
    case 'password': {
      const password=$('#password');
      password.type=password.type==='password'?'text':'password';
      el.innerHTML=icon(password.type==='password'?'eye':'hidden');
      break;
    }
    case 'demo': perform(()=>login(v,'123456')); break;
    case 'logout':
      perform(async()=>{
        const logout=api('logout',{}).catch(()=>{});
        resetLogin();
        await logout;
      });
      break;
    case 'qty': {
      const mid=Math.abs(id), max=Math.min(99999,find('materials',mid).stock);
      const next=Math.max(0,(cart[mid]||0)+Math.sign(id));
      if (next>max && id>0) {toast('已达到可领上限');break;}
      if (next) cart[mid]=next;
      else delete cart[mid];
      if (r.page==='checkout') {
        if (!Object.keys(cart).length) pop();
        else render(true);
      } else {
        const mainScroll=$('main').scrollTop;
        el.closest('.stepper').outerHTML=stepper(find('materials',mid));
        showCart();
        $('main').scrollTop=mainScroll;
      }
      break;
    }
    case 'decision': push('decision',{id:r.id,status:v}); break;
    case 'alerts': push('alerts',{filter:v});break;
    case 'scope': openTab('workers',{section:'tickets',filter:v}); break;
    case 'task': push('advance',{id:r.id,step:v});break;
    case 'copy': copyTicket(r.id); break;
    case 'intake': perform(()=>extractReport(r));break;
    case 'intakeSample': perform(()=>extractReport(r,true));break;
    case 'suggestedWorker': push('worker',{id,ticket:r.id});break;
    case 'useWorker':
      if (r.page==='worker' && r.ticket) pop();
      if (route().page==='advance') $('#worker_id').value=String(id);
      else push('advance',{id:route().id,step:'accept',worker:id});
      break;
    case 'sample': perform(()=>setPhoto(v,true));break;
    case 'removePhoto': setPhoto(null);break;
    case 'zoom': zoomPhoto(el.querySelector('img').src);break;
    case 'skill': toggleSkill(v);break;
    case 'stockMode':
      if (r.newItem!==Boolean(id)) {capture(); r.newItem=Boolean(id); render();}
      break;
    case 'rate': push('rate',{id:r.id,kind:v,scores:[0,0,0,0]});break;
    case 'star': {
      const [index,score]=v.split(':').map(Number);
      r.scores[index]=score;
      el.closest('.stars').innerHTML=starInput(index,score);
      break;
    }
    case 'preset': {
      const input=$('#category');
      input.value=v;
      document.querySelectorAll('.preset').forEach(b=>b.classList.toggle('on',b===el));
      break;
    }
    case 'chooseTeam': $('#team').value=v;break;
    case 'clear': $('#query').value=''; r.q=''; updateList();break;
  }
});
app.addEventListener('input',event=>{
  const input=event.target;
  if (input.id==='skills') markSkills();
  if ($('#stockTotal')) updateStock();
  if (input.id==='query') {route().q=input.value;updateList();}
  if (input.id==='category') highlightCategory();
  if ($('#voteSummary')) updateVotes();
  if (input.id==='intakeText') {
    route().intakeText=input.value;
    $('#intakeResult').innerHTML=intakeResult(route());
  }
});
app.addEventListener('change',event=>{
  const input=event.target;
  if (input.type==='file' && input.files.length) {
    const file=input.files[0];
    input.value='';
    perform(()=>setPhoto(file));
  }
  if (input.id==='material_id') updateStock();
  if (input.dataset.qty) {
    const id=Number(input.dataset.qty);
    const n=Number(input.value);
    const max=Math.min(99999,find('materials',id).stock);
    if (Number.isInteger(n) && n>=1 && n<=max) cart[id]=n;
    else {input.value=cart[id];toast(max?'请输入 1 至 '+max+' 之间的整数':'库存不足，请移除此项');}
  }
});
app.addEventListener('submit',event=>{
  event.preventDefault();
  const data=Object.fromEntries(new FormData(event.target));
  perform(()=> event.target.id==='login' ? login(data.username.trim(),data.password) : submitEdit(route(),data));
});
async function init() {
  if (token) {
    try {await loadState();}
    catch(err) {resetLogin();toast(err.message);}
  }
  render();
  window.addEventListener('focus',()=>refresh());
  document.addEventListener('visibilitychange',()=>refresh());
  setInterval(()=>refresh(),3000);
}
init();
