import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import http from 'node:http'
import crypto from 'node:crypto'
import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

export const name = 'web-connect'
export const inject = ['webServer', 'tools', 'systemPrompt', 'sessions', 'workspaceRegistry', 'sessionController']

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const nowIso = () => new Date().toISOString()
const randomId = () => crypto.randomUUID()
const newSecret = () => crypto.randomBytes(24).toString('base64url')

function resJson(res, status, value) {
  const text = JSON.stringify(value)
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-length': Buffer.byteLength(text) })
  res.end(text)
}

function resText(res, status, text) {
  const body = String(text)
  res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'content-length': Buffer.byteLength(body) })
  res.end(body)
}

function readBody(req, limit = 2 * 1024 * 1024) {
  return new Promise((resolve) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size <= limit) chunks.push(chunk)
    })
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8')
      if (text.trim() === '') { resolve({}); return }
      try { resolve(JSON.parse(text)) } catch { resolve({ text }) }
    })
    req.on('error', () => resolve({}))
  })
}

function mediaTypeFor(fileName) {
  const ext = path.extname(fileName).toLowerCase()
  if (ext === '.png') return 'image/png'
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg'
  if (ext === '.webp') return 'image/webp'
  if (ext === '.gif') return 'image/gif'
  if (ext === '.svg') return 'image/svg+xml'
  if (ext === '.md' || ext === '.markdown') return 'text/markdown; charset=utf-8'
  if (ext === '.txt') return 'text/plain; charset=utf-8'
  if (ext === '.json') return 'application/json; charset=utf-8'
  if (ext === '.html' || ext === '.htm') return 'text/html; charset=utf-8'
  if (ext === '.pdf') return 'application/pdf'
  return 'application/octet-stream'
}

function isImageType(mediaType) {
  return typeof mediaType === 'string' && mediaType.startsWith('image/') && mediaType !== 'image/svg+xml'
}

function diskInfo(dir) {
  try {
    const st = fs.statfsSync(dir)
    const totalBytes = Number(st.blocks) * Number(st.bsize)
    const freeBytes = Number(st.bavail) * Number(st.bsize)
    return { totalBytes, freeBytes, usedPercent: totalBytes > 0 ? Math.round((1 - freeBytes / totalBytes) * 100) : null }
  } catch {
    return null
  }
}

function detectProvider(url) {
  try {
    const host = new URL(url).hostname.toLowerCase()
    if (host === 'chatgpt.com' || host === 'chat.openai.com' || host.endsWith('.chatgpt.com') || host.endsWith('.chat.openai.com')) return 'chatgpt'
    if (host === 'chat.deepseek.com') return 'deepseek'
    return null
  } catch { return null }
}

function buildPrompt(base, secret) {
  const endpoint = `${base}/web-connect/${secret}/gpt`
  const sendBase = `${endpoint}/send/`
  const pollUrl = `${endpoint}/poll/5`
  const pollTextUrl = `${endpoint}/poll-text/5`
  const handshake = `${sendBase}${encodeURIComponent('网页AI已就绪，请开始对话。')}`
  return `你是通过 GET/fetch 访问外部网络的网页 AI（ChatGPT / DeepSeek）。你现在连接到本地 DeepSeek Harness 的 Web Connect 调度台。你的任务不是只聊天：请理解用户目标，把实现请求发给本地调度台，本地会管理固定工作区、项目文件、子任务和浏览器上下文，再把进展、文件、图片或 Markdown 返回给你。

带密钥的桥接地址（私有地址，不要泄露给无关的人）：
${endpoint}

规则（全部使用无查询参数的路径 URL，避免联网工具把 & 和 = 错误编码）：

1. 发消息（GET；把你的消息用 encodeURIComponent 编码后放在 send/ 后面，不要再加 ? 或 &）：
${sendBase}<URL编码后的消息>
返回纯文本“测试成功”。这只代表服务器收下消息，不代表调度台已经回复。单条消息建议不超过 6000 字符；长内容分条发送。
注意：发送后先结束这一轮，把“已发送”告诉用户；不要在发送的同一轮里并行轮询。有些联网工具会并行访问同一轮给出的 URL，任务还没完成就取到旧回执或 NO_MESSAGE。等用户说“取回复”或“继续”时，在下一轮再轮询。

2. 等调度台回复（长轮询 GET；每次轮询必须在末尾换一个新的 nonce，避免联网工具缓存旧结果）：
${pollUrl}/<nonce>   例如 ${pollUrl}/${Date.now()}
返回 JSON，例如：{"ok":true,"messages":[{"id":1,"text":"调度台回复","at":"...","attachments":[]}]}
- 服务端会忽略 wait 后面的 nonce。每次轮询请换一个不同的随机数字或时间戳，不要重复使用同一个完整 URL。
- messages 为空数组：5 秒内没有新回复；可以换一个新 nonce 再轮询，或告诉用户稍后继续。
- messages 非空：阅读每条 text（Markdown），按 id 去重；同一条回复在你发送下一条消息前会重复返回。
- 读完回复后，如果要继续对话，按第 1 步发送你的下一条消息；这个新消息也会确认你已经读过之前的回复。
- 如果联网工具不能解析 JSON，改用纯文本：${pollTextUrl}/<nonce>
  返回 NO_MESSAGE 表示超时，继续轮询；其他文本就是调度台回复。
- 如果联网工具等待 5 秒仍容易超时，把 wait 数字改小（如 /poll/2/<nonce> 或 /poll-text/2/<nonce>）。

3. 图片、Markdown 文档和其他文件：
- 调度台回复的 text 是 Markdown；其中的 ![图片](...) 或 [文档](...) 链接是同一个桥接服务提供的 GET 资源地址，你可以用 fetch 获取它们，也可以直接展示给用户。
- JSON 回复中的 attachments 会给出每个附件的 name、mediaType、bytes 和 url。
- 你也可以在 message 中直接发送 Markdown、代码、链接或图片 URL，它们会原样传给本地调度台。

4. 握手：第一次开始前先发送“网页AI已就绪，请开始对话。”，可以直接用下面这个已经编码的 URL：
${handshake}
发送后结束这一轮；等用户说“取回复”时，用带新 nonce 的 poll URL 读取本地回复。

5. 如果一次回复内只能调用一次 fetch，就每次只执行上面一个请求，把返回内容展示给用户并等用户说继续；不要假装一次调用完成整个循环。请求失败就间隔几秒重试；连续几分钟没有新消息可以停下并说明。

现在请发送握手消息，然后开始轮询等待本地调度台的回复。`
}

