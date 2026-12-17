import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export function findChromeExecutable(explicitPath) {
  const candidates = [
    typeof explicitPath === 'string' && explicitPath.trim() !== '' ? explicitPath.trim() : null,
    process.env.WEB_CONNECT_CHROME_PATH || null,
    process.env.CHROME_PATH || null,
    process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : null,
    process.platform === 'win32' ? 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe' : null,
    process.platform === 'win32' ? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' : null,
    process.platform === 'win32' ? 'C:/Program Files/Microsoft/Edge/Application/msedge.exe' : null,
    process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : null,
    process.platform === 'darwin' ? '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge' : null,
    process.platform === 'linux' ? '/usr/bin/google-chrome' : null,
    process.platform === 'linux' ? '/usr/bin/google-chrome-stable' : null,
    process.platform === 'linux' ? '/usr/bin/chromium' : null,
    process.platform === 'linux' ? '/usr/bin/chromium-browser' : null,
  ].filter(Boolean)
  return candidates.find((candidate) => fs.existsSync(candidate)) || null
}

class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl
    this.nextId = 1
    this.pending = new Map()
    this.ws = null
  }

  async open(timeoutMs = 15000) {
    if (typeof WebSocket !== 'function') throw new Error('当前 Node 不支持内置 WebSocket，需要 Node.js 22 或更高版本')
    const ws = new WebSocket(this.wsUrl)
    this.ws = ws
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('连接 Chrome DevTools 超时')), timeoutMs)
      ws.addEventListener('open', () => { clearTimeout(timer); resolve() }, { once: true })
      ws.addEventListener('error', () => { clearTimeout(timer); reject(new Error('连接 Chrome DevTools 失败')) }, { once: true })
    })
    ws.addEventListener('message', (event) => {
      let message = null
      try { message = JSON.parse(String(event.data)) } catch { return }
      if (!message || typeof message.id !== 'number') return
      const pending = this.pending.get(message.id)
      if (!pending) return
      this.pending.delete(message.id)
      clearTimeout(pending.timer)
      if (message.error) pending.reject(new Error(message.error.message || 'Chrome DevTools 调用失败'))
      else pending.resolve(message.result || {})
    })
    ws.addEventListener('close', () => {
      for (const pending of this.pending.values()) {
        clearTimeout(pending.timer)
        pending.reject(new Error('Chrome DevTools 连接已关闭'))
      }
      this.pending.clear()
    })
    return this
  }

  send(method, params = {}, timeoutMs = 30000) {
    if (!this.ws || this.ws.readyState !== 1) return Promise.reject(new Error('Chrome DevTools 未连接'))
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`Chrome DevTools 调用超时：${method}`))
      }, timeoutMs)
      this.pending.set(id, { resolve, reject, timer })
      try { this.ws.send(JSON.stringify({ id, method, params })) } catch (error) {
        clearTimeout(timer)
        this.pending.delete(id)
        reject(error)
      }
    })
  }

  close() {
    try { this.ws?.close() } catch { /* ignore */ }
    this.ws = null
  }
}

export class ChromeBrowser {
  constructor({ profileDir, port = 9223, executable = null, initialUrl = 'https://chatgpt.com/' }) {
    this.profileDir = profileDir
    this.port = Number(port) || 9223
    this.executable = executable
    this.initialUrl = initialUrl
  }

  endpoint(pathname) {
    return `http://127.0.0.1:${this.port}${pathname}`
  }

  async version(timeoutMs = 1500) {
    try {
      const response = await fetch(this.endpoint('/json/version'), { signal: AbortSignal.timeout(timeoutMs) })
      if (!response.ok) return null
      return await response.json()
    } catch { return null }
  }

  async listPages() {
    try {
      const response = await fetch(this.endpoint('/json/list'), { signal: AbortSignal.timeout(4000) })
      if (!response.ok) return []
      const items = await response.json()
      return (Array.isArray(items) ? items : []).filter((item) => item && item.type === 'page' && item.webSocketDebuggerUrl).map((item) => ({
        id: String(item.id),
        title: item.title || '',
        url: item.url || '',
        wsUrl: item.webSocketDebuggerUrl,
      }))
    } catch { return [] }
  }

  async ensureRunning() {
    let version = await this.version()
    if (version) return version
    const executable = findChromeExecutable(this.executable)
    if (!executable) throw new Error('找不到 Chrome/Edge 浏览器，请在插件配置里设置 chromePath')
    fs.mkdirSync(this.profileDir, { recursive: true })
    const args = [
      `--remote-debugging-port=${this.port}`,
      `--user-data-dir=${this.profileDir}`,
      '--remote-allow-origins=*',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-mode',
      '--window-size=1480,960',
      this.initialUrl,
    ]
    const child = spawn(executable, args, { detached: true, stdio: 'ignore', windowsHide: false })
    child.unref()
    for (let i = 0; i < 40; i += 1) {
      await sleep(500)
      version = await this.version(1000)
      if (version) {
        await sleep(1200)
        return version
      }
    }
    throw new Error('Chrome 启动超时：没有检测到本地 DevTools 端口')
  }

  async newPage(url) {
    const version = await this.ensureRunning()
    if (!version.webSocketDebuggerUrl) throw new Error('Chrome 没有返回 DevTools WebSocket 地址')
    const client = await new CdpClient(version.webSocketDebuggerUrl).open()
    try {
      const result = await client.send('Target.createTarget', { url })
      const targetId = result.targetId
      for (let i = 0; i < 30; i += 1) {
        await sleep(300)
        const page = (await this.listPages()).find((item) => item.id === targetId)
        if (page) return page
      }
      throw new Error('新建浏览器标签页失败')
    } finally { client.close() }
  }

