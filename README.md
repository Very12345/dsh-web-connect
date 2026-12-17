# dsh-web-connect

**让网页版 ChatGPT / DeepSeek 直接驱动本地 DSH**：网页 AI 只需要 `fetch`（GET），插件在 DSH 中提供一个悬浮助手，把网页对话接入一个固定的本地调度会话和固定工作区。

## 功能

- **带密钥的 GET 桥接**：每台机器首次运行生成并持久化密钥，提示词包含密钥；旧密钥可通过悬浮助手「重置密钥」作废。
- **固定调度台**：首次打开助手时创建长期工作区 `Web Connect 调度台` 和固定会话；网页消息排队进入该会话，调度台最终回复自动转发回网页端。
- **工作区调度工具**：调度会话可用 `web_connect_workspaces` 查看磁盘/已有工作区、创建并注册工作区、在某个工作区中创建 DSH 会话并投入任务。
- **图片 / Markdown / 文件回传**：`web_connect_reply` 把本地文件复制成带密钥的 GET 资源，回复 Markdown 自动带图片或下载链接；网页端通过 GET 拉取。
- **长轮询与重试**：回复在下一条网页消息到达前会重复返回，fetch 超时或解析失败后重试不会丢回复；支持 JSON 与 `format=text` 纯文本兜底。
- **浏览器对话桥接**：通过本机已安装的 BrowserSkill（`bsk`）选择已连接的 Chrome/Edge，列出用户标签页，只接受 ChatGPT/DeepSeek 同源对话；在 Agent Window 打开同一 URL、拉取上下文送入调度台，并可把反馈写入网页输入框后回车发送。调度会话也有 `web_connect_browser` 工具（status / pull / send）。

## 安装

本插件是 DSH bundle，可在 **Plugins** 页面通过本地目录安装 `D:\Code\Atomcode\dsh-web-connect`，或使用 `plugin_manager install_bundle`。

`cordis.patch.yml` 中默认配置：

- `bridgePort: 8787`（本地桥接端口，当前机器由 Tailscale Funnel 暴露）
- `publicBaseUrl: https://eric-laptop.tailed3df1.ts.net`
- `projectsRoot: D:\Code\Atomcode`
- `dispatcherDir: D:\Code\Atomcode\Web Connect 调度台`
- `bskPath: C:\Users\ernes\.local\bin\bsk.exe`
- `browserScope: dsh-web-connect`

换机器时修改这些值。`publicBaseUrl` 留空时会尝试从本机 Tailscale 状态/Funnel 自动识别，否则退回本地 `http://127.0.0.1:<port>`。

## 使用

1. 在 DSH 页面右下角点击 **Web Connect** 打开悬浮助手。
2. 复制「给网页 AI 的带密钥提示词」，粘贴到支持 fetch 的网页 ChatGPT / DeepSeek。
3. 网页 AI 发送握手消息后，本地固定调度台收到消息并自动把最终回复回传。
4. 如需调度本地工作区，调度台可自行调用 `web_connect_workspaces`；网页端可询问创建的 sessionId、进展、文件链接。
5. 在悬浮助手的浏览器区域选择渠道、浏览器和同源标签页，点击「定位原对话并拉取上下文」；之后可在输入栏写入反馈并发送到网页。

## 协议

公开 GET 入口格式：`https://<publicBase>/web-connect/<secret>/gpt`。也支持旧式 `/gpt?key=<secret>&message=...`。

- 发消息：`?from=web-ai&message=<URL 编码>` → `测试成功`
- 轮询回复：`?poll=1&wait=5`（最长 25 秒） → JSON `{ok:true,messages:[{id,text,at,attachments}]}`
- 纯文本兜底：`?poll=1&wait=5&format=text` → `NO_MESSAGE` 或回复正文
- 附件：`/web-connect/<secret>/asset/<assetId>`

