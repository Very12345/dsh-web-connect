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
    this.eventHandlers = new Set()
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
      if (!message) return
      if (typeof message.method === 'string') {
        for (const handler of [...this.eventHandlers]) {
          try { handler(message) } catch { /* event observers must not break the connection */ }
        }
      }
      if (typeof message.id !== 'number') return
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

  onEvent(handler) {
    this.eventHandlers.add(handler)
    return () => this.eventHandlers.delete(handler)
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

  async close() {
    const version = await this.version(1200)
    if (!version?.webSocketDebuggerUrl) return { ok: true, running: false }
    const client = await new CdpClient(version.webSocketDebuggerUrl).open(8000).catch(() => null)
    if (client) {
      try { await client.send('Browser.close', {}, 5000).catch(() => {}) } finally { client.close() }
    }
    for (let i = 0; i < 20; i += 1) {
      await sleep(250)
      if (!(await this.version(500))) return { ok: true, running: false }
    }
    return { ok: false, running: true, error: '浏览器没有在预期时间内退出' }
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

  async fillComposer(targetId, text, options = {}) {
    const client = await this.connectPage(targetId)
    await client.open()
    try {
      if (!options.background) await client.send('Page.bringToFront', {}, 5000).catch(() => {})
      if (options.onlyIfEmpty) {
        const draftResult = await client.send('Runtime.evaluate', {
          expression: `(() => {
            const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 20 && r.height > 10 && getComputedStyle(el).visibility !== 'hidden'; };
            const editors = [...document.querySelectorAll('div[contenteditable="true"], textarea, [role="textbox"][contenteditable="true"]')].filter(visible);
            const editor = editors[editors.length - 1];
            const draft = editor ? ((editor.tagName === 'TEXTAREA' || editor.tagName === 'INPUT') ? (editor.value || '') : (editor.innerText || '')) : '';
            return { draft: String(draft || '').trim() };
          })()`,
          returnByValue: true,
        }, 10000).catch(() => ({ result: { value: { draft: '' } } }))
        if (String(draftResult.result?.value?.draft || '') !== '') {
          return { ok: false, method: 'cdp', skipped: true, reason: 'composer-not-empty' }
        }
      }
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
      const normalizeDraft = (value) => String(value || '').replace(/[\u200b\u200c\u200d\ufeff]/g, '').replace(/\s+/g, ' ').trim()
      const firstLine = text.replace(/\r/g, '').split('\n').map((line) => line.trim()).find(Boolean) || text.trim()
      const expectedCandidates = [normalizeDraft(firstLine.slice(0, 40)), normalizeDraft(text.trim().slice(0, 24))].filter((item) => item.length >= 2)
      if (expectedCandidates.length === 0) expectedCandidates.push(text.trim())
      let insertError = null
      try { await client.send('Input.insertText', { text }, 5000) } catch (error) { insertError = error }
      let current = ''
      for (let attempt = 0; attempt < 30; attempt += 1) {
        await sleep(500)
        const verify = await client.send('Runtime.evaluate', { expression: `(() => {
          const el = [...document.querySelectorAll('div[contenteditable="true"], textarea, [role="textbox"][contenteditable="true"]')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 20 && r.height > 10; }).pop();
          if (!el) return '';
          return (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') ? el.value : el.innerText;
        })()`, returnByValue: true }, 10000).catch(() => ({ result: { value: '' } }))
        current = String(verify.result?.value || '')
        if (expectedCandidates.some((candidate) => normalizeDraft(current).includes(candidate))) break
      }
      if (!expectedCandidates.some((candidate) => normalizeDraft(current).includes(candidate))) {
        throw new Error('文本没有成功填入网页输入框' + (insertError ? '：' + String(insertError.message || insertError) : ''))
      }
      const snapshotExpression = `(() => {
        const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
        const editors = [...document.querySelectorAll('div[contenteditable="true"], textarea, [role="textbox"][contenteditable="true"]')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 20 && r.height > 10 && getComputedStyle(e).visibility !== 'hidden'; });
        const editor = editors[editors.length - 1];
        const draft = editor ? ((editor.tagName === 'TEXTAREA' || editor.tagName === 'INPUT') ? (editor.value || '') : (editor.innerText || '')) : '';
        const buttons = [...document.querySelectorAll('button, [role="button"]')].filter((el) => visible(el) && !el.disabled && !String(el.className || '').split(' ').includes('ds-button--disabled'));
        const primary = buttons.filter((el) => el.classList && el.classList.contains('ds-button--primary')).sort((a, b) => b.getBoundingClientRect().top - a.getBoundingClientRect().top);
        const send = buttons.find((el) => el.type === 'submit') || buttons.find((el) => /^send( prompt| message)?$/i.test((el.getAttribute('aria-label') || '').trim())) || buttons.find((el) => el.getAttribute('data-testid') === 'send-button') || buttons.find((el) => /send|发送/i.test((el.getAttribute('aria-label') || '') + ' ' + (el.getAttribute('data-testid') || ''))) || primary[0];
        return { draft, sendEnabled: !!send, sendLabel: send ? (send.getAttribute('aria-label') || send.getAttribute('data-testid') || send.type || send.className || '') : '', bubbles: document.querySelectorAll('[data-user-message-bubble="true"]').length };
      })()`
      const clickExpression = `(() => {
        const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
        const buttons = [...document.querySelectorAll('button, [role="button"]')].filter((el) => visible(el) && !el.disabled && !String(el.className || '').split(' ').includes('ds-button--disabled'));
        const primary = buttons.filter((el) => el.classList && el.classList.contains('ds-button--primary')).sort((a, b) => b.getBoundingClientRect().top - a.getBoundingClientRect().top);
        const button = buttons.find((el) => el.type === 'submit') || buttons.find((el) => /^send( prompt| message)?$/i.test((el.getAttribute('aria-label') || '').trim())) || buttons.find((el) => el.getAttribute('data-testid') === 'send-button') || buttons.find((el) => /send|发送/i.test((el.getAttribute('aria-label') || '') + ' ' + (el.getAttribute('data-testid') || ''))) || primary[0];
        if (!button) return { clicked: false, reason: 'no-enabled-send-button' };
        button.click();
        return { clicked: true, label: button.getAttribute('aria-label') || button.getAttribute('data-testid') || button.type || '' };
      })()`
      let sent = false
      let clicks = 0
      const start = Date.now()
      while (Date.now() - start < 45000) {
        const snapshotResult = await client.send('Runtime.evaluate', { expression: snapshotExpression, returnByValue: true }, 12000).catch(() => ({ result: { value: null } }))
        const snapshot = snapshotResult.result?.value
        if (snapshot && !expectedCandidates.some((candidate) => normalizeDraft(snapshot.draft).includes(candidate))) { sent = true; break }
        if (snapshot?.sendEnabled && clicks < 3) {
          clicks += 1
          await client.send('Runtime.evaluate', { expression: clickExpression, returnByValue: true }, 10000).catch(() => {})
          await sleep(1000)
          for (let wait = 0; wait < 20; wait += 1) {
            const checkResult = await client.send('Runtime.evaluate', { expression: snapshotExpression, returnByValue: true }, 10000).catch(() => ({ result: { value: null } }))
            const check = checkResult.result?.value
            if (check && !expectedCandidates.some((candidate) => normalizeDraft(check.draft).includes(candidate))) { sent = true; break }
            await sleep(400)
          }
          if (sent) break
        }
        await sleep(500)
      }
      if (!sent) {
        const finalState = await client.send('Runtime.evaluate', { expression: snapshotExpression, returnByValue: true }, 10000).catch(() => ({ result: { value: null } }))
        throw new Error('消息没有成功发送，仍留在输入框中' + (finalState.result?.value?.sendEnabled ? '（发送按钮可用）' : '（发送按钮不可用或附件仍在处理）'))
      }
      await sleep(500)
      return { ok: true, method: 'cdp', clicks, submitted: true }
    } finally { client.close() }
  }
  async attachFiles(targetId, files) {
    const list = (Array.isArray(files) ? files : []).filter((item) => typeof item === 'string' && item.trim() !== '')
    if (list.length === 0) return { ok: true, files: [] }
    const normalized = list.map((item) => path.resolve(item).split(String.fromCharCode(92)).join('/'))
    for (const file of list) if (!fs.existsSync(file)) throw new Error(`附件不存在：${file}`)
    const client = await this.connectPage(targetId)
    await client.open()
    try {
      await client.send('Page.bringToFront', {}, 5000).catch(() => {})
      await client.send('Runtime.evaluate', { expression: `(() => { const b = document.querySelector('button[aria-label="Close viewer"]'); if (b) b.click(); return !!b; })()`, returnByValue: true }, 8000).catch(() => {})
      await sleep(300)
      const base = await client.send('Runtime.evaluate', { expression: `[...document.querySelectorAll('.alert-root')].map((e) => (e.innerText || '').trim()).filter(Boolean)`, returnByValue: true }, 10000).catch(() => ({ result: { value: [] } }))
      const baseAlerts = base.result?.value || []
      const inputResult = await client.send('Runtime.evaluate', {
        expression: `(() => {
          const inputs = [...document.querySelectorAll('input[type="file"]')];
          return inputs.find((e) => e.getAttribute('aria-label') === 'Attach files') || inputs.find((e) => e.multiple) || inputs[inputs.length - 1] || null;
        })()`,
        returnByValue: false,
      })
      const objectId = inputResult.result?.objectId
      if (!objectId) throw new Error('没有找到 ChatGPT 文件上传输入框')
      await client.send('DOM.setFileInputFiles', { files: normalized, objectId }, 30000)
      await sleep(1200)
      const names = list.map((file) => path.basename(file))
      let newAlerts = []
      for (let i = 0; i < 60; i += 1) {
        const state = await client.send('Runtime.evaluate', {
          expression: `(() => ({ text: (document.body.innerText || '').slice(-4000), alerts: [...document.querySelectorAll('.alert-root')].map((e) => (e.innerText || '').trim()).filter(Boolean) }))()`,
          returnByValue: true,
        }, 8000).catch(() => ({ result: { value: { text: '', alerts: [] } } }))
        const text = state.result?.value?.text || ''
        const alerts = state.result?.value?.alerts || []
        newAlerts = alerts.filter((item) => !baseAlerts.includes(item))
        const processing = names.some((name) => text.includes('Processing ' + name) || text.includes('上传中'))
        const failed = newAlerts.some((item) => /empty|too large|not supported|无法|失败|error|exceeds|invalid/i.test(item))
        if (failed && !processing) throw new Error('附件上传失败：' + newAlerts.join('；'))
        if (!processing) return { ok: true, files: names }
        await sleep(700)
      }
      throw new Error('附件上传处理超时')
    } finally { client.close() }
  }

  async imageBytes(targetId, src) {
    if (!src) throw new Error('图片地址为空')
    if (String(src).startsWith('data:')) {
      const match = String(src).match(/^data:([^;,]+)?(?:;base64)?,(.*)$/s)
      if (!match) throw new Error('无法解析图片 data URL')
      const isBase64 = /;base64,/i.test(String(src).slice(0, 120))
      const buffer = isBase64 ? Buffer.from(match[2], 'base64') : Buffer.from(decodeURIComponent(match[2]), 'utf8')
      return { buffer, mime: match[1] || 'image/png', size: buffer.length }
    }
    const client = await this.connectPage(targetId)
    await client.open()
    let firstError = null
    try {
      const expression = `fetch(${JSON.stringify(String(src))}, { credentials: 'include' }).then(async (r) => {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const b = new Uint8Array(await r.arrayBuffer());
        let s = ''; const chunk = 0x8000;
        for (let i = 0; i < b.length; i += chunk) s += String.fromCharCode.apply(null, b.subarray(i, i + chunk));
        return { size: b.length, mime: r.headers.get('content-type') || 'image/png', b64: btoa(s) };
      }).catch((e) => ({ error: String(e) }))`
      const result = await client.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, 45000)
      const value = result.result?.value
      if (value?.b64) {
        const buffer = Buffer.from(value.b64, 'base64')
        return { buffer, mime: value.mime || 'image/png', size: buffer.length }
      }
      firstError = value?.error || '页面 fetch 没有返回数据'
    } finally { client.close() }
    if (/^https?:/i.test(String(src))) {
      try {
        const response = await fetch(String(src), { signal: AbortSignal.timeout(20000) })
        if (response.ok) {
          const buffer = Buffer.from(await response.arrayBuffer())
          return { buffer, mime: response.headers.get('content-type') || 'image/png', size: buffer.length }
        }
        firstError = 'HTTP ' + response.status
      } catch (error) { firstError = String(error?.message || error) }
    }
    throw new Error('下载图片失败' + (firstError ? '：' + firstError : ''))
  }

  async downloadDocumentAttachment(targetId, name, destDir) {
    if (!name) throw new Error('附件名称为空')
    fs.mkdirSync(destDir, { recursive: true })
    const client = await this.connectPage(targetId)
    await client.open()
    try {
      await client.send('Page.bringToFront', {}, 5000).catch(() => {})
      await client.send('Runtime.evaluate', { expression: `(() => { const b = document.querySelector('button[aria-label="Close viewer"]'); if (b) b.click(); return !!b; })()`, returnByValue: true }, 8000).catch(() => {})
      await sleep(350)
      const findRectExpression = (forDownload) => `(() => {
        const selector = ${forDownload ? '"button[aria-label=\\"Download\\"]"' : '"button[aria-label]"'};
        const nodes = ${forDownload ? '[...document.querySelectorAll(selector)]' : `[...document.querySelectorAll(selector)].filter((b) => b.getAttribute('aria-label') === ${JSON.stringify(String(name))})`};
        const btn = nodes[nodes.length - 1];
        if (!btn) return null;
        if (${forDownload ? 'false' : 'true'}) btn.scrollIntoView({ block: 'center', inline: 'center' });
        const r = btn.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return null;
        return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, disabled: !!btn.disabled };
      })()`
      const rectResult = await client.send('Runtime.evaluate', { expression: findRectExpression(false), returnByValue: true }, 10000)
      const rect = rectResult.result?.value
      if (!rect) throw new Error('找不到附件预览按钮：' + name)
      await sleep(300)
      const rectAfterResult = await client.send('Runtime.evaluate', { expression: findRectExpression(false), returnByValue: true }, 8000).catch(() => ({ result: { value: rect } }))
      const point = rectAfterResult.result?.value || rect
      await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1 })
      await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1 })

      let downloadRect = null
      for (let i = 0; i < 24; i += 1) {
        await sleep(250)
        const got = await client.send('Runtime.evaluate', { expression: findRectExpression(true), returnByValue: true }, 8000).catch(() => ({ result: { value: null } }))
        if (got.result?.value && !got.result.value.disabled) { downloadRect = got.result.value; break }
      }
      if (!downloadRect) throw new Error('附件预览中没有可用的下载按钮：' + name)

      let resolveBegin
      const began = new Promise((resolve) => { resolveBegin = resolve })
      const off = client.onEvent((message) => {
        if (message.method === 'Browser.downloadWillBegin' && message.params?.url) resolveBegin(message.params)
      })
      await client.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: destDir.split(String.fromCharCode(92)).join('/'), eventsEnabled: true }).catch(() => {})
      await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: downloadRect.x, y: downloadRect.y, button: 'left', clickCount: 1 })
      await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: downloadRect.x, y: downloadRect.y, button: 'left', clickCount: 1 })
      let params = null
      try {
        params = await Promise.race([began, sleep(7000).then(() => null)])
        if (!params) throw new Error('没有收到浏览器下载事件：' + name)
        if (!/^blob:/i.test(String(params.url))) throw new Error('附件下载地址不是 blob：' + String(params.url).slice(0, 80))
        const expression = `fetch(${JSON.stringify(String(params.url))}).then(async (r) => {
          const b = new Uint8Array(await r.arrayBuffer());
          let s = ''; const chunk = 0x8000;
          for (let i = 0; i < b.length; i += chunk) s += String.fromCharCode.apply(null, b.subarray(i, i + chunk));
          return { size: b.length, b64: btoa(s) };
        }).catch((e) => ({ error: String(e) }))`
        const result = await client.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, 45000)
        const value = result.result?.value
        if (!value?.b64) throw new Error('读取附件内容失败：' + String(value?.error || name))
        return { ok: true, name, size: value.size, b64: value.b64 }
      } finally {
        off?.()
        await client.send('Runtime.evaluate', { expression: `(() => { const b = document.querySelector('button[aria-label="Close viewer"]'); if (b) b.click(); return !!b; })()`, returnByValue: true }, 8000).catch(() => {})
        await sleep(250)
      }
    } finally { client.close() }
  }

}