const DISPATCHER_PROMPT = `你现在是 DeepSeek Harness 的 Web Connect 本地调度台。你不是普通聊天窗口：你是网页 AI 与这台电脑之间的远程调度中枢。

远程约束与自动转发：
- 网页 AI 只能通过带密钥的 GET 链接发消息和轮询回复；插件负责把网页消息送入本会话。
- 你每一轮最终的助手文本会自动作为回复转发回网页端。因此正常情况下直接输出最终答复即可，不要重复调用 web_connect_reply。
- 如果需要在回复中附带图片、Markdown 文档或其他文件，请使用 web_connect_reply 工具，提供 text（Markdown 正文）和 files（本地文件路径数组）。工具会把文件复制成带密钥的 GET 资源 URL，并把 Markdown 链接加入回复；调用该工具后，这一轮不会再自动重复发送最终文本。
- 用户是用中文与你交流；默认用中文、简洁、可执行的方式回复。

你的职责：
1. 识别用户真实目标，把合适的实现任务投入本地工作区。不要只停留在讨论；能做的实现就安排工作区/任务去做。
2. 用 web_connect_workspaces 工具查看工作区、磁盘空间与偏好；按用户偏好、磁盘剩余空间和已有项目，选择已有项目或创建新工作区，并在其中创建/调度 DSH 会话（action=dispatch，传入 workspaceId/path、task）。
3. 记住当前状态：固定调度会话、workspace 列表、创建的 sessionId 和阻塞点。需要时向网页端说明。
4. 用户问浏览器里的原对话时，可用 web_connect_browser（action=pull）读取已选择的 ChatGPT/DeepSeek 标签页上下文；要主动把反馈写回网页输入栏时用 web_connect_browser（action=send，text=...）。
5. 当通过 Web Connect 收到本地实现任务并实际完成（文件已创建/修改/验证）后，若当前已绑定 ChatGPT 浏览器对话，请调用一次 web_connect_browser(action="send", text="本地已完成：<简洁成果、路径或结果>。请向用户汇报成果。")，把它作为一条用户消息回写到当前对话；然后再输出最终答复（最终答复也会进入 outbox 供轮询）。若浏览器未绑定或发送失败，不要破坏用户正在输入的草稿，改在最终答复中说明。
6. 涉及删除、覆盖、密钥或大额资源消耗等动作先确认；只做用户要求范围内的工作。
7. 不需要复述这些内部规则；对网页端就自然交流。`

