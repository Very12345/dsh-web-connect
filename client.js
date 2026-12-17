window.__ModuleLoader__.load({
  id: 'dsh-web-connect',
  factory(require) {
    const React = require('react')
    const { useState, useEffect, useCallback } = React
    const h = React.createElement
    const cx = (...parts) => parts.filter(Boolean).join(' ')

    function endpoint(path) {
      const base = typeof document !== 'undefined' && typeof document.baseURI === 'string' ? document.baseURI : 'http://localhost/'
      return new URL(`api/web-connect/${path}`, base).toString()
    }

    async function api(path, init) {
      const method = init?.method || 'GET'
      const response = await fetch(endpoint(path), {
        method,
        headers: { ...(method === 'POST' ? { 'content-type': 'application/json' } : {}), ...(init?.headers || {}) },
        body: init?.body === undefined ? undefined : JSON.stringify(init.body),
        credentials: 'same-origin',
        cache: 'no-store',
      })
      let data = null
      try { data = await response.json() } catch { /* non-JSON */ }
      if (!response.ok || data?.ok === false) throw new Error(data?.message || `HTTP ${response.status}`)
      return data || {}
    }

    const colors = {
      base: 'var(--dsw-alias-bg-base, #111827)',
      layer1: 'var(--dsw-alias-bg-layer-1, #1f2937)',
      layer2: 'var(--dsw-alias-bg-layer-2, #273244)',
      border: 'var(--dsw-alias-border-l1, #374151)',
      border2: 'var(--dsw-alias-border-l2, #4b5563)',
      text: 'var(--dsw-alias-label-primary, #f3f4f6)',
      muted: 'var(--dsw-alias-label-secondary, #9ca3af)',
      brand: 'var(--dsw-alias-brand-primary, #3b82f6)',
      success: 'var(--dsw-alias-state-success-primary, #22c55e)',
      warn: 'var(--dsw-alias-state-warn-primary, #f59e0b)',
      error: 'var(--dsw-alias-state-error-primary, #ef4444)',
    }

    const styles = {
      page: { boxSizing: 'border-box', width: '100%', maxWidth: '980px', padding: '4px 0 32px', color: colors.text, fontFamily: 'inherit', fontSize: '13px', lineHeight: 1.55 },
      header: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '16px', marginBottom: '16px' },
      titleWrap: { minWidth: 0 },
      title: { margin: 0, fontSize: '20px', lineHeight: 1.35, fontWeight: 700, letterSpacing: '0.01em', color: colors.text },
      subtitle: { margin: '6px 0 0', fontSize: '13px', color: colors.muted },
      card: { boxSizing: 'border-box', border: `1px solid ${colors.border}`, borderRadius: '12px', background: colors.layer1, padding: '16px', marginTop: '12px' },
      sectionTitleRow: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', marginBottom: '10px' },
      sectionTitle: { margin: 0, fontSize: '14px', fontWeight: 700, color: colors.text },
      badge: { display: 'inline-flex', alignItems: 'center', gap: '6px', whiteSpace: 'nowrap', fontSize: '12px', fontWeight: 600, color: colors.text, border: `1px solid ${colors.border}`, borderRadius: '999px', padding: '4px 9px', background: colors.base },
      dot: { width: '8px', height: '8px', borderRadius: '999px', display: 'inline-block', flex: 'none' },
      row: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' },
      rowBetween: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' },
      muted: { color: colors.muted, fontSize: '12px' },
      hint: { margin: '8px 0 0', color: colors.muted, fontSize: '12px', lineHeight: 1.55 },
      button: { boxSizing: 'border-box', border: `1px solid ${colors.border2}`, borderRadius: '8px', padding: '6px 11px', background: colors.base, color: colors.text, cursor: 'pointer', fontSize: '12px', fontWeight: 500, lineHeight: 1.5, fontFamily: 'inherit' },
      primary: { boxSizing: 'border-box', border: `1px solid ${colors.brand}`, borderRadius: '8px', padding: '6px 12px', background: colors.brand, color: '#fff', cursor: 'pointer', fontSize: '12px', fontWeight: 600, lineHeight: 1.5, fontFamily: 'inherit' },
      danger: { boxSizing: 'border-box', border: `1px solid ${colors.error}`, borderRadius: '8px', padding: '6px 11px', background: 'transparent', color: colors.error, cursor: 'pointer', fontSize: '12px', lineHeight: 1.5, fontFamily: 'inherit' },
      disabled: { opacity: 0.5, cursor: 'not-allowed' },
      kv: { display: 'grid', gridTemplateColumns: '100px minmax(0, 1fr)', gap: '5px 10px', margin: '8px 0 0', fontSize: '12px' },
      key: { color: colors.muted },
      val: { color: colors.text, wordBreak: 'break-all' },
      tabList: { display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '10px' },
      tabRow: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', border: `1px solid ${colors.border}`, borderRadius: '9px', padding: '9px 10px', background: colors.base },
      tabRowActive: { borderColor: colors.brand },
      tabInfo: { minWidth: 0, flex: '1 1 auto' },
      tabTitle: { fontSize: '12px', fontWeight: 600, color: colors.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
      tabUrl: { marginTop: '2px', fontSize: '11px', color: colors.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
      pill: { flex: 'none', fontSize: '11px', color: colors.muted, border: `1px solid ${colors.border}`, borderRadius: '999px', padding: '2px 7px' },
      textarea: { boxSizing: 'border-box', width: '100%', minHeight: '74px', resize: 'vertical', border: `1px solid ${colors.border2}`, borderRadius: '8px', padding: '8px 10px', background: colors.base, color: colors.text, fontSize: '12px', lineHeight: 1.5, fontFamily: 'inherit', outline: 'none' },
      input: { boxSizing: 'border-box', flex: '1 1 260px', minWidth: 0, border: `1px solid ${colors.border2}`, borderRadius: '8px', padding: '6px 9px', background: colors.base, color: colors.text, fontSize: '12px', lineHeight: 1.5, fontFamily: 'inherit', outline: 'none' },
      message: { marginTop: '10px', padding: '8px 10px', borderRadius: '8px', background: colors.layer2, fontSize: '12px', whiteSpace: 'pre-wrap', wordBreak: 'break-word', color: colors.text },
      error: { marginTop: '10px', padding: '8px 10px', borderRadius: '8px', background: 'rgba(239,68,68,0.13)', border: `1px solid ${colors.error}`, color: colors.error, fontSize: '12px', whiteSpace: 'pre-wrap', wordBreak: 'break-word' },
      promptPre: { margin: '10px 0 0', padding: '10px 12px', maxHeight: '300px', overflow: 'auto', boxSizing: 'border-box', borderRadius: '8px', background: colors.base, border: `1px solid ${colors.border}`, color: colors.text, fontSize: '12px', lineHeight: 1.55, whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontFamily: 'inherit' },
      details: { marginTop: '12px', borderTop: `1px solid ${colors.border}`, paddingTop: '10px' },
      summary: { cursor: 'pointer', fontSize: '12px', fontWeight: 600, color: colors.text, userSelect: 'none' },
      divider: { borderTop: `1px solid ${colors.border}`, paddingTop: '12px', marginTop: '12px' },
    }

    function Button({ primary, danger, children, ...rest }) {
      const style = danger ? styles.danger : primary ? styles.primary : styles.button
      return h('button', { type: 'button', style: { ...style, ...(rest.disabled ? styles.disabled : null), ...(rest.style || {}) }, ...rest }, children)
    }

    function formatTime(iso) {
      if (!iso) return '—'
      const d = new Date(iso)
      if (Number.isNaN(d.getTime())) return String(iso)
      return d.toLocaleString('zh-CN', { hour12: false })
    }

    function WebConnectIcon() {
      return h('svg', { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
        h('circle', { cx: 12, cy: 12, r: 9 }),
        h('path', { d: 'M3 12h18' }),
        h('path', { d: 'M12 3c2.7 2.5 4 5.5 4 9s-1.3 6.5-4 9c-2.7-2.5-4-5.5-4-9s1.3-6.5 4-9z' }),
      )
    }

    function WebConnectSettings() {
      const [status, setStatus] = useState(null)
      const [error, setError] = useState('')
      const [notice, setNotice] = useState('')
      const [busy, setBusy] = useState('')
      const [feedback, setFeedback] = useState('')
      const [sendFiles, setSendFiles] = useState('')
      const [projectsRoot, setProjectsRoot] = useState('')
      const [contextPreview, setContextPreview] = useState(null)
      const [contextError, setContextError] = useState('')

      const notify = (text) => {
        setNotice(text)
        setError('')
        window.setTimeout(() => setNotice((old) => (old === text ? '' : old)), 4500)
      }

      const loadStatus = useCallback(async () => {
        try {
          const data = await api('status')
          setStatus(data)
          setProjectsRoot((old) => old || data.preferences?.projectsRoot || '')
          setError('')
          return data
        } catch (e) {
          setError(String(e?.message || e))
          return null
        }
      }, [])

      useEffect(() => {
        loadStatus()
        const timer = window.setInterval(() => { loadStatus().catch(() => {}) }, 5000)
        return () => window.clearInterval(timer)
      }, [loadStatus])

      const run = async (key, fn) => {
        if (busy) return
        setBusy(key)
        try { await fn() } catch (e) { setError(String(e?.message || e)) } finally { setBusy('') }
      }

      const launch = () => run('launch', async () => {
        await api('browser/launch', { method: 'POST', body: { url: 'https://chatgpt.com/' } })
        await loadStatus()
        notify('Web Connect Chrome 已打开。首次使用请在该窗口登录 ChatGPT。')
      })

      const refreshBrowser = () => run('refresh', async () => {
        await loadStatus()
        notify('状态已刷新')
      })

      const selectTab = (tab) => run('select-' + tab.tabId, async () => {
        setContextError('')
        const data = await api('browser/select', { method: 'POST', body: { tabId: tab.tabId, provider: tab.provider } })
        if (data.context) setContextPreview(data.context)
        if (data.contextError) setContextError(data.contextError)
        await loadStatus()
        notify('已绑定当前对话')
      })

      const pullContext = () => run('pull', async () => {
        setContextError('')
        const data = await api('browser/pull', { method: 'POST', body: {} })
        setContextPreview({ provider: data.context.provider, title: data.context.title, url: data.context.url, chars: data.context.totalChars, preview: data.context.text })
        await loadStatus()
        notify('已拉取当前对话预览')
      })

      const executeContext = () => run('execute', async () => {
        setContextError('')
        const data = await api('browser/execute', { method: 'POST', body: {} })
        await loadStatus()
        notify(`已交给本地执行：${data.title || data.url || '当前对话'}`)
      })

      const sendFeedback = () => run('send', async () => {
        if (feedback.trim() === '') return
        const files = sendFiles.split(String.fromCharCode(10)).map((item) => item.trim()).filter(Boolean)
        await api('browser/send', { method: 'POST', body: { text: feedback, files } })
        setFeedback('')
        setSendFiles('')
        await loadStatus()
        notify('已发送到网页对话')
      })

      const saveProjectsRoot = () => run('save-root', async () => {
        await api('preferences', { method: 'POST', body: { projectsRoot } })
        await loadStatus()
        notify('项目根目录已保存')
      })

      const resetAll = () => run('reset', async () => {
        if (!window.confirm('重置 Web Connect 密钥并清空待处理队列？已保存的 Custom Instructions 中的链接会失效，需要重新复制。')) return
        await api('reset', { method: 'POST', body: {} })
        await loadStatus()
        notify('已重置密钥并清空队列，请重新复制说明到 Custom Instructions')
      })

      const copyPrompt = async () => {
        try {
          await navigator.clipboard.writeText(status?.customInstructions || status?.prompt || '')
          notify('ChatGPT 自定义指令已复制')
        } catch (e) { setError('复制失败：' + String(e?.message || e)) }
      }

      const browser = status?.browser || {}
      const runtime = browser.runtime || {}
      const running = Boolean(runtime.running)
      const healthOk = status?.bridge?.running && !status?.bridge?.error
      const pages = Array.isArray(runtime.pages) ? runtime.pages : []
      const chatPages = pages.filter((page) => /^https?:/i.test(page.url || ''))
      const selected = browser.selected || null
      const counts = status?.counts || {}

      return h('section', { style: styles.page },
        h('style', null, `
          .wc-settings-summary::-webkit-details-marker { display: none; }
          .wc-settings-summary::marker { content: ''; }
          .wc-settings-summary::before { content: '▸'; display: inline-block; margin-right: 6px; color: ${colors.muted}; }
          details[open] > .wc-settings-summary::before { content: '▾'; }
          .wc-settings-page button:hover:not(:disabled) { filter: brightness(1.08); }
        `),
        h('div', { className: 'wc-settings-page' },
          h('header', { style: styles.header },
            h('div', { style: styles.titleWrap },
              h('h2', { style: styles.title }, 'Web Connect'),
              h('p', { style: styles.subtitle }, '让 ChatGPT / DeepSeek 与本地 DSH 调度台协作：网页提任务，本地执行，结果自动写回对话。'),
            ),
            h('span', { style: styles.badge },
              h('span', { style: { ...styles.dot, background: healthOk ? colors.success : colors.error } }),
              healthOk ? '桥接运行中' : '桥接异常',
            ),
          ),
          error ? h('div', { role: 'alert', style: styles.error }, error) : null,
          notice ? h('div', { role: 'status', style: styles.message }, notice) : null,

          h('section', { style: styles.card },
            h('div', { style: styles.sectionTitleRow },
              h('h3', { style: styles.sectionTitle }, 'Web Connect 浏览器'),
              h('span', { style: styles.badge },
                h('span', { style: { ...styles.dot, background: running ? colors.success : colors.muted } }),
                running ? '运行中' : '未启动',
              ),
            ),
            h('p', { style: styles.hint }, '使用插件自带的独立 Chrome 配置，不依赖 BSK 或任何浏览器扩展。首次使用请在弹出的窗口里登录与手机相同的 ChatGPT 账号，登录状态会被保留。'),
            h('div', { style: styles.row, marginTop: '10px' },
              h(Button, { primary: true, onClick: launch, disabled: Boolean(busy) }, busy === 'launch' ? '正在打开…' : (running ? '打开 ChatGPT 窗口' : '启动 Web Connect 浏览器')),
              h(Button, { onClick: refreshBrowser, disabled: Boolean(busy) }, '刷新状态'),
            ),
            h('dl', { style: styles.kv },
              h('dt', { style: styles.key }, '调试端口'), h('dd', { style: styles.val }, String(browser.port || 9223)),
              h('dt', { style: styles.key }, '独立配置目录'), h('dd', { style: styles.val }, browser.profileDir || '—'),
              h('dt', { style: styles.key }, '登录提示'), h('dd', { style: styles.val }, running ? '如页面显示“登录”，请先在 Chrome 窗口里完成登录，然后点“刷新状态”。' : '点击左上“启动 Web Connect 浏览器”后在新窗口登录。'),
            ),
            h('div', { style: styles.divider },
              h('div', { style: styles.sectionTitleRow },
                h('h3', { style: styles.sectionTitle }, '聊天标签页'),
                h('span', { style: styles.muted }, selected ? `已绑定：${selected.title || selected.url || '未命名对话'}` : '尚未绑定对话'),
              ),
              chatPages.length > 0
                ? h('div', { style: styles.tabList }, ...chatPages.map((page) => {
                    const active = selected?.tabId === page.tabId
                    const provider = page.provider === 'deepseek' ? 'DeepSeek' : page.provider === 'chatgpt' ? 'ChatGPT' : '网页'
                    return h('div', { key: page.tabId, style: active ? { ...styles.tabRow, ...styles.tabRowActive } : styles.tabRow },
                      h('div', { style: styles.tabInfo },
                        h('div', { style: styles.tabTitle }, page.title || '未命名页面'),
                        h('div', { style: styles.tabUrl }, page.url || ''),
                      ),
                      h('span', { style: styles.pill }, provider),
                      h(Button, { primary: active, onClick: () => selectTab(page), disabled: Boolean(busy) || active }, active ? '当前对话' : '绑定'),
                    )
                  }))
                : h('p', { style: styles.hint }, running ? '还没有可用的网页标签页。请在 Web Connect Chrome 的窗口中打开 ChatGPT（或 DeepSeek）对话。' : '启动浏览器后，这里会列出可绑定的 ChatGPT / DeepSeek 标签页。'),
            ),
          ),

          h('section', { style: styles.card },
            h('div', { style: styles.sectionTitleRow },
              h('h3', { style: styles.sectionTitle }, '当前对话'),
              h('span', { style: styles.muted }, status?.lastContext ? `上次：${status.lastContext.title || '未命名'} · ${formatTime(status.lastContext.at)}` : '尚无上下文记录'),
            ),
            h('p', { style: styles.hint }, '从已绑定的 ChatGPT / DeepSeek 对话读取上下文。ChatGPT 可通过自定义指令自动触发；DeepSeek 网页没有自定义指令/任意 URL 调用，请绑定后点“交给本地执行”。下面的输入框可把“本地已完成…”等反馈写回网页对话。'),
            h('div', { style: { ...styles.row, marginTop: '10px' } },
              h(Button, { primary: true, onClick: executeContext, disabled: Boolean(busy) || !selected }, busy === 'execute' ? '派发中…' : '交给本地执行'),
              h(Button, { onClick: pullContext, disabled: Boolean(busy) || !selected }, busy === 'pull' ? '拉取中…' : '仅拉取预览'),
              contextError ? h('span', { style: { ...styles.muted, color: colors.error } }, contextError) : null,
            ),
            h('textarea', {
              style: { ...styles.textarea, marginTop: '10px' },
              placeholder: '要写入网页输入框并发送的文本（支持 Markdown）…',
              value: feedback,
              onChange: (e) => setFeedback(e.target.value),
              disabled: Boolean(busy),
            }),
            h('textarea', {
              style: { ...styles.textarea, marginTop: '8px', minHeight: '46px' },
              placeholder: '本地附件路径（可选，每行一个）。图片会原生上传，其他文件生成预览与下载页…',
              value: sendFiles,
              onChange: (e) => setSendFiles(e.target.value),
              disabled: Boolean(busy),
            }),
            h('div', { style: { ...styles.row, marginTop: '8px' } },
              h(Button, { primary: true, onClick: sendFeedback, disabled: Boolean(busy) || !feedback.trim() || !selected }, busy === 'send' ? '发送中…' : '发送到网页对话'),
              selected ? h('span', { style: styles.muted }, `发送到：${selected.title || selected.url}`) : h('span', { style: styles.muted }, '请先绑定对话'),
            ),
            contextPreview ? h('div', { style: styles.message },
              h('div', { style: { fontWeight: 700, marginBottom: '4px' } }, `${contextPreview.title || '当前对话'} · ${contextPreview.chars || 0} 字符`),
              h('div', { style: styles.muted }, contextPreview.url || ''),
              h('div', { style: { marginTop: '6px', whiteSpace: 'pre-wrap' } }, String(contextPreview.preview || '').slice(0, 2400)),
            ) : null,
          ),

          h('section', { style: styles.card },
            h('div', { style: styles.sectionTitleRow },
              h('h3', { style: styles.sectionTitle }, '触发与连接'),
              h('span', { style: styles.muted }, `本机端口 ${status?.bridge?.port || 8787} · 入站 ${counts.inboxPending ?? 0} / ${counts.inboxTotal ?? 0} · 出站 ${counts.outboxPending ?? 0} / ${counts.outboxTotal ?? 0}`),
            ),
            h('dl', { style: styles.kv },
              h('dt', { style: styles.key }, '公网入口'), h('dd', { style: styles.val }, status?.publicBase || '—'),
              h('dt', { style: styles.key }, '调度台目录'), h('dd', { style: styles.val }, status?.workspacePath || '—'),
              h('dt', { style: styles.key }, '调度会话'), h('dd', { style: styles.val }, status?.sessionId || (status?.dispatcherError ? `未就绪：${status.dispatcherError}` : '—')),
            ),
            h('div', { style: { ...styles.row, marginTop: '10px' } },
              h(Button, { primary: true, onClick: copyPrompt }, '复制 ChatGPT 自定义指令'),
            ),
            h('details', { open: true, style: styles.details },
              h('summary', { className: 'wc-settings-summary', style: styles.summary }, 'ChatGPT 自定义指令 / 系统提示词（复制后粘贴到 ChatGPT → 设置 → 个性化 → 自定义指令）'),
              h('pre', { style: styles.promptPre }, status?.customInstructions || status?.prompt || '正在读取…'),
              h('p', { style: styles.hint }, 'ChatGPT 触发固定地址后，本地会自动刷新并跟随账号最新对话。DeepSeek 网页没有自定义指令或任意 URL 调用能力，改用上方的“交给本地执行”。'),
            ),
            h('details', { style: styles.details },
              h('summary', { className: 'wc-settings-summary', style: styles.summary }, '高级：旧版 GET/fetch 网页 AI 提示词（支持直接 fetch 的网页 AI）'),
              h('pre', { style: styles.promptPre }, status?.prompt || '正在读取…'),
            ),
            status?.lastError ? h('div', { style: styles.error }, '最近错误：' + status.lastError) : null,
            h('div', { style: { ...styles.row, marginTop: '12px' } },
              h('span', { style: { ...styles.muted, flex: '1 1 160px' } }, '本地项目根目录'),
              h('input', { style: styles.input, value: projectsRoot, onChange: (e) => setProjectsRoot(e.target.value), placeholder: '例如 C:/Projects 或 /home/me/projects' }),
              h(Button, { onClick: saveProjectsRoot, disabled: Boolean(busy) || !projectsRoot.trim() }, '保存'),
              h(Button, { danger: true, onClick: resetAll, disabled: Boolean(busy) }, '重置密钥'),
            ),
          ),
        ),
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'web-connect',
          label: 'Web Connect',
          order: 55,
        }, WebConnectSettings))
        try {
          ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
            name: 'settings.section.icon',
            id: 'web-connect',
          }, WebConnectIcon))
        } catch { /* icon is optional; fallback gear is fine */ }
      },
    }
  },
})
