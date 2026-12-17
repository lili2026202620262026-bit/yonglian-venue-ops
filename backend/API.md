# 永联文体 · 局域网 API

在项目根目录使用 Python 3.9 及以上版本运行 `python backend/server.py`。只用标准库。管理页位于 `/`，移动端位于 `/mobile/`，默认监听 `0.0.0.0:8765`。首次启动自动在 `backend/data/yonglian.db` 创建示例数据。重复启动会沿用已有数据。可通过 `--host`、`--port`、`--db` 指定监听地址、端口与数据库文件。

使用 `python backend/test_api.py` 在临时数据库中执行接口回归测试。测试包含历史数据升级、角色隔离、并发审批、先进先出分摊、工单全流程、图片权限、待办提醒和备份恢复。测试读取 `mobile/www/samples/stock.jpg` 作为上传样例。

首次启动自动升级旧数据库。旧物资名称和单位、申请、维修流水等保持原样。旧库没有采购单价，升级时以演示价格回算历史批次。已存在按盒计量的乒乓球时另加单只计量的物资。原演出及意见建议记录保存在原表，未办结的设施类问题转入报修。升级与演示数据补充在同一个事务内完成，使用 `PRAGMA user_version=5` 避免重复写入。第 4 版新增 member_reports 表。此前的工单来源按 staff 处理，不生成会员回访。第 5 版为演出增加开演时间和按版本保存的现场总表，旧演出保留原日期、服务记录和评价，缺失的时间显示为空。仅演示库补充合成演出，独立试点库不补演出样例。

单机独立演练可用 `python backend/quick_demo.py` 启动，端口随机，仅绑定回环地址。只有这个入口会在临时演示库启用三岗位登录指引。正常局域网服务与空白试点库均不会自动登录。

## 恢复路演示例

如需重新彩排，先关闭服务并退出打开该库的其他数据库工具。在项目根目录运行 `python backend/reset_demo.py` 仅查看目标及提示。确认恢复时运行 `python backend/reset_demo.py --confirm`。脚本检查 8765 端口和数据库占用情况，先用 SQLite 备份接口将现有内容保存至 `backend/data/backups/` 下按时间命名的文件，校验后再生成当天的演示数据。此操作仅针对默认数据库。重启服务后，请在手机和电脑重新登录。

## 会话与读取

所有接口使用 UTF-8 JSON。除登录、健康检查和网络地址外，均需请求头 `Authorization: Bearer <token>`。会话有效期 24 小时，退出登录时立即失效。演示使用局域网 HTTP，请只在受信任的热点内使用虚拟数据。

失败时返回 HTTP 4xx 与 `{"error":"中文提示"}`。401 需要重新登录，403 表示当前身份或登录端无权限，409 表示业务状态冲突。此时可重新读取状态。ID 为整数，日期为 YYYY-MM-DD，时间为 YYYY-MM-DD HH:mm:ss，均按服务器本地时间记录。字段后的 ? 表示可选。

- GET /api/health → {ok:true}
- GET /api/network → {ips:["192.168.1.100", ...],port:8765}。返回笔记本局域网 IPv4 地址及监听端口。
- POST /api/login `{username,password,client:"mobile"|"web"}` → `{token,user}`。演示账号 staff 和 staff2（前台）、tech（设备维保）、admin（仓管）密码均为 123456。user 包含 id、username、name、department、role。role 为 staff、tech 或 admin。
- POST /api/logout `{}` → `{ok:true}`
- GET /api/state 返回当前账号的业务数据。前台界面每 3 秒自动同步，表单填写期间保留输入。

```
{
  user,
  materials:[{id,name,category,unit,stock,threshold,unit_price,stock_value,last_out_at,oldest_days,stale_qty,forecast}],
  requests:[{id,user_id,user_name,department,items:[{material_id,qty}],purpose,status,created_at,decided_at,decided_by,comment}],
  movements:[{id,material_id,delta,note,user_name,request_id,created_at,batch_id,amount,allocations}],
  batches:[{id,material_id,qty,remaining,unit_price,total,photo_id,note,user_name,created_at,age_days}],
  workers:[{id,name,category,skills,phone,note}],
  repairs:[{id,worker_id,title,location,date,cost,note,feedback_id,user_name,ticket_id,category}],
  reviews:[{id,type:"repair",target_id,user_id,user_name,scores,comment,created_at}],
  shows:[{id,team,title,category,venue,date,time,fee,user_name,service,can_record,records,reviews}],
  show_teams:[{team,count,fee,income,attendance,ballots,paper_avg,review_count,staff_avg}],
  tickets:[{id,title,location,category,description,photo_id,reporter_id,reporter_name,owner_name,status,source,callback,
            created_at,updated_at,stage_at,external_no,worker_id,plan,scheduled_at,arrived_at,completed_at,
            done_photo_id,cost,repair_id,finance_note,closed_at,events:[{id,action,note,user_name,created_at}]}],
  reminders:[{key,type,target_id,title,body,level,due_at,days}]
}
```

