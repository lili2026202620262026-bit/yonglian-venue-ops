;(()=>{
'use strict'

// 三个独立登录页始终保留，切换视图时不打断尚未提交的表单。
function setUpDesk(){
  const main = document.querySelector('main')
  const narrow = matchMedia('(max-width:1119px)')
  const buttons = document.querySelectorAll('[data-mode]')
  const manager = document.querySelector('[data-role=manager] iframe')
  const guide = document.getElementById('guide')
  const showGuide = document.getElementById('showGuide')
  window.page = manager
  let selected = 'all'

  function fitManager(){
    const width = manager.parentElement.clientWidth
    // 宽屏保留后台两栏，屏幕较窄时改用管理端原生的响应式导航和表格。
    const scale = width >= 640 && !main.classList.contains('single') ? Math.min(1,width/946) : 1
    manager.style.width = manager.style.height = 100/scale+'%'
    manager.style.transform = 'scale('+scale+')'
  }
  function render(){
    const mode = narrow.matches && selected==='all' ? 'front' : selected
    main.classList.toggle('single',mode!=='all')
    for(const panel of main.children) panel.hidden = mode!=='all' && panel.dataset.role!==mode
    for(const button of buttons) button.setAttribute('aria-pressed',String(button.dataset.mode===mode))
    fitManager()
  }
  for(const button of buttons) button.onclick=()=>{selected=button.dataset.mode;render()}
  narrow.addEventListener('change',render)
  new ResizeObserver(fitManager).observe(manager.parentElement)
  render()

  // 仅折叠指引，保留 practice.js 的事件订阅和当前步骤。
  guide.addEventListener('click',event=>{
    if(!event.target.closest('#hideGuide'))return
    event.stopPropagation()
    guide.classList.add('collapsed')
    showGuide.hidden = false
    showGuide.focus()
  },true)
  showGuide.onclick=()=>{
    guide.classList.remove('collapsed')
    showGuide.hidden = true
    document.getElementById('theatreGuide').focus()
  }
  document.getElementById('reset').onclick=()=>{
    if(confirm('重来会清除当前标签页的所有演练记录和未提交内容，恢复初始样例。确定重来吗？')) location.reload()
  }
}

function until(ready){
  return new Promise((resolve,reject)=>{
    const expires=Date.now()+30000
    const check=()=>{
      if(ready())return resolve()
      if(Date.now()>expires)return reject(new Error('岗位页面载入超时'))
      setTimeout(check,100)
    }
    check()
  })
}
function loadGuide(){
  return new Promise((resolve,reject)=>{
    const script=document.createElement('script')
    script.src='practice.js'
    script.onload=resolve
    script.onerror=()=>reject(new Error('无法载入演练指引'))
    document.body.append(script)
  })
}

let latest
function updateProgress({text,percent}){
  latest={text,percent}
  const meter=document.getElementById('progress')
  if(!meter)return
  document.querySelector('#status label').textContent=text
  meter.value=Math.round(percent)
  document.querySelector('#status output').textContent=meter.value+'%'
}
const onProgress=e=>updateProgress(e.detail)
addEventListener('demo-progress',onProgress)
const started=window.demoReady
// 运行环境可能在页面解析完成前就返回了错误。
started?.catch(()=>{})
addEventListener('DOMContentLoaded',async()=>{
  if(latest)updateProgress(latest)
  const desk=document.getElementById('desk')
  const loading=document.getElementById('loading')
  const frames=[...document.querySelectorAll('iframe')]
  const ready=frame=>frame.contentDocument?.querySelector(frame===window.page?'#app main .kpis':'#app main .shortcuts')
  try{
    if(!started)throw new Error('运行环境未载入')
    await started
    removeEventListener('demo-progress',onProgress)
    setUpDesk()
    updateProgress({text:'正在打开前台、维保和仓管工作台…',percent:96})
    for(const frame of frames)frame.src=frame.dataset.src
    await until(()=>frames.every(frame=>ready(frame)||frame.contentDocument?.querySelector(
      frame===window.page?'#app .login-form .primary':'#app [data-do=demo]'
    )))
    await loadGuide()
    await until(()=>frames.every(ready))
    loading.hidden=true
    desk.hidden=false
  }catch(error){
    removeEventListener('demo-progress',onProgress)
    console.error(error)
    document.querySelector('#status label').textContent=error.message.includes('WebAssembly')?
      '请使用新版浏览器打开，或先查看实操截图。':
      '体验版载入失败，请检查网络后重试，或先查看实操截图。'
    document.querySelector('#status output').hidden=true
    document.getElementById('progress').hidden=true
    const retry=document.getElementById('retry')
    retry.hidden=false
    retry.onclick=()=>location.reload()
  }
})
})()
