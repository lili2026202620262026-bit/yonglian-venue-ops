import {$,esc,icon,avatar,brand,connect,qrCode,prepare,pages,csvFile} from './ui.js'
import {dashboard} from './dashboard.js'
import {handover,briefText} from './handover.js'
import {records,detail,firstTab} from './records.js'

const app=$('#app'),dialog=$('dialog'),key='yl.web.token'
let auth=sessionStorage.getItem(key),db,last='',syncId=0,saving=false,toastId,stack=[],network
const state={page:'home',days:7,num:1,filter:'',query:'',tab:''}

function notify(text){
  const t=$('#toast')
  t.textContent=text
  t.classList.add('on')
  clearTimeout(toastId)
  toastId=setTimeout(()=>t.classList.remove('on'),3000)
}

async function api(endpoint,payload){
  const token=auth
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000)
  try{
    const res=await fetch('/api/'+endpoint,{
      method:payload?'POST':'GET',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},
      signal:controller.signal,body:payload?JSON.stringify(payload):undefined
    })
    const obj=await res.json()
    if(!res.ok){
      if(res.status===401&&token===auth&&endpoint!=='login')signOut()
      throw new Error(obj.error||'请求失败')
    }
    return obj
  }catch(e){
    if(['AbortError','SyntaxError','TypeError'].includes(e.name))throw new Error('连接失败，请检查电脑上的本地服务')
    throw e
  }finally{clearTimeout(timer)}
}

function signOut(){
  auth=null
  db=null
  last=''
  syncId++
  sessionStorage.removeItem(key)
  dialog.close()
  state.page='home'
  login()
}

function login(){
  app.innerHTML=`<div class="login"><header>${brand}${connect}</header>
  <div class="login-body">
    <section><span class="seal">永联</span><div class="intro">文体运营管理平台</div>
      <div class="login-links">${icon('Wrench')}维修跟进<span></span>${icon('ClipboardCheck')}领用审批<span></span>${icon('Boxes')}库存分析</div>
    </section>
    <form class="login-form">
      <h1>管理员登录</h1><p>请使用仓库管理员账号进入工作台</p>
      <label for="username">登录账号</label><div class="input">${icon('UserRound')}<input required id="username" placeholder="请输入账号" autocomplete="username" value="${window.YL_DEMO?'admin':''}"></div>
      <label for="password">登录密码</label><div class="input">${icon('LockKeyhole')}<input required id="password" type="password" placeholder="请输入密码" autocomplete="current-password" value="${window.YL_DEMO?'123456':''}"><button type="button" data-action="eye" aria-label="显示密码">${icon('Eye')}</button></div>
      <div class="error" role="alert"></div>
      <button class="btn primary">登录管理端 ${icon('ArrowRight')}</button>
      <div class="demo-note">${window.YL_DEMO?'演示账号已预填，使用虚拟业务数据':'请使用仓库管理员为你开通的独立账号'}</div>
    </form>
  </div></div>`
  $('.login-form').onsubmit=async e=>{
    e.preventDefault()
    const btn=$('.login-form .primary')
    if(btn.disabled)return
    btn.disabled=true
    $('.error',app).textContent=''
    try{
      const res=await api('login',{client:'web',username:$('#username').value.trim(),password:$('#password').value})
      auth=res.token
      sessionStorage.setItem(key,auth)
      await sync(true)
    }catch(err){
      if($('.error',app))$('.error',app).textContent=err.message
    }finally{btn.disabled=false}
  }
}

function renderShell(){
  app.innerHTML=`<aside>
    ${brand}
    <nav>${Object.entries(pages).map(([p,[name,symbol]])=>`
      ${p==='tickets'||p==='requests'||p==='shows'?`<div class="navlabel">${p==='tickets'?'设备维保':p==='shows'?'文娱活动':'物资管理'}</div>`:''}
      <button data-go="${p}" title="${name}">${icon(symbol,19)}<span>${name}</span><b hidden></b></button>`).join('')}
    </nav>
    <div class="side-art"></div>
    <div class="side-note">${icon('Layers',16)}${window.YL_DEMO?'本地演示环境':'场馆试点环境'}</div>
  </aside>
  <div class="workspace">
    <header class="top"><button data-action="minimize" class="square" aria-label="折叠导航">${icon('PanelLeft',19)}</button>
      <div class="crumb">管理后台 ${icon('ChevronRight',14)}<span></span></div>
      <button id="sync" title="点击立即刷新" data-action="sync"></button>${connect}
      <div class="account"><button data-action="account">${avatar(db.user.name)}<span>${esc(db.user.name)}</span>${icon('ChevronDown',15)}</button>
        <div class="menu panel" hidden><small>${esc(db.user.department)} · 仓库管理员</small><button data-action="logout">${icon('LogOut',16)}退出登录</button></div>
      </div>
    </header>
    <main></main>
  </div>`
}

