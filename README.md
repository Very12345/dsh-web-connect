# dsh-web-connect

**让网页版 ChatGPT / DeepSeek 直接驱动本地 DSH**：网页 AI 只需要 `fetch`（GET），插件在 DSH 设置页中提供一个独立配置面板，把网页对话接入固定的本地调度会话和工作区。

## 功能

- **带密钥的 GET 桥接**：首次运行生成并持久化密钥，旧密钥可在设置页重置。
- **固定调度台**：首次使用时创建长期工作区 `Web Connect 调度台` 和固定会话；网页消息排队进入该会话，调度台最终回复自动转发回网页端。
- **工作区调度工具**：调度会话可用 `web_connect_workspaces` 查看磁盘/已有工作区、创建并注册工作区、在某个工作区中创建 DSH 会话并投入任务。
- **独立浏览器控制（无需 BSK）**：插件通过 Chrome DevTools Protocol（CDP）直接启动并控制一个独立的 Chrome/Edge 配置，不需要 BrowserSkill（`bsk`）、浏览器扩展或守护进程。
- **浏览器对话桥接**：自动读取 ChatGPT/DeepSeek 同源对话上下文；`web_connect_browser` 工具支持 status / pull / send，可把本地完成消息写回当前对话。
- **富媒体与附件**：入站把 ChatGPT 消息按 DOM 转为 Markdown，并下载图片/文件附件到本地路径交给调度台；出站支持 `files`：图片原生上传到 ChatGPT 对话，HTML/PDF/TXT 等其他产物自动生成带密钥的预览与下载页并把直链附在消息中。
- **自动跟随最新对话**：收到 ChatGPT 固定触发 URL 后，插件重新加载 ChatGPT 首页，按账号侧栏 Recents 第一项找到最新对话，切换过去并读取上下文，因此手机同账号新建对话也能被本地接管。
- **图片 / Markdown / 文件回传**：`web_connect_reply` 把本地文件复制成带密钥的 GET 资源，回复 Markdown 自动带图片或下载链接。

## 安装与浏览器设置

插件是 DSH bundle，可在 Plugins 页面通过本地目录安装 `D:\Code\Atomcode\dsh-web-connect`，或使用 `plugin_manager install_bundle`。

安装并启用后：

1. 在 DSH 打开 **设置 → Web Connect**（设置页内的一个分区，不再有悬浮窗）。
2. 第一次点击 **启动 Web Connect 浏览器**。插件会打开插件自带的 Chrome/Edge 独立配置窗口。
3. 在该窗口里登录与手机相同的 ChatGPT 账号（只需要登录一次，配置会持久保存）。
4. 回到设置页点 **刷新状态**，再在「聊天标签页」里绑定刚登录的 ChatGPT 对话；也可以直接由触发流程自动绑定。

说明：

- 独立配置目录默认是 `%USERPROFILE%\.dsh\web-connect\chrome-profile`，与日常使用的 Chrome 配置分离；不保存密码，也不读取 Cookie。
- 本机必须安装 Chrome 或 Edge；也可以在插件配置里指定 `chromePath`。
- 只要这个独立 Chrome 窗口保持运行（可以最小化），手机上的同账号 ChatGPT 触发后本地就能自动跟随。若 Chrome 被关闭，下次触发会尝试按同一配置重新启动。
- 可在插件设置项或 `cordis.patch.yml` 配置：
  - `bridgePort: 8787`（本地桥接端口）
  - `publicBaseUrl`（例如当前使用的 Tailscale/Jina 入口）
  - `projectsRoot: D:\Code\Atomcode`
  - `dispatcherDir: D:\Code\Atomcode\Web Connect 调度台`
  - `chromePort: 9223`（独立 Chrome 的 DevTools 本地端口）
  - `chromePath`（可选，浏览器可执行文件路径）
  - `chromeProfileDir`（可选，独立配置目录）

## 使用

1. 打开 DSH **设置 → Web Connect**。
2. 在设置页复制「Custom Instructions 说明」，粘贴到 ChatGPT → 设置 → 个性化 → 自定义指令；说明里包含带密钥的固定触发 URL。
3. 手机或任意同账号 ChatGPT 新对话里，先讨论方案，再明确说“那你给我实现一个吧：文件放到 …”。
4. ChatGPT 实际访问固定触发 URL → 插件重新加载 ChatGPT 首页的 Recents → 自动绑定最新对话 → 读取上下文送入固定调度台 → 本地执行 → 完成后把“本地已完成…”作为用户消息写回该 ChatGPT 对话。
5. 手机端刷新或重新打开该对话，即可看到完成消息和 ChatGPT 的成果总结。
6. 设置页还提供：当前对话拉取、向网页对话发送文本、项目根目录、复制 Custom Instructions、重置密钥等操作。

## 公开 GET 协议

入口格式：`https://<publicBase>/web-connect/<secret>/gpt`。旧式查询接口仍兼容。

- 发消息：`/web-connect/<secret>/gpt/send/<encodeURIComponent(message)>` → `测试成功`
- 短触发：`.../gpt/send/implement-request` → 自动跟随最新 ChatGPT 对话并送入调度台
- JSON 轮询：`.../gpt/poll/<wait>/<nonce>`
- 纯文本轮询：`.../gpt/poll-text/<wait>/<nonce>` → `NO_MESSAGE` 或回复正文
- 附件：`/web-connect/<secret>/asset/<assetId>`

每次轮询使用不同的 `<nonce>`，避免 ChatGPT/代理缓存旧结果；服务端忽略 wait 后的 nonce。

