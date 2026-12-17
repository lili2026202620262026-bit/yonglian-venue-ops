'use strict';

const showReviews = s=>s.reviews.map(v=>({...v,type:'show',target_id:s.id}));
const fmtShowScore = score=>score==null?'暂无':score.toFixed(2)+' 分';
const showWhen = s=>esc(s.date+(s.time?' '+s.time:''));
function personalReviews() {
  return [...db.reviews,...(db.shows||[]).flatMap(showReviews)]
    .filter(i=>i.user_id===db.user.id).sort((a,b)=>b.created_at.localeCompare(a.created_at));
}
function theatreEntry() {
  const n=(db.shows||[]).filter(s=>s.can_record && !s.records.length).length;
  return `<button class="card row wide theatre-entry" ${jump('shows')}>
    <span class="mini hue0">${icon('theatre',22)}</span>
    <span class="content"><b>戏楼演出</b><small>现场服务与收费 · 戏班评价</small></span>
    ${n?`<span class="tag pending">待登记 ${n}</span>`:''}${icon('next',17)}</button>`;
}
function voteStats(votes) {
  const count=votes.reduce((s,v)=>s+v,0);
  const points=votes.reduce((s,v,n)=>s+v*(n+1),0);
  return {count,score:count?points/count:null};
}
function showCard(s) {
  const rec=s.records[0],paper=rec&&voteStats(rec.votes);
  const status=!s.can_record?'未开演':rec?'已登记':'待登记';
  return `<button class="card wide show-card" ${jump('show',s.id)}>
    <span class="between"><strong>${esc(s.title)}</strong>
    <span class="tag ${!s.can_record?'':rec?'approved':'pending'}">${status}</span></span>
    <span class="two">${esc(s.team)} · ${esc(s.category)}</span>
    <small>${showWhen(s)} · ${esc(s.venue)}</small>
    ${rec?`<span class="bottom-row"><span>到场 ${rec.attendance} 人</span><b class="rating">${paper.count?'观众 '+fmtShowScore(paper.score)+' · '+paper.count+' 票':'暂无纸票'}</b></span>`:''}
  </button>`;
}
function showsView(r) {
  if(!db.shows)return main('戏楼演出',empty('请重启电脑上的新版服务，再重新连接'));
  const teams=r.section==='teams',shows=db.shows||[];
  let list='';
  if(teams) {
    list='<p class="sort">按观众纸票加权均分排序，同分时票数多的优先。员工评分单列，未收票的戏班暂不排名。</p>';
    list+=(db.show_teams||[]).map((team,n)=>{
      const first=shows.find(s=>s.team===team.team);
      return `<button class="card wide" ${jump('showTeam',first.id)}>
        <span class="row"><span class="mini hue0">${team.ballots?n+1:'—'}</span>
        <span class="content"><b>${esc(team.team)}</b><small>已演 ${team.count} 场 · ${team.ballots} 票</small></span>
        <span class="rating">${fmtShowScore(team.paper_avg)}</span>${icon('next',16)}</span>
        <span class="bottom-row"><span>演出费 ${cash(team.fee)}</span><span>员工 ${fmtShowScore(team.staff_avg)}</span></span>
      </button>`;
    }).join('')||empty('暂无戏班档案');
  } else {
    list=shows.map(showCard).join('')||empty(admin()?'点击下方按钮创建首场演出':'等待管理员创建演出场次');
  }
  return main('戏楼演出',segments({shows:'演出场次',teams:'戏班口碑'},r.section||'shows')+list,'',
    admin()?btn('新建演出',jump('newShow'),'primary','plus'):'');
}
function showTeamView(r) {
  const name=find('shows',r.id).team;
  const t=db.show_teams.find(v=>v.team===name)||
    {count:0,attendance:0,ballots:0,review_count:0,fee:0,income:0};
  const history=db.shows.filter(s=>s.team===name);
  return main('戏班档案',`
    <section class="card profile"><h2>${esc(name)}</h2>
    <small>已演 ${t.count} 场 · 累计到场 ${t.attendance} 人次</small>
    <div class="bottom-row"><b class="rating">观众 ${fmtShowScore(t.paper_avg)}</b>${t.ballots} 张纸票</div>
    <div class="bottom-row"><strong>员工 ${fmtShowScore(t.staff_avg)}</strong>${t.review_count} 条评价</div></section>
    ${info([['已开演场次演出费',cash(t.fee)],['现场实收合计',cash(t.income)]])}
    ${section('场次与评价')}${history.map(showCard).join('')}`);
}
function showView(r) {
  const s=find('shows',r.id),rec=s.records[0],rows=showReviews(s);
  const canEdit=!rec||admin()||(rec.original_user_id??rec.user_id)===db.user.id;
  let body=`<section class="card profile">
    <div class="between"><h2>${esc(s.title)}</h2><span class="tag">${esc(s.category)}</span></div>
    <small>${showWhen(s)} · ${esc(s.venue)}</small>
    <button class="link" ${jump('showTeam',s.id)}>${esc(s.team)}${icon('next',15)}</button>
    <div class="bottom-row">演出费<strong>${cash(s.fee)}</strong></div></section>`;
  if(s.service) body+=info([['原服务记录',s.service]]);
  if(rec){
    const paper=voteStats(rec.votes);
    body+=section('现场登记',canEdit?'更正记录':'',jump('showRecord',s.id))+
      info([['到场人数',rec.attendance+' 人'],['现场实收',cash(rec.income)],['现场服务',rec.service],['登记人',rec.user_name+' · '+timeText(rec.created_at)]])+
      section('观众纸票 · '+paper.count+' 票')+
      (paper.count?`<div class="card panel"><div class="total"><b>${paper.score.toFixed(2)}</b>观众均分</div>
        <div class="content">${[5,4,3,2,1].map(n=>`<div class="meter">${n} 星<span><i style="width:${100*rec.votes[n-1]/paper.count}%"></i></span>${rec.votes[n-1]} 票</div>`).join('')}</div></div>`:'<div class="notice">本场未收纸票，不计入戏班观众均分。</div>')+
      (rec.note?info([['意见摘要',rec.note]]):'');
  } else {
    body+=s.can_record?'<div class="notice">待登记现场服务、到场人数、收费及观众纸票。每场只登记一份总表。</div>':'<div class="notice">演出尚未开始，开演后可登记及评价。</div>';
  }
  body+=section('员工评价 · '+rows.length+' 条')+scorePanel('show',rows)+
    (rows.map(i=>reviewCard(i)).join('')||empty('暂无员工评价'));
  const controls=(rec?'':btn('现场登记',jump('showRecord',s.id)))+
    (rated(rows)?`<span class="done">${icon('check',16)} 已评价</span>`:btn('评价戏班',action('rate','show'),rec?'primary':'soft'));
  return main('演出详情',body,'',s.can_record?controls:'');
}
function newShowForm(){
  const teams=[...new Set(db.shows.map(s=>s.team))];
  const presets=teams.length?`<div class="presets">${teams.map(t=>btn(esc(t),action('chooseTeam',t),'chip preset')).join('')}</div>`:'';
  return box(input('戏班名称','team','填写新戏班或选择已有戏班')+presets+
    input('演出剧目','title','填写本场剧目')+categoryField('剧种',['越剧','锡剧','沪剧','评弹','黄梅戏']))+
    box(input('演出地点','venue','填写地点','maxlength="80"','永联戏楼')+
    input('演出日期','date','','type="date"',today())+input('开演时间','time','','type="time"')+
    amount('演出费','fee'));
}
function showRecordForm(r){
  const s=find('shows',r.id),rec=s.records[0];
  if(rec && !r.draft)r.draft={...rec,...Object.fromEntries(rec.votes.map((n,k)=>['votes'+(k+1),n||'']))};
  if(!Object.prototype.hasOwnProperty.call(r,'version'))r.version=rec?.id;
  const title=rec?'更正现场登记':'现场登记';
  const body=`<div class="notice"><b>${esc(s.title)}</b> · ${esc(s.team)}<small>${showWhen(s)} · ${esc(s.venue)}</small></div>`+
    box(field('现场服务','service','<textarea rows="2" name="service" id="service" maxlength="500" required placeholder="例如：引导入座、提供茶水"></textarea>')+
      `<div class="show-pair">${input('到场人数','attendance','人数','type="number" min="0" max="99999" inputmode="numeric"')}${amount('现场实收','income')}</div>`)+
    box(`<b>观众纸票汇总</b><small>按星级填写票数，空白按 0 票计。总票数不超过到场人数。</small>
      <div class="vote-fields">${[5,4,3,2,1].map(n=>`<label class="form-row">${n} 星<input aria-label="${n}星票数" type="number" inputmode="numeric" min="0" max="99999" placeholder="0" id="votes${n}" name="votes${n}"></label>`).join('')}</div>
      <div id="voteSummary" aria-live="polite"></div>`+
      textArea('观众意见摘要','note','只记录意见，请勿填写个人信息',false));
  return [title,body,rec?'保存更正':'保存现场登记'];
}
function readVotes(){
  return [1,2,3,4,5].map(n=>Number($('#votes'+n).value));
}
function updateVotes(){
  const votes=readVotes(),{count,score}=voteStats(votes);
  const attendance=$('#attendance').value,summary=$('#voteSummary');
  const error=votes.some(v=>!Number.isInteger(v)||v<0||v>99999)?'票数应为 0 至 99999 的整数':
    attendance && count>Number(attendance)?'纸票数量不能超过到场人数':'';
  summary.classList.toggle('danger',Boolean(error));
  summary.textContent=error||`共 ${count} 票 · ${count?fmtShowScore(score):'暂无评分'}`;
  return error;
}
function saveShowRecord(r,data){
  const error=updateVotes();
  if(error)return toast(error);
  const payload={service:data.service,attendance:Number(data.attendance),income:Number(data.income),
    votes:readVotes(),note:data.note,replace_id:r.version};
  return commit('shows/'+r.id+'/records',payload,()=>{pop();$('main').scrollTop=0;},'已保存现场登记');
}
