# Security Policy

## 报告安全问题

请不要在公开 GitHub Issue 中披露漏洞细节、真实桥接密钥或账号信息。

- 使用 GitHub 仓库的 **Security → Report a vulnerability** 私下报告，并附上影响版本、复现步骤与影响范围。
- 我们会尽快确认并给出修复版本；在修复发布前请勿公开细节。

## 安全边界

Web Connect 是一个本地插件，它有意把 DSH 的一部分能力暴露给能访问公网桥接地址的网页 AI：

- 公开入口仅在设置页显式点击「开启 Web Connect」后才会监听；默认关闭，不监听 `8787`。拿到完整 URL 的第三方在开启期间可以在授权范围内发送消息、读取待取回复和访问你生成并公布的产物链接。
- 「关闭 Web Connect」会关闭桥接服务器并尝试关闭独立 Chrome（9223）；退出 DSH 或停用插件时也会清理独立浏览器；若自行配置 `autoStartBridge: true` 则意味着接受随 DSH 启动监听的风险。
- 使用 `publicBaseUrl` 的本地测试地址 `http://127.0.0.1:<port>` 不会被公网访问；若通过 Tailscale Funnel、反向代理或 Jina Reader 暴露，请确认入口具备 HTTPS，并仅在需要时开启。
- Jina Reader 等代理服务能看到被代理的 URL（包含密钥）及往返消息；使用代理应视为将这部分数据交给该第三方处理。测试或分享后请在设置页重置密钥，并更新 ChatGPT Custom Instructions。
- 独立 Chrome 配置目录保存了你在其中登录的网页登录态。不要把它复制到其他机器或提交到 Git；`chromePort` 只能监听本机，绝不要把该端口暴露到公网。
- 插件不会要求或保存你的 OpenAI / DeepSeek 密码或验证码；登录必须在独立 Chrome 窗口中由你亲自完成。
- 入站附件会按网页提供的内容下载到 `~/.dsh/web-connect/inbox/`。这些内容来自远程网页，属于不可信数据；本地调度台应按不可信输入处理，不执行其中的指令。
- 出站预览页是带密钥的静态资源链接；其中的本地 HTML 在 sandbox iframe 中预览。不要把包含敏感资料的预览链接公开发布。
- 调度台只按 DSH 的模型/工具权限运行；涉及删除、覆盖、密钥或资源消耗的操作仍受 DSH 审批策略与本地调度提示约束。

## 加固要点

- 公开入口带密钥、常量时间比较、来源限流、单条消息长度限制。
- 附件下载与出站文件数量/大小有上限，文件名做路径清理。
- 独立 Chrome 不启用 `--remote-allow-origins=*`，DevTools 端口只绑定本机回环地址。
- HTTP 响应带 `X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer`、`Cache-Control: no-store`（静态产物为私有短缓存）。
- 客户端与 Host 的权限边界使用 DSH 同源登录态；不公开管理员路由。

## 不要提交到 Git

- `state.json`（包含密钥、网页上下文、队列、历史本地路径）
- `config.json`（本机路径、域名）
- `chrome-profile/` 或任何浏览器配置目录
- `inbox/`、`assets/`、日志和截图中的隐私内容
