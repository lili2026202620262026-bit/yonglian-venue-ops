# 独立三岗演练页

[进入在线演练](https://demo.hollytry.cn/)。演练仅使用合成样例。请勿输入真实业务或个人信息，上传照片请选「示例图片」。

## 同步范围

浏览器为每个标签页启动一个 Web Worker。三个岗位各自登录，通过父页面调用同一个 Worker 中的 Python 业务代码和 SQLite 数据库。操作通过项目原有的权限和流程检查。数据库只在当前标签页的虚拟文件系统中，刷新或关闭即重置。静态站点提供程序和示例资源，不提供跨设备共享的 API。账号管理、改密、外部通知和局域网连接入口在这个版本中关闭。

## 构建和预览

在仓库根目录使用 Python 3.9 或以上版本。第一次构建需要联网。输出目录必须为空，默认下载缓存位于用户主目录的 `.cache/yonglian-pyodide`。

```sh
python web/online/build.py build/online
python -m http.server 8090 --bind 127.0.0.1 --directory build/online
```

打开 [本机预览](http://127.0.0.1:8090/)。部署时仅使用输出目录内的文件，包括 `.nojekyll`。当前 GitHub Pages 从 `codex/pages` 分支根目录发布，主分支的改动需要重新构建后发布。更新站点时保留发布分支内的 CNAME 文件，文件内容为 `demo.hollytry.cn`。请勿将本地运行库、文档、日志或密钥拷入发布目录。

## 新增内容与依赖

- `build.py` 和 `frames.py` 按文件清单打包前端、数据库建表脚本、合成样例及业务代码。构建过程校验依赖摘要。
- `desk.js` 管理视图和指引，`bridge.js` 与 `engine.js` 将业务调用传给页面内的工作线程。`worker.js` 和 `online_demo.py` 初始化数据库。样例账号在支持 Web Crypto 的浏览器中并行计算 PBKDF2，沿用服务端参数。
- [Pyodide 0.28.3](https://github.com/pyodide/pyodide/tree/0.28.3) 和 [CPython 3.13.2](https://github.com/python/cpython/tree/v3.13.2) 来自官方预构建包，按版本锁定文件配套加载 SQLite、hashlib 与 OpenSSL。运行时随站点提供。许可见发布目录 `runtime/LICENSE-*.txt`。前端图标及二维码脚本的许可随 `manager/vendor` 提供。

## 验收

1. 在同一个标签页让前台发起会员报修，维保推进至完工，前台回访，仓管核对交班简报。
2. 领用 1 节 5 号电池，仓管同意后库存从 8 变为 7，补货建议为 32 节。
3. 进入《江南春晓》，填到场 24 人、四星 4 票、五星 16 票。网页显示 20 票和 4.80 分。单独进行员工评价，观众分不变。
4. 另开一个标签页，确认新页面看不到前一页的改动。原页面的结果应当保留，刷新后恢复初始值。