管理员接口（DSH 同源、需要登录会话）：`/api/web-connect/status`、`preferences`、`reset`、`browsers`、`browser/connect`、`browser/tabs`、`browser/select`、`browser/pull`、`browser/send`。

## 已知边界

- 浏览器自动化依赖 BrowserSkill 扩展与守护进程（`bsk`）；需要先在 Chrome/Edge 中连接扩展。
- ChatGPT 的页面访问受当前网络/登录环境影响；插件按同源校验并交给已登录浏览器标签页处理，不保存 Cookie 或密码。
- 网页端只使用 GET，单条 URL 不宜过长（建议 < 6000 字符），长内容请分条发送；本地回传附件走独立 GET 资源。
- 本地调度台使用 DSH 当前默认模型和权限预设；远程请求不会绕开 DSH 的审批/权限机制。

## 源码

- [index.js](index.js) — Host 插件：桥接 HTTP、调度台会话、工作区/浏览器工具、管理员路由
- [client.js](client.js) — `shell.overlay` 悬浮助手 UI
- [docs/DETAIL.md](docs/DETAIL.md) — 插件详情

## 验证记录

- Chrome ChatGPT：在 BSK 的 Chrome Agent Window 打开 `https://chatgpt.com/` 新建聊天，由调度台调用 `web_connect_browser(action=send)` 写入输入栏并回车；ChatGPT 回复后，`web_connect_browser(action=pull)` 成功解析出 4 轮 user/assistant 消息。
- Edge DeepSeek：原对话上下文经 `web_connect_browser(action=pull)` 拉取成功。
- BSK 实时页面需要 `sync → fill → sync → press(--observation)`，页面 DOM 变动时对未触发的 press 做有界重试；实现已按此修复并复测。

## ChatGPT 手机/多对话测试备注（2026-12-17）

- ChatGPT 联网工具能访问本机桥接服务，但会把 URL 里的 `&`、`=` 编码，导致旧的 `?poll=1&wait=5` 查询接口失效。现在优先使用无查询参数的路径接口：
  - 发送：`/web-connect/<secret>/gpt/send/<encodeURIComponent(message)>`
  - JSON 轮询：`.../gpt/poll/<wait>/<nonce>`
  - 纯文本轮询：`.../gpt/poll-text/<wait>/<nonce>`
  - 旧的 `?from=...&message=...` 与 `?poll=1&wait=5` 仍兼容其他网页 AI。
- ChatGPT 会对同一完整 URL 复用/缓存旧结果，所以每次轮询要换末尾 `<nonce>`；服务端会忽略 wait 后的 nonce。
- ChatGPT 联网工具在同一轮可能并行访问多个 URL：发送消息后应结束这一轮，下一轮再 poll，避免任务未完成先拿到旧回执。
- ChatGPT 的跨对话记忆只保存“Web Connect 操作流程”，会明确拒绝把带密钥的桥接 URL 保存到长期记忆。因此全新对话仍需提供带密钥的 URL；如果希望每个新对话自动带 URL，可把它放入 ChatGPT 的 Custom Instructions 或某个 Project 的 instructions（这是账号设置，插件未自动修改）。
- 已用两个 Chrome ChatGPT 窗口验证：工作对话通过路径接口发送任务，在本地创建 `D:\Code\Atomcode\web-connect-chatgpt-task\remote-ok.txt`（内容：`ChatGPT 远程控制成功`）；新对话只记得流程，会向用户索要带密钥的 URL。

## 全流程实测：新对话里自然提实现 → 本地执行 → 模拟用户消息回写

已验证的完整流程（2026-12-17）：

1. 在 ChatGPT 的 **Custom Instructions** 中写入 Web Connect 执行说明和固定触发 URL：
   `https://r.jina.ai/https://<machine>.ts.net/web-connect/<secret>/gpt/send/implement-request`
