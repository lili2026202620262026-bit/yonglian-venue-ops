// 仅 quick_demo 的回环服务开启。用正常登录表单，所有业务动作由演练者完成。
if (window.YL_PRACTICE && window.YL_DEMO) {
  const guide = document.querySelector('#guide')
  const hint = guide.querySelector('span')
  guide.hidden = false
  toggle.click()
  const theatre = guide.querySelector('#theatreGuide')
  let current, showId, theatreMode = false
  guide.querySelector('#hideGuide').onclick = () => { guide.hidden = true }
  theatre.onclick = () => {
    theatreMode = !theatreMode
    theatre.setAttribute('aria-pressed',String(theatreMode))
    theatre.textContent = theatreMode ? '返回主线' : '戏楼指引'
    if(current)renderTip(current)
  }
  const wait = ms => new Promise(resolve => setTimeout(resolve,ms))

  async function enter(frame,selector,ready) {
    let clicked = false
    for(let n=0;n<120;n++){
      const doc = frame.contentDocument
      if(doc?.querySelector(ready))return
      const button = doc?.querySelector(selector)
      if(button && !clicked){
        button.click()
        clicked = true
      }
      await wait(100)
    }
    throw Error('登录未完成，请检查服务后手动选择对应演示身份。')
  }

  function renderTip(data){
    current = data
    let tip
    if(theatreMode){
      const shows = data.shows.filter(s=>s.can_record)
      const target = shows.find(s=>s.id===showId) || shows.find(s=>!s.records.length) || shows[0]
      if(!target){
        tip = '请管理员从手机端新建戏楼演出。开演后即可登记现场总表与员工评价。'
      }else{
        showId = target.id
        const record = target.records[0]
        const title = '《'+target.title+'》'
        if(!record){
          tip = '左侧点「工作台 → 戏楼演出」打开'+title+'，登记服务、到场 24 人、实收 120 元、四星 4 票、五星 16 票。'
        }else{
          const n = record.votes.reduce((a,b)=>a+b,0)
          const mean = n ? '，均分 '+(record.votes.reduce((a,b,i)=>a+b*(i+1),0)/n).toFixed(2) : ''
          tip = title+'已登记 '+n+' 张纸票'+mean+'。员工可单独评价。右侧「戏楼演出」核对本场收支和戏班口碑。'
        }
      }
    }else{
      tip = next(data)
    }
    if(tip!==hint.textContent)hint.textContent=tip
  }

  // 只读取已登录仓管可见的状态。每次演练都是独立数据库，初始没有会员单。
  function next(d){
    const t = d.tickets.find(x=>x.source==='member')
    if(!t)return '左侧前台点「发起报修 → 试用示例」，核对位置、类别和历史案例，再提交给维保员。'
    const id = 'WX'+String(t.id).padStart(5,'0')
    const step = {
      reported:'中间维保端打开这张工单，模拟已经在原系统派单，点「登记提交」并填写单号，如 DEMO-'+t.id+'。',
      dispatched:'查看相似维修案例，选一位师傅，填写维修方案，保留当前预约时间，生成工程单。',
      accepted:'模拟师傅已到，维保员点「确认到场」，记录实际到场情况。',
      onsite:'维保员点「登记完工」，输入费用，使用示例图片并提交。留意左侧会员回访提示。',
      completed:'维保员核实模拟付款结果，点「登记已结清」，填写结果。系统不执行支付。'
    }
    if(t.completed_at && !t.callback)return id+'　左侧前台登记回访，写明已向会员反馈。右侧打开交班简报，核对回访率与待跟款金额。'
    if(t.status!=='closed')return id+'　'+step[t.status]
    const battery = d.materials.find(m=>m.name==='5号电池')
    const request = d.requests.find(r=>r.created_at>=t.created_at && r.user_id===t.reporter_id &&
      r.status!=='rejected' && r.items.some(i=>i.material_id===battery?.id && i.qty===1))
    if(!request)return '回访和结款均已记录。左侧前台回到工作台，领用 1 节 5 号电池，填写用途并提交。'
    if(request.status==='pending')return '右侧仓管打开「领用审批」，确认刚才的 1 节电池申请，同意并出库。'
    return '已出库。库存剩 '+battery.stock+' 节，建议补 '+battery.forecast.suggested_qty+' 节。右侧查看交班简报，点开电池核对批次。'
  }

  async function start(){
    await Promise.all([
      enter(document.querySelector('iframe[title="员工端"]'),'[data-do=demo][data-value=staff]','main .shortcuts'),
      enter(document.querySelector('#tech'),'[data-do=demo][data-value=tech]','main .shortcuts'),
      enter(page,'.login-form .primary','main .kpis')
    ])
    while(!guide.hidden){
      const key = sessionStorage.getItem('yl.web.token')
      if(!key){hint.textContent='请在右侧登录仓管，刷新本页可重新进入演练。';return}
      try{
        const response = await fetch('/api/state',{headers:{Authorization:'Bearer '+key}})
        if(!response.ok)throw Error()
        renderTip(await response.json())
      }catch{hint.textContent='演练服务暂时无法连接，正在重试。'}
      await wait(2500)
    }
  }
  start().catch(err=>{hint.textContent=err.message})
}
