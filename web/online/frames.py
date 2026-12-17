"""将三岗演练的浏览器界面复制到独立静态目录，不修改局域网版。"""

from pathlib import Path
from shutil import copyfile


MOBILE = (
    "index.html", "app.js", "art.js", "photos.js", "workflow.js", "theatre.js",
    "views.js", "intake.js", "forms.js", "accounts.js", "style.css", "jiangnan.svg",
    "samples/done.jpg", "samples/fault.jpg", "samples/stock.jpg",
)
MANAGER = (
    "index.html", "app.js", "dashboard.js", "handover.js", "records.js", "shows.js",
    "ui.js", "style.css", "vendor/icons.svg", "vendor/lucide-LICENSE.txt",
    "vendor/qrcode.js", "vendor/QRCode-LICENSE.txt", "vendor/qrcode-terminal-LICENSE.txt",
)

# 在生成阶段适配相对路径与登录状态，避免对原始服务或站点根路径的依赖。
EDITS = {
    "mobile/index.html": (('src="/runtime.js"', 'src="../bridge.js"'),),
    "mobile/app.js": (
        ("secondary ? sessionStorage : localStorage", "window.demoStorage"),
        ("  if (navigator.userAgent.includes('YonglianAndroid/2.0')) location.href='/mobile/_alerts_logout';", ""),
        ("连接失败，请检查热点和服务地址", "演练暂时中断，请刷新后重试"),
    ),
    "mobile/photos.js": (("'/mobile/samples/", "'./samples/"),),
    "mobile/views.js": (
        ("""return nativeApp?`<a class="settings" href="/mobile/_server_settings">${icon('server',16)}服务器设置${icon('next',14)}</a>`:'';""", "return '';"),
        ("""${navigator.userAgent.includes('YonglianAndroid/2.0')?`<a href="/mobile/_alerts" class="line menu">${icon('bell')}<span class="content">系统提醒设置</span>${icon('next',16)}</a>`:''}""", ""),
        ('href="tel:${tel}"', 'title="演示号码"'),
        ("${admin()?menu('账号管理','me',jump('accounts')):''}", ""),
        ("${menu('修改密码','lock',jump('password'))}", ""),
    ),
    "manager/index.html": (
        ('src="/runtime.js"', 'src="../bridge.js"'),
        ('href="/style.css"', 'href="./style.css"'),
        ('src="/app.js"', 'src="./app.js"'),
        ('src="/vendor/', 'src="./vendor/'),
    ),
    "manager/app.js": (
        ("sessionStorage", "window.demoStorage"),
        ("${connect}", ""),
        ("本地演示环境", "独立演练环境"),
        ("连接失败，请检查电脑上的本地服务", "演练暂时中断，请刷新后重试"),
        ('href="/mobile/"', 'href="../mobile/index.html"'),
        ('href="/rehearsal.html"', 'href="../index.html"'),
    ),
    "manager/style.css": (("url(/mobile/", "url(../mobile/"),),
    "manager/ui.js": (('href="/vendor/', 'href="./vendor/'),),
    "practice.js": (
        ("仅 quick_demo 的回环服务开启。", "仅独立演练页开启。"),
        ("  toggle.click()\n", ""),
        ("sessionStorage.getItem('yl.web.token')", "window.demoManagerToken"),
        ("await fetch('/api/state'", "await window.demoFetch('/api/state'"),
        # 手机上由用户切换操作区，不依赖固定的左右顺序。
        ("左侧点", "前台点"), ("左侧", ""), ("中间维保端", "维保端"),
        ("右侧「戏楼演出」", "管理端「戏楼演出」"), ("右侧仓管", "仓管"),
        ("右侧", "管理端"),
    ),
}


def _copy(src: Path, out: Path, name: str):
    dst = out / name
    dst.parent.mkdir(parents=True, exist_ok=True)
    if src.suffix not in (".js", ".css", ".html"):
        copyfile(src, dst)
        return

    text = src.read_text(encoding="utf-8").replace('"/logo.svg"', '"../logo.svg"')
    for before, after in EDITS.get(name, ()):
        if before not in text:
            raise ValueError(f"{name} 已变化，请检查静态版适配项 {before!r}")
        text = text.replace(before, after)
    if "sessionStorage" in text or "localStorage" in text:
        raise ValueError(f"{name} 不应持久化在线演练数据")
    dst.write_bytes(text.encode("utf-8"))


def build_frames(root: Path, out: Path):
    """只导出清单中的界面、许可和合成样例。"""
    web = root / "web"
    for name in ("logo.svg", "demo-sample.jpg", "theatre-sample.jpg", "practice.js"):
        _copy(web / name, out, name)
    _copy(web / "online" / "bridge.js", out, "bridge.js")
    for name in MOBILE:
        _copy(root / "mobile" / "www" / name, out, "mobile/" + name)
    for name in MANAGER:
        _copy(web / name, out, "manager/" + name)