function draw(){
  if(!db)return
  if(!$('main'))renderShell()
  $('.crumb span').textContent=pages[state.page][0]
  document.title=pages[state.page][0]+' · 永联文体'
  document.querySelectorAll('nav button').forEach(btn=>{
    const p=btn.dataset.go
    btn.classList.toggle('active',p===state.page)
    const badge=$('b',btn),n=({requests:db.pending.length,tickets:db.urgent.length,inventory:db.low.length})[p]
    badge.hidden=!n
    badge.textContent=n||''
  })
  const input=document.activeElement?.id==='query'?$('#query'):null
  const pos=input?.selectionStart
  $('main').innerHTML=state.page==='home'?dashboard(db,state.days):state.page==='handover'?handover(db):records(db,state)
  if(input&&$('#query')){
    $('#query').focus({preventScroll:true})
    $('#query').setSelectionRange(pos,pos)
  }
}

function syncStatus(ok){
  const el=$('#sync')
  if(el){
    el.classList.toggle('offline',!ok)
    el.innerHTML=ok?'<i></i>已同步 '+new Date().toTimeString().slice(0,8):icon('WifiOff',15)+' 连接中断，点击重试'
  }
}
async function sync(force=false){
  if(!auth)return
  const id=++syncId
  try{
    const data=await api('state')
    if(id!==syncId)return
    if(data.user.role!=='admin'){signOut();return}
    const sig=JSON.stringify(data)
    if(force||last!==sig){
      const fault=db&&data.tickets?.some(t=>!db.tickets.some(old=>old.id===t.id))
      const incoming=db&&data.requests.some(r=>r.status==='pending'&&!db.requests.some(old=>old.id===r.id))
      db=prepare(data)
      draw()
      last=sig
      if(fault)notify('收到新报修，已进入维保待办')
      else if(incoming)notify('收到新的物资领用申请')
      if(dialog.open&&stack.length&&!saving){
        const comment=$('#comment')?.value
        const y=dialog.scrollTop, active=document.activeElement?.id==='comment'
        const selection=active?[$('#comment').selectionStart,$('#comment').selectionEnd]:null
        openDetail()
        if(comment&&$('#comment'))$('#comment').value=comment
        if(selection&&$('#comment')){$('#comment').focus();$('#comment').setSelectionRange(...selection)}
        dialog.scrollTop=y
      }
    }
    syncStatus(true)
  }catch(err){
    if(id!==syncId)return
    syncStatus(false)
    if(!db){signOut();$('.error',app).textContent=err.message}
    else if(force)notify(err.message)
  }
}

function navigate(page,tab){
  Object.assign(state,{page,tab:['home','handover'].includes(page)?'':tab||firstTab(page),filter:'',query:'',num:1})
  draw()
  window.scrollTo(0,0)
}

function modal(title,html){
  dialog.innerHTML=`<header>${stack.length>1?`<button class="square" data-action="back" aria-label="返回">${icon('ArrowLeft')}</button>`:''}
  <h2 id="modal-title">${esc(title)}</h2><button data-action="close" aria-label="关闭" class="square">${icon('X',21)}</button></header>
  <div class="modal-body">${html}</div>`
  if(!dialog.open)dialog.showModal()
  dialog.scrollTop=0
}
let photoUrls=[]
function clearPhotos(){
  photoUrls.forEach(url=>URL.revokeObjectURL(url))
  photoUrls=[]
}
dialog.addEventListener('close',clearPhotos)
async function loadPhoto(img){
  const token=auth
  try{
    const response=await fetch('/api/photos/'+img.dataset.src,{headers:{Authorization:'Bearer '+token}})
    if(!response.ok)throw Error('photo')
    const blob=await response.blob()
    if(token!==auth||!img.isConnected||!dialog.open)return
    const url=URL.createObjectURL(blob)
    photoUrls.push(url)
    img.src=url
  }catch{if(img.isConnected)img.replaceWith('图片加载失败，请重试')}
}
function openDetail(){
  const {view,id}=stack.at(-1)
  clearPhotos()
  modal(...detail(db,view,id))
  dialog.querySelectorAll('img[data-src]').forEach(loadPhoto)
}

async function decide(status,id){
  if(saving)return
  const comment=$('#comment').value.trim()
  if(!comment&&status==='rejected'){
    $('.error',dialog).textContent='请填写驳回原因'
    $('#comment').focus()
    return
  }
  saving=true
  dialog.inert=true
  try{
    await api('requests/'+id+'/decision',{status,comment})
    dialog.close()
    stack=[]
    notify(status==='approved'?'审批通过，已自动出库并记录流水':'已驳回，处理意见已同步至申请人')
    await sync(true)
  }catch(err){
    if($('.error',dialog))$('.error',dialog).textContent=err.message
    notify(err.message)
    await sync()
  }finally{saving=false;dialog.inert=false}
}