管理网页只允许仓管登录，可以查询和审批。移动端三个角色都可报修、申请领用、查看维修历史与外协档案、对已完工的维修评分。仓管可查看所有申请及工单，维保可查看所有工单。其余情况仅返回本人的申请或工单。旧维修的 feedback_id 仅保留历史关联。各 POST 业务接口成功后返回 `{id}`，请刷新状态读取结果。

## 员工账号

仅在手机端操作。建号、重置和改密时新密码为 8 到 64 个字符，原始密码不会保存在数据库或列表中。

- 仓管 GET /api/accounts 返回 `{accounts:[{id,username,name,department,role,enabled}]}`。
- 仓管 POST /api/accounts 提供 `{username,name,department,role,password}`。登录名为 3 至 32 个字母、数字、短横线或下划线，姓名和部门各 1 至 30 个字符。
- 仓管 POST /api/accounts/{id} 提供 `{enabled:true|false}` 或 `{password}`，不可操作自己。停用、重置密码后旧会话失效。停用维保员时，未结单转交给另一位在职维保员，最后一位在职维保员不能停用。
- 个人 POST /api/password 提供 `{old_password,password}`，成功后需重新登录。

## 工单与跟款

移动端可先调用 POST /api/intake，提交 `{"text":"会员反馈：羽毛球馆二楼空调漏水，地面有积水"}`。文本限 500 字。服务使用只读事务生成草稿，不创建工单，不占用单号。返回对象包含以下字段。

| 字段 | 说明 |
| --- | --- |
| title、location、category、description、source | 可修改的标题、地点、类别、描述与来源。无法判定的地点、标题或类别可为空。默认来源为 staff，明确会员转报为 member |
| reasons | 提示字符串列表，含设备词或模型判断依据、缺失地点等 |
| matches | 同地点、标题近似、未完工且当前用户可见的工单，最多 2 条，含 id、title、location、status |
| cases | 从同类最近 100 条维修记录中按标题检索，最多 2 条，含 id、title、category |

文本分析在服务端本地执行。预览会尝试遮盖连续号码或由空格、短横线分隔的长号码，不能替代人工脱敏。请勿录入真实姓名和联系方式。未使用草稿的手填内容也需自行核对。

| 请求 | 权限与字段 |
| --- | --- |
| POST /api/tickets | 移动端全员。title、location、category、description?、photo?、source?，来源为 staff 或 member |
| POST /api/tickets/{id}/callback | 原报修人在移动端登记会员回访。提交 note，1 至 500 字。仅接受已完工或已结清的会员反馈单，重复登记返回 409 |
| POST /api/tickets/{id}/advance | 移动端维保。action 和对应字段见下表 |
| GET /api/tickets/{id}/suggestions | 在工单可见范围内查询外协建议 |
| GET /api/photos/{id} | 带登录凭证获取 JPEG 原图。入库凭证随台账共享，工单附件按工单可见范围返回 |
| GET /api/reminders | 返回 `{reminders:[...]}`，与 state 中的提醒一致 |

首次报修自动生成 report 事件，初始状态为 reported。推进时由后端核对当前节点并写入操作人和时间。同一节点只能推进一次，重复请求返回 409。

会员反馈与财务独立。登记回访后原工单的 callback 从 null 更新为 `{note,user_name,created_at}`，时间线新增 callback 事件，不修改 status 或 stage_at。前台人员自行完成实际回复，服务不代发短信。网页交班简报的回访率以已完工的会员工单为分母，包括已结清工单。超时率以当前未结工单为分母。分母为 0 时显示横线。

| action | 目标状态 | 必要信息 |
| --- | --- | --- |
| dispatch | dispatched | external_no，已在内部系统办理的派单号 |
| accept | accepted | worker_id、plan、scheduled_at |
| arrive | onsite | 自动记录实际到场登记时间 |
| complete | completed | worker_id、completed_at、photo、cost、note?。允许更正实际外协人员，创建唯一维修记录 |
| settle | closed | note，维保员记录财务办理结果。系统不发起支付 |
| follow | 保持当前状态 | note，未结清工单可追加跟进记录，原阶段计时保持不变 |

预约及完工时间支持精确到分钟或秒。预约不得早于派单所在分钟。完工不得早于到场所在分钟或晚于当前时间。同一分钟填报的完工时间按实际到场时间修正下限。报修与维修记录中金额单位为元，数据库以整数分存储。

未结清工单进入维保员和仓管的待办。一个阶段超过 24 小时未推进转为紧急提醒，预约上门晚于这个时间时以预约时间为限。提醒键按工单、阶段和本地自然日生成，同一日追加跟进不重复通知。仓管同时收到待审批、低库存和积压提醒。前台在本人的工单列表查看进度。

## 外协人员

- POST /api/workers `{name,skills,phone,note?}`，仅移动端维保。
- POST /api/workers/{id}/skills `{skills}`，仅移动端维保。skills 为 1 至 12 个分类组成的数组，首项是主类别。
- POST /api/reviews `{type:"repair",target_id,scores,comment?}`，target_id 为维修记录编号。scores 为四个 1 至 5 的整数，依次表示综合、专业程度、维修效果、沟通能力。每人每次限一评。

