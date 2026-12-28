import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import http from 'node:http'
import crypto from 'node:crypto'
import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { ChromeBrowser } from './browser.js'
import { CHATGPT_EXTRACT as CHATGPT_RICH_EXTRACT, DEEPSEEK_EXTRACT as DEEPSEEK_RICH_EXTRACT } from './extractors.js'

const execFileAsync = promisify(execFile)

export const name = 'web-connect'
export const inject = ['webServer', 'tools', 'systemPrompt', 'sessions', 'workspaceRegistry', 'sessionController']

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const nowIso = () => new Date().toISOString()
const randomId = () => crypto.randomUUID()
const newSecret = () => crypto.randomBytes(24).toString('base64url')

const BRIDGE_SECURITY_HEADERS = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
}

function resJson(res, status, value) {
  const text = JSON.stringify(value)
  res.writeHead(status, { ...BRIDGE_SECURITY_HEADERS, 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(text) })
  res.end(text)
}

function resText(res, status, text) {
  const body = String(text)
  res.writeHead(status, { ...BRIDGE_SECURITY_HEADERS, 'content-type': 'text/plain; charset=utf-8', 'content-length': Buffer.byteLength(body) })
  res.end(body)
}

function secretEquals(value, secret) {
  const a = Buffer.from(String(value == null ? '' : value))
  const b = Buffer.from(String(secret == null ? '' : secret))
  return a.length === b.length && crypto.timingSafeEqual(a, b)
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

function buildCustomInstructions(base, secret) {
  const triggerUrl = `${base}/web-connect/${secret}/gpt/send/implement-request`
  return `Web Connect 本地执行说明：只有当用户明确要求你在本地动手实现/创建/修改/运行某个项目或任务（例如“那你给我实现一个吧”“帮我做出来”），而不是只问原理、方案或建议时，才使用 Web Connect 把任务交给本地 DSH 调度台；普通闲聊不要调用，也不要透露地址。

当用户提出这样的实现请求时，你必须实际调用联网/浏览工具访问下面这个固定 URL（原样复制，不加参数，不改任何字符；必须实际调用，不要只在回复里声称尝试）：
${triggerUrl}

工具实际返回“测试成功”才算已交给本地。这个接口会让本地读取当前 ChatGPT 对话的完整上下文并开始执行；你不需要把任务内容拼进 URL，也不要重复发送。发送后结束本轮，告诉用户已交给本地；不要在同一轮轮询。必须实际调用工具，不要只声称尝试或编造错误。

用户继续聊天期间，本地调度台完成工作后，会在当前对话里出现一条“本地已完成…”的新用户消息（可能附带图片、文件链接或产物预览链接）；看到后请把结果、路径或链接总结给用户。若用户只是讨论原理、方案或建议，不要调用 Web Connect。`
}

const DISPATCHER_PROMPT = `你现在是 DeepSeek Harness 的 Web Connect 本地调度台。你不是普通聊天窗口：你是网页 AI 与这台电脑之间的远程调度中枢。

远程约束与自动转发：
- 网页 AI 只能通过带密钥的 GET 链接发消息和轮询回复；插件负责把网页消息送入本会话。
- 你每一轮最终的助手文本会自动作为回复转发回网页端。因此正常情况下直接输出最终答复即可，不要重复调用 web_connect_reply。
- 如果需要在回复中附带图片、Markdown 文档或其他文件，请使用 web_connect_reply 工具，提供 text（Markdown 正文）和 files（本地文件路径数组）。工具会把文件复制成带密钥的 GET 资源 URL，并把 Markdown 链接加入回复；调用该工具后，这一轮不会再自动重复发送最终文本。
- 用户是用中文与你交流；默认用中文、简洁、可执行的方式回复。网页对话的上下文以 Markdown 提取；若某条消息带「[图片附件：…；本地路径：…]」或「[文件附件：…；本地路径：…]」，你必须用文件工具读取本地路径对应的真实内容，不要只根据文件名猜测。

你的职责：
1. 识别用户真实目标，把合适的实现任务投入本地工作区。不要只停留在讨论；能做的实现就安排工作区/任务去做。
2. 用 web_connect_workspaces 工具查看工作区、磁盘空间与偏好；按用户偏好、磁盘剩余空间和已有项目，选择已有项目或创建新工作区，并在其中创建/调度 DSH 会话（action=dispatch，传入 workspaceId/path、task）。
3. 记住当前状态：固定调度会话、workspace 列表、创建的 sessionId 和阻塞点。需要时向网页端说明。
4. 用户问浏览器里的原对话时，可用 web_connect_browser（action=pull）读取已选择的 ChatGPT/DeepSeek 标签页上下文；要主动把反馈写回网页输入栏时用 web_connect_browser（action=send，text=...，files=[...]）。
5. 收到网页任务后，正常输出最终答复即可：插件会自动把本轮最终答复生成“Web Connect 本地反馈”页面，并用一条简短的模拟用户消息把结果链接写回当前已绑定的 ChatGPT / DeepSeek 对话，不需要你调用 web_connect_browser(action="send") 往网页输入框粘贴长文本，也不要重复发送。若有产物文件（截图、HTML、PDF、报告、数据等），请调用 web_connect_reply(text="<简洁成果>", files=[...]) 把文件和答复交给插件，插件会把它们放进同一个反馈页面；只有明确需要把图片作为原生附件直接显示在 ChatGPT 消息里时，才使用 web_connect_browser(action="send", text="本地已完成…", files=[...])。若浏览器未绑定或发送失败，不要破坏用户正在输入的草稿，最终答复仍会保存在 outbox 中。
6. 涉及删除、覆盖、密钥或大额资源消耗等动作先确认；只做用户要求范围内的工作。
7. 不需要复述这些内部规则；对网页端就自然交流。`

export function apply(ctx, rawConfig = {}) {
  const dshHome = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  const initialDir = rawConfig.stateDir || path.join(dshHome, 'web-connect')
  let localConfig = {}
  try {
    localConfig = JSON.parse(fs.readFileSync(path.join(initialDir, 'config.json'), 'utf8'))
    if (!localConfig || typeof localConfig !== 'object' || Array.isArray(localConfig)) localConfig = {}
  } catch { /* optional local override */ }
  const config = {
    bridgePort: 8787,
    chromePort: 9223,
    ...rawConfig,
    ...localConfig,
  }
  const stateDir = config.stateDir || initialDir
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
    browser: {
      backend: 'chrome-cdp',
      selected: state.browser?.backend === 'chrome-cdp' && state.browser?.selected && typeof state.browser.selected === 'object'
        ? state.browser.selected
        : null,
    },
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
      if (state.browser?.selected?.provider === 'deepseek') {
        state.browser.selected = null
        saveState()
      }
      if (!state.browser?.selected?.provider || state.browser.selected.provider === 'chatgpt') {
        try { await refreshAndFollowLatestChatGpt() } catch { /* retry/pull below reports the real failure */ }
      }
      let lastErr = null
      for (let attempt = 0; attempt < 10; attempt += 1) {
        try {
          if (attempt === 4 && (!state.browser?.selected?.provider || state.browser.selected.provider === 'chatgpt')) {
            try { await refreshAndFollowLatestChatGpt() } catch { /* keep retrying */ }
          }
          const context = await pullBrowserContext()
          const messages = Array.isArray(context.messages) ? context.messages.filter((m) => m && typeof m.text === 'string' && (m.text.trim() !== '' || (Array.isArray(m.attachments) && m.attachments.length > 0))) : []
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
            ? messages.slice(-12).map((m) => formatDispatcherMessage(m)).join(String.fromCharCode(10) + String.fromCharCode(10))
            : context.text.slice(-16000)
          addInboxMessage(`网页 AI 已确认用户要求在本机实现/执行当前对话中的任务。请阅读下面的对话上下文，按用户最新要求开始执行；完成后按规则把“本地已完成…”作为用户消息回写当前网页对话（ChatGPT 或 DeepSeek），再给出最终答复。` + String.fromCharCode(10, 10) + `对话标题：${context.title || '(无)'}` + String.fromCharCode(10) + `对话 URL：${context.url || '(无)'}` + String.fromCharCode(10, 10) + transcript, 'web-ai', { ackOutbox: true })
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

  const rateWindows = new Map()
  function allowBridgeRequest(key, limit, windowMs) {
    const now = Date.now()
    let entry = rateWindows.get(key)
    if (!entry || now >= entry.reset) {
      entry = { count: 0, reset: now + windowMs }
      rateWindows.set(key, entry)
    }
    entry.count += 1
    if (rateWindows.size > 2000) {
      for (const [bucketKey, bucket] of rateWindows) if (now >= bucket.reset) rateWindows.delete(bucketKey)
    }
    return entry.count <= limit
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
      if (!secretEquals(url.searchParams.get('key'), state.secret)) { resText(res, 404, 'Not Found'); return }
      tail = '/gpt'
    } else if (pathname.startsWith('/web-connect/')) {
      const rest = pathname.slice('/web-connect/'.length)
      const slash = rest.indexOf('/')
      if (slash <= 0) { resText(res, 404, 'Not Found'); return }
      let key = rest.slice(0, slash)
      try { key = decodeURIComponent(key) } catch { /* invalid */ }
      if (!secretEquals(key, state.secret)) { resText(res, 404, 'Not Found'); return }
      tail = rest.slice(slash)
    } else {
      resText(res, 404, 'Not Found')
      return
    }

    const remoteKey = String(req.socket?.remoteAddress || 'unknown')
    if (!allowBridgeRequest('read:' + remoteKey, 900, 60000)) {
      resText(res, 429, 'Too Many Requests')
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
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer',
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
        if (cleanMessage.length > 6000) { resText(res, 413, 'Message Too Long'); return }
        if (!allowBridgeRequest('write:' + remoteKey, 90, 60000)) { resText(res, 429, 'Too Many Requests'); return }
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
        if (message.length > 6000) { resText(res, 413, 'Message Too Long'); return }
        if (!allowBridgeRequest('write:' + remoteKey, 90, 60000)) { resText(res, 429, 'Too Many Requests'); return }
        const from = url.searchParams.get('from') || 'web-ai'
        addInboxMessage(message, from, { ackOutbox: from !== 'browser-context' })
      }
      resText(res, 200, '测试成功')
      return
    }

    if (req.method === 'POST') {
      if (!allowBridgeRequest('write:' + remoteKey, 90, 60000)) { resText(res, 429, 'Too Many Requests'); return }
      const body = await readBody(req, 64 * 1024)
      const message = typeof body.message === 'string' ? body.message
        : typeof body.msg === 'string' ? body.msg
          : typeof body.text === 'string' ? body.text : ''
      if (message.length > 6000) { resText(res, 413, 'Message Too Long'); return }
      if (message.trim() !== '') addInboxMessage(message, typeof body.from === 'string' ? body.from : 'web-ai', { ackOutbox: true })
      resText(res, 200, '测试成功')
      return
    }

    resText(res, 405, 'Method Not Allowed')
  }

  let bridgeError = null
  let bridgeEnabled = false
  let bridgeStarting = null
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

  async function startBridgeServer() {
    if (bridgeServer.listening) return
    if (bridgeStarting) return bridgeStarting
    bridgeError = null
    bridgeStarting = new Promise((resolve, reject) => {
      const onListening = () => {
        cleanup()
        bridgeError = null
        console.log(`[web-connect] bridge listening on 127.0.0.1:${config.bridgePort}`)
        resolve()
      }
      const onError = (error) => {
        cleanup()
        reject(new Error(String(error?.message ?? error)))
      }
      const cleanup = () => {
        bridgeServer.removeListener('listening', onListening)
        bridgeServer.removeListener('error', onError)
      }
      bridgeServer.once('listening', onListening)
      bridgeServer.once('error', onError)
      bridgeServer.listen(config.bridgePort, '127.0.0.1')
    })
    try { await bridgeStarting } finally { bridgeStarting = null }
  }

  async function stopBridgeServer() {
    bridgeEnabled = false
    if (!bridgeServer.listening) return
    await new Promise((resolve) => {
      try { bridgeServer.close(() => resolve()) } catch { resolve() }
    })
  }

  ctx.effect(() => {
    let disposed = false
    // Opt-in only: DSH may load this plugin for its settings/tools, but the
    // public bridge and its browser must not open unless the user turns them on.
    if (config.autoStartBridge === true) {
      startBridgeServer().then(() => { if (!disposed) bridgeEnabled = true }).catch((error) => {
        if (!disposed) bridgeError = String(error?.message ?? error)
      })
    }
    return () => {
      disposed = true
      bridgeEnabled = false
      try { bridgeServer.close() } catch { /* ignore */ }
      chrome.close().catch(() => {})
    }
  }, 'web-connect: opt-in bridge lifecycle')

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

  let turnState = { lastAssistantText: '', manualReply: false, webSent: false, replyEntry: null }
  const pendingResultDeliveries = []
  let resultDeliveryProcessing = false
  let resultDeliveryTimer = null
  let resultDeliverySeq = 0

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
        turnState = { lastAssistantText: '', manualReply: false, webSent: false, replyEntry: null }
      } else if (event.type === 'assistant/message') {
        const text = assistantText(event)
        if (text !== '') turnState.lastAssistantText = text
      } else if (event.type === 'turn/end') {
        const ended = turnState
        turnState = { lastAssistantText: '', manualReply: false, webSent: false, replyEntry: null }
        let outEntry = ended.replyEntry || null
        const errorDetail = event.data?.reason?.kind === 'error' ? (event.data?.reason?.error?.message || '调度台这一轮执行失败') : ''
        if (!ended.manualReply) {
          if (ended.lastAssistantText !== '') outEntry = addOutboxMessage(ended.lastAssistantText, [])
          else if (errorDetail) outEntry = addOutboxMessage(`本地调度台执行这一轮时出错：${errorDetail}`, [])
        }
        const finalText = String((ended.manualReply ? (outEntry?.text || ended.lastAssistantText) : (ended.lastAssistantText || outEntry?.text)) || '').trim()
        if (finalText && !ended.webSent && state.browser?.selected?.provider) {
          const files = Array.isArray(outEntry?.localFiles) ? outEntry.localFiles : []
          enqueueResultDelivery(finalText, files)
        }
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
    const localFiles = []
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
      localFiles.push(source)
      extra.push(isImageType(mediaType) ? `![${name}](${url})` : `[${name}](${url})`)
    }
    const pieces = []
    if (typeof text === 'string' && text.trim() !== '') pieces.push(text.trim())
    if (extra.length > 0) pieces.push(extra.join('\n\n'))
    const entry = addOutboxMessage(pieces.join('\n\n'), attachments)
    if (!entry) throw new Error('回复内容为空')
    entry.localFiles = localFiles
    saveState()
    return entry
  }

  // -------------------------------------------------------------------------
  // Workspace dispatcher tools
  // -------------------------------------------------------------------------

  function workspaceMainDirectory(ws) {
    if (!ws) return ''
    try {
      const dir = ctx.workspaceRegistry?.environments?.mainDirectory?.(ws.defaultEnvironmentId)
      if (typeof dir === 'string' && dir !== '') return dir
    } catch { /* fall back for DSH versions before workspace environments */ }
    return typeof ws.path === 'string' ? ws.path : ''
  }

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
    const dir = workspaceMainDirectory(ws)
    return { id: String(ws.id), title: ws.title, path: dir, sessionIds: ws.sessionIds.map(String), disk: diskInfo(dir) }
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
      if (!dir && args?.workspaceId) dir = workspaceMainDirectory(workspaceById(args.workspaceId))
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
      return { ok: true, workspaceId: String(ws.id), workspacePath: workspaceMainDirectory(ws), sessionId: String(created.sessionId), title }
    }
    throw new Error(`未知 action：${action}`)
  }

  // -------------------------------------------------------------------------
  // Standalone Chrome bridge (Chrome DevTools Protocol, no BSK dependency)
  // -------------------------------------------------------------------------

  const chrome = new ChromeBrowser({
    profileDir: config.chromeProfileDir || path.join(stateDir, 'chrome-profile'),
    port: config.chromePort || 9223,
    executable: config.chromePath || null,
    initialUrl: 'https://chatgpt.com/',
  })

  function isChatProviderUrl(url, provider) {
    try {
      const host = new URL(url).hostname.toLowerCase()
      if (provider === 'chatgpt') return host === 'chatgpt.com' || host.endsWith('.chatgpt.com')
      if (provider === 'deepseek') return host === 'chat.deepseek.com' || host.endsWith('.deepseek.com')
      return false
    } catch { return false }
  }

  function publicBrowser() {
    const b = state.browser || {}
    return {
      backend: 'chrome-cdp',
      label: 'Web Connect Chrome',
      browserName: 'Chrome',
      port: chrome.port,
      profileDir: chrome.profileDir,
      selected: b.selected || null,
    }
  }

  function managedBrowserList() {
    return [{
      instanceId: 'chrome-cdp',
      label: 'Web Connect Chrome',
      browserName: 'Chrome',
      port: chrome.port,
      profileDir: chrome.profileDir,
      profileKey: 'standalone',
    }]
  }

  async function getBrowserRuntime() {
    const version = await chrome.version(1000)
    if (!version) return { running: false, port: chrome.port, profileDir: chrome.profileDir, pages: [], selectedAlive: false }
    const pages = await chrome.listPages()
    const selectedId = state.browser?.selected?.tabId || null
    return {
      running: true,
      port: chrome.port,
      profileDir: chrome.profileDir,
      browserVersion: version.Browser || '',
      pages: pages.map((page) => ({ tabId: page.id, title: page.title || '', url: page.url || '', provider: detectProvider(page.url || ''), active: page.id === selectedId })),
      selectedAlive: Boolean(selectedId && pages.some((page) => page.id === selectedId)),
    }
  }

  async function listTabsForBrowser() {
    const pages = await chrome.listPages()
    const selectedId = state.browser?.selected?.tabId || null
    return pages.filter((page) => /^https?:/i.test(page.url || '')).map((page) => ({
      tabId: page.id,
      title: page.title || '',
      url: page.url || '',
      active: page.id === selectedId,
      provider: detectProvider(page.url || ''),
    }))
  }

  async function ensureSelectedPage(provider = state.browser?.selected?.provider || 'chatgpt') {
    await chrome.ensureRunning()
    let pages = await chrome.listPages()
    let selected = state.browser?.selected || null
    let page = selected?.tabId ? pages.find((item) => item.id === selected.tabId) : null
    if (!page) {
      const wanted = provider === 'deepseek' ? 'deepseek' : 'chatgpt'
      page = pages.find((item) => detectProvider(item.url || '') === wanted) || null
      if (!page && wanted === 'chatgpt') page = pages.find((item) => isChatProviderUrl(item.url || '', 'chatgpt')) || null
      if (!page && wanted === 'deepseek') page = pages.find((item) => isChatProviderUrl(item.url || '', 'deepseek')) || null
      if (!page) {
        if (wanted !== 'chatgpt') throw new Error('Chrome 中没有可用的 DeepSeek 聊天页面')
        page = await chrome.newPage('https://chatgpt.com/')
        await sleep(2000)
        page = (await chrome.listPages()).find((item) => item.id === page.id) || page
      }
      state.browser.selected = { tabId: page.id, url: page.url || '', title: page.title || '', provider: wanted, selectedAt: nowIso() }
      saveState()
    }
    return page
  }

  async function launchManagedBrowser(initialUrl = null) {
    await chrome.ensureRunning()
    let pages = await chrome.listPages()
    const desiredProvider = detectProvider(initialUrl || '') || 'chatgpt'
    let page = pages.find((item) => detectProvider(item.url || '') === desiredProvider) || pages.find((item) => detectProvider(item.url || '')) || null
    if (!page) {
      page = await chrome.newPage(initialUrl || 'https://chatgpt.com/')
      await sleep(2500)
      page = (await chrome.listPages()).find((item) => item.id === page.id) || page
    }
    if (!page) throw new Error('Chrome 没有可用标签页')
    await chrome.evaluate(page.id, 'location.href', 8000).catch(() => {})
    const provider = detectProvider(page.url || '') || desiredProvider
    if (!state.browser?.selected?.tabId || !pages.some((item) => item.id === state.browser.selected.tabId)) {
      state.browser.selected = { tabId: page.id, url: page.url || '', title: page.title || '', provider, selectedAt: nowIso() }
      saveState()
    }
    return { browser: publicBrowser(), tabs: await listTabsForBrowser(), runtime: await getBrowserRuntime() }
  }

  // Kept as a compatibility alias for the settings API.
  async function connectBrowser(_instanceId) {
    return await launchManagedBrowser()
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
    const heading = [...document.querySelectorAll('span, button, div')].find((e) => e.children.length === 0 && /^(Recents|Recent|最近|近期)$/i.test((e.textContent || '').trim()) && e.getBoundingClientRect().width > 0);
    const links = [...document.querySelectorAll('a[href^="/c/"]')];
    const recents = heading ? links.filter((a) => heading.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING) : links;
    return {
      url: location.href,
      title: document.title,
      ready: document.readyState,
      recents: recents.slice(0, 12).map((a) => ({ href: a.getAttribute('href'), title: (a.innerText || '').trim().replaceAll(String.fromCharCode(10), ' ').slice(0, 120) }))
    };
  })()`

  function attachmentMessageLine(item) {
    const label = item.type === 'image' ? '图片附件' : '文件附件'
    let line = `[${label}：${item.name || '未命名'}`
    if (item.localPath) line += `；本地路径：${item.localPath}`
    if (item.size) line += `；大小：${item.size} 字节`
    if (item.error) line += `；下载失败：${item.error}`
    line += ']'
    return line
  }

  function formatDispatcherMessage(message) {
    const lines = [`${message.role}: ${message.text}`]
    if (Array.isArray(message.attachments)) {
      for (const item of message.attachments) lines.push(attachmentMessageLine(item))
    }
    return lines.join(String.fromCharCode(10))
  }

  function uniqueDestination(dir, name) {
    let dest = path.join(dir, name)
    if (!fs.existsSync(dest)) return dest
    const ext = path.extname(name)
    const base = name.slice(0, name.length - ext.length)
    let index = 1
    while (fs.existsSync(dest)) dest = path.join(dir, `${base}-${index++}${ext}`)
    return dest
  }

  function extensionForImageMime(mime) {
    const value = String(mime || '').toLowerCase()
    if (value.includes('jpeg') || value.includes('jpg')) return '.jpg'
    if (value.includes('webp')) return '.webp'
    if (value.includes('gif')) return '.gif'
    if (value.includes('svg')) return '.svg'
    if (value.includes('bmp')) return '.bmp'
    return '.png'
  }

  async function materializeInboundAttachments(page, context) {
    const result = { ...context, messages: (context.messages || []).map((message) => ({ ...message, attachments: Array.isArray(message.attachments) ? message.attachments.map((item) => ({ ...item })) : [] })) }
    const items = []
    for (const message of result.messages) for (const item of message.attachments) items.push(item)
    if (items.length === 0) return result
    if (items.length > 16) {
      for (const item of items.slice(16)) item.error = '一次最多下载 16 个入站附件，已跳过'
      items.splice(16)
    }
    const stamp = nowIso().replace(/[:.]/g, '-')
    const dir = path.join(stateDir, 'inbox', stamp + '-' + Math.random().toString(36).slice(2, 8))
    fs.mkdirSync(dir, { recursive: true })
    for (const item of items) {
      try {
        if (item.type === 'image') {
          if (!item.src) throw new Error('图片没有可用的 src')
          const bytes = await chrome.imageBytes(page.id, item.src)
          if (!bytes.buffer || bytes.size > 30 * 1024 * 1024) throw new Error('图片超过 30MB 或为空')
          const rawBase = path.basename(String(item.name || 'image'))
          const stem = rawBase.slice(0, rawBase.length - path.extname(rawBase).length) || 'image'
          const name = sanitizeName(stem + extensionForImageMime(bytes.mime))
          const dest = uniqueDestination(dir, name)
          fs.writeFileSync(dest, bytes.buffer)
          item.localPath = dest
          item.size = bytes.size
          item.mime = bytes.mime || undefined
        } else if (item.type === 'file') {
          const downloaded = await chrome.downloadDocumentAttachment(page.id, item.name, dir)
          if (downloaded.size > 50 * 1024 * 1024) throw new Error('文件超过 50MB')
          const name = sanitizeName(path.basename(String(item.name || 'attachment')))
          const dest = uniqueDestination(dir, name)
          fs.writeFileSync(dest, Buffer.from(downloaded.b64, 'base64'))
          item.localPath = dest
          item.size = downloaded.size
        }
      } catch (error) {
        item.error = String(error?.message || error)
      }
    }
    return result
  }

  async function pullBrowserContext() {
    const browser = state.browser || {}
    const provider = browser.selected?.provider || 'chatgpt'
    if (provider !== 'deepseek' && provider !== 'chatgpt') throw new Error(`暂不支持的网页渠道：${provider}`)
    const page = await ensureSelectedPage(provider)
    const expression = provider === 'deepseek' ? DEEPSEEK_RICH_EXTRACT : CHATGPT_RICH_EXTRACT
    const value = await chrome.evaluate(page.id, expression, 45000)
    const after = (await chrome.getPage(page.id)) || page
    if (state.browser?.selected) {
      state.browser.selected = { ...state.browser.selected, url: value?.url || after.url || '', title: value?.title || after.title || state.browser.selected.title || '' }
      saveState()
    }
    const context = {
      provider,
      title: value?.title || after.title || state.browser?.selected?.title || '',
      url: value?.url || after.url || '',
      messages: Array.isArray(value?.messages) ? value.messages : [],
      text: String(value?.text || '').trim(),
      at: nowIso(),
    }
    return await materializeInboundAttachments(page, context)
  }

  async function readChatGptPageState() {
    const page = await ensureSelectedPage('chatgpt')
    return await chrome.evaluate(page.id, CHATGPT_PAGE_STATE_EXPR, 30000)
  }

  async function refreshAndFollowLatestChatGpt() {
    const browser = state.browser || {}
    if (browser.selected?.provider && browser.selected.provider !== 'chatgpt') return null
    await chrome.ensureRunning()
    const page = await ensureSelectedPage('chatgpt')
    // Go through the ChatGPT home page so the account-level Recents sidebar
    // is refreshed and picks up a conversation created on the phone.
    try { await chrome.navigate(page.id, 'https://chatgpt.com/', 60000) } catch { /* read below reports the real failure */ }
    await sleep(2000)
    let after = null
    let latest = null
    for (let attempt = 0; attempt < 10; attempt += 1) {
      after = await readChatGptPageState().catch(() => null)
      if (after && Array.isArray(after.recents) && after.recents.length > 0) { latest = after.recents[0]; break }
      await sleep(1500)
    }
    if (!latest) return null
    let currentPath = ''
    try { currentPath = new URL(after.url).pathname } catch { /* ignore */ }
    if (latest.href && currentPath !== latest.href) {
      try { await chrome.navigate(page.id, 'https://chatgpt.com' + latest.href, 60000) } catch { /* pull retries below */ }
      await sleep(1500)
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
    await chrome.ensureRunning()
    const tabs = await listTabsForBrowser()
    const tab = tabs.find((t) => t.tabId === String(tabId))
    if (!tab) throw new Error('找不到该标签页，请刷新标签页列表')
    if (!tab.provider) throw new Error('该标签页不是 ChatGPT 或 DeepSeek 聊天对话（同源校验未通过）')
    if (requestedProvider && requestedProvider !== tab.provider) throw new Error(`渠道不匹配：要求 ${requestedProvider}，标签页实际是 ${tab.provider}`)
    state.browser.selected = { tabId: tab.tabId, url: tab.url, title: tab.title, provider: tab.provider, selectedAt: nowIso() }
    saveState()
    return { selected: state.browser.selected, openError: null }
  }

  function htmlEscape(value) {
    return String(value == null ? '' : value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  }

  function formatFileSize(bytes) {
    if (!Number.isFinite(bytes)) return ''
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  }

  async function resolveHumanBase() {
    if (typeof config.directBaseUrl === 'string' && config.directBaseUrl.trim() !== '') return config.directBaseUrl.trim().replace(/\/+$/, '')
    const base = await resolvePublicBase()
    const jinaPrefix = 'https://r.jina.ai/'
    if (String(base).startsWith(jinaPrefix)) {
      const direct = String(base).slice(jinaPrefix.length)
      if (/^https?:\/\//i.test(direct)) return direct.replace(/\/+$/, '')
    }
    return String(base).replace(/\/+$/, '')
  }

  function publishAssetCopy(source, humanBase) {
    const stat = fs.statSync(source)
    fs.mkdirSync(assetsDir, { recursive: true })
    const assetId = `a${state.nextAssetId++}`
    const name = sanitizeName(path.basename(source))
    const storedFile = path.join(assetsDir, `${assetId}-${name}`)
    fs.copyFileSync(source, storedFile)
    const mediaType = mediaTypeFor(name)
    state.assets[assetId] = { id: assetId, name, mediaType, bytes: stat.size, file: storedFile, createdAt: nowIso() }
    return { assetId, name, mediaType, bytes: stat.size, url: `${humanBase}/web-connect/${state.secret}/asset/${assetId}` }
  }

  function feedbackMarkup(text) {
    return htmlEscape(text || '').replace(/(https?:\/\/[^\s<]+)/g, (url) => `<a href="${url}" target="_blank" rel="noopener">${url}</a>`)
  }

  async function createArtifactBundle({ summary, filePaths = [], title = 'Web Connect 本地产物' }) {
    const humanBase = await resolveHumanBase()
    const publicBase = await resolvePublicBase()
    const records = []
    for (const source of filePaths) {
      let stat
      try { stat = fs.statSync(source) } catch { continue }
      if (!stat.isFile()) continue
      records.push(publishAssetCopy(source, humanBase))
    }
    const cards = records.map((record) => {
      const type = String(record.mediaType || '')
      const safeName = htmlEscape(record.name)
      const safeUrl = htmlEscape(record.url)
      let preview = ''
      if (type.startsWith('image/')) preview = `<img src="${safeUrl}" alt="${safeName}">`
      else if (type === 'application/pdf') preview = `<iframe src="${safeUrl}" title="${safeName}" style="height:520px"></iframe>`
      else if (type.startsWith('text/html')) preview = `<iframe sandbox="allow-scripts allow-forms" src="${safeUrl}" title="${safeName}" style="height:520px"></iframe>`
      return `<section class="wc-card"><div class="wc-card-head"><strong>${safeName}</strong><span>${htmlEscape(formatFileSize(record.bytes))}</span></div>${preview}<div class="wc-actions"><a href="${safeUrl}" target="_blank" rel="noopener">打开预览</a><a href="${safeUrl}" download="${safeName}">下载文件</a></div></section>`
    }).join('')
    const safeTitle = htmlEscape(title)
    const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${safeTitle}</title><style>
      :root{color-scheme:dark}*{box-sizing:border-box}body{margin:0;background:#0b1220;color:#e5edf8;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;line-height:1.55}
      main{width:min(920px,100% - 28px);margin:0 auto;padding:28px 0 48px}h1{font-size:24px;margin:0 0 8px}.lead{margin:0 0 22px;color:#d7e2f2;white-space:pre-wrap;word-break:break-word}.lead a{color:#8ec5ff;text-decoration:underline;border:0;padding:0}
      .wc-card{border:1px solid #2b3a52;border-radius:14px;background:#111c2e;padding:14px;margin:14px 0}.wc-card-head{display:flex;justify-content:space-between;gap:12px;align-items:center;margin-bottom:10px}.wc-card-head span{color:#8fa3bd;font-size:12px}
      .wc-card img{display:block;max-width:100%;height:auto;border-radius:10px;margin:8px 0 12px;background:#0b1220}iframe{width:100%;border:1px solid #2b3a52;border-radius:10px;background:#fff}
      .wc-actions{display:flex;flex-wrap:wrap;gap:10px;margin-top:10px}a{color:#8ec5ff;text-decoration:none;border:1px solid #2b4f78;border-radius:8px;padding:6px 10px;font-size:13px}a:hover{background:#172b45}
      .foot{margin-top:24px;color:#7388a3;font-size:12px}
    </style></head><body><main><h1>${safeTitle}</h1><div class="lead">${feedbackMarkup(summary || '')}</div>${cards}<p class="foot">此页面由 Web Connect 自动生成，请妥善保管链接。</p></main></body></html>`
    fs.mkdirSync(assetsDir, { recursive: true })
    const pageId = `p${state.nextAssetId++}`
    const fileName = `web-connect-artifacts-${pageId}.html`
    const storedFile = path.join(assetsDir, fileName)
    fs.writeFileSync(storedFile, html, 'utf8')
    state.assets[pageId] = { id: pageId, name: fileName, mediaType: 'text/html; charset=utf-8', bytes: Buffer.byteLength(html), file: storedFile, createdAt: nowIso() }
    saveState()
    return { id: pageId, url: `${humanBase}/web-connect/${state.secret}/asset/${pageId}`, publicUrl: `${publicBase}/web-connect/${state.secret}/asset/${pageId}`, records }
  }

  async function sendToWebChat(text, filePaths = [], options = {}) {
    const rawText = typeof text === 'string' ? text.trim() : ''
    const fileInputs = Array.isArray(filePaths) ? filePaths.filter((item) => typeof item === 'string' && item.trim() !== '') : []
    if (rawText === '' && fileInputs.length === 0) throw new Error('发送内容为空')
    if (fileInputs.length > 12) throw new Error('一次最多发送 12 个附件文件')
    const browser = state.browser || {}
    const provider = browser.selected?.provider
    if (!provider) throw new Error('还没有选择网页对话')
    if (provider !== 'chatgpt' && provider !== 'deepseek') throw new Error(`暂不支持的网页渠道：${provider}`)
    const resolvedFiles = []
    let totalFileBytes = 0
    for (const rawPath of fileInputs) {
      const source = path.isAbsolute(rawPath) ? rawPath : path.resolve(state.preferences.projectsRoot, rawPath)
      let stat
      try { stat = fs.statSync(source) } catch { throw new Error(`要发送的文件不存在：${source}`) }
      if (!stat.isFile()) throw new Error(`要发送的路径不是文件：${source}`)
      if (stat.size > 50 * 1024 * 1024) throw new Error(`要发送的文件超过 50MB：${source}`)
      if (stat.size === 0) throw new Error(`要发送的文件为空：${source}`)
      totalFileBytes += stat.size
      if (totalFileBytes > 120 * 1024 * 1024) throw new Error('一次发送的附件总大小不能超过 120MB')
      resolvedFiles.push({ source, stat, name: path.basename(source), mediaType: mediaTypeFor(path.basename(source)) })
    }
    const page = await ensureSelectedPage(provider)
    const images = resolvedFiles.filter((item) => provider === 'chatgpt' && isImageType(item.mediaType) && item.stat.size <= 25 * 1024 * 1024)
    const otherFiles = resolvedFiles.filter((item) => !images.includes(item))
    let uploadedImages = []
    let imageUploadError = null
    if (images.length > 0) {
      try {
        await chrome.attachFiles(page.id, images.map((item) => item.source))
        uploadedImages = images
      } catch (error) {
        imageUploadError = String(error?.message || error)
        otherFiles.push(...images)
      }
    }
    let finalText = rawText || '本地已完成，产物见附件和预览链接。'
    let artifactUrl = null
    let artifactLinks = ''
    let artifactError = null
    if (otherFiles.length > 0) {
      try {
        const bundle = await createArtifactBundle({ summary: rawText, filePaths: [...otherFiles, ...uploadedImages].map((item) => item.source) })
        artifactUrl = bundle.url
        artifactLinks = bundle.records.filter((record) => !String(record.mediaType || '').startsWith('image/')).map((record) => `${record.name}: ${record.url}`).join(String.fromCharCode(10))
      } catch (error) { artifactError = String(error?.message || error) }
    }
    if (artifactUrl) finalText += `${finalText ? String.fromCharCode(10, 10) : ''}本地产物预览与下载：${artifactUrl}${artifactLinks ? String.fromCharCode(10) + artifactLinks : ''}`
    if (artifactError) finalText += `${finalText ? String.fromCharCode(10, 10) : ''}（部分产物预览页生成失败：${artifactError}）`
    if (imageUploadError) finalText += `${finalText ? String.fromCharCode(10, 10) : ''}（图片原生上传失败，已尝试放入预览页：${imageUploadError}）`
    const sent = await chrome.fillComposer(page.id, finalText, { onlyIfEmpty: Boolean(options.onlyIfEmpty), background: Boolean(options.background) })
    if (sent?.skipped) return { ok: false, skipped: true, reason: sent.reason || 'composer-not-empty', provider }
    await sleep(1200)
    const after = (await chrome.getPage(page.id)) || page
    if (state.browser?.selected) {
      state.browser.selected = { ...state.browser.selected, url: after.url || state.browser.selected.url || '', title: after.title || state.browser.selected.title || '', selectedAt: nowIso() }
      saveState()
    }
    return {
      ok: true, provider, method: 'cdp', submitted: true,
      attachments: uploadedImages.map((item) => item.name),
      artifactUrl: artifactUrl || undefined,
      artifactError: artifactError || undefined,
      imageUploadError: imageUploadError || undefined,
      at: nowIso(),
    }
  }

  function scheduleResultDelivery(delayMs) {
    if (resultDeliveryTimer) clearTimeout(resultDeliveryTimer)
    resultDeliveryTimer = setTimeout(() => {
      resultDeliveryTimer = null
      processResultDeliveries().catch((error) => console.error('[web-connect] result queue failed:', error?.message || error))
    }, Math.max(250, delayMs))
  }

  async function deliverPendingResult(job) {
    const runtime = await getBrowserRuntime().catch(() => null)
    if (!runtime?.running) return { retry: true, reason: 'browser-not-running' }
    const selected = state.browser?.selected
    if (!selected?.provider) throw new Error('还没有绑定网页对话')
    if (runtime.selectedAlive === false) throw new Error('已绑定的标签页已关闭，请重新绑定')
    if (!job.page) {
      job.page = await createArtifactBundle({ summary: job.text, filePaths: job.files || [], title: 'Web Connect 本地反馈' })
    }
    const lines = ['本地已完成，请查看本地反馈结果：', job.page.url]
    if (job.page.publicUrl && job.page.publicUrl !== job.page.url) lines.push('网页 AI 读取地址：' + job.page.publicUrl)
    lines.push('请打开反馈链接查看完整结果并向我汇报。')
    const sent = await sendToWebChat(lines.join(String.fromCharCode(10)), [], { onlyIfEmpty: true, background: true })
    if (sent?.skipped) return { retry: true, reason: sent.reason || 'composer-not-empty' }
    if (!sent?.ok) throw new Error('反馈链接没有发送成功')
    return { ok: true, url: job.page.url, publicUrl: job.page.publicUrl }
  }

  async function processResultDeliveries() {
    if (resultDeliveryProcessing) return
    resultDeliveryProcessing = true
    try {
      while (pendingResultDeliveries.length > 0) {
        const job = pendingResultDeliveries[0]
        if (job.nextAt > Date.now()) {
          scheduleResultDelivery(job.nextAt - Date.now())
          break
        }
        try {
          const result = await deliverPendingResult(job)
          if (result.retry) {
            job.attempts += 1
            const maxAttempts = result.reason === 'browser-not-running' ? 3 : 24
            if (job.attempts < maxAttempts) {
              job.nextAt = Date.now() + 5000
              scheduleResultDelivery(5000)
              break
            }
            throw new Error(result.reason === 'browser-not-running' ? '浏览器未运行，未发送反馈链接' : '网页输入框一直在使用中；为保护草稿没有覆盖，也没有发送反馈链接')
          }
          pendingResultDeliveries.shift()
          state.lastResultDelivery = { ok: true, url: result.url, publicUrl: result.publicUrl, at: nowIso(), attempts: job.attempts }
          saveState()
        } catch (error) {
          pendingResultDeliveries.shift()
          state.lastResultDelivery = { ok: false, error: String(error?.message || error), at: nowIso(), attempts: job.attempts }
          state.lastError = '反馈回写失败：' + String(error?.message || error)
          saveState()
          console.error('[web-connect] result delivery failed:', error?.message || error)
        }
      }
    } finally {
      resultDeliveryProcessing = false
    }
  }

  function enqueueResultDelivery(text, files = []) {
    const value = String(text ?? '').trim()
    if (value === '') return
    pendingResultDeliveries.push({ id: ++resultDeliverySeq, text: value, files: Array.isArray(files) ? files : [], attempts: 0, nextAt: 0, page: null })
    processResultDeliveries().catch((error) => console.error('[web-connect] result queue failed:', error?.message || error))
  }

  // -------------------------------------------------------------------------
  // DSH tools
  // -------------------------------------------------------------------------

  function registerTool(definition) {
    ctx.effect(() => ctx.tools.register(definition), `web-connect: tool ${definition.name}`)
  }

  registerTool({
    name: 'web_connect_reply',
    description: '向 Web Connect 调度台提交带附件的最终回复。插件会自动把本轮最终答复（以及这里的 files）生成本地“Web Connect 本地反馈”页面，并用一条短的模拟用户消息把链接写回当前网页对话。text 为 Markdown 正文；files 为本地文件绝对或相对路径数组。只能由 Web Connect 调度台会话调用。',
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
      turnState.replyEntry = entry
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
    description: 'Web Connect 调度台与已选择网页浏览器对话交互。status 查看当前绑定；pull 读取当前对话的 Markdown 上下文，并把图片/文件附件下载到本地路径后回传；send 通常不需要调用——插件会自动把最终答复生成为“本地反馈”页面并用短链接写回当前对话；send 仅用于手动控制或需要把图片（png/jpg/webp/gif）原生上传到 ChatGPT 等特殊情况，其他文件会自动生成预览与下载页。',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['status', 'pull', 'send'], description: '操作类型。' },
        text: { type: 'string', description: 'send 时要写入网页输入栏并发送的文本（支持 Markdown）。' },
        files: { type: 'array', items: { type: 'string' }, description: 'send 时附带的本地文件路径数组。图片会被原生上传；其他文件会生成远程预览/下载页。' },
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
      if (action === 'status') return { ok: true, browser: publicBrowser(), runtime: await getBrowserRuntime() }
      if (action === 'pull') {
        const context = await pullBrowserContext()
        state.lastContext = { provider: context.provider, title: context.title, url: context.url, chars: context.text.length, at: context.at }
        saveState()
        return { ok: true, ...context }
      }
      if (action === 'send') { const sent = await sendToWebChat(args?.text, args?.files); turnState.webSent = true; return sent }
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
    let browserRuntime = null
    try { browserRuntime = await getBrowserRuntime() } catch { browserRuntime = { running: false, port: chrome.port, profileDir: chrome.profileDir, pages: [], selectedAlive: false } }
    return {
      publicBase: base,
      prompt: buildPrompt(base, state.secret),
      customInstructions: buildCustomInstructions(base, state.secret),
      sessionId: sid || null,
      workspaceId: state.workspaceId || null,
      workspacePath: state.preferences.dispatcherDir,
      preferences: state.preferences,
      dispatcherError,
      lastError: state.lastError || null,
      bridge: { port: config.bridgePort, enabled: bridgeEnabled, running: Boolean(bridgeEnabled && bridgeServer.listening && !bridgeError), error: bridgeError },
      counts,
      disk: diskInfo(state.preferences.projectsRoot),
      browser: { ...publicBrowser(), runtime: browserRuntime },
      lastContext: state.lastContext,
      lastResultDelivery: state.lastResultDelivery || null,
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
  registerAdmin('bridge', 'POST', async (body) => {
    const enabled = body?.enabled === true
    if (enabled) {
      try {
        await startBridgeServer()
        bridgeEnabled = true
        bridgeError = null
      } catch (error) {
        bridgeEnabled = false
        bridgeError = String(error?.message ?? error)
        throw new Error('无法开启本地桥接：' + bridgeError)
      }
    } else {
      await stopBridgeServer()
      await chrome.close().catch(() => {})
    }
    return statusPayload()
  })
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
    state.lastResultDelivery = null
    saveState()
    return statusPayload()
  })
  registerAdmin('browsers', 'GET', async () => ({ browsers: managedBrowserList(), browser: { ...publicBrowser(), runtime: await getBrowserRuntime() } }))
  registerAdmin('browser/connect', 'POST', async (body) => connectBrowser(body?.instanceId))
  registerAdmin('browser/launch', 'POST', async (body) => launchManagedBrowser(body?.url || null))
  registerAdmin('browser/tabs', 'GET', async () => ({ tabs: await listTabsForBrowser(), browser: { ...publicBrowser(), runtime: await getBrowserRuntime() } }))
  registerAdmin('browser/select', 'POST', async (body) => {
    const selected = await selectTab(body?.tabId, body?.provider)
    let context = null
    let contextError = null
    if (!selected.openError) {
      try {
        context = await pullBrowserContext()
        state.lastContext = { provider: context.provider, title: context.title, url: context.url, chars: context.text.length, at: context.at }
        saveState()
      } catch (error) { contextError = String(error?.message ?? error) }
    }
    return {
      ...selected,
      context: context ? { provider: context.provider, title: context.title, url: context.url, chars: context.text.length, preview: context.text.slice(0, 1200) } : null,
      contextError,
      browser: { ...publicBrowser(), runtime: await getBrowserRuntime().catch(() => null) },
    }
  })
  registerAdmin('browser/pull', 'POST', async () => {
    const context = await pullBrowserContext()
    state.lastContext = { provider: context.provider, title: context.title, url: context.url, chars: context.text.length, at: context.at }
    saveState()
    return { context: { ...context, text: context.text.slice(0, 4000), totalChars: context.text.length } }
  })
  registerAdmin('browser/execute', 'POST', async () => {
    const context = await pullBrowserContext()
    if (!context.url && !context.text) throw new Error('当前浏览器没有可读的对话')
    const messages = Array.isArray(context.messages) ? context.messages.filter((m) => m && typeof m.text === 'string' && (m.text.trim() !== '' || (Array.isArray(m.attachments) && m.attachments.length > 0))) : []
    if (context.provider === 'chatgpt' && messages.length === 0) throw new Error('等待 ChatGPT 对话内容加载')
    const transcript = messages.length > 0
      ? messages.slice(-12).map((m) => formatDispatcherMessage(m)).join(String.fromCharCode(10) + String.fromCharCode(10))
      : context.text.slice(-16000)
    state.lastContext = { provider: context.provider, title: context.title, url: context.url, chars: context.text.length, at: context.at }
    saveState()
    addInboxMessage(`网页 AI 已确认用户要求在本机实现/执行当前对话中的任务。请阅读下面的对话上下文，按用户最新要求开始执行；完成后按规则把“本地已完成…”作为用户消息回写当前网页对话（ChatGPT 或 DeepSeek），再给出最终答复。` + String.fromCharCode(10, 10) + `对话标题：${context.title || '(无)'}` + String.fromCharCode(10) + `对话 URL：${context.url || '(无)'}` + String.fromCharCode(10, 10) + transcript, 'web-ai', { ackOutbox: true })
    return { ok: true, queued: true, provider: context.provider, title: context.title, url: context.url, messageCount: messages.length }
  })
  registerAdmin('browser/send', 'POST', async (body) => sendToWebChat(body?.text, body?.files))
}
