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
      hero: { boxSizing: 'border-box', border: `1px solid ${colors.border2}`, borderRadius: '14px', background: colors.layer1, padding: '18px', marginTop: '12px' },
      heroTop: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '16px', flexWrap: 'wrap' },
      heroStatus: { display: 'flex', alignItems: 'flex-start', gap: '10px', minWidth: 0, flex: '1 1 320px' },
      heroTitle: { margin: 0, fontSize: '18px', lineHeight: 1.35, fontWeight: 700, color: colors.text },
      heroSub: { margin: '5px 0 0', fontSize: '13px', lineHeight: 1.55, color: colors.muted },
      heroActions: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' },
      heroSteps: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '8px', marginTop: '16px' },
      step: { display: 'flex', alignItems: 'flex-start', gap: '8px', border: `1px solid ${colors.border}`, borderRadius: '9px', padding: '8px 10px', background: colors.base, minWidth: 0 },
      stepLabel: { fontSize: '11px', color: colors.muted, lineHeight: 1.3 },
      stepValue: { marginTop: '2px', fontSize: '12px', fontWeight: 600, color: colors.text, lineHeight: 1.4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
      footnote: { margin: '12px 0 0', fontSize: '11px', color: colors.muted },
      advanced: { boxSizing: 'border-box', border: `1px solid ${colors.border}`, borderRadius: '12px', background: colors.layer1, padding: '14px 16px', marginTop: '14px' },
      subcard: { borderTop: `1px solid ${colors.border}`, paddingTop: '14px', marginTop: '14px' },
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

      const enableBridge = () => run('enable', async () => {
        await api('bridge', { method: 'POST', body: { enabled: true } })
        try {
          await api('browser/launch', { method: 'POST', body: { url: 'https://chatgpt.com/' } })
        } finally {
          await loadStatus()
        }
        notify('Web Connect 已开启：本地桥接只监听 127.0.0.1，并已打开独立浏览器。')
      })

      const disableBridge = () => run('disable', async () => {
        await api('bridge', { method: 'POST', body: { enabled: false } })
        await loadStatus()
        notify('Web Connect 已关闭，本地桥接与独立浏览器均已停止。')
      })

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
      const loading = status === null && !error
      const running = Boolean(runtime.running)
      const bridgeEnabled = Boolean(status?.bridge?.enabled)
      const healthOk = Boolean(bridgeEnabled && status?.bridge?.running && !status?.bridge?.error)
      const pages = Array.isArray(runtime.pages) ? runtime.pages : []
      const chatPages = pages.filter((page) => page.provider === 'chatgpt' || page.provider === 'deepseek')
      const selected = running && runtime.selectedAlive !== false ? (browser.selected || null) : null
      const counts = status?.counts || {}

      const selectedLabel = selected ? (selected.provider === 'deepseek' ? 'DeepSeek' : selected.provider === 'chatgpt' ? 'ChatGPT' : '网页') : ''
      const statusItem = (label, value, ok) => h('div', { key: label, style: styles.step },
        h('span', { style: { ...styles.dot, marginTop: '4px', background: ok ? colors.success : colors.muted } }),
        h('div', { style: { minWidth: 0 } },
          h('div', { style: styles.stepLabel }, label),
          h('div', { style: styles.stepValue, title: value }, value),
        ),
      )
      const executeButton = (primary) => h(Button, { primary, onClick: executeContext, disabled: Boolean(busy) || !selected }, busy === 'execute' ? '正在派发…' : '交给本地执行')
      const pullButton = h(Button, { onClick: pullContext, disabled: Boolean(busy) || !selected }, busy === 'pull' ? '拉取中…' : '拉取预览')
      const copyInstructions = h(Button, { primary: true, onClick: copyPrompt }, '复制 ChatGPT 自定义指令')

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
              h('p', { style: styles.subtitle }, '网页 AI 提任务，本地 DSH 执行，结果自动写回。'),
            ),
          ),
          error ? h('div', { role: 'alert', style: styles.error }, error) : null,
          notice ? h('div', { role: 'status', style: styles.message }, notice) : null,

          h('section', { style: styles.hero },
            h('div', { style: styles.heroTop },
              h('div', { style: styles.heroStatus },
                h('span', { style: { ...styles.dot, width: '12px', height: '12px', marginTop: '5px', background: bridgeEnabled ? colors.success : colors.muted } }),
                h('div', null,
                  h('h3', { style: styles.heroTitle }, loading ? '正在检查状态…' : !bridgeEnabled ? 'Web Connect 未开启' : running ? 'Web Connect 已开启' : '桥接已开启 · 浏览器未启动'),
                  h('p', { style: styles.heroSub }, loading
                    ? '正在读取独立浏览器和本地桥接状态。'
                    : !bridgeEnabled
                      ? '当前没有后台监听。点击右侧开启后，才会启动本地桥接与独立浏览器。'
                      : running
                        ? (selected ? `独立浏览器正在运行 · 当前对话：${selectedLabel}「${selected.title || '未命名对话'}」` : '独立浏览器正在运行。请在下方选择要连接的对话。')
                        : '本地桥接已开启，但独立浏览器尚未运行。点击右侧按钮启动浏览器。'),
                ),
              ),
              h('div', { style: styles.heroActions },
                !bridgeEnabled
                  ? h(Button, { primary: true, onClick: enableBridge, disabled: Boolean(busy) || loading }, busy === 'enable' ? '正在开启…' : loading ? '正在检查…' : '开启 Web Connect')
                  : h(Button, { primary: true, onClick: launch, disabled: Boolean(busy) }, busy === 'launch' ? '正在启动…' : (running ? '打开 ChatGPT' : '启动独立浏览器')),
                bridgeEnabled ? h(Button, { danger: true, onClick: disableBridge, disabled: Boolean(busy) }, busy === 'disable' ? '正在关闭…' : '关闭 Web Connect') : null,
                h(Button, { onClick: refreshBrowser, disabled: Boolean(busy) }, '刷新状态'),
              ),
            ),
            h('div', { style: styles.heroSteps },
              statusItem('本地桥接', loading ? '检查中…' : !bridgeEnabled ? '已关闭 · 未监听' : healthOk ? `已开启 · 127.0.0.1:${status?.bridge?.port || 8787}` : '异常', healthOk),
              statusItem('独立浏览器', loading ? '检查中…' : running ? '已启动 · 可最小化' : '未启动', running),
              statusItem('当前对话', loading ? '检查中…' : selected ? `${selectedLabel} · ${selected.title || '未命名'}` : '尚未绑定', Boolean(selected)),
            ),
            h('p', { style: styles.footnote }, '默认关闭，不会在后台监听。仅在你点击“开启 Web Connect”后监听 127.0.0.1；状态每 5 秒自动刷新。关闭时会同时停止桥接和独立浏览器。'),
          ),

          h('section', { style: styles.card },
            h('div', { style: styles.sectionTitleRow },
              h('h3', { style: styles.sectionTitle }, '当前对话'),
              h('span', { style: styles.muted }, loading ? '检查中…' : !bridgeEnabled ? 'Web Connect 未开启' : running ? (selected ? `已绑定：${selectedLabel} · ${selected.title || '未命名'}` : '尚未绑定') : '等待启动浏览器'),
            ),
            h('p', { style: styles.hint }, '点一下要连接的标签页即可绑定；ChatGPT 和 DeepSeek 的对话都可以在这里切换。'),
            chatPages.length > 0
              ? h('div', { style: styles.tabList }, ...chatPages.map((page) => {
                  const active = selected?.tabId === page.tabId
                  const provider = page.provider === 'deepseek' ? 'DeepSeek' : 'ChatGPT'
                  return h('div', { key: page.tabId, style: active ? { ...styles.tabRow, ...styles.tabRowActive } : styles.tabRow },
                    h('div', { style: styles.tabInfo },
                      h('div', { style: styles.tabTitle }, page.title || '未命名页面'),
                      h('div', { style: styles.tabUrl }, page.url || ''),
                    ),
                    h('span', { style: styles.pill }, provider),
                    h(Button, { primary: active, onClick: () => selectTab(page), disabled: Boolean(busy) || active }, active ? '当前对话' : '绑定'),
                  )
                }))
              : h('p', { style: styles.hint }, !bridgeEnabled ? '开启 Web Connect 后，这里会列出可绑定的 ChatGPT / DeepSeek 标签页。' : running ? '还没有 ChatGPT / DeepSeek 标签页。请点击上方“打开 ChatGPT”，或在独立浏览器窗口中打开 chat.deepseek.com。' : '启动浏览器后，这里会列出可绑定的 ChatGPT / DeepSeek 标签页。'),
          ),

          h('section', { style: styles.card },
            h('div', { style: styles.sectionTitleRow },
              h('h3', { style: styles.sectionTitle }, '下一步'),
              selected ? h('span', { style: styles.pill }, selectedLabel) : null,
            ),
            !bridgeEnabled
              ? h('p', { style: styles.hint }, 'Web Connect 当前已关闭，没有后台监听。点击上方的“开启 Web Connect”后再使用。')
              : !running
                ? h('p', { style: styles.hint }, '先点击上方的“启动独立浏览器”，在弹出的独立浏览器中登录，然后回到这里绑定对话。')
                : !selected
                ? h('p', { style: styles.hint }, '请先在上面的“当前对话”里绑定一条 ChatGPT 或 DeepSeek 标签页。绑定后这里会显示对应的使用方式。')
                : selected.provider === 'deepseek'
                  ? h('div', null,
                      h('p', { style: styles.hint }, 'DeepSeek 网页没有自定义指令，也不会自动触发。请在 DeepSeek 对话里把需求说完整，然后点下面按钮交给本地执行；完成后会自动写回这个对话。'),
                      h('div', { style: { ...styles.row, marginTop: '10px' } }, executeButton(true), pullButton),
                      h('p', { style: styles.hint }, '“拉取预览”只查看将要发送的上下文，不会派发任务。'),
                    )
                  : h('div', null,
                      h('p', { style: styles.hint }, 'ChatGPT 自动模式：复制自定义指令，粘贴到 ChatGPT → 设置 → 个性化 → 自定义指令；之后在 ChatGPT 新对话里说“给我实现一个吧”，本地会自动执行并回写结果。'),
                      h('div', { style: { ...styles.row, marginTop: '10px' } }, copyInstructions, executeButton(false), pullButton),
                      h('p', { style: styles.hint }, '“交给本地执行”可以手动派发当前 ChatGPT 对话；ChatGPT 没有自动触发时也可以用它。'),
                    ),
          ),

          h('details', { style: styles.advanced },
            h('summary', { className: 'wc-settings-summary', style: styles.summary }, '高级工具与诊断'),
            h('div', { style: { paddingTop: '4px' } },
              h('div', { style: styles.subcard },
                h('h3', { style: styles.sectionTitle }, '手动反馈到当前对话'),
                h('p', { style: styles.hint }, '不通过自动完成回写时，可以在这里手动发送 Markdown 文本和本地文件路径：图片会原生上传到 ChatGPT，其他文件会生成预览与下载页。'),
                h('textarea', {
                  style: { ...styles.textarea, marginTop: '10px' },
                  placeholder: '要写入网页输入框并发送的文本（支持 Markdown）…',
                  value: feedback,
                  onChange: (e) => setFeedback(e.target.value),
                  disabled: Boolean(busy),
                }),
                h('textarea', {
                  style: { ...styles.textarea, marginTop: '8px', minHeight: '46px' },
                  placeholder: '本地附件路径（可选，每行一个）。图片原生上传，其他文件生成预览与下载页…',
                  value: sendFiles,
                  onChange: (e) => setSendFiles(e.target.value),
                  disabled: Boolean(busy),
                }),
                h('div', { style: { ...styles.row, marginTop: '8px' } },
                  h(Button, { primary: true, onClick: sendFeedback, disabled: Boolean(busy) || !feedback.trim() || !selected }, busy === 'send' ? '发送中…' : '发送到网页对话'),
                  selected ? h('span', { style: styles.muted }, `发送到：${selectedLabel} · ${selected.title || selected.url}`) : h('span', { style: styles.muted }, '请先绑定对话'),
                ),
                contextError ? h('div', { style: styles.error }, contextError) : null,
                contextPreview ? h('div', { style: styles.message },
                  h('div', { style: { fontWeight: 700, marginBottom: '4px' } }, `${contextPreview.title || '当前对话'} · ${contextPreview.chars || 0} 字符`),
                  h('div', { style: styles.muted }, contextPreview.url || ''),
                  h('div', { style: { marginTop: '6px', whiteSpace: 'pre-wrap' } }, String(contextPreview.preview || '').slice(0, 2400)),
                ) : null,
              ),

              h('details', { style: styles.subcard },
                h('summary', { className: 'wc-settings-summary', style: styles.summary }, '查看 ChatGPT 自定义指令全文'),
                h('pre', { style: styles.promptPre }, status?.customInstructions || status?.prompt || '正在读取…'),
                h('div', { style: { ...styles.row, marginTop: '8px' } }, h(Button, { onClick: copyPrompt }, '复制 ChatGPT 自定义指令')),
                h('p', { style: styles.hint }, '把它粘贴到 ChatGPT → 设置 → 个性化 → 自定义指令。DeepSeek 网页没有自定义指令或任意 URL 调用能力，请使用上方的“交给本地执行”。'),
              ),

              h('details', { style: styles.subcard },
                h('summary', { className: 'wc-settings-summary', style: styles.summary }, '高级：旧版 GET/fetch 网页 AI 提示词'),
                h('pre', { style: styles.promptPre }, status?.prompt || '正在读取…'),
              ),

              h('div', { style: styles.subcard },
                h('h3', { style: styles.sectionTitle }, '连接与诊断'),
                h('dl', { style: styles.kv },
                  h('dt', { style: styles.key }, '本地桥接'), h('dd', { style: styles.val }, !bridgeEnabled ? '已关闭（未监听）' : healthOk ? `运行中 · 127.0.0.1:${status?.bridge?.port || 8787}` : `异常：${status?.bridge?.error || '无法连接'}`),
                  h('dt', { style: styles.key }, '公网入口'), h('dd', { style: styles.val }, status?.publicBase || '—'),
                  h('dt', { style: styles.key }, '浏览器状态'), h('dd', { style: styles.val }, running ? `运行中 · DevTools ${browser.port || 9223} · ${browser.profileDir || ''}` : '未启动'),
                  h('dt', { style: styles.key }, '调度台目录'), h('dd', { style: styles.val }, status?.workspacePath || '—'),
                  h('dt', { style: styles.key }, '调度会话'), h('dd', { style: styles.val }, status?.sessionId || (status?.dispatcherError ? `未就绪：${status.dispatcherError}` : '—')),
                  h('dt', { style: styles.key }, '队列'), h('dd', { style: styles.val }, `入站 ${counts.inboxPending ?? 0} / ${counts.inboxTotal ?? 0} · 出站 ${counts.outboxPending ?? 0} / ${counts.outboxTotal ?? 0}`),
                  status?.lastContext ? h('dt', { style: styles.key }, '上次上下文') : null,
                  status?.lastContext ? h('dd', { style: styles.val }, `${status.lastContext.title || '未命名'} · ${formatTime(status.lastContext.at)}`) : null,
                  status?.lastResultDelivery ? h('dt', { style: styles.key }, '最近反馈回写') : null,
                  status?.lastResultDelivery ? h('dd', { style: { ...styles.val, color: status.lastResultDelivery.ok ? colors.success : colors.error } }, status.lastResultDelivery.ok ? `已发送反馈链接 · ${formatTime(status.lastResultDelivery.at)}` : `未发送：${status.lastResultDelivery.error || '未知错误'} · ${formatTime(status.lastResultDelivery.at)}`) : null,
                  status?.lastError ? h('dt', { style: styles.key }, '最近错误') : null,
                  status?.lastError ? h('dd', { style: { ...styles.val, color: colors.error } }, status.lastError) : null,
                ),
                h('div', { style: { ...styles.row, marginTop: '12px' } },
                  h('span', { style: { ...styles.muted, flex: '1 1 160px' } }, '本地项目根目录'),
                  h('input', { style: styles.input, value: projectsRoot, onChange: (e) => setProjectsRoot(e.target.value), placeholder: '例如 C:/Projects 或 /home/me/projects' }),
                  h(Button, { onClick: saveProjectsRoot, disabled: Boolean(busy) || !projectsRoot.trim() }, '保存'),
                ),
                h('div', { style: { ...styles.row, marginTop: '12px' } },
                  h(Button, { danger: true, onClick: resetAll, disabled: Boolean(busy) }, '重置密钥'),
                  h('span', { style: styles.muted }, '重置后队列清空，ChatGPT 自定义指令里的链接会失效，需要重新复制。'),
                ),
              ),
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
