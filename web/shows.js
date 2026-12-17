import {esc,icon,metric,money,time,average,field} from './ui.js'

const record=s=>s.records[0]
const ballots=s=>record(s)?.votes.reduce((sum,n)=>sum+n,0)||0
const paper=s=>ballots(s)?record(s).votes.reduce((sum,n,i)=>sum+n*(i+1),0)/ballots(s):null
const staff=s=>s.reviews.length?average(s.reviews):null
const start=s=>s.date+(s.time?' '+s.time:'')
const status=s=>!s.can_record?'未开演':record(s)?'已登记':'待登记'
const statusTag=s=>`<span class="tag ${!s.can_record?'out':record(s)?'':'pending'}">${status(s)}</span>`
const score=n=>n==null?'':n.toFixed(2)
const rating=(n,count,unit)=>n==null?'—':`<span class="stars">${icon('Star',14)}${score(n)}</span><small>${count} ${unit}</small>`
const item=(title,note)=>`<div class="cut strong" title="${esc(title)}">${esc(title)}</div><small class="cut">${esc(note)}</small>`
const dimensions=['综合','表演水平','互动氛围','守时配合']

export function showMetrics(d){
  const teams=d.show_teams||[]
  const total=k=>teams.reduce((sum,t)=>sum+t[k],0)
  return [
    ['已开演',total('count')+' 场'],
    ['到场人次',total('attendance')],
    ['现场收费',money(total('income'))],
    ['观众纸票',total('ballots')+' 票']
  ].map(pair=>metric(...pair)).join('')
}

export function showColumns(d,tab){
  const shows=d.shows||[]
  if(tab==='teams'){
    // 通过场次关联团名，不使用排序位置作主键，以便在排名刷新后保持详情指向。
    const ids=new Map(shows.map(s=>[s.team,s.id]))
    let rank=0
    const teams=(d.show_teams||[]).map(t=>({...t,id:ids.get(t.team),rank:t.ballots?++rank:''}))
    return ['team',teams,'搜索戏班名称',[
      ['排名',t=>t.rank,t=>t.rank?`<b class="show-rank">${t.rank}</b>`:'—'],
      ['戏班名称',t=>t.team],['已开演',t=>t.count,t=>t.count+' 场'],
      ['观众均分',t=>score(t.paper_avg),t=>rating(t.paper_avg,t.ballots,'票')],['纸票数',t=>t.ballots,false],
      ['员工综合',t=>score(t.staff_avg),t=>rating(t.staff_avg,t.review_count,'人次')],['员工评价数',t=>t.review_count,false],
      ['到场人次',t=>t.attendance],['演出费合计',t=>t.fee,t=>money(t.fee)],['现场收费合计',t=>t.income,t=>money(t.income)]
    ]]
  }
  const rows=shows.filter(s=>tab==='all'||(tab==='planned'?!s.can_record:s.can_record&&!record(s)))
  return ['show',rows,'搜索剧目、戏班、场地或服务',[
    ['开演时间',start,s=>item(s.date,s.time||'未记时刻')],
    ['剧目',s=>s.title,s=>item(s.title,s.team)],['戏班',s=>s.team,false],['建档人',s=>s.user_name,false],
    ['地点',s=>s.venue,s=>item(s.venue,s.category)],['分类',s=>s.category,false],
    ['演出费',s=>s.fee,s=>money(s.fee)],
    ['现场收费',s=>record(s)?.income,s=>record(s)?item(money(record(s).income),'到场 '+record(s).attendance+' 人'):'—'],
    ['到场人数',s=>record(s)?.attendance,false],
    ['观众均分',s=>score(paper(s)),s=>rating(paper(s),ballots(s),'票')],['纸票数',s=>ballots(s),false],
    ...[1,2,3,4,5].map(n=>[n+'星票数',s=>record(s)?.votes[n-1],false]),
    ['员工综合',s=>score(staff(s)),s=>rating(staff(s),s.reviews.length,'人')],['员工评价数',s=>s.reviews.length,false],
    ...dimensions.slice(1).map((label,i)=>[label,s=>s.reviews.length?score(average(s.reviews,i+1)):'',false]),
    ['现场状态',status,statusTag],['现场服务',s=>record(s)?.service||s.service,false],
    ['纸票意见',s=>record(s)?.note,false],['登记人',s=>record(s)?.user_name,false],['登记时间',s=>record(s)?.created_at,false]
  ],s=>s.category]
}