function displayNetwork(ip){
  const url='http://'+ip+':'+network.port+'/mobile/'
  const target=$('#phone-address')
  target.innerHTML=`${qrCode(url)}<b>${ip}:${network.port}</b><small>${url}</small>`
}
async function showNetwork(){
  stack=[]
  modal('连接手机端','正在获取笔记本的网络地址…')
  try{
    network=await api('network')
    const ips=network.ips
    modal('连接手机端',`<div class="phone">
      <p>让笔记本连接手机热点，在安卓 App 中输入笔记本的 IP，或用手机浏览器扫码。</p>
      ${ips.length>1?`<select id="ip" aria-label="笔记本网卡">${ips.map(ip=>`<option value="${ip}">笔记本 IP　${ip}</option>`).join('')}</select>`:''}
      <div id="phone-address">${ips.length?'':'暂未找到局域网地址，请连接手机热点后重试。'}</div>
      <a class="btn" href="/mobile/" target="_blank" rel="noopener">${icon('Smartphone',16)}预览手机端</a>
      ${window===window.top?'<a class="btn" href="/rehearsal.html" target="_blank" rel="noopener">同屏演练 ↗</a>':''}
    </div>`)
    if(ips.length)displayNetwork(ips[0])
  }catch(err){modal('连接手机端',esc(err.message))}
}

document.addEventListener('click',async e=>{
  const menu=$('.menu')
  if(menu&&!e.target.closest('.account'))menu.hidden=true
  if(e.target===dialog){
    const box=dialog.getBoundingClientRect()
    if(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom)dialog.close()
  }
  const btn=e.target.closest('button,[data-view]')
  if(!btn||btn.disabled||saving)return
  const {action,go,id,days,tab,num,view,decision}=btn.dataset
  if(go)navigate(go,id)
  if(tab)navigate(state.page,tab)
  if(days){state.days=Number(days);draw()}
  if(num){state.num=Number(num);draw()}
  if(view){
    if(!dialog.open)stack=[]
    const prev=stack.findIndex(s=>s.view===view&&s.id===id)
    if(prev!==-1)stack.length=prev
    stack.push({view,id})
    openDetail()
  }
  if(decision)await decide(decision,id)
  switch(action){
    case 'minimize':app.classList.toggle('compact');break
    case 'account':menu.hidden=!menu.hidden;break
    case 'download':csvFile(...records(db,state,true));break
    case 'copy-handover':{
      if($('#sync')?.classList.contains('offline')){notify('当前连接中断，请先刷新核对数据');break}
      const text=briefText(db)
      try{
        await navigator.clipboard.writeText(text)
        notify('已复制脱敏交班摘要，可粘贴至班组群')
      }catch{
        if(!db)return
        stack=[]
        modal('复制交班摘要','<p>当前浏览器限制自动复制，请手动复制下方文字。</p><textarea readonly rows="10" aria-label="脱敏交班摘要">'+esc(text)+'</textarea>')
        $('textarea',dialog).select()
      }
      break
    }
    case 'sync':await sync(true);break
    case 'print':window.print();break
    case 'close':dialog.close();break
    case 'back':stack.pop();openDetail();break
    case 'connect':await showNetwork();break
    case 'logout':
      api('logout',{}).catch(()=>notify('网络异常，已清除本机登录状态'))
      signOut()
      break
    case 'eye':{
      const pw=$('#password'),hide=pw.type==='text'
      pw.type=hide?'password':'text'
      btn.innerHTML=icon(hide?'Eye':'EyeOff')
      btn.ariaLabel=hide?'显示密码':'隐藏密码'
    }
  }
})
let composing=false
function search(el){
  state.query=el.value
  state.num=1
  draw()
}
document.addEventListener('compositionstart',()=>{composing=true})
document.addEventListener('compositionend',e=>{composing=false;if(e.target.id==='query')search(e.target)})
document.addEventListener('input',e=>{if(!composing&&e.target.id==='query')search(e.target)})
document.addEventListener('change',e=>{
  if(e.target.id==='filter'){state.filter=e.target.value;state.num=1;draw()}
  if(e.target.id==='ip')displayNetwork(e.target.value)
})
const background=()=>{if(db&&!document.hidden&&!saving&&!composing)sync()}
setInterval(background,3000)
window.addEventListener('focus',background)
document.addEventListener('visibilitychange',background)
if(auth)sync(true)
else login()
