// 每个岗位独立登录，只有本次演练的管理端令牌供父页读取交班状态。
(() => {
  'use strict'
  window.YL_DEMO = window.YL_PRACTICE = true
  try {
    if (parent === window || typeof parent.demoFetch !== 'function') {
      location.replace('../index.html')
      return
    }
  } catch {
    location.replace('../index.html')
    return
  }

  // 保留样图的静态加载。业务请求只发给同源父页的浏览器内运行时。
  const loadAsset = window.fetch.bind(window)
  window.fetch = (input, init) => {
    if (typeof input === 'string' && input.startsWith('/api/')) {
      return parent.demoFetch(input, init)
    }
    return loadAsset(input, init)
  }

  const values = new Map()
  window.demoStorage = {
    getItem(key) { return values.get(key) ?? null },
    setItem(key, value) {
      values.set(key, value)
      if (key === 'yl.web.token') parent.demoManagerToken = value
    },
    removeItem(key) {
      values.delete(key)
      if (key === 'yl.web.token') parent.demoManagerToken = null
    }
  }
})()