function breakdown(votes,count){
  return `<div class="show-breakdown">${[5,4,3,2,1].map(n=>
    `<div><span>${n} 星</span><i><b style="width:${votes[n-1]*100/count}%"></b></i><span>${votes[n-1]} 票</span></div>`
  ).join('')}</div>`
}

function employees(reviews){
  if(!reviews.length)return '<p class="muted">暂无员工评价</p>'
  return `<div class="rating-grid">${dimensions.map((title,i)=>metric(title,score(average(reviews,i)))).join('')}</div>`+
    reviews.map(r=>`<article>
      <b>${esc(r.user_name)}</b>　<span class="stars">${icon('Star',14)}${r.scores[0]} 分</span>　<small>${time(r.created_at)}</small>
      <p>${esc(r.comment)||'未填写文字评价'}</p><small>${dimensions.slice(1).map((name,i)=>name+' '+r.scores[i+1]).join('　')}</small>
    </article>`).join('')
}

export function showDetail(s){
  const row=record(s),count=ballots(s)
  const summary=`<section class="show-card">
    <div class="show-lead"><div><strong>${esc(s.team)}</strong><div>${esc(start(s))}　${esc(s.venue)} · ${esc(s.category)}</div></div>${statusTag(s)}</div>
    <div class="show-numbers">${metric('演出费',money(s.fee))}${metric('到场人数',row?row.attendance+' 人':'—')}${metric('现场收费',row?money(row.income):'—')}</div>
  </section>`
  const result=row?`<h3>观众纸票 <small>共 ${count} 票</small></h3>
      ${count?`<div class="show-paper"><div class="show-paper-score">${score(paper(s))}<small>平均星级 / 5</small></div>${breakdown(row.votes,count)}</div>`:'<p class="muted">本场未收回纸票</p>'}
      ${row.note?`<div class="show-note">${field('意见摘要',esc(row.note))}</div>`:''}
      <h3>现场服务</h3><p>${esc(row.service)}</p><small>${esc(row.user_name)} · ${time(row.created_at)} 登记</small>`:
    `<div class="notice">${s.can_record?'待工作人员在手机登记现场服务、收费及纸票。':'尚未开演，开演后可在手机登记现场情况。'}</div>`
  return [s.title,summary+result+
    (s.service?`<h3>原服务记录</h3><p>${esc(s.service)}</p>`:'')+
    `<h3>员工评价 <small>${s.reviews.length} 人 · 单独统计</small></h3>${employees(s.reviews)}
    <button class="item detail-link" data-view="team" data-id="${s.id}">查看戏班合作历史 ${icon('ChevronRight',15)}</button>`]
}

export function teamDetail(d,name){
  const t=d.show_teams.find(row=>row.team===name)
  const shows=d.shows.filter(s=>s.team===name)
  const summary=t?`<div class="show-card"><div class="show-lead"><strong>已开演 ${t.count} 场</strong><span>累计到场 ${t.attendance} 人次</span></div>
    <div class="show-numbers">${metric('观众 · '+t.ballots+' 票',score(t.paper_avg)||'—')}${metric('员工 · '+t.review_count+' 人次',score(t.staff_avg)||'—')}</div></div>
    <div class="details">${field('总演出费',money(t.fee))}${field('现场收费',money(t.income))}</div>`:'<div class="notice">暂无已开演场次</div>'
  return [name,summary+`<h3>演出场次 <small>共 ${shows.length} 场</small></h3>${shows.map(s=>`<button class="item" data-view="show" data-id="${s.id}">
    <span class="grow"><strong>${esc(s.title)}</strong><small>${esc(start(s))} · ${esc(s.venue)} · 演出费 ${money(s.fee)}</small></span>
    <span>${ballots(s)?rating(paper(s),ballots(s),'票'):statusTag(s)}</span>${icon('ChevronRight',15)}</button>`).join('')}`]
}