2. 用户在全新 ChatGPT 对话里先正常讨论方案；当用户明确说“那你给我实现一个吧”时，ChatGPT 实际调用联网工具访问固定触发 URL，返回“测试成功”。
3. 插件收到 `implement-request` 后，通过 BSK 读取 Chrome 当前 ChatGPT 对话的 DOM，把标题、URL、最近消息转发给本地固定调度台。
4. 调度台创建/验证本地文件；完成后调用 `web_connect_browser(action=send)`，把“本地已完成：……”作为一条用户消息写回同一个 ChatGPT 对话。
5. 用户刷新后看到该用户消息和 ChatGPT 对成果的总结；实测文件为 `D:\Code\Atomcode\web-connect-e2e\trigger-demo.html`，刷新后消息仍在。

注意：

- 当前 `publicBaseUrl` 使用 Jina Reader 代理前缀 `https://r.jina.ai/`。ChatGPT 的联网工具对直连 Tailscale Funnel 的域名/端口多次返回 `URL is not accessible via this tool`；经 Jina 代理后可用。Jina 会看到被代理的 URL 和消息，测试结束后建议重置 Web Connect 密钥并同步更新 Custom Instructions。
- ChatGPT 的模型有时会只口头声称“已尝试联网”而实际没有调用工具，或自己拼接长 URL 失败；固定短触发 URL + 本地读对话上下文避免了让 ChatGPT 自行对中文长任务做 URL 编码。
- 自动跟随最新对话：收到 `implement-request` 后，插件会先重新加载本机 Chrome 的 ChatGPT 窗口，刷新账号侧栏的 Recents，取 `Recents` 标题后的第一条会话链接（最新会话），导航本机 Chrome 到该会话，再读取上下文。因此手机（同账号）新建一条对话并说“给我实现一个”时，本机 Chrome 即使原来停在旧对话或首页也会自动切到新对话。
- 2026-12-17 实测：手机窗口新建会话 `6b23fce6...` / `6b240142...`；本机 Chrome 从旧对话或 `/` 自动切到新会话，读取到新会话消息，创建 `phone-newchat.html`、`phone-follow-final.html`，并把“本地已完成…”写回新会话；手机窗口刷新后看到了完成消息和 ChatGPT 总结。
- 限制：本地 Chrome 必须登录同一个 ChatGPT 账号，且“最新会话”按 Recents 第一项判断；如果同一账号同时有其他更晚更新的会话在跑，可能跟错。自动跟随会增加约 20–40 秒的加载/切换延迟。

## BSK 会话过期导致“ChatGPT 说已调用但本地无反应”的修复

- 原因：BSK 默认 `BSK_SESSION_IDLE=5m`。若 ChatGPT Agent Window 超过 5 分钟没有浏览器操作，BSK daemon 会回收该 session/窗口；此时即使 `implement-request` 到达，旧 `state.browser.sessionId` 已失效，自动跟随读取不到 Chrome 对话，本地就不会产生任务响应。
- 修复：
  1. `processImplementTrigger` 处理触发前先 `ensureBrowserSessionReady()`：检查 `bsk session list`，若当前 session 不存在则通过 `connectBrowser(instanceId)` 自动新建 ChatGPT Agent Window，保存新 sessionId，再刷新并跟随最新对话。
  2. 插件每 3 分钟做一次 keepalive：检查 session 是否存活并 `bsk sync` 刷新活跃时间；若已过期且为 ChatGPT，自动重建 session 并打开最新会话。
- 2026-12-17 实测：原本 `bsk session list` 为空、state 仍指向已回收 session 时，访问 `/send/implement-request` 后 3 秒内自动新建 session `ibqy`，随后刷新 Recents 并切换到用户手机端创建的「柏林噪声解释」对话，转发上下文到调度台。
- 注：必须保持 Chrome 浏览器/登录态可用；若连 Chrome 浏览器本身都关闭，插件只能重建 BSK session，无法自动打开已经退出的浏览器。
