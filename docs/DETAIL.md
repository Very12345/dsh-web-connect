# Web Connect

## 它解决什么

很多网页 AI 只有 `fetch` 工具，不能接收本地推送，也不能直接操作本机文件。Web Connect 在 DSH 设置页里提供一个独立配置分区，把网页对话变成对本地 DSH 的远程入口：

1. 设置页生成带密钥的提示词（密钥首次生成后持久保存，可手动重置）。
2. 网页 AI 用 GET 发消息；插件排队送入固定的本地「Web Connect 调度台」会话。
3. 调度台拥有本地工作区/文件/终端能力，按用户偏好、已有项目和磁盘空间创建或用已有工作区，用 `web_connect_workspaces` 创建项目会话并投入任务。
4. 调度台最终回答自动回传；`web_connect_reply` 可以回传 Markdown、图片和文件（变成带密钥的 GET 链接）。
5. 设置页可以启动插件自带的独立 Chrome/Edge 窗口、打开并绑定 ChatGPT/DeepSeek 对话、拉取上下文送入调度台，并把反馈写回网页输入框发送。

## 使用提示

- 入口在 DSH **设置 → Web Connect**；提示词复制按钮在设置页的「触发与连接」区域；密钥重置后旧提示词和旧链接失效。
- 第一次使用请点击「启动 Web Connect 浏览器」，在弹出的独立配置窗口登录与手机相同的 ChatGPT 账号；之后该窗口保持打开（可最小化）即可。
- 网页 AI 轮询建议 `wait=5`；如果 fetch 超时更短，降低 `wait` 或使用 `format=text`。
- 回复会保持待确认状态，直到网页 AI 发送下一条消息。因此网络/解析失败后重试同一 poll 不会丢回复。
- 收到 `implement-request` 时会自动刷新 ChatGPT 首页的 Recents，绑定最新对话并拉取上下文；手机端需使用同一账号。
- 调度对话可主动把反馈写入网页输入框（`web_connect_browser` action=send 或设置页输入栏）。发送的是模拟用户消息，请确认当前所选标签页和渠道。

## 安全边界

- 公开入口只在 `/web-connect/<secret>/...`（密钥随机、可重置），没有密钥返回 404。
- 管理员路由走 DSH 同源登录态，不使用匿名访问。
- 附件只会通过 `web_connect_reply` 显式提供的本地文件生成 GET 资源，不会按任意路径对外提供目录读取。
- 浏览器控制使用插件自有的独立 Chrome/Edge 配置目录，通过本机 127.0.0.1 的 DevTools 端口控制；不使用 BrowserSkill/BSK，不保存网页密码，也不读取浏览器凭据。
- 远程消息不能绕过 DSH 的权限/审批策略；涉及覆盖、删除、密钥和资源消耗的动作由本地调度台按 DSH 规则处理。

## 富媒体与附件（0.3.0）

- 入站：ChatGPT 的助手消息按渲染后的 DOM 转为 Markdown（标题、列表、代码块、表格、链接、粗体等），用户消息保留原文。
- 入站附件：解析用户消息里的图片按钮（`img[src]`）和文档卡片（`aria-label` 文件名）；图片从 data/blob/http 地址读取字节，文档打开预览并抓取下载 blob，保存到 `%USERPROFILE%\.dsh\web-connect\inbox\<时间戳>-<随机>\`，再把本地路径写进发给调度台的上下文。
- 出站：`web_connect_browser(action="send", text="...", files=[...])`。
  - png/jpg/webp/gif 图片通过 CDP `DOM.setFileInputFiles` 附到 ChatGPT 输入框，随消息原生上传；
  - 其他文件（HTML/PDF/CSV/TXT/ZIP…）复制为带密钥的产物链接，生成 `Web Connect 本地产物` 预览页（HTML/PDF 可 iframe 预览，图片内嵌），并把预览页和文件直链附在消息末尾；
  - 网页端链接使用直连入口（自动去掉 Jina 代理前缀），供手机/浏览器直接打开。
- ChatGPT ProseMirror 对 `Input.insertText` 可能延迟返回；发送前会轮询确认文本已进入输入框，等到发送按钮可用并点击，再确认输入框已清空后才报告成功，避免“文本留在输入框里却返回成功”。
