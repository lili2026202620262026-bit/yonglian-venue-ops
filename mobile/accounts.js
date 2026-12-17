'use strict';

// 不把密码表单纳入通用业务草稿。离开页面即清空。
function accountForm(title, mode, fields, submit, tip='') {
  return main(title,`<form data-account-form="${mode}" autocomplete="off">
    ${box(fields)}${tip?`<p class="muted">${esc(tip)}</p>`:''}
    <button class="primary wide" type="submit">${submit}</button></form>`);
}
function secretFields() {
  const attrs='type="password" autocomplete="new-password" minlength="8" maxlength="64"';
  return input('新密码','password','请设置 8 至 64 位密码',attrs)+input('确认密码','repeat','再输入一次新密码',attrs);
}
function passwordView() {
  return accountForm('修改密码','self',input('原密码','old_password','输入当前登录密码','type="password" autocomplete="current-password"')+secretFields(),
    '确认修改','修改后，所有设备均需重新登录。');
}
const accountRoles={staff:'前台员工',tech:'设备维保员',admin:'仓库管理员'};
async function readAccounts(r) {
  try {
    const {accounts}=await api('accounts');
    if (route()!==r || !token) return;
    r.users=accounts;
  } catch (e) {
    if (route()!==r || !token) return;
    r.error=e.message;
  }
  render();
}
function accountView(r) {
  if (!admin()) return main('账号管理',empty('仅仓库管理员可使用'));
  if (r.create) return accountForm('开通账号','add',
    input('登录账号','username','3 至 32 位字母、数字、下划线或短横线','minlength="3" maxlength="32" autocapitalize="none" autocomplete="off"')+
    input('姓名','name','输入员工姓名','maxlength="30"')+
    input('所属部门','department','输入部门','maxlength="30"',db.user.department)+
    dropdown('岗位权限','role','请选择岗位',Object.entries(accountRoles),'staff')+secretFields(),'确认开通',
    '维保员可跟进全部工单。仓库管理员可审批、入库和管理账号。请提醒新员工首次登录后修改密码。');
  if (r.target) {
    const u=r.target;
    const title=esc(u.name)+' · '+esc(u.username);
    if (r.reset) return accountForm('重置密码','reset',`<h3>${title}</h3>`+secretFields(),'重置密码','重置后，该员工的所有设备均需重新登录。');
    return accountForm(u.enabled?'停用账号':'启用账号','status',
      `<h3>${title}</h3><p>${esc(u.department)} · ${accountRoles[u.role]}</p>`,u.enabled?'确认停用':'确认启用',
      u.enabled?'停用后立即退出所有设备，历史记录保留。未结工单由在职维保员接手。':'将恢复此账号的登录权限。');
  }
  if (!r.users && !r.loading) {r.loading=true;readAccounts(r);}
  const button=(name,id,label)=>btn(label,`data-account="${name}" data-id="${id}"`,'chip');
  const list=r.users?.map(u=>`<section class="card">
    <div class="between"><b>${esc(u.name)}</b><span class="tag ${u.enabled?'approved':'rejected'}">${u.enabled?'启用中':'已停用'}</span></div>
    <p>${esc(u.username)} · ${accountRoles[u.role]}</p><small>${esc(u.department)}</small>
    ${u.id===db.user.id?'<small>当前账号</small>':`<div class="presets">${button('reset',u.id,'重置密码')}${button('status',u.id,u.enabled?'停用账号':'启用账号')}</div>`}
    </section>`).join('');
  return main('账号管理',r.error?empty(esc(r.error)):list??empty('正在读取账号'),button('refresh',0,'刷新'),
    btn('开通新账号','data-account="add"'));
}
document.addEventListener('click',e=>{
  const el=e.target.closest('[data-account]');
  if (!el || busy || route().page!=='accounts' || !admin()) return;
  const mode=el.dataset.account;
  if (mode==='refresh') return replace('accounts');
  if (mode==='add') return push('accounts',{create:true});
  const target=route().users.find(u=>u.id===Number(el.dataset.id));
  if (target) push('accounts',{target,reset:mode==='reset'});
});
document.addEventListener('submit',e=>{
  const mode=e.target.dataset.accountForm;
  if (!mode) return;
  e.preventDefault();
  e.stopPropagation();
  const data=Object.fromEntries(new FormData(e.target)), r=route();
  if (mode!=='status' && data.password!==data.repeat) return toast('两次密码输入不一致');
  delete data.repeat;
  perform(async()=>{
    if (mode==='self') {
      await api('password',data);
      resetLogin();
      toast('密码已修改，请重新登录');
      return;
    }
    if (mode==='add') await api('accounts',data);
    else await api('accounts/'+r.target.id,mode==='status'?{enabled:!r.target.enabled}:data);
    routes.pop();
    replace('accounts');
    toast(mode==='add'?'新账号已开通':mode==='reset'?'密码已重置':'账号状态已更新');
  });
},true);