  async pageForProvider(provider = 'chatgpt') {
    await this.ensureRunning()
    const pages = await this.listPages()
    const hostNeedle = provider === 'chatgpt' ? 'chatgpt.com' : 'deepseek.com'
    return pages.find((page) => page.url.includes(hostNeedle)) || pages[0] || null
  }

  async getPage(targetId) {
    if (!targetId) return null
    return (await this.listPages()).find((page) => page.id === String(targetId)) || null
  }

  async connectPage(targetId) {
    const page = await this.getPage(targetId)
    if (!page) throw new Error('Chrome 标签页已关闭或不存在')
    return new CdpClient(page.wsUrl)
  }

  async evaluate(targetId, expression, timeoutMs = 30000) {
    const client = await this.connectPage(targetId)
    await client.open()
    try {
      await client.send('Page.bringToFront', {}, 5000).catch(() => {})
      const result = await client.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true }, timeoutMs)
      if (result.exceptionDetails) {
        const detail = result.exceptionDetails.exception?.description || result.exceptionDetails.text || '页面脚本执行失败'
        throw new Error(detail)
      }
      return result.result?.value
    } finally { client.close() }
  }

  async waitReady(targetId, timeoutMs = 60000) {
    const start = Date.now()
    while (Date.now() - start < timeoutMs) {
      try {
        const ready = await this.evaluate(targetId, "({ready:document.readyState,url:location.href,title:document.title})", 8000)
        if (ready && ready.url && ready.url !== 'about:blank' && ready.ready === 'complete') return ready
      } catch { /* page may be navigating */ }
      await sleep(700)
    }
    return null
  }

  async navigate(targetId, url, timeoutMs = 60000) {
    const client = await this.connectPage(targetId)
    await client.open()
    try {
      await client.send('Page.enable', {}, 5000).catch(() => {})
      await client.send('Page.bringToFront', {}, 5000).catch(() => {})
      await client.send('Page.navigate', { url }, 20000)
    } finally { client.close() }
    await this.waitReady(targetId, timeoutMs)
    await sleep(1200)
  }

  async reload(targetId, timeoutMs = 60000) {
    const client = await this.connectPage(targetId)
    await client.open()
    try {
      await client.send('Page.enable', {}, 5000).catch(() => {})
      await client.send('Page.bringToFront', {}, 5000).catch(() => {})
      await client.send('Page.reload', { ignoreCache: true }, 20000)
    } finally { client.close() }
    await this.waitReady(targetId, timeoutMs)
    await sleep(1200)
  }

  async fillComposer(targetId, text) {
    const client = await this.connectPage(targetId)
    await client.open()
    try {
      await client.send('Page.bringToFront', {}, 5000).catch(() => {})
      const focusExpression = `(() => {
        const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 20 && r.height > 10 && getComputedStyle(el).visibility !== 'hidden'; };
        const candidates = [
          ...document.querySelectorAll('div[contenteditable="true"], textarea, [role="textbox"][contenteditable="true"]')
        ].filter(visible);
        const el = candidates[candidates.length - 1];
        if (!el) return { ok: false };
        el.focus();
        if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
          el.select();
        } else {
          const range = document.createRange();
          range.selectNodeContents(el);
          const selection = window.getSelection();
          selection.removeAllRanges();
          selection.addRange(range);
        }
        return { ok: true, tag: el.tagName, editable: el.getAttribute('contenteditable') };
      })()`
      const focus = await client.send('Runtime.evaluate', { expression: focusExpression, returnByValue: true })
      const focused = focus.result?.value
      if (!focused?.ok) throw new Error('没有找到网页输入框')
      let insertError = null
      try { await client.send('Input.insertText', { text }, 5000) } catch (error) { insertError = error }
      await sleep(700)
      const verify = await client.send('Runtime.evaluate', { expression: `(() => {
        const el = [...document.querySelectorAll('div[contenteditable="true"], textarea, [role="textbox"][contenteditable="true"]')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 20 && r.height > 10; }).pop();
        if (!el) return '';
        return (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') ? el.value : el.innerText;
      })()`, returnByValue: true })
      const current = String(verify.result?.value || '')
      if (!current.includes(text.slice(0, Math.min(80, text.length)))) {
        throw new Error('文本没有成功填入网页输入框' + (insertError ? '：' + String(insertError.message || insertError) : ''))
      }
      const clickExpression = `(() => {
        const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
        const preferred = [
          'button[data-testid="send-button"]',
          'button[aria-label="Send prompt"]',
          'button[aria-label="Send message"]',
          'button[aria-label="发送"]',
          'button[data-testid="send-button"]'
        ].map((selector) => document.querySelector(selector)).find((el) => el && visible(el) && !el.disabled);
        const button = preferred || [...document.querySelectorAll('button')].find((el) => visible(el) && !el.disabled && /send|发送/i.test((el.getAttribute('aria-label') || '') + ' ' + (el.getAttribute('data-testid') || '')));
        if (button) { button.click(); return { clicked: true, label: button.getAttribute('aria-label') || button.getAttribute('data-testid') || '' }; }
        return { clicked: false };
      })()`
      const clickResult = await client.send('Runtime.evaluate', { expression: clickExpression, returnByValue: true })
      if (!clickResult.result?.value?.clicked) {
        await client.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 })
        await client.send('Input.dispatchKeyEvent', { type: 'char', key: 'Enter', code: 'Enter', text: '\r', unmodifiedText: '\r', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 })
        await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 })
      }
      return { ok: true, method: 'cdp' }
    } finally { client.close() }
  }
}