工单建议返回 `{category,workers:[{id,example}]}`。按当前工单类别匹配人员的全部技能，“其他”类结合标题、描述和设备别名推断。使用连续两三个字的 TF-IDF 余弦相似度匹配人员特长和同类维修历史，综合相似度 65%、同类评价 25% 和同类维修次数 10% 排序。评分以两次 4 星作平滑处理，次数最多计五次。最多建议两人，example 优先提供标题直接相关的历史项目。该功能在本地计算，不自动派单。

## 戏楼演出与戏班评价

网页管理端只读，可按场次或戏班查看、导出。三个岗位均可在手机端查看演出、登记已开演场次的现场总表和评价。演出费与现场实收以元传输，精确到分，均为台账登记，系统不发起付款、收款或退款。

| 操作 | 字段及限制 |
| --- | --- |
| POST /api/shows | 仅手机管理员。team 戏班、title 剧目、category 剧种、venue 场地、date 日期、time 开演时间、fee 演出费。同一场地同一日期和开演时刻不可重复 |
| POST /api/shows/{id}/records | 手机全员。service 现场服务、attendance 到场人数、income 实收、votes 五个非负整数、note 可选意见摘要。仅已开演场次可登记。返回新总表 id |
| 更正现场总表 | 同一 records 接口提交完整字段并附 replace_id，值为当前有效总表 id。只有原登记人或管理员可更正。重复创建、旧版本覆盖和未开演请求均返回 409 |
| POST /api/reviews | type 为 show，target_id 是演出场次 id。scores 为综合、表演水平、互动氛围、守时配合四个 1 至 5 的整数，comment 可选。每名员工每场限评一次 |

示例中到场 24 人，四星 4 票、五星 16 票。没有投票的 4 人不纳入分母。分值按一至五星的顺序传入，票数之和不得超过到场人数。

```json
{"service":"引导入座、散场清点","attendance":24,"income":120,"votes":[0,0,0,4,16],"note":"希望增设字幕"}
```

- shows 中每个场次的 records 只含最新一份总表，未登记时为空数组。除提交字段外返回 id、replace_id、user_id、original_user_id、user_name、created_at。旧版本保存在数据库中，不参与二次汇总。service 在场次层表示旧库服务文字，在总表内表示本次登记的现场服务。
- shows 下的 reviews 为本场员工评价，含 id、user_id、user_name、scores、comment、created_at。state 顶层 reviews 保持原有的维修评价格式。
- show_teams 按同名戏班汇总已开演场次。count 为场数，fee 和 income 分别为演出费和实收合计，attendance 为到场人次。paper_avg 按所有场次的星级总分除以总票数 ballots。staff_avg 仅取员工综合分，review_count 为员工评价数。无样本的均分为 null。按观众原始均分从高到低排列，同分时票多者在前，无票不参与排名。

## 入库和领用

- POST /api/stock `{material_id,qty,unit_price,photo,note?}`，仅移动端仓管。首次建档时用 `{name,category,unit,threshold}` 代替 material_id。返回入库流水编号。
- POST /api/requests `{items:[{material_id,qty}],purpose}`，移动端全员。每种物资限一行，提交时不占用库存。
- POST /api/requests/{id}/decision `{status:"approved"|"rejected",comment?}`，仓管可从管理网页或手机审批。通过后按批次时间及编号先进先出，出库成本为各批次实际分摊之和。任一物资库存不足时整单回滚。驳回须填写理由。

库存低于或等于 threshold 时提醒。剩余批次自入库满 90 个自然日起计入积压，满 365 天提高提醒级别。unit_price 取最近入库单价，stock_value 取全部现存批次金额之和。流水 delta 正值表示入库，负值表示出库。amount 始终按非负金额展示。

每种物资的 forecast 按最近 30 个自然日（含今天）实际出库流水实时计算。待审批、被驳回及入库数据不计入用量。结果供仓管判断补货量，不自动采购。

| 字段 | 含义 |
| --- | --- |
| used_30 | 30 天内出库总量 |
| active_days | 有出库的自然日数，同日多次只算一天 |
| days_left | 以 30 天日均用量估算现有库存可用天数，向下取整。无出库时为 null，表示样本不足 |
| suggested_qty | 将未来 14 天的预计用量向上取整，加上预警下限，再减去现有库存。负数按 0 计。无出库时仅建议补足预警下限 |

## 输入范围

- 图片为 `data:image/jpeg;base64,...`，解码后不超过 1 MiB。提交的整个 JSON 最多 1.5 MiB。
- 数量为 1 至 99999 的整数，预警线为 0 至 99999 的整数。金额 0 至 99999999.99 元，最多两位小数。
- 联系电话长度为 5 至 25 个字符，至少含 5 位数字，支持空格、加号、半角括号和短横线。
- 外协人员姓名及单个技能分类最多 40 字，标题、物资名称、内部单号与地点最多 80 字，计量单位最多 12 字。用途、方案、描述、意见、备注等最多 500 字。
