'use strict'

function progress(percent, text) {
  postMessage({type:'progress', percent, text})
}

// 在加载 Python 的同时用浏览器原生 PBKDF2 准备四个公开样例账号。
// 迭代数与 app.password_hash 一致，每个标签页、每个账号均使用独立的随机盐。
async function demoKeys() {
  if (!crypto.subtle) return []
  const key = await crypto.subtle.importKey('raw',new TextEncoder().encode('123456'),'PBKDF2',false,['deriveBits'])
  const hex = bytes => Array.from(bytes,b => b.toString(16).padStart(2,'0')).join('')
  return Promise.all(Array.from({length:4},async () => {
    const salt = crypto.getRandomValues(new Uint8Array(16))
    const digest = await crypto.subtle.deriveBits({name:'PBKDF2',salt,iterations:300000,hash:'SHA-256'},key,256)
    return [hex(salt),hex(new Uint8Array(digest))]
  }))
}

async function start() {
  progress(6, '正在加载本页独立的运行环境…')
  const base = new URL('runtime/', self.location.href)
  const load = self.fetch.bind(self)
  // 静态托管没有可控的 Content-Encoding。只解压这一份固定的 WASM 文件。
  const wasmUrl = new URL('pyodide.asm.wasm',base).href
  self.fetch = async (input, init) => {
    if ((input.url || String(input)) !== wasmUrl) return load(input, init)
    const result = await load(wasmUrl + '.bin',init)
    if (!result.ok) throw new Error('未能载入演练组件')
    const stream = result.body.pipeThrough(new DecompressionStream('gzip'))
    return new Response(stream, {headers:{'Content-Type':'application/wasm'}})
  }
  importScripts(new URL('pyodide.js', base).href)
  progress(18, '正在启动浏览器内的 Python…')
  const [py,bundle,accounts] = await Promise.all([
    loadPyodide({indexURL:base.href,packages:['sqlite3','hashlib']}),
    load('venue.zip').then(r => {
      if (!r.ok) throw new Error('无法加载演练样例')
      return r.arrayBuffer()
    }),
    demoKeys().catch(() => [])
  ])
  progress(68, '正在创建独立的 SQLite 数据库…')
  py.unpackArchive(bundle,'zip',{extractDir:'/venue'})
  py.globals.set('demo_keys',JSON.stringify(accounts))
  progress(80, '正在准备合成工单、库存与演出记录…')
  const handle = py.runPython("import sys\nsys.path.insert(0,'/venue/backend')\nfrom online_demo import boot\nboot(demo_keys)")
  self.onmessage = ({data:{id,method,route,token,body}}) => {
    try {
      const reply = JSON.parse(handle(method,route,token,body))
      postMessage({id,...reply})
    } catch (e) {
      console.error(e)
      postMessage({id,status:500,content:JSON.stringify({error:'处理失败，请重试或重新开始演练'})})
    }
  }
  postMessage({type:'ready'})
}

start().catch(e => {
  console.error(e)
  postMessage({type:'error',message:String(e)})
})