## 管理员接口（DSH 同源、需要登录会话）

`/api/web-connect/status`、`preferences`、`reset`、`browsers`、`browser/launch`、`browser/connect`、`browser/tabs`、`browser/select`、`browser/pull`、`browser/send`。

- `status` 返回桥接、调度台、密钥提示词以及独立 Chrome 的运行状态。
- `browser/launch` 启动独立 Chrome 并打开 ChatGPT。
- `browser/tabs` 列出独立 Chrome 的页面，仅 ChatGPT/DeepSeek 页面可绑定。
- `browser/select`、`browser/pull`、`browser/send` 分别绑定、拉取上下文、向输入框发送文本。

## 已知边界

- 独立 Chrome 配置第一次必须手动登录一次 ChatGPT；插件不会代填账号、密码或验证码。
- 手机端必须使用同一个 ChatGPT 账号；自动跟随依据 Recents 第一项判断，如同时有多个更晚更新的对话可能跟错。
- ChatGPT 的联网工具偶尔会只口头声称“已调用”而没有实际请求；固定短触发 URL + 本地读上下文可减少失败，但无法完全控制 ChatGPT 的行为。
- 当前 `publicBaseUrl` 使用 Jina Reader 代理前缀时，Jina 会看到被代理的 URL 和消息；建议测试后重置密钥并同步更新 Custom Instructions。
- 网页端只使用 GET，单条 URL 不宜过长（建议 < 6000 字符）；长内容请分条发送，附件走独立 GET 资源。
- 本地调度台使用 DSH 当前默认模型和权限预设；远程请求不会绕开 DSH 的审批/权限机制。

## 源码

- [index.js](index.js) — Host 插件：桥接 HTTP、调度台会话、工作区工具、管理员路由
- [browser.js](browser.js) — 独立 Chrome CDP 控制层（启动浏览器、页面评估、导航、填写并发送输入框）
- [client.js](client.js) — DSH 设置页 `settings.section` 的 Web Connect 分区
- [docs/DETAIL.md](docs/DETAIL.md) — 插件详情

## 变更记录

- `0.2.0`：移除 BrowserSkill/BSK 依赖，改用插件自带的 CDP 控制独立 Chrome；设置页从悬浮窗迁移到 DSH 设置分区；增加首次登录独立配置的引导。
- `0.1.5`：BSK 会话空闲回收修复（历史版本；0.2.0 已移除 BSK）。
- `0.1.4`：自动跟随 ChatGPT 最新对话并回写完成消息。

## 独立 Chrome 全流程实测（2026-12-18）

- 在插件自带的独立 Chrome 配置里登录同一 ChatGPT 账号（`王择瑞`），页面出现 composer 与 Recents。
- 通过 CDP 在 ChatGPT 新对话发送方案讨论，再发送“好，那你给我实现一个吧……`standalone-follow.html`”；ChatGPT 实际访问 Custom Instructions 固定触发 URL，返回“测试成功”。
- 插件收到触发后，自动回到 ChatGPT 首页读取 Recents，选中最新对话 `https://chatgpt.com/c/6b240c89-8580-83e8-8fc9-128cdb87eec3`（展示页面方案），提取到 3 条 user/assistant 消息送入本地调度台。
- 调度台创建并验证 `D:\Code\Atomcode\web-connect-e2e\standalone-follow.html`；随后插件通过 CDP 将“本地已完成：……”作为用户消息写入同一 ChatGPT 对话。
- ChatGPT 对该消息回复“本地创建成功”，并总结了文件路径、样式、时钟和验证结果。整个过程不需要 BSK、浏览器扩展或 `bsk.exe`。
- ChatGPT 的 ProseMirror 页面偶尔会让 CDP `Input.insertText` 在文本已经插入后仍延迟返回超时；`browser.js` 会检查输入框实际内容并在确认已插入后继续点击发送，避免误报失败或重复输入。

## 富媒体实测（2026-12-18，0.3.0）

- 入站 Markdown：在 ChatGPT 旧 DOM（`data-message-author-role`）已不存在的新页面结构下，从 `data-content-search-turn-key` / `data-user-message-bubble` / `data-markdown-text-style="assistant-message"` 提取；实测助手回答的标题、粗体、列表、表格、行内代码和链接均保留为 Markdown。
- 入站附件：在 ChatGPT 对话中上传 `wc-upload-test.png` 和 `wc-upload-test.txt`；插件自动保存到 `%USERPROFILE%\.dsh\web-connect\inbox\<时间戳>\`，把本地绝对路径写入调度台 prompt；调度台成功读取两张附件并回答。
- 出站附件：调度台创建 `rich-feedback-test/index.html`、`screenshot.png`、`README.txt`；调用 `web_connect_browser(action="send", text=..., files=[...])` 后，`screenshot.png` 作为 ChatGPT 原生图片附件显示在用户消息中；其他文件生成预览页 `.../asset/p14`，消息中附带预览页链接与文件直链。
- 实测 ChatGPT 回复确认“已收到截图”，并读取了产物预览页；`GET` 产物页返回 200 且包含 `screenshot.png`、`README.txt`。
- 发送可靠性：ChatGPT 的 ProseMirror 输入框可能延迟完成 `Input.insertText` 或在上传附件期间暂时禁用发送按钮；`fillComposer` 现在轮询确认文本进入输入框、等待发送按钮可用、发送后验证输入框已清空，成功后才报告 submitted。
