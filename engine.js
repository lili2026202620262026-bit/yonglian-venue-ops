// 只在当前页面保存会话。三个独立岗位共用同一个工作线程。
(() => {
  'use strict'
  window.YL_DEMO = window.YL_PRACTICE = true
  const pending = new Map()
  let serial = 0, worker, failure
  window.demoReady = new Promise((resolve, reject) => {
    if (!window.Worker || !window.WebAssembly || !window.DecompressionStream) {
      reject(new Error('请使用支持 WebAssembly 和流式解压的现代浏览器'))
      return
    }
    worker = new Worker('worker.js')
    const timer = setTimeout(() => stop('演示资源加载超时'), 115000)
    function stop(message) {
      clearTimeout(timer)
      failure = new Error(message)
      reject(failure)
      for (const item of pending.values()) item.reject(failure)
      pending.clear()
      worker.terminate()
    }
    worker.onerror = e => stop(e.message || '无法启动浏览器内的演练服务')
    worker.onmessage = ({data}) => {
      if (data.type === 'error') return stop(data.message)
      if (data.type === 'progress') {
        window.dispatchEvent(new CustomEvent('demo-progress', {detail:data}))
        return
      }
      if (data.type === 'ready') {
        clearTimeout(timer)
        return resolve()
      }
      const item = pending.get(data.id)
      if (!item) return
      pending.delete(data.id)
      const bytes = data.photo ? Uint8Array.from(atob(data.content), c => c.charCodeAt(0)) : data.content
      item.resolve(new Response(bytes, {
        status:data.status,
        headers:{'Content-Type': data.photo ? 'image/jpeg' : 'application/json; charset=utf-8'}
      }))
    }
  })

  // 如果浏览器不支持所需能力，等 desk.js 显示备用入口。
  window.demoReady.catch(() => {})
  window.demoFetch = async (route, init={}) => {
    if (!route.startsWith('/api/')) throw new TypeError('无效演练路径')
    await window.demoReady
    if (failure) throw failure
    const {signal} = init
    const id = ++serial
    const token = (new Headers(init.headers).get('Authorization') || '').replace(/^Bearer /i,'')
    let abort
    try {
      return await new Promise((resolve, reject) => {
        abort = () => {
          pending.delete(id)
          reject(new DOMException('请求已中止','AbortError'))
        }
        if (signal?.aborted) return abort()
        signal?.addEventListener('abort', abort, {once:true})
        pending.set(id, {resolve,reject})
        worker.postMessage({id, route, token, method:init.method || 'GET', body:init.body || '{}'})
      })
    } finally {
      signal?.removeEventListener('abort',abort)
    }
  }
})()
