window.__ModuleLoader__.load({
  id: 'dsh-web-connect',
  factory(require) {
    const React = require('react')
    const { useState, useEffect, useCallback } = React
    const h = React.createElement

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
      overlay: 'var(--dsw-alias-bg-overlay, #1f2937)',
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
      root: { position: 'fixed', right: '22px', bottom: '22px', zIndex: 950, fontFamily: 'inherit', fontSize: '13px', color: colors.text, pointerEvents: 'auto' },
      launcher: { display: 'flex', alignItems: 'center', gap: '8px', border: `1px solid ${colors.border2}`, borderRadius: '999px', padding: '9px 14px', background: colors.layer1, color: colors.text, cursor: 'pointer', boxShadow: '0 8px 28px rgba(0,0,0,0.3)', fontSize: '13px', fontWeight: 600 },
      dot: { width: '8px', height: '8px', borderRadius: '999px', display: 'inline-block', flex: 'none' },
      panel: { position: 'absolute', right: 0, bottom: '56px', width: '450px', maxWidth: 'calc(100vw - 28px)', maxHeight: 'min(720px, calc(100vh - 98px))', overflowY: 'auto', boxSizing: 'border-box', padding: '16px', borderRadius: '16px', background: colors.overlay, border: `1px solid ${colors.border2}`, boxShadow: '0 20px 64px rgba(0,0,0,0.38)', color: colors.text },
      header: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '10px' },
      title: { margin: 0, fontSize: '16px', fontWeight: 700, letterSpacing: '0.01em' },
      section: { borderTop: `1px solid ${colors.border}`, paddingTop: '10px', marginTop: '12px' },
      sectionTitle: { margin: '0 0 8px 0', fontSize: '12px', fontWeight: 700, color: colors.muted, textTransform: 'uppercase', letterSpacing: '0.05em' },
      row: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', margin: '6px 0' },
      label: { fontSize: '12px', color: colors.muted, marginBottom: '4px', display: 'block' },
      button: { border: `1px solid ${colors.border2}`, borderRadius: '8px', padding: '6px 10px', background: colors.layer1, color: colors.text, cursor: 'pointer', fontSize: '12px', lineHeight: 1.4 },
      primary: { border: `1px solid ${colors.brand}`, borderRadius: '8px', padding: '6px 11px', background: colors.brand, color: '#fff', cursor: 'pointer', fontSize: '12px', fontWeight: 600, lineHeight: 1.4 },
      input: { boxSizing: 'border-box', border: `1px solid ${colors.border2}`, borderRadius: '8px', padding: '6px 8px', background: colors.base, color: colors.text, fontSize: '12px', minWidth: 0, outline: 'none' },
      select: { boxSizing: 'border-box', border: `1px solid ${colors.border2}`, borderRadius: '8px', padding: '6px 8px', background: colors.layer1, color: colors.text, fontSize: '12px', maxWidth: '100%' },
      textarea: { boxSizing: 'border-box', width: '100%', border: `1px solid ${colors.border2}`, borderRadius: '8px', padding: '8px', background: colors.base, color: colors.text, fontSize: '12px', lineHeight: 1.55, resize: 'vertical', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' },
      mono: { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: '11px', wordBreak: 'break-all' },
      kv: { display: 'grid', gridTemplateColumns: '76px minmax(0, 1fr)', gap: '4px 8px', margin: '4px 0', fontSize: '12px' },
      msg: { marginTop: '8px', padding: '7px 9px', borderRadius: '8px', background: colors.layer2, fontSize: '12px', whiteSpace: 'pre-wrap', wordBreak: 'break-word', color: colors.text },
      error: { marginTop: '8px', padding: '7px 9px', borderRadius: '8px', background: 'rgba(239,68,68,0.13)', border: `1px solid ${colors.error}`, color: colors.error, fontSize: '12px', whiteSpace: 'pre-wrap', wordBreak: 'break-word' },
      muted: { color: colors.muted, fontSize: '12px' },
    }

    function Button({ primary, children, ...rest }) { return h('button', { type: 'button', style: primary ? styles.primary : styles.button, ...rest }, children) }

    function formatBytes(n) {
      if (typeof n !== 'number' || !Number.isFinite(n)) return '—'
      const units = ['B', 'KB', 'MB', 'GB', 'TB']
      let v = n, i = 0
      while (v >= 1024 && i < units.length - 1) { v /= 1024; i += 1 }
      return `${v.toFixed(i === 0 ? 0 : 1)} ${units[i]}`
    }

    function WebConnect({ clientCtx }) {
      const [open, setOpen] = useState(false)
      const [status, setStatus] = useState(null)
      const [error, setError] = useState('')
      const [notice, setNotice] = useState('')
      const [loading, setLoading] = useState(false)
      const [browsers, setBrowsers] = useState([])
      const [browsersError, setBrowsersError] = useState('')
      const [instanceId, setInstanceId] = useState('')
      const [provider, setProvider] = useState('deepseek')
      const [tabs, setTabs] = useState([])
      const [tabId, setTabId] = useState('')
      const [projectsRoot, setProjectsRoot] = useState('')
      const [feedback, setFeedback] = useState('')
      const [copied, setCopied] = useState(false)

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

      const loadBrowsers = useCallback(async () => {
        setLoading(true)
        try {
          const data = await api('browsers')
          setBrowsers(data.browsers || [])
          setBrowsersError('')
          if (data.browser?.instanceId) {
            setInstanceId(data.browser.instanceId)
            if (data.browser.selected?.provider) setProvider(data.browser.selected.provider)
          } else if (data.browsers?.length > 0) {
            setInstanceId((old) => old || data.browsers[0].instanceId)
          }
          return data
        } catch (e) {
          setBrowsersError(String(e?.message || e))
          return null
        } finally {
          setLoading(false)
        }
      }, [])

      const loadTabs = useCallback(async (targetInstance) => {
        try {
          const data = await api('browser/tabs')
          setTabs(data.tabs || [])
          if (data.browser?.selected?.tabId) setTabId(data.browser.selected.tabId)
          return data
        } catch (e) {
          setBrowsersError(String(e?.message || e))
          return null
        }
      }, [])

      useEffect(() => {
        if (!open) return undefined
        loadStatus()
        loadBrowsers()
        const timer = setInterval(() => { loadStatus().catch(() => {}) }, 3500)
        return () => clearInterval(timer)
      }, [open, loadStatus, loadBrowsers])

      useEffect(() => {
        if (!open || !status?.browser?.sessionId) return
        loadTabs().catch(() => {})
      }, [open, status?.browser?.sessionId, loadTabs])

      const notify = (text) => { setNotice(text); setError(''); window.setTimeout(() => setNotice(''), 4500) }

      const copyPrompt = async () => {
        try {
          await navigator.clipboard.writeText(status?.prompt || '')
          setCopied(true)
          window.setTimeout(() => setCopied(false), 1800)
        } catch (e) { setError(`复制失败：${String(e?.message || e)}`) }
      }

      const openDispatcher = () => {
        const id = status?.sessionId
        if (!id) return
        try {
          const uiWorkspace = clientCtx?.get?.('uiWorkspace')
          if (uiWorkspace?.openSession) {
            uiWorkspace.openSession(id)
            setOpen(false)
          } else setError('当前宿主不支持从面板直接打开会话，请在侧边栏打开 Web Connect 调度台')
        } catch (e) { setError(String(e?.message || e)) }
      }

      const connectBrowser = async () => {
        if (!instanceId) { setError('请选择一个已连接的浏览器'); return }
        setLoading(true)
        try {
          const data = await api('browser/connect', { method: 'POST', body: { instanceId } })
          setTabs(data.tabs || [])
          if (data.browser?.selected?.provider) setProvider(data.browser.selected.provider)
          if (data.browser?.selected?.tabId) setTabId(data.browser.selected.tabId)
          setBrowsersError('')
          notify('已绑定浏览器，请选择同源对话标签页')
          await loadStatus()
        } catch (e) { setError(String(e?.message || e)) } finally { setLoading(false) }
      }

      const refreshTabs = async () => {
        setLoading(true)
        try { const data = await api('browser/tabs'); setTabs(data.tabs || []); notify('标签页列表已刷新') }
        catch (e) { setError(String(e?.message || e)) } finally { setLoading(false) }
      }

      const applyTab = async () => {
        if (!tabId) { setError('请先选择对话标签页'); return }
        setLoading(true)
        try {
          const data = await api('browser/select', { method: 'POST', body: { tabId, provider } })
          setTabs((old) => old.map((t) => t.tabId === tabId ? { ...t, provider: data.selected?.provider || t.provider } : t))
          setNotice(data.openError ? `已选中标签页，但打开页面失败：${data.openError}` : data.contextError ? `已打开会话，但拉取上下文失败：${data.contextError}` : `已定位原对话${data.context?.chars ? `并同步 ${data.context.chars} 字符上下文` : ''}`)
          setError('')
          await loadStatus()
        } catch (e) { setError(String(e?.message || e)) } finally { setLoading(false) }
      }

      const pullContext = async () => {
        setLoading(true)
        try {
          const data = await api('browser/pull', { method: 'POST', body: {} })
          notify(`已拉取 ${data.context?.totalChars || 0} 字符，已送入调度台`)
          await loadStatus()
        } catch (e) { setError(String(e?.message || e)) } finally { setLoading(false) }
      }

      const sendFeedback = async () => {
        if (!feedback.trim()) return
        setLoading(true)
        try {
          await api('browser/send', { method: 'POST', body: { text: feedback } })
          setFeedback('')
          notify('已写入网页输入框并回车发送')
        } catch (e) { setError(String(e?.message || e)) } finally { setLoading(false) }
      }

      const saveProjectsRoot = async () => {
        setLoading(true)
        try {
          const data = await api('preferences', { method: 'POST', body: { projectsRoot } })
          setStatus(data)
          notify('偏好已保存')
        } catch (e) { setError(String(e?.message || e)) } finally { setLoading(false) }
      }

      const resetSecret = async () => {
        if (typeof window.confirm === 'function' && !window.confirm('重置后会立即生成新密钥，旧提示词和旧链接全部失效。确定重置吗？')) return
        setLoading(true)
        try {
          const data = await api('reset', { method: 'POST', body: {} })
          setStatus(data)
          notify('密钥已重置并清空队列')
        } catch (e) { setError(String(e?.message || e)) } finally { setLoading(false) }
      }

      const running = status?.bridge?.running
      const selectedBrowser = status?.browser?.selected
      const filteredTabs = tabs.filter((t) => t.provider === provider)
      const healthColor = !status ? colors.muted : (error || status?.dispatcherError || !running ? colors.error : colors.success)

      return h('div', { style: styles.root },
        open ? h('div', { style: styles.panel, role: 'dialog', 'aria-label': 'Web Connect 助手' },
          h('div', { style: styles.header },
            h('h2', { style: styles.title }, 'Web Connect'),
            h('div', { style: styles.row },
              h('span', { style: { ...styles.muted, display: 'flex', alignItems: 'center', gap: '6px' } },
                h('span', { style: { ...styles.dot, background: healthColor } }),
                status ? (running ? '桥接运行中' : '桥接异常') : '未连接'),
              h(Button, { onClick: () => setOpen(false) }, '收起'),
            ),
          ),

          error ? h('div', { style: styles.error }, error) : null,
          status?.dispatcherError ? h('div', { style: styles.error }, `调度台：${status.dispatcherError}`) : null,
          notice ? h('div', { style: styles.msg }, notice) : null,

          h('div', { style: styles.section },
            h('p', { style: styles.sectionTitle }, '调度台'),
            !status ? h('div', { style: styles.muted }, '正在加载…') : h('div', null,
              h('div', { style: styles.kv },
                h('span', { style: styles.muted }, '会话'), h('span', { style: styles.mono }, status.sessionId || '—'),
                h('span', { style: styles.muted }, '工作区'), h('span', { style: { ...styles.mono, wordBreak: 'break-all' } }, status.workspacePath || '—'),
                h('span', { style: styles.muted }, '收件箱'), h('span', null, `${status.counts?.inboxTotal || 0} 条，待处理 ${status.counts?.inboxPending || 0}`),
                h('span', { style: styles.muted }, '待取回复'), h('span', null, `${status.counts?.outboxPending || 0} 条`),
                h('span', { style: styles.muted }, '项目根目录'), h('span', { style: styles.mono }, status.preferences?.projectsRoot || '—'),
                h('span', { style: styles.muted }, '磁盘'), h('span', null, status.disk ? `剩余 ${formatBytes(status.disk.freeBytes)} / ${formatBytes(status.disk.totalBytes)}` : '—'),
              ),
              h('div', { style: styles.row },
                h(Button, { primary: true, onClick: openDispatcher, disabled: !status.sessionId }, '打开调度会话'),
                h(Button, { onClick: copyPrompt }, copied ? '已复制提示词' : '复制提示词'),
                h(Button, { onClick: resetSecret, disabled: loading }, '重置密钥'),
              ),
              h('label', { style: styles.label, htmlFor: 'wc-prompt' }, '给网页 AI 的带密钥提示词（每台机器稳定保存）'),
              h('textarea', { id: 'wc-prompt', style: { ...styles.textarea, minHeight: '150px' }, readOnly: true, value: status.prompt || '' }),
              h('div', { style: { ...styles.label, marginTop: '8px' } }, '项目根目录'),
              h('div', { style: styles.row },
                h('input', { style: { ...styles.input, flex: '1 1 220px' }, value: projectsRoot, onChange: (e) => setProjectsRoot(e.target.value), placeholder: '新的工作区放在哪里' }),
                h(Button, { onClick: saveProjectsRoot, disabled: loading }, '保存'),
              ),
            ),
          ),

          h('div', { style: styles.section },
            h('p', { style: styles.sectionTitle }, '浏览器对话（ChatGPT / DeepSeek）'),
            browsersError ? h('div', { style: styles.error }, `浏览器服务：${browsersError}`) : null,
            h('div', { style: styles.row },
              h(Button, { onClick: loadBrowsers, disabled: loading }, '刷新浏览器'),
              h(Button, { onClick: refreshTabs, disabled: loading || !status?.browser?.sessionId }, '刷新标签页'),
            ),
            h('label', { style: styles.label }, '聊天渠道'),
            h('div', { style: styles.row },
              ['deepseek', 'chatgpt'].map((p) => h(Button, { key: p, primary: provider === p, onClick: () => { setProvider(p); setTabId('') } }, p === 'deepseek' ? 'DeepSeek' : 'ChatGPT')),
            ),
            h('label', { style: styles.label, htmlFor: 'wc-browser' }, '已连接的浏览器'),
            h('select', { id: 'wc-browser', style: { ...styles.select, width: '100%' }, value: instanceId, onChange: (e) => setInstanceId(e.target.value) },
              browsers.length === 0 ? h('option', { value: '' }, '暂无已连接的浏览器') : null,
              browsers.map((b) => h('option', { key: b.instanceId, value: b.instanceId }, `${b.label || b.browserName} · ${b.browserName} · ${b.instanceId}`)),
            ),
            h('div', { style: styles.row },
              h(Button, { primary: true, onClick: connectBrowser, disabled: loading || !instanceId }, status?.browser?.sessionId && instanceId === status.browser.instanceId ? '重新绑定浏览器' : '绑定所选浏览器'),
            ),
            h('label', { style: styles.label, htmlFor: 'wc-tab' }, `${provider === 'deepseek' ? 'DeepSeek' : 'ChatGPT'} 对话标签页（仅显示同源）`),
            h('select', { id: 'wc-tab', style: { ...styles.select, width: '100%' }, value: tabId, onChange: (e) => setTabId(e.target.value) },
              h('option', { value: '' }, filteredTabs.length === 0 ? '没有找到对应渠道标签页' : '请选择原对话标签页'),
              filteredTabs.map((t) => h('option', { key: t.tabId, value: t.tabId }, `${t.title || '(无标题)'} — ${t.url.slice(0, 80)}`)),
            ),
            h('div', { style: styles.row },
              h(Button, { primary: true, onClick: applyTab, disabled: loading || !tabId }, '定位原对话并拉取上下文'),
              h(Button, { onClick: pullContext, disabled: loading || !selectedBrowser }, '重新拉取到调度台'),
            ),
            selectedBrowser ? h('div', { style: styles.muted }, `当前：${selectedBrowser.provider === 'chatgpt' ? 'ChatGPT' : 'DeepSeek'} · ${selectedBrowser.title || selectedBrowser.url}`) : h('div', { style: styles.muted }, '尚未选择对话标签页'),
            h('label', { style: styles.label, htmlFor: 'wc-feedback' }, '模拟用户输入，发送到网页对话输入栏'),
            h('div', { style: styles.row },
              h('input', { id: 'wc-feedback', style: { ...styles.input, flex: '1 1 220px' }, value: feedback, onChange: (e) => setFeedback(e.target.value), placeholder: '输入要让网页 AI 收到的反馈', onKeyDown: (e) => { if (e.key === 'Enter') sendFeedback() } }),
              h(Button, { primary: true, onClick: sendFeedback, disabled: loading || !feedback.trim() || !selectedBrowser }, '发送到网页'),
            ),
            status?.lastContext ? h('div', { style: styles.muted }, `上次上下文：${status.lastContext.title || ''} · ${status.lastContext.chars || 0} 字符 · ${status.lastContext.at || ''}`) : null,
          ),
        ) : null,
        h('button', { type: 'button', style: styles.launcher, onClick: () => setOpen(true), title: 'Web Connect 悬浮助手' },
          h('span', { style: { ...styles.dot, background: healthColor } }),
          'Web Connect',
        ),
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'web-connect-assistant',
          order: 120,
          label: 'Web Connect 助手',
        }, () => h(WebConnect, { clientCtx: ctx })))
      },
    }
  },
})