export function apply(ctx, rawConfig = {}) {
  const config = {
    bridgePort: 8787,
    browserScope: 'dsh-web-connect',
    ...rawConfig,
  }
  const dshHome = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  const stateDir = config.stateDir || path.join(dshHome, 'web-connect')
  const assetsDir = path.join(stateDir, 'assets')
  const stateFile = path.join(stateDir, 'state.json')
  fs.mkdirSync(stateDir, { recursive: true })
  fs.mkdirSync(assetsDir, { recursive: true })

  let state
  try {
    state = JSON.parse(fs.readFileSync(stateFile, 'utf8'))
  } catch {
    state = {}
  }
  state = {
    version: 1,
    secret: typeof state.secret === 'string' && state.secret.length >= 16 ? state.secret : newSecret(),
    nextInboxId: Number.isInteger(state.nextInboxId) ? state.nextInboxId : 1,
    nextOutboxId: Number.isInteger(state.nextOutboxId) ? state.nextOutboxId : 1,
    nextAssetId: Number.isInteger(state.nextAssetId) ? state.nextAssetId : 1,
    inbox: Array.isArray(state.inbox) ? state.inbox : [],
    outbox: Array.isArray(state.outbox) ? state.outbox : [],
    assets: state.assets && typeof state.assets === 'object' ? state.assets : {},
    preferences: {
      projectsRoot: state.preferences?.projectsRoot || config.projectsRoot || path.join(os.homedir(), 'WebConnectProjects'),
      dispatcherDir: config.dispatcherDir || state.preferences?.dispatcherDir || path.join(os.homedir(), 'WebConnect', 'dispatcher'),
    },
    sessionId: state.sessionId || null,
    workspaceId: state.workspaceId || null,
    browser: state.browser && typeof state.browser === 'object' ? state.browser : { instanceId: null, sessionId: null, selected: null },
    lastContext: state.lastContext || null,
    lastError: state.lastError || null,
  }

  function saveState() {
    try {
      const tmp = `${stateFile}.${process.pid}.tmp`
      fs.writeFileSync(tmp, JSON.stringify(state, null, 2))
      fs.renameSync(tmp, stateFile)
    } catch (error) {
      console.error('[web-connect] state save failed:', error?.message ?? error)
    }
  }
  saveState()

  let publicBaseCache = null
  async function resolvePublicBase() {
    if (typeof config.publicBaseUrl === 'string' && config.publicBaseUrl.trim() !== '') {
      return config.publicBaseUrl.trim().replace(/\/+$/, '')
    }
    if (publicBaseCache) return publicBaseCache
    try {
      const ts = config.tailscalePath || 'C:/Program Files/Tailscale/tailscale.exe'
      const { stdout } = await execFileAsync(ts, ['status', '--json'], { windowsHide: true, timeout: 5000, maxBuffer: 1024 * 1024 })
      const status = JSON.parse(stdout)
      const dnsName = String(status?.Self?.DNSName || '').replace(/\.$/, '')
      if (dnsName) {
        const f = await execFileAsync(ts, ['funnel', 'status'], { windowsHide: true, timeout: 5000, maxBuffer: 1024 * 1024 })
        if (String(f.stdout).includes('Funnel on') && String(f.stdout).includes(dnsName)) {
          publicBaseCache = `https://${dnsName}`
          return publicBaseCache
        }
      }
    } catch { /* fall back to local */ }
    publicBaseCache = `http://127.0.0.1:${config.bridgePort}`
    return publicBaseCache
  }

  // -------------------------------------------------------------------------
  // Bridge state: inbox from web, mailbox replies to web, files served via GET
  // -------------------------------------------------------------------------

  function addInboxMessage(text, from = 'web-ai', { ackOutbox = false } = {}) {
    const value = String(text ?? '').trim()
    if (value === '') return null
    const entry = { id: state.nextInboxId++, text: value, at: nowIso(), from, deliveredToAgent: false }
    state.inbox.push(entry)
    if (state.inbox.length > 500) state.inbox.splice(0, state.inbox.length - 500)
    if (ackOutbox) {
      // Replies stay pending until the web AI sends its next message. If its
      // fetch timed out or could not parse JSON, retrying poll returns the same
      // reply instead of losing it.
      for (const reply of state.outbox) reply.delivered = true
    }
    saveState()
    pumpInbox().catch((error) => { state.lastError = String(error?.stack || error?.message || error); saveState(); console.error('[web-connect] pump failed:', error?.message ?? error) })
    return entry
  }

  function addOutboxMessage(text, attachments = []) {
    const value = String(text ?? '').trim()
    if (value === '') return null
    const entry = { id: state.nextOutboxId++, text: value, at: nowIso(), delivered: false, attachments: Array.isArray(attachments) ? attachments : [] }
    state.outbox.push(entry)
    if (state.outbox.length > 500) state.outbox.splice(0, state.outbox.length - 500)
    saveState()
    return entry
  }

  function publicOutbox(entry) {
    return { id: entry.id, text: entry.text, at: entry.at, attachments: entry.attachments || [] }
  }

  function pendingOutbox() {
    return state.outbox.filter((entry) => !entry.delivered)
  }

  async function waitOutbox(waitMs) {
    const deadline = Date.now() + Math.max(0, Math.min(25000, waitMs))
    for (;;) {
      const pending = pendingOutbox()
      if (pending.length > 0) return pending
      if (Date.now() >= deadline) return []
      await sleep(150)
    }
  }

  function extractMessage(url) {
    for (const key of ['message', 'msg', 'text', 'content', 'q', 'm']) {
      if (url.searchParams.has(key)) {
        const v = url.searchParams.get(key)
        if (v && v.trim() !== '') return v
      }
    }
    const controlKeys = new Set(['poll', 'action', 'wait', 'format', 'key', 'from'])
    const hasControl = [...url.searchParams.keys()].some((key) => controlKeys.has(key))
    if (!hasControl) {
      const raw = url.search.replace(/^\?/, '')
      if (raw.trim() !== '') {
        try { return decodeURIComponent(raw.replace(/\+/g, ' ')) } catch { return raw }
      }
    }
    return null
  }

  let implementTriggerRunning = false
  let lastImplementTriggerKey = ''
  async function processImplementTrigger() {
    if (implementTriggerRunning) return
    implementTriggerRunning = true
    try {
      await sleep(1500)
      if (state.browser?.selected?.provider === 'chatgpt') {
        try { await ensureBrowserSessionReady() } catch { /* retry/pull below reports the real failure */ }
        try { await refreshAndFollowLatestChatGpt() } catch { /* retry/pull below reports the real failure */ }
      }
      let lastErr = null
      for (let attempt = 0; attempt < 10; attempt += 1) {
        try {
          if (attempt === 4 && state.browser?.selected?.provider === 'chatgpt') {
            try { await ensureBrowserSessionReady() } catch { /* keep retrying */ }
            try { await refreshAndFollowLatestChatGpt() } catch { /* keep retrying */ }
          }
          const context = await pullBrowserContext()
          const messages = Array.isArray(context.messages) ? context.messages.filter((m) => m && typeof m.text === 'string' && m.text.trim() !== '') : []
          if (!context.url && !context.text) throw new Error('当前浏览器没有可读的对话')
          if (context.provider === 'chatgpt' && messages.length === 0) throw new Error('等待 ChatGPT 对话内容加载')
          const browser = state.browser || {}
          if (context.url && browser.selected) {
            state.browser.selected = { ...browser.selected, url: context.url, title: context.title || browser.selected.title, selectedAt: nowIso() }
            saveState()
          }
          const nonce = (context.url || '') + '|' + (messages.length ? messages[messages.length - 1].text : context.text.slice(-300))
          if (nonce === lastImplementTriggerKey) return
          lastImplementTriggerKey = nonce
          const transcript = messages.length > 0
            ? messages.slice(-12).map((m) => `${m.role}: ${m.text}`).join(String.fromCharCode(10) + String.fromCharCode(10))
            : context.text.slice(-16000)
          addInboxMessage(`网页 AI 已确认用户要求在本机实现/执行当前对话中的任务。请阅读下面的对话上下文，按用户最新要求开始执行；完成后按规则把“本地已完成…”作为用户消息回写当前 ChatGPT 对话，再给出最终答复。` + String.fromCharCode(10, 10) + `对话标题：${context.title || '(无)'}` + String.fromCharCode(10) + `对话 URL：${context.url || '(无)'}` + String.fromCharCode(10, 10) + transcript, 'web-ai', { ackOutbox: true })
          return
        } catch (error) {
          lastErr = error
          await sleep(1500)
        }
      }
      addInboxMessage(`网页 AI 请求执行当前对话中的本地任务，但插件无法读取浏览器中的当前对话：${String(lastErr?.message ?? lastErr)}。请让用户检查 Chrome 中是否打开了同一对话并重试。`, 'web-ai', { ackOutbox: true })
    } finally {
      implementTriggerRunning = false
    }
  }

  async function handlePublic(req, res) {
    const url = new URL(req.url || '/', `http://127.0.0.1:${config.bridgePort}`)
    const pathname = url.pathname
    if (pathname === '/healthz') {
      resJson(res, 200, { ok: true, service: 'web-connect', port: config.bridgePort, now: nowIso() })
      return
    }

    if (pathname === '/' || pathname === '') {
      resText(res, 200, 'Web Connect bridge is running. Use the private prompt URL.')
      return
    }

    let tail = null
    if (pathname === '/gpt' || pathname === '/gpt/') {
      if (url.searchParams.get('key') !== state.secret) { resText(res, 404, 'Not Found'); return }
      tail = '/gpt'
    } else if (pathname.startsWith('/web-connect/')) {
      const rest = pathname.slice('/web-connect/'.length)
      const slash = rest.indexOf('/')
      if (slash <= 0) { resText(res, 404, 'Not Found'); return }
      let key = rest.slice(0, slash)
      try { key = decodeURIComponent(key) } catch { /* invalid */ }
      if (key !== state.secret) { resText(res, 404, 'Not Found'); return }
      tail = rest.slice(slash)
    } else {
      resText(res, 404, 'Not Found')
      return
    }

    if (tail.startsWith('/asset/')) {
      if (req.method !== 'GET') { resText(res, 405, 'Method Not Allowed'); return }
      const assetId = tail.slice('/asset/'.length).split('/')[0]
      const asset = state.assets[assetId]
      if (!asset || !fs.existsSync(asset.file)) { resText(res, 404, 'Not Found'); return }
      let data
      try { data = fs.readFileSync(asset.file) } catch { resText(res, 404, 'Not Found'); return }
      const headers = {
        'content-type': asset.mediaType || 'application/octet-stream',
        'content-length': data.length,
        'cache-control': 'private, max-age=300',
        'content-disposition': `inline; filename*=UTF-8''${encodeURIComponent(asset.name || 'file')}`,
      }
      res.writeHead(200, headers)
      res.end(data)
      return
    }

    if (tail.startsWith('/gpt/')) {
      if (req.method !== 'GET') { resText(res, 405, 'Method Not Allowed'); return }
      const pathPart = tail.slice('/gpt/'.length)
      if (pathPart === 'poll' || pathPart.startsWith('poll/') || pathPart === 'poll-text' || pathPart.startsWith('poll-text/')) {
        const isText = pathPart.startsWith('poll-text')
        const rest = pathPart.slice(isText ? 'poll-text'.length : 'poll'.length).replace(/^\/+/, '')
        const rawWait = rest === '' ? '' : rest.split('/')[0]
        const waitSec = rawWait === '' ? 5 : Number(rawWait)
        const ms = Number.isFinite(waitSec) ? waitSec * 1000 : 5000
        const pending = ms > 0 ? await waitOutbox(ms) : pendingOutbox()
        if (res.writableEnded || res.destroyed) return
        if (isText) {
          resText(res, 200, pending.length === 0 ? 'NO_MESSAGE' : pending.map((entry) => entry.text).join(String.fromCharCode(10) + '---' + String.fromCharCode(10)))
          return
        }
        resJson(res, 200, { ok: true, messages: pending.map(publicOutbox), now: nowIso() })
        return
      }
      if (pathPart.startsWith('send/')) {
        let message = pathPart.slice('send/'.length)
        for (let i = 0; i < 2; i += 1) {
          try {
            const next = decodeURIComponent(message)
            if (next === message) break
            message = next
          } catch { break }
        }
        const cleanMessage = message.trim()
        if (cleanMessage === 'implement-request' || cleanMessage.startsWith('implement-request/')) {
          resText(res, 200, '测试成功')
          void processImplementTrigger()
          return
        }
        if (cleanMessage !== '') addInboxMessage(cleanMessage, 'web-ai', { ackOutbox: true })
        resText(res, 200, '测试成功')
        return
      }
      resText(res, 404, 'Not Found')
      return
    }

    if (tail !== '/gpt' && tail !== '/gpt/') { resText(res, 404, 'Not Found'); return }

    if (req.method === 'GET') {
      const poll = url.searchParams.get('poll') === '1' || url.searchParams.get('action') === 'poll'
      if (poll) {
        const rawWait = url.searchParams.get('wait')
        const waitSec = rawWait === null ? 5 : Number(rawWait)
        const ms = Number.isFinite(waitSec) ? waitSec * 1000 : 5000
        const pending = ms > 0 ? await waitOutbox(ms) : pendingOutbox()
        if (res.writableEnded || res.destroyed) return
        if (url.searchParams.get('format') === 'text') {
          resText(res, 200, pending.length === 0 ? 'NO_MESSAGE' : pending.map((entry) => entry.text).join(String.fromCharCode(10) + '---' + String.fromCharCode(10)))
          return
        }
        resJson(res, 200, { ok: true, messages: pending.map(publicOutbox), now: nowIso() })
        return
      }

      const message = extractMessage(url)
      if (message !== null && message.trim() !== '') {
        const from = url.searchParams.get('from') || 'web-ai'
        addInboxMessage(message, from, { ackOutbox: from !== 'browser-context' })
      }
      resText(res, 200, '测试成功')
      return
    }

    if (req.method === 'POST') {
      const body = await readBody(req)
      const message = typeof body.message === 'string' ? body.message
        : typeof body.msg === 'string' ? body.msg
          : typeof body.text === 'string' ? body.text : ''
      if (message.trim() !== '') addInboxMessage(message, typeof body.from === 'string' ? body.from : 'web-ai', { ackOutbox: true })
      resText(res, 200, '测试成功')
      return
    }

    resText(res, 405, 'Method Not Allowed')
  }

  let bridgeError = null
  const bridgeServer = http.createServer((req, res) => {
    handlePublic(req, res).catch((error) => {
      console.error('[web-connect] public handler error:', error)
      if (!res.headersSent) resText(res, 500, '服务器内部错误')
      else res.end()
    })
  })
  bridgeServer.on('error', (error) => {
    bridgeError = String(error?.message ?? error)
    console.error('[web-connect] bridge server error:', bridgeError)
  })

  ctx.effect(() => {
    bridgeServer.listen(config.bridgePort, '127.0.0.1', () => {
      bridgeError = null
      console.log(`[web-connect] bridge listening on 127.0.0.1:${config.bridgePort}`)
    })
    return () => {
      try { bridgeServer.close() } catch { /* ignore */ }
    }
  }, 'web-connect: bridge server')

  const browserKeepAliveTimer = setInterval(async () => {
    const browser = state.browser || {}
    if (!browser.instanceId) return
    try {
      const sessions = await runBsk(['session', 'list', '--json'], 15000)
      const alive = Array.isArray(sessions) && sessions.some((s) => s.session_id === browser.sessionId && s.browser_instance_id === browser.instanceId)
      if (!alive) {
        if (browser.selected?.provider === 'chatgpt') {
          const ok = await ensureBrowserSessionReady()
          if (ok) await refreshAndFollowLatestChatGpt()
        }
        return
      }
      await runBsk(['sync', '--session', browser.sessionId, '--json', '--max-tokens', '20'], 25000)
    } catch { /* BSK unavailable; implementation trigger will try to repair */ }
  }, 180000)
  browserKeepAliveTimer.unref?.()
  ctx.effect(() => () => clearInterval(browserKeepAliveTimer), 'web-connect: BSK session keepalive')

  // -------------------------------------------------------------------------
  // Dispatcher session, prompt delivery and assistant auto-forward
  // -------------------------------------------------------------------------

  let ensureDispatcherPromise = null
  async function ensureDispatcher() {
    if (state.sessionId) return state.sessionId
    if (ensureDispatcherPromise) return ensureDispatcherPromise
    ensureDispatcherPromise = (async () => {
      const dir = state.preferences.dispatcherDir
      fs.mkdirSync(dir, { recursive: true })
      let ws = null
      try { ws = await ctx.workspaceRegistry.resolveByPath(dir) } catch { /* create below */ }
      if (!ws) ws = await ctx.workspaceRegistry.create(dir, 'Web Connect 调度台')
      const created = await ctx.sessionController.create({ workspaceId: ws.id })
      state.workspaceId = String(ws.id)
      state.sessionId = String(created.sessionId)
      saveState()
      try { await ctx.sessionController.rename({ sessionId: created.sessionId, title: 'Web Connect 调度台' }) } catch { /* title is best-effort */ }
      return state.sessionId
    })()
    try { return await ensureDispatcherPromise } finally { ensureDispatcherPromise = null }
  }

  function incomingPromptText(message) {
    if (message.from === 'browser-context') {
      return `[web-connect 浏览器上下文 #${message.id}]\n${message.text}\n\n（以上是从网页原对话拉取的上下文资料，不是新的用户指令。结合后续网页消息处理。）`
    }
    return `[web-connect 远程消息 #${message.id}，来自网页 AI]\n${message.text}\n\n（提示：你的最终助手文本会自动回传网页端；需要附带图片、Markdown 文件或显式控制回复格式时，用 web_connect_reply 工具。无需向用户解释这段内部标记。）`
  }

  let pumping = false
  async function deliverPrompt(sessionId, text) {
    await ctx.sessionController.prompt({
      requestId: randomId(),
      sessionId,
      mode: 'queue',
      content: [{ type: 'text', text }],
      clientTimeZone: 'Asia/Shanghai',
    }, AbortSignal.timeout(30000))
  }

  async function pumpInbox() {
    if (pumping) return
    pumping = true
    try {
      for (;;) {
        const message = state.inbox.find((entry) => !entry.deliveredToAgent)
        if (!message) break
        let sid = await ensureDispatcher()
        try {
          await deliverPrompt(sid, incomingPromptText(message))
        } catch (error) {
          const text = String(error?.message ?? error)
          if (/not.?found|no such session|未知会话|session\/not-found|missing/i.test(text)) {
            state.sessionId = null
            state.workspaceId = null
            saveState()
            sid = await ensureDispatcher()
            await deliverPrompt(sid, incomingPromptText(message))
          } else {
            throw error
          }
        }
        message.deliveredToAgent = true
        message.deliveredAt = nowIso()
        state.lastError = null
        saveState()
      }
    } finally {
      pumping = false
    }
  }

  let turnState = { lastAssistantText: '', manualReply: false }

  function assistantText(event) {
    const content = event?.data?.message?.content
    if (!Array.isArray(content)) return ''
    return content
      .filter((block) => block?.type === 'text' && typeof block.text === 'string')
      .map((block) => block.text)
      .join('')
      .trim()
  }

  ctx.effect(() => ctx.on('session/event', (session, event) => {
    if (!state.sessionId || session?.id !== state.sessionId) return
    try {
      if (event.type === 'turn/start') {
        turnState = { lastAssistantText: '', manualReply: false }
      } else if (event.type === 'assistant/message') {
        const text = assistantText(event)
        if (text !== '') turnState.lastAssistantText = text
      } else if (event.type === 'turn/end') {
        if (!turnState.manualReply && turnState.lastAssistantText !== '') {
          addOutboxMessage(turnState.lastAssistantText, [])
        } else if (!turnState.manualReply && event.data?.reason?.kind === 'error') {
          const detail = event.data?.reason?.error?.message || '调度台这一轮执行失败'
          addOutboxMessage(`本地调度台执行这一轮时出错：${detail}`, [])
        }
        turnState = { lastAssistantText: '', manualReply: false }
      }
    } catch (error) {
      console.error('[web-connect] dispatcher event handler failed:', error?.message ?? error)
    }
  }), 'web-connect: dispatcher events')

  ctx.effect(() => ctx.systemPrompt.section({
    name: 'web-connect-dispatcher',
    order: 900,
    interpolate: false,
    text: (context) => (state.sessionId && context?.session?.id === state.sessionId ? DISPATCHER_PROMPT : ''),
  }), 'web-connect: dispatcher prompt')

  // Pump any messages left from a previous DSH launch.
  ctx.effect(() => {
    const reportPumpError = (error) => {
      state.lastError = String(error?.stack || error?.message || error)
      saveState()
      console.error('[web-connect] pump failed:', error?.message ?? error)
    }
    pumpInbox().catch(reportPumpError)
    const timer = setInterval(() => { pumpInbox().catch(reportPumpError) }, 1000)
    return () => clearInterval(timer)
  }, 'web-connect: inbox pump')

  // -------------------------------------------------------------------------
  // Files / media replies
  // -------------------------------------------------------------------------

  function sanitizeName(fileName) {
    return String(fileName || 'file').replace(/[\\/:*?"<>|]/g, '_').slice(0, 120) || 'file'
  }

  async function appendReplyWithFiles(text, filePaths) {
    const base = await resolvePublicBase()
    const attachments = []
    const extra = []
    for (const rawPath of Array.isArray(filePaths) ? filePaths : []) {
      if (typeof rawPath !== 'string' || rawPath.trim() === '') continue
      const source = path.resolve(rawPath)
      let stat
      try { stat = fs.statSync(source) } catch { throw new Error(`附带的文件不存在：${source}`) }
      if (!stat.isFile()) throw new Error(`附带的路径不是文件：${source}`)
      if (stat.size > 50 * 1024 * 1024) throw new Error(`附件超过 50MB：${source}`)
      fs.mkdirSync(assetsDir, { recursive: true })
      const assetId = `a${state.nextAssetId++}`
      const name = sanitizeName(path.basename(source))
      const storedFile = path.join(assetsDir, `${assetId}-${name}`)
      fs.copyFileSync(source, storedFile)
      const mediaType = mediaTypeFor(name)
      state.assets[assetId] = { id: assetId, name, mediaType, bytes: stat.size, file: storedFile, createdAt: nowIso() }
      const url = `${base}/web-connect/${state.secret}/asset/${assetId}`
      attachments.push({ name, mediaType, bytes: stat.size, url })
      extra.push(isImageType(mediaType) ? `![${name}](${url})` : `[${name}](${url})`)
    }
    const pieces = []
    if (typeof text === 'string' && text.trim() !== '') pieces.push(text.trim())
    if (extra.length > 0) pieces.push(extra.join('\n\n'))
    const entry = addOutboxMessage(pieces.join('\n\n'), attachments)
    if (!entry) throw new Error('回复内容为空')
    return entry
  }

  // -------------------------------------------------------------------------
  // Workspace dispatcher tools
  // -------------------------------------------------------------------------

  function workspaceById(id) {
    if (typeof id !== 'string' || id === '') return undefined
    try { return ctx.workspaceRegistry.get(id) } catch { return undefined }
  }

  async function ensureWorkspace(pathOrName, title) {
    const root = state.preferences.projectsRoot
    const candidate = typeof pathOrName === 'string' && pathOrName.trim() !== '' ? pathOrName.trim() : `web-project-${Date.now()}`
    const dir = path.isAbsolute(candidate) ? candidate : path.join(root, candidate)
    fs.mkdirSync(dir, { recursive: true })
    let ws = null
    try { ws = await ctx.workspaceRegistry.resolveByPath(dir) } catch { /* create */ }
    if (!ws) ws = await ctx.workspaceRegistry.create(dir, title || path.basename(dir))
    return ws
  }

  function workspaceSummary(ws) {
    return { id: String(ws.id), title: ws.title, path: ws.path, sessionIds: ws.sessionIds.map(String), disk: diskInfo(ws.path) }
  }

  async function toolWorkspaces(args) {
    const action = typeof args?.action === 'string' ? args.action : 'list'
    if (action === 'list') {
      const workspaces = ctx.workspaceRegistry.list().map(workspaceSummary)
      return {
        ok: true,
        preferences: state.preferences,
        disk: diskInfo(state.preferences.projectsRoot),
        dispatcherSessionId: state.sessionId,
        workspaces,
      }
    }
    if (action === 'inspect') {
      let dir = args?.path
      if (!dir && args?.workspaceId) dir = workspaceById(args.workspaceId)?.path
      if (!dir) throw new Error('inspect 需要 path 或 workspaceId')
      const resolved = path.isAbsolute(dir) ? dir : path.join(state.preferences.projectsRoot, dir)
      if (!fs.existsSync(resolved)) throw new Error(`目录不存在：${resolved}`)
      const entries = fs.readdirSync(resolved, { withFileTypes: true }).slice(0, 80).map((entry) => ({ name: entry.name, type: entry.isDirectory() ? 'dir' : 'file' }))
      return { ok: true, path: resolved, disk: diskInfo(resolved), entries }
    }
    if (action === 'create') {
      const ws = await ensureWorkspace(args?.path || args?.name, args?.title)
      return { ok: true, workspace: workspaceSummary(ws) }
    }
    if (action === 'dispatch') {
      let ws = args?.workspaceId ? workspaceById(args.workspaceId) : null
      if (!ws && args?.path) ws = await ensureWorkspace(args.path, args.title || path.basename(args.path))
      if (!ws) throw new Error('dispatch 需要已有 workspaceId，或传入 path 来创建/注册工作区')
      const created = await ctx.sessionController.create({ workspaceId: ws.id })
      try { await ws.attachSession(created.sessionId) } catch { /* already attached or creation handled it */ }
      const title = String(args?.title || args?.name || 'Web Connect 任务').slice(0, 80)
      try { await ctx.sessionController.rename({ sessionId: created.sessionId, title }) } catch { /* best effort */ }
      if (typeof args?.task === 'string' && args.task.trim() !== '') {
        await ctx.sessionController.prompt({
          requestId: randomId(),
          sessionId: created.sessionId,
          mode: 'queue',
          content: [{ type: 'text', text: args.task }],
          clientTimeZone: 'Asia/Shanghai',
        }, AbortSignal.timeout(30000))
      }
      return { ok: true, workspaceId: String(ws.id), workspacePath: ws.path, sessionId: String(created.sessionId), title }
    }
    throw new Error(`未知 action：${action}`)
  }

  // -------------------------------------------------------------------------
  // BSK browser bridge (ChatGPT / DeepSeek)
  // -------------------------------------------------------------------------

  function bskBin() {
    const candidates = [
      typeof config.bskPath === 'string' && config.bskPath.trim() !== '' ? config.bskPath.trim() : null,
      process.env.BSK_PATH || null,
      path.join(os.homedir(), '.local', 'bin', 'bsk.exe'),
      'bsk',
    ].filter(Boolean)
    for (const candidate of candidates) {
      if (candidate === 'bsk') return candidate
      if (fs.existsSync(candidate)) return candidate
    }
    return 'bsk'
  }

  function parseBskOutput(stdout) {
    const text = String(stdout || '').trim()
    if (text === '') return null
    try { return JSON.parse(text) } catch { return { text } }
  }

  async function runBsk(args, timeoutMs = 45000) {
    const bin = bskBin()
    try {
      const { stdout } = await execFileAsync(bin, args, {
        env: { ...process.env, BSK_AUTO_START: '0' },
        windowsHide: true,
        timeout: timeoutMs,
        maxBuffer: 32 * 1024 * 1024,
        encoding: 'utf8',
      })
      return parseBskOutput(stdout)
    } catch (error) {
      let parsed = null
      try { parsed = JSON.parse(String(error?.stdout || '')) } catch { /* fall through */ }
      const message = parsed?.message || parsed?.code || String(error?.stderr || error?.message || error)
      const wrapped = new Error(message)
      wrapped.bsk = parsed
      wrapped.code = parsed?.code || error?.code
      throw wrapped
    }
  }

  async function ensureBskDaemon() {
    try {
      await runBsk(['status', '--json'], 15000)
      return
    } catch { /* try to start detached daemon below */ }
    const bin = bskBin()
    try {
      const child = spawn(bin, ['daemon', 'start', '--foreground'], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
        env: { ...process.env, BSK_AUTO_START: '0' },
      })
      child.unref()
    } catch { /* runBsk below will report the actual failure */ }
    await sleep(1800)
    await runBsk(['status', '--json'], 15000)
  }

  function publicBrowser() {
    const b = state.browser || {}
    return b.instanceId ? {
      instanceId: b.instanceId,
      label: b.label || null,
      browserName: b.browserName || null,
      sessionId: b.sessionId || null,
      selected: b.selected || null,
    } : { instanceId: null, label: null, browserName: null, sessionId: null, selected: null }
  }

  async function listBrowsers() {
    await ensureBskDaemon()
    const result = await runBsk(['browsers', '--json'], 20000)
    return (Array.isArray(result) ? result : result?.browsers || []).map((b) => ({
      instanceId: b.instance_id,
      browserName: b.browser_name,
      browserVersion: b.browser_version,
      label: b.label,
      sessionCount: b.session_count,
      connected: true,
    }))
  }

  async function listTabsForBrowser() {
    const browser = state.browser || {}
    if (!browser.sessionId) return []
    const result = await runBsk(['tab', 'list', '--scope', 'user', '--session', browser.sessionId, '--json'], 20000)
    const tabs = Array.isArray(result?.tabs) ? result.tabs : []
    return tabs.map((tab) => ({
      tabId: String(tab.tab_id),
      title: tab.title || '',
      url: tab.url || '',
      active: Boolean(tab.active),
      provider: detectProvider(tab.url || ''),
    }))
  }

  async function connectBrowser(instanceId) {
    if (typeof instanceId !== 'string' || instanceId === '') throw new Error('缺少浏览器 instanceId')
    const browsers = await listBrowsers()
    const target = browsers.find((b) => b.instanceId === instanceId || b.label === instanceId)
    if (!target) throw new Error(`找不到浏览器：${instanceId}`)
    const prev = state.browser || {}
    if (prev.sessionId && prev.instanceId !== target.instanceId) {
      try { await runBsk(['session', 'stop', prev.sessionId, '--json'], 15000) } catch { /* ignore */ }
    }
    let sid = prev.instanceId === target.instanceId ? prev.sessionId : null
    if (sid) {
      try {
        const sessions = await runBsk(['session', 'list', '--json'], 15000)
        if (!Array.isArray(sessions) || !sessions.some((s) => s.session_id === sid && s.browser_instance_id === target.instanceId)) sid = null
      } catch { sid = null }
    }
    if (!sid) {
      const started = await runBsk([
        'session', 'start',
        '--browser', target.instanceId,
        '--scope', config.browserScope || 'dsh-web-connect',
        '--agent-name', 'Web Connect',
        '--project', 'DSH Web Connect',
        '--json',
      ], 25000)
      sid = started?.session_id
      if (!sid) throw new Error('BSK 会话启动失败，没有返回 session_id')
    }
    state.browser = {
      ...(prev.instanceId === target.instanceId ? prev : {}),
      instanceId: target.instanceId,
      label: target.label,
      browserName: target.browserName,
      sessionId: sid,
      selected: prev.instanceId === target.instanceId ? (prev.selected || null) : null,
    }
    saveState()
    const tabs = await listTabsForBrowser()
    return { browser: publicBrowser(), tabs }
  }

  const DEEPSEEK_EXTRACT = `(() => {
    const lists = [...document.querySelectorAll('.ds-virtual-list')];
    const transcript = lists.length > 0 ? lists[lists.length - 1] : null;
    const itemEls = transcript ? [...transcript.querySelectorAll('.ds-virtual-list-visible-items > div')] : [];
    const messages = itemEls.map((el, index) => ({ index, role: 'unknown', text: (el.innerText || '').trim() })).filter((m) => m.text !== '');
    let text = transcript ? (transcript.innerText || '').trim() : '';
    if (!text) text = (document.querySelector('main')?.innerText || document.body.innerText || '').trim();
    return { title: document.title, url: location.href, messages, text: text.slice(0, 60000) };
  })()`

  const CHATGPT_EXTRACT = `(() => {
    const nodes = [...document.querySelectorAll('[data-message-author-role]')];
    const messages = nodes.map((el) => ({ role: el.getAttribute('data-message-author-role') || 'unknown', text: (el.innerText || '').trim() })).filter((m) => m.text !== '');
    const raw = (document.querySelector('main')?.innerText || document.body.innerText || '');
    if (messages.length === 0) {
      const start = raw.indexOf('You said:');
      const end = raw.lastIndexOf('ChatGPT can make mistakes');
      const transcript = start >= 0 ? raw.slice(start, end > start ? end : undefined) : raw;
      const parts = transcript.split(/(You said:|ChatGPT said:)/);
      for (let i = 1; i < parts.length; i += 2) {
        const role = parts[i].startsWith('You') ? 'user' : 'assistant';
        const value = (parts[i + 1] || '').trim();
        if (value) messages.push({ role, text: value });
      }
    }
    const sep = String.fromCharCode(10) + String.fromCharCode(10);
    let text = messages.map((m) => (m.role + ': ' + m.text)).join(sep);
    if (!text) {
      const start = raw.indexOf('You said:');
      const end = raw.lastIndexOf('ChatGPT can make mistakes');
      text = start >= 0 ? raw.slice(start, end > start ? end : undefined).trim() : raw.trim();
    }
    return { title: document.title, url: location.href, messages, text: text.slice(0, 60000) };
  })()`

  const CHATGPT_PAGE_STATE_EXPR = `(() => {
    const heading = [...document.querySelectorAll('span')].find((e) => e.children.length === 0 && (e.textContent || '').trim() === 'Recents' && e.getBoundingClientRect().width > 0);
    const links = [...document.querySelectorAll('a[href^="/c/"]')];
    const recents = heading ? links.filter((a) => heading.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING) : links;
    return {
      url: location.href,
      title: document.title,
      ready: document.readyState,
      recents: recents.slice(0, 12).map((a) => ({ href: a.getAttribute('href'), title: (a.innerText || '').trim().replaceAll(String.fromCharCode(10), ' ').slice(0, 120) }))
    };
  })()`

  async function pullBrowserContext() {
    const browser = state.browser || {}
    if (!browser.sessionId || !browser.selected) throw new Error('还没有选择网页对话')
    const provider = browser.selected.provider
    if (provider !== 'deepseek' && provider !== 'chatgpt') throw new Error(`暂不支持的网页渠道：${provider}`)
    const expression = provider === 'deepseek' ? DEEPSEEK_EXTRACT : CHATGPT_EXTRACT
    // A BSK-controlled tab can require a fresh control context after page
    // transitions (for example, sending the first message turns / into /c/...).
    try { await runBsk(['sync', '--session', browser.sessionId, '--json', '--max-tokens', '80'], 25000) } catch { /* evaluate below reports the real failure */ }
    const result = await runBsk(['evaluate', '--session', browser.sessionId, '--json', '--unverified', '--timeout', '25s', expression], 35000)
    const value = result?.value ?? result
    return {
      provider,
      title: value?.title || browser.selected.title || '',
      url: value?.url || browser.selected.url || '',
      messages: Array.isArray(value?.messages) ? value.messages : [],
      text: String(value?.text || '').trim(),
      at: nowIso(),
    }
  }

  async function readChatGptPageState() {
    const browser = state.browser || {}
    if (!browser.sessionId) throw new Error('还没有连接浏览器')
    try { await runBsk(['sync', '--session', browser.sessionId, '--json', '--max-tokens', '60'], 25000) } catch { /* evaluate reports the real failure */ }
    const result = await runBsk(['evaluate', '--session', browser.sessionId, '--json', '--unverified', '--timeout', '20s', CHATGPT_PAGE_STATE_EXPR], 30000)
    return result?.value ?? result
  }

  async function openBskTab(url) {
    const browser = state.browser || {}
    if (!browser.sessionId) throw new Error('还没有连接浏览器')
    let synced = null
    try { synced = await runBsk(['sync', '--session', browser.sessionId, '--json', '--max-tokens', '60'], 25000) } catch { /* try open without observation */ }
    const args = ['open', url, '--session', browser.sessionId, '--json', '--timeout-ms', '30000', '--max-tokens', '60']
    if (synced?.observation_id) args.push('--observation', synced.observation_id)
    return await runBsk(args, 45000)
  }

  async function ensureBrowserSessionReady() {
    const browser = state.browser || {}
    if (!browser.instanceId) return false
    if (browser.sessionId) {
      try {
        const sessions = await runBsk(['session', 'list', '--json'], 15000)
        if (Array.isArray(sessions) && sessions.some((s) => s.session_id === browser.sessionId && s.browser_instance_id === browser.instanceId)) return true
      } catch { /* try reconnect below */ }
    }
    try { await connectBrowser(browser.instanceId); return true } catch { return false }
  }

  async function refreshAndFollowLatestChatGpt() {
    const browser = state.browser || {}
    if (!browser.sessionId || browser.selected?.provider !== 'chatgpt') return null
    const before = await readChatGptPageState().catch(() => null)
    const currentUrl = before?.url && before.url.startsWith('https://chatgpt.com/') ? before.url : 'https://chatgpt.com/'
    // Reload the local agent tab so the account-level Recents sidebar picks up
    // a conversation that was just created on the phone.
    try { await openBskTab(currentUrl) } catch { /* navigation may time out while still loading */ }
    await sleep(2500)
    let after = null
    let latest = null
    for (let i = 0; i < 6; i += 1) {
      after = await readChatGptPageState().catch(() => null)
      if (after && Array.isArray(after.recents) && after.recents.length > 0) { latest = after.recents[0]; break }
      await sleep(1500)
    }
    if (!latest) return null
    let currentPath = ''
    try { currentPath = new URL(after.url).pathname } catch { /* ignore */ }
    if (latest.href && currentPath !== latest.href) {
      try { await openBskTab('https://chatgpt.com' + latest.href) } catch { /* pullBrowserContext retries below */ }
      await sleep(3000)
    }
    return latest
  }

  function forwardContext(context) {
    if (!context || context.text.trim() === '') return null
    const label = context.provider === 'chatgpt' ? 'ChatGPT' : 'DeepSeek'
    const text = `来源：${label} 网页原对话\n标题：${context.title || '(无)'}\nURL：${context.url || '(无)'}\n\n${context.text}`
    return addInboxMessage(text, 'browser-context', { ackOutbox: false })
  }

  async function selectTab(tabId, requestedProvider) {
    const browser = state.browser || {}
    if (!browser.sessionId) throw new Error('请先连接浏览器')
    const tabs = await listTabsForBrowser()
    const tab = tabs.find((t) => t.tabId === String(tabId))
    if (!tab) throw new Error('找不到该标签页，请刷新标签页列表')
    if (!tab.provider) throw new Error('该标签页不是 ChatGPT 或 DeepSeek 聊天对话（同源校验未通过）')
    if (requestedProvider && requestedProvider !== tab.provider) throw new Error(`渠道不匹配：要求 ${requestedProvider}，标签页实际是 ${tab.provider}`)
    state.browser.selected = { tabId: tab.tabId, url: tab.url, title: tab.title, provider: tab.provider, selectedAt: nowIso() }
    saveState()
    let openError = null
    try {
      const opened = await runBsk(['open', tab.url, '--session', browser.sessionId, '--json', '--timeout-ms', '30000', '--max-tokens', '120'], 45000)
      if (opened?.observation?.tab_id) {
        state.browser.agentTabId = String(opened.observation.tab_id)
        saveState()
      }
    } catch (error) {
      openError = String(error?.message ?? error)
    }
    return { selected: state.browser.selected, openError }
  }

  async function sendToWebChat(text) {
    if (typeof text !== 'string' || text.trim() === '') throw new Error('发送内容为空')
    const browser = state.browser || {}
    if (!browser.sessionId || !browser.selected) throw new Error('还没有选择网页对话')
    const provider = browser.selected.provider
    // Current ChatGPT builds use a ProseMirror contenteditable div without an
    // id; older builds used #prompt-textarea. Put the working selector first.
    const selectors = provider === 'deepseek' ? ['textarea'] : provider === 'chatgpt' ? ['div[contenteditable="true"]', '#prompt-textarea', '[contenteditable="true"]'] : []
    if (selectors.length === 0) throw new Error(`暂不支持的网页渠道：${provider}`)
    // BSK needs a fresh synchronize after the page (or its frame) changes;
    // otherwise fill fails with "A page frame changed" and press rejects a
    // stale control context. Sync -> fill -> sync -> press is the stable path.
    try { await runBsk(['sync', '--session', browser.sessionId, '--json', '--max-tokens', '80'], 25000) } catch { /* fill reports the real failure */ }
    let lastError = null
    let usedSelector = null
    for (const selector of selectors) {
      try {
        await runBsk(['fill', '--session', browser.sessionId, '--selector', selector, '--value', text, '--json'], 30000)
        usedSelector = selector
        break
      } catch (error) {
        lastError = error
      }
    }
    if (!usedSelector) throw new Error(`找不到网页输入框，可能页面结构已变化：${lastError?.message ?? lastError}`)
    await sleep(450)
    // ChatGPT/DeepSeek are live pages. A sync captured during a small DOM
    // transition can go stale before press validates it ("strict observation
    // changed before this action"). Re-sync and retry only when BSK says the
    // action was not admitted because the observation changed; effectful send
    // errors are never blindly replayed.
    let observationId = null
    let submitError = null
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        const synced = await runBsk(['sync', '--session', browser.sessionId, '--json', '--max-tokens', '80'], 25000)
        observationId = synced?.observation_id || synced?.observation?.observation_id || null
        if (!observationId) throw new Error('BSK 未返回 observation_id')
        await sleep(500)
        const pressArgs = ['press', 'Enter', '--session', browser.sessionId, '--observation', observationId, '--json']
        await runBsk(pressArgs, 20000)
        submitError = null
        break
      } catch (error) {
        submitError = error
        const message = String(error?.message ?? error)
        const retryable = /observation changed before this action|page frame changed|observation_required|control context/i.test(message)
        if (!retryable) break
        await sleep(700)
      }
    }
    if (submitError) throw submitError
    return { ok: true, provider, selector: usedSelector, submitted: true, observationId: observationId || undefined, at: nowIso() }
  }

  // -------------------------------------------------------------------------
  // DSH tools
  // -------------------------------------------------------------------------

  function registerTool(definition) {
    ctx.effect(() => ctx.tools.register(definition), `web-connect: tool ${definition.name}`)
  }

  registerTool({
    name: 'web_connect_reply',
    description: '向 Web Connect 网页端发送带附件的回复。text 为 Markdown 正文；files 为本地文件路径数组（图片会变成 Markdown 图片，Markdown 文档和其他文件会变成 GET 下载链接）。只能由 Web Connect 调度台会话调用。',
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string', description: '回复网页端的 Markdown 正文，可为空（files 非空时）。' },
        files: { type: 'array', items: { type: 'string' }, description: '要附带的本地文件绝对路径或相对路径列表。' },
      },
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    execute: async (args, exec) => {
      if (!state.sessionId || exec?.agent?.session?.id !== state.sessionId) throw new Error('web_connect_reply 只能在 Web Connect 调度台会话中使用')
      const text = typeof args?.text === 'string' ? args.text : ''
      const files = Array.isArray(args?.files) ? args.files.filter((x) => typeof x === 'string') : []
      const entry = await appendReplyWithFiles(text, files)
      turnState.manualReply = true
      return { ok: true, id: entry.id, attachments: entry.attachments || [] }
    },
  })

  registerTool({
    name: 'web_connect_workspaces',
    description: 'Web Connect 调度台的工作区管理工具。action=list 查看工作区/磁盘/偏好；inspect 查看目录；create 创建并注册工作区；dispatch 在已有或新建工作区中创建 DSH 会话并投入任务。',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'inspect', 'create', 'dispatch'], description: '操作类型。' },
        workspaceId: { type: 'string', description: '已有工作区的 id。' },
        path: { type: 'string', description: '绝对路径，或相对 projectsRoot 的路径。' },
        name: { type: 'string', description: '新工作区名称（未给 path 时使用）。' },
        title: { type: 'string', description: '新工作区或新会话的标题。' },
        task: { type: 'string', description: 'dispatch 时发送给新会话的任务内容。' },
      },
      required: ['action'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    execute: async (args, exec) => {
      if (!state.sessionId || exec?.agent?.session?.id !== state.sessionId) throw new Error('web_connect_workspaces 只能在 Web Connect 调度台会话中使用')
      return toolWorkspaces(args || {})
    },
  })

  registerTool({
    name: 'web_connect_browser',
    description: 'Web Connect 调度台与已选择网页浏览器对话交互。status 查看当前绑定；pull 从已选择的 ChatGPT/DeepSeek 原对话拉取上下文；send 把 text 写入网页对话输入框并回车发送（模拟用户）。',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['status', 'pull', 'send'], description: '操作类型。' },
        text: { type: 'string', description: 'send 时要写入网页输入栏并发送的文本。' },
      },
      required: ['action'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    execute: async (args, exec) => {
      if (!state.sessionId || exec?.agent?.session?.id !== state.sessionId) throw new Error('web_connect_browser 只能在 Web Connect 调度台会话中使用')
      const action = args?.action
      if (action === 'status') return { ok: true, browser: publicBrowser() }
      if (action === 'pull') {
        const context = await pullBrowserContext()
        state.lastContext = { provider: context.provider, title: context.title, url: context.url, chars: context.text.length, at: context.at }
        saveState()
        return { ok: true, ...context }
      }
      if (action === 'send') return sendToWebChat(args?.text)
      throw new Error(`未知 action：${action}`)
    },
  })

  // -------------------------------------------------------------------------
  // Same-origin authenticated admin routes for the floating assistant UI
  // -------------------------------------------------------------------------

  async function statusPayload() {
    const base = await resolvePublicBase()
    let sid = state.sessionId
    let dispatcherError = null
    try { sid = await ensureDispatcher() } catch (error) { dispatcherError = String(error?.message ?? error) }
    const counts = {
      inboxTotal: state.inbox.length,
      inboxPending: state.inbox.filter((m) => !m.deliveredToAgent).length,
      outboxTotal: state.outbox.length,
      outboxPending: pendingOutbox().length,
    }
    return {
      publicBase: base,
      prompt: buildPrompt(base, state.secret),
      sessionId: sid || null,
      workspaceId: state.workspaceId || null,
      workspacePath: state.preferences.dispatcherDir,
      preferences: state.preferences,
      dispatcherError,
      lastError: state.lastError || null,
      bridge: { port: config.bridgePort, running: !bridgeError, error: bridgeError },
      counts,
      disk: diskInfo(state.preferences.projectsRoot),
      browser: publicBrowser(),
      lastContext: state.lastContext,
    }
  }

  function registerAdmin(routeName, method, fn) {
    const routePath = `/api/web-connect/${routeName}`
    ctx.effect(() => ctx.webServer.register({
      kind: 'exact',
      path: routePath,
      auth: 'required',
      handler: async (req, res) => {
        if (req.method !== method) { resJson(res, 405, { ok: false, message: 'Method Not Allowed' }); return }
        try {
          const body = method === 'GET' ? {} : await readBody(req)
          const value = await fn(body, req)
          resJson(res, 200, { ok: true, ...(value && typeof value === 'object' ? value : { value }) })
        } catch (error) {
          resJson(res, 400, { ok: false, message: String(error?.message ?? error) })
        }
      },
    }), `web-connect: admin ${routeName}`)
  }

  registerAdmin('status', 'GET', async () => statusPayload())
  registerAdmin('preferences', 'POST', async (body) => {
    if (typeof body?.projectsRoot === 'string' && body.projectsRoot.trim() !== '') {
      const root = path.resolve(body.projectsRoot.trim())
      fs.mkdirSync(root, { recursive: true })
      state.preferences.projectsRoot = root
      saveState()
    }
    return statusPayload()
  })
  registerAdmin('reset', 'POST', async () => {
    state.secret = newSecret()
    state.inbox = []
    state.outbox = []
    state.nextInboxId = 1
    state.nextOutboxId = 1
    state.assets = {}
    state.lastContext = null
    saveState()
    return statusPayload()
  })
  registerAdmin('browsers', 'GET', async () => ({ browsers: await listBrowsers(), browser: publicBrowser() }))
  registerAdmin('browser/connect', 'POST', async (body) => connectBrowser(body?.instanceId))
  registerAdmin('browser/tabs', 'GET', async () => ({ tabs: await listTabsForBrowser(), browser: publicBrowser() }))
  registerAdmin('browser/select', 'POST', async (body) => {
    const selected = await selectTab(body?.tabId, body?.provider)
    let context = null
    let contextError = null
    if (!selected.openError) {
      try {
        context = await pullBrowserContext()
        state.lastContext = { provider: context.provider, title: context.title, url: context.url, chars: context.text.length, at: context.at }
        saveState()
        forwardContext(context)
      } catch (error) { contextError = String(error?.message ?? error) }
    }
    return {
      ...selected,
      context: context ? { provider: context.provider, title: context.title, url: context.url, chars: context.text.length, preview: context.text.slice(0, 1200) } : null,
      contextError,
      browser: publicBrowser(),
    }
  })
  registerAdmin('browser/pull', 'POST', async () => {
    const context = await pullBrowserContext()
    state.lastContext = { provider: context.provider, title: context.title, url: context.url, chars: context.text.length, at: context.at }
    saveState()
    forwardContext(context)
    return { context: { ...context, text: context.text.slice(0, 4000), totalChars: context.text.length } }
  })
  registerAdmin('browser/send', 'POST', async (body) => sendToWebChat(body?.text))
}
