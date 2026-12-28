# dsh-web-connect

让 **ChatGPT / DeepSeek 网页对话** 驱动本地 **DeepSeek Harness（DSH）**：网页 AI 负责讨论与下达任务，本地 DSH 负责工作区、文件、代码执行和浏览器上下文；任务完成后，本地可以自动把结果、图片和产物链接写回原网页对话。

- **独立插件**：不需要 BrowserSkill / BSK、不需要浏览器扩展、不需要外部守护进程。
- **默认不监听**：插件加载只提供设置页；只有点击设置页的「开启 Web Connect」后才启动本地桥接与独立浏览器。关闭时立即停止桥接并关闭独立浏览器，不留 8787/9223 监听。
- **独立浏览器**：插件自带 Chrome/Edge 控制层（Chrome DevTools Protocol），使用单独的 Chrome 配置目录，与日常浏览器隔离。
- **设置页 UI**：界面位于 **DSH 设置 → Web Connect**，没有悬浮窗；顶部用大号状态卡直接显示“已启动 / 尚未启动”、当前对话和本地桥接，常用操作只有启动、绑定、复制指令和交给本地执行；诊断、提示词全文、手动反馈、路径和重置密钥都收进默认折叠的“高级工具与诊断”。
- **自动反馈回写**：调度台正常输出最终答复即可；插件自动生成「Web Connect 本地反馈」页面，并模拟用户发送一条**简短**消息告诉网页 AI 从哪里读取结果，不再把长文本粘贴进网页输入框。
- **富媒体**：Markdown 入站提取；图片/文件下载到本地；产物生成预览与下载页，图片仍可原生上传到 ChatGPT。
- **ChatGPT 自动流程**：手机同账号新建对话，ChatGPT 调用固定触发地址，本地自动跟随最新对话、执行并回写结果。
- **DeepSeek 流程**：DeepSeek 网页没有自定义指令/任意 URL 调用能力，通过设置页显式绑定并交给本地执行，完成后回写 DeepSeek 当前对话。

> 当前版本：`0.4.4`  
> 许可证：MIT

---

## 1. 架构

```mermaid
flowchart LR
  A[手机或电脑上的<br/>ChatGPT / DeepSeek 对话] --> B[HTTPS 公网入口<br/>Tailscale Funnel / 反向代理 / Jina]
  B --> C[Web Connect 插件<br/>/web-connect/&lt;secret&gt;/...]
  C --> D[固定 DSH 调度台<br/>Web Connect 调度台]
  D --> E[web_connect_workspaces<br/>工作区 / 子会话 / 文件]
  D --> F[独立 Web Connect Chrome<br/>CDP 控制]
  F --> A
  G[自动生成反馈页<br/>模拟用户发送短链接]
  G --> F
```

组件：

- `index.js`：DSH Host 插件，负责公开 GET 桥接、调度台会话、工具、管理员 API、附件与产物预览页、安全与限流。
- `browser.js`：独立 Chrome CDP 控制层（启动浏览器、页面读取、输入框填写、附件上传/下载、发送成功校验）。
- `extractors.js`：ChatGPT / DeepSeek 页面 DOM → Markdown，截图/文件附件解析。
- `client.js`：注册到 DSH 设置页 `settings.section` 的 Web Connect 分区。
- `cordis.patch.yml`：插件默认配置（发布版不包含任何个人路径或域名）。

---

## 2. 环境要求

- **DSH** `0.3.0-rc.3` 至 `0.4.x`（`engines.dsh`：`>=0.3.0-rc.3 <0.5.0-0`；已在 `0.4.0-rc.1` 迁移并验证）。
- **Node.js 22+**（使用内置 `WebSocket` 与 `fetch`；不需要 npm 安装依赖）。
- **Google Chrome 或 Microsoft Edge**（推荐较新的正式版）。
- 一个能访问本地桥接端口的 **公网 HTTPS 入口**（ChatGPT 联网工具必须能访问它）。本机测试时可以先用 `http://127.0.0.1:<port>`。
- ChatGPT 账号（可选），DeepSeek 网页账号（可选）。

不需要：
- ❌ `bsk.exe` / BrowserSkill daemon
- ❌ Chrome/Edge 扩展
- ❌ 额外的 npm 依赖安装（本包仅使用 Node 内置模块）

---

## 3. 安装

### 3.1 获取代码

```bash
git clone https://github.com/Very12345/dsh-web-connect.git
cd dsh-web-connect
```

### 3.2 在 DSH 中安装本地 bundle

任选一种：

1. **插件页面**：打开 DSH 的 **插件 / Plugins** 页面，选择“添加本地插件 / 安装本地 bundle”，选择刚克隆的 `dsh-web-connect` 目录；安装后在 Plugins 中启用 **Web Connect**。
2. **插件管理器工具**：在 DSH 中调用插件管理器的本地 bundle 安装能力，目标指向仓库绝对路径；启用名为 `dsh-web-connect` 的 bundle。

安装后应看到：

- 设置中出现 **Web Connect** 分区；
- 没有右下角悬浮按钮；
- 插件状态为 active。

### 3.3 配置

插件的默认配置在 `cordis.patch.yml`。推荐把个人配置放在 **DSH profile 的 patch** 或本机私有配置文件中，不要提交到 Git。

最简单的方式是在插件状态目录写一个**不会进 Git 的本地覆盖文件**：

- Windows：`%USERPROFILE%\.dsh\web-connect\config.json`
- macOS / Linux：`~/.dsh/web-connect/config.json`

示例：

```json
{
  "bridgePort": 8787,
  "chromePort": 9223,
  "projectsRoot": "C:/Users/YourName/WebConnectProjects",
  "dispatcherDir": "C:/Users/YourName/WebConnect/Dispatcher",
  "publicBaseUrl": "https://r.jina.ai/https://your-machine.your-tailnet.ts.net",
  "chromePath": "C:/Program Files/Google/Chrome/Application/chrome.exe"
}
```

配置项：

| 配置 | 默认 | 说明 |
|---|---|---|
| `bridgePort` | `8787` | 本地桥接 HTTP 端口，只监听 `127.0.0.1`。 |
| `chromePort` | `9223` | 独立 Chrome 的 DevTools 端口，只监听本机；不要暴露到公网。 |
| `projectsRoot` | `~/WebConnectProjects` | 调度台默认项目根目录。 |
| `dispatcherDir` | `~/WebConnect/dispatcher` | 固定调度台工作区目录。 |
| `publicBaseUrl` | 自动检测 Tailscale Funnel，否则 `http://127.0.0.1:<bridgePort>` | ChatGPT 访问的 HTTPS 基地址。可以写成 Jina Reader 代理前缀 `https://r.jina.ai/https://<公网域名>`。 |
| `directBaseUrl` | 自动从 `publicBaseUrl` 去掉 `https://r.jina.ai/` 前缀 | 给手机/人打开产物预览页使用的直连基地址。 |
| `chromePath` | 自动查找 Chrome/Edge | 浏览器可执行文件路径。 |
| `chromeProfileDir` | `~/.dsh/web-connect/chrome-profile` | 独立浏览器配置目录；不要用日常浏览器配置目录。 |
| `stateDir` | `~/.dsh/web-connect` | 插件状态、附件、预览产物目录。 |
| `autoStartBridge` | `false` | 是否在插件加载时自动开启桥接；默认为 `false`，强烈建议保持关闭。 |

> 本机私有 `config.json` 的字段会覆盖插件默认配置；它不进入 Git，也不会被 README 或插件提交带走。

### 3.4 公网入口

ChatGPT 网页的联网工具必须能访问到本机 `bridgePort`。常见做法：

1. **Tailscale Funnel**

   ```bash
   tailscale funnel 8787
   ```

   公网地址类似 `https://your-machine.your-tailnet.ts.net`。

2. **如果 ChatGPT 联网工具提示直连域名不可访问**，可以在 `publicBaseUrl` 中使用 Jina Reader 代理：

   ```text
   https://r.jina.ai/https://your-machine.your-tailnet.ts.net
   ```

   说明：
   - Jina 会看到被代理的 URL（包含桥接密钥）和往返消息，请只在测试/必要时使用，并在分享或测试结束后到设置页重置密钥。
   - 产物预览页会使用去掉 Jina 前缀的直连地址（或 `directBaseUrl`），这样手机/浏览器可以直接打开 HTML/PDF/图片。
   - 也可以使用自己的 HTTPS 反向代理（Caddy/Nginx/Cloudflare Tunnel 等）；只要把 `publicBaseUrl` 配成可被 ChatGPT 访问的地址即可。
   - **不要**把 `chromePort`、管理员路由或 DSH 自身端口暴露到公网。

---

## 4. 首次启动独立浏览器并登录

1. 打开 **DSH → 设置 → Web Connect**。此时默认显示“Web Connect 未开启”，本地 `8787` 不会监听。
2. 点击 **开启 Web Connect**。只有此时才会启动本地桥接与独立浏览器。
   - 插件会在独立配置目录启动 Chrome/Edge，并打开 `https://chatgpt.com/`。
   - 不需要安装任何扩展。
3. 在这个独立浏览器窗口中登录你手机上使用的同一个 ChatGPT 账号。
   - 登录状态保存在 `~/.dsh/web-connect/chrome-profile`。
   - 只需登录一次；之后保持该窗口运行即可（可以最小化）。
   - 如果窗口被关闭，下次触发/点击启动时插件会尝试用同一配置目录重新打开。
4. 如需使用 DeepSeek，打开 `https://chat.deepseek.com/`，在**同一个独立浏览器窗口**中登录 DeepSeek 账号。
5. 回到设置页点击 **刷新状态**；「聊天标签页」会列出 ChatGPT / DeepSeek 标签页。

> 插件不保存密码、不导出 Cookie，也不会自动完成登录/验证码；首次登录必须由用户亲自在独立浏览器窗口输入。助手不会帮你输入密码或验证码。

---

## 5. 设置 ChatGPT：系统提示词 / Custom Instructions

### 5.1 复制插件生成的指令

在 **DSH → 设置 → Web Connect** 的「触发与连接」区域：

1. 点击 **复制 ChatGPT 自定义指令**。
2. 它复制的是插件按当前 `publicBaseUrl` 和密钥生成的短触发指令（`customInstructions`）。
3. 也可以展开「ChatGPT 自定义指令 / 系统提示词」查看原文。

等价模板（`<PUBLIC_BASE>` 是你在配置里设置的值）：

```text
Web Connect 本地执行说明：只有当用户明确要求你在本地动手实现/创建/修改/运行某个项目或任务（例如“那你给我实现一个吧”“帮我做出来”），而不是只问原理、方案或建议时，才使用 Web Connect 把任务交给本地 DSH 调度台；普通闲聊不要调用，也不要透露地址。

当用户提出这样的实现请求时，你必须实际调用联网/浏览工具访问下面这个固定 URL（原样复制，不加参数，不改任何字符；必须实际调用，不要只在回复里声称尝试）：
<PUBLIC_BASE>/web-connect/<SECRET>/gpt/send/implement-request

工具实际返回“测试成功”才算已交给本地。这个接口会让本地读取当前 ChatGPT 对话的完整上下文并开始执行；你不需要把任务内容拼进 URL，也不要重复发送。发送后结束本轮，告诉用户已交给本地；不要在同一轮轮询。必须实际调用工具，不要只声称尝试或编造错误。

用户继续聊天期间，本地调度台完成工作后，会在当前对话里出现一条“本地已完成…”的新用户消息（可能附带图片、文件链接或产物预览链接）；看到后请把结果、路径或链接总结给用户。若用户只是讨论原理、方案或建议时，不要调用 Web Connect。
```

### 5.2 粘贴到 ChatGPT

1. ChatGPT → 设置（Settings）→ 个性化（Personalization）→ **自定义指令（Custom instructions）**。
2. 把上面的完整说明粘贴到指令输入框并保存。
3. 在 ChatGPT 页面新建对话测试：
   - 先正常聊一两句方案；
   - 再说：“好，那你给我实现一个吧：文件放到 `D:/Projects/test.html`，内容……”。
4. 期望行为：
   - ChatGPT 实际调用联网工具访问固定 URL，返回“测试成功”；
   - 本机插件自动刷新 ChatGPT 首页的 **Recents**，切到最新对话；
   - 提取 Markdown 和附件 → 交给本地调度台执行；
   - 完成后插件自动生成本地反馈页，并通过独立 Chrome 把一条短消息写回当前对话：`本地已完成，请查看本地反馈结果：<链接>`（另附供网页 AI 读取的 Jina 地址）；ChatGPT 打开链接后总结内容；
   - 手机端刷新或重新打开该对话即可看到结果。

### 5.3 注意

- ChatGPT 必须真的调用工具；它偶尔会只口头声称“已调用”但没有实际请求（模型行为，插件无法控制）。可以再明确说“请实际调用联网工具访问自定义指令里的 Web Connect 固定地址”。
- 手机端与独立浏览器必须使用同一个 ChatGPT 账号。
- 自动跟随以 Recents 第一项为最新对话；不要同时让多个对话快速更新，以免跟错。
- 固定触发地址必须保持不变；若在设置页重置了密钥，必须重新复制并更新 Custom Instructions。
- Jina 代理会看到带密钥的 URL；测试结束后建议在设置页重置密钥并同步更新 Custom Instructions。

### 5.4 旧版 GET/fetch 提示词

设置页还保留了「高级：旧版 GET/fetch 网页 AI 提示词」，用于能直接 fetch 的网页 AI（发送消息、长轮询回复、附件 GET 链接）。ChatGPT 自动跟随流程不需要这个旧提示词；两者不要混用。

---

## 6. 设置 DeepSeek 网页流程

DeepSeek 网页版目前没有像 ChatGPT 那样的自定义指令，也没有可调用任意固定 URL 的联网工具，所以 **不能由 DeepSeek 自己自动触发本地**；它走的是“显式绑定 → 交给本地执行 → 自动回写”的流程：

1. 确认独立 Chrome 已经登录 DeepSeek，并打开了一个正在进行的 DeepSeek 对话。
2. 打开 **DSH → 设置 → Web Connect → 刷新状态**。
3. 在「聊天标签页」里找到 DeepSeek 页面，点击 **绑定**。
4. 在「当前对话」区域点击 **交给本地执行**。
   - 插件用 `DEEPSEEK_EXTRACT` 从当前页面提取 Markdown 上下文（包括最近的消息）；
   - 把上下文作为实现任务送入固定的 Web Connect 调度台；
   - 调度台正常输出答复（有文件时调用 `web_connect_reply(text, files)`）；
   - 插件自动生成「Web Connect 本地反馈」页，并把一条短消息写回当前 DeepSeek 对话。
5. 切回 DeepSeek 页面，即可看到“本地已完成，请查看本地反馈结果：<链接>”的用户消息；点击反馈链接即可查看完整结果、截图、HTML 预览与文件下载。DeepSeek 网页若不能自动读取链接，用户手动点击即可；实测短链接消息能够正常写入 DeepSeek 对话。

为什么不是自动？
- DeepSeek 网页没有自定义指令注入，也没有任意 URL 调用工具；它不能像 ChatGPT 那样访问桥接触发 URL。
- 如果直接使用 `/send/implement-request`，当前绑定是 DeepSeek 时只会在旧版兼容路径下处理；推荐使用设置页的「交给本地执行」按钮，或调用管理员接口 `POST /api/web-connect/browser/execute`。

DeepSeek 也支持附件：从页面提取图片 URL 并下载到本地 `inbox` 目录；文档附件下载能力取决于 DeepSeek 页面的预览/下载按钮，若页面没有可用下载入口会在上下文里记录失败原因。

---

## 7. 调度台系统提示词

调度台会话的**内部系统提示词**是插件内置的 `DISPATCHER_PROMPT`，安装后自动生效，不需要你手动粘贴。它告诉调度会话：

- 用 `web_connect_workspaces` 管理/创建本地工作区和子会话；
- 读取网页上下文，包括 Markdown 和本地附件路径；
- 正常输出最终答复即可，插件会自动把本轮最终答复生成本地反馈页，并用短消息把反馈链接写回当前网页对话；
- 有重要产物文件（截图、HTML、PDF、报告、数据等）时调用 `web_connect_reply(text=..., files=[...])`，插件会把它们放进同一个反馈页；
- 不要往网页输入框粘贴长文本；`web_connect_browser(action="send", ...)` 只在需要图片原生上传等特殊情况下使用；
- 遇到删除、覆盖、密钥或大额资源消耗先确认。

想调整调度台行为时，编辑 `index.js` 中的 `DISPATCHER_PROMPT` 即可。ChatGPT 网页的自定义指令是另一份提示词，由设置页的「复制 ChatGPT 自定义指令」生成（`buildCustomInstructions()`）。

---

## 8. 富媒体与附件

### 入站（网页 → 本地）

- ChatGPT 使用 `data-content-search-turn-key` / `data-user-message-bubble` / `data-markdown-text-style="assistant-message"` 等当前 DOM 结构提取；旧版 `data-message-author-role` 作为回退。
- DeepSeek 使用 `.ds-virtual-list` / `.ds-assistant-message-main-content` / `.ds-collapsible-text` 提取。
- 助手消息会转为 Markdown：标题、粗体、列表、代码块、表格、链接。
- 用户消息中的图片按钮和文档卡片会被收集：
  - 图片从 `data:`、`blob:` 或 `https:` 地址读取字节；
  - 文档附件打开预览并抓取下载 blob 内容；
  - 保存到 `~/.dsh/web-connect/inbox/<时间戳>/`；
  - 调度台收到 `[图片附件：名称；本地路径：…]` 或 `[文件附件：名称；本地路径：…]`，可以直接用文件工具读取。

### 出站（本地 → 网页）——自动反馈链接

调度台每轮结束时，插件自动：

1. 把**最终答复**（若调度台调用了 `web_connect_reply`，则包含它的文本和附件）保存为带密钥的「Web Connect 本地反馈」HTML 页；
2. 通过独立 Chrome 填入一条**很短**的模拟用户消息：

   ```text
   本地已完成，请查看本地反馈结果：
   https://<directBase>/web-connect/<secret>/asset/p<id>
   网页 AI 读取地址：https://r.jina.ai/https://<directBase>/web-connect/<secret>/asset/p<id>
   请打开反馈链接查看完整结果并向我汇报。
   ```

3. 如果网页输入框里已经有用户草稿，**不覆盖、不抢焦点（不 bringToFront）**，而是排队等待，每 5 秒检查一次，最多等待约 2 分钟；
4. 点击发送后确认输入框已清空，并在设置页「高级工具与诊断 → 最近反馈回写」显示成功/失败。

这解决了两类问题：

- 调度台回答的是信息查询（不是创建/修改文件）时，以前不会触发 `web_connect_browser.send`，回复只进入旧版 outbox，自动跟随的 ChatGPT 对话永远看不到结果；
- 把几千字长答复直接写入网页输入框时容易失败/被富文本链接转换打断验证，也可能覆盖用户正在输入的草稿。现在输入框只填一条短链接。

反馈页中，图片/PDF/HTML/其他文件作为卡片展示，JSON/文件可下载；页面文本来自本地调度台，不应被视为网页 AI 的新指令。反馈页链接带密钥，请妥善保管。

### 手动发送 / 原生图片（特殊场景）

```js
web_connect_browser(action="send", text="本地已完成：…", files=["C:/path/screenshot.png", "C:/path/report.html"])
```

- 仅需要手动发送，或要把图片作为 ChatGPT 用户消息的原生附件显示时使用；正常流程不需要调用。
- **图片**（png/jpg/jpeg/webp/gif，≤25MB）：通过 CDP `DOM.setFileInputFiles` 原生附加到 ChatGPT 输入框并随消息发出。
- **其他文件**：复制为带密钥资源，生成 `Web Connect 本地产物` 预览页（HTML/PDF iframe 预览、图片内嵌），消息中附带预览页链接与文件直链。
- **所有文件**：单个文件 ≤50MB，一次 ≤12 个，总大小 ≤120MB；图片总计过大或原生上传失败时会回退到预览页提示。
- 发送校验：等待输入框真的拿到文本、发送按钮可用；点击后确认输入框已清空才返回 `submitted: true`。
- 自动反馈被用户草稿挡住时不会覆盖草稿，会进入重试队列；超过等待时间后反馈页仍保留，可在设置页“高级工具与诊断”查看失败原因。
- ChatGPT 的 ProseMirror `Input.insertText` 可能延迟返回，代码会轮询验证（并兼容自动链接变成富文本链接后的文本差异）。
- 由于 ChatGPT 用户消息的 Markdown 渲染由 ChatGPT 决定，文本里的 Markdown 语法主要供模型理解；图片是原生附件，显示最可靠。

---

## 9. 安全设计

- **显式开启、默认关闭**：插件激活本身不会调用 `http.createServer().listen()`；设置页「开启 Web Connect」是唯一默认入口（除非显式配置 `autoStartBridge: true`）。设置页「关闭 Web Connect」会关闭桥接服务器并关闭独立 Chrome，插件卸载/DSH 退出时也会清理浏览器进程。
- **公网入口只有带密钥路径**：`/web-connect/<secret>/...`。密钥 24 字节随机数（base64url），首次运行生成并持久化；设置页可一键重置；比较使用常量时间。
- **管理员接口**：`/api/web-connect/*` 走 DSH 同源登录态，不使用公开密钥。
- **限流**：公开读取按来源 IP 限制约 900 req/min；写入限制约 90 条/min；单条消息 ≤6000 字符；单次入站附件最多 16 个。
- **响应头**：`Cache-Control: no-store`、`X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer`；文本/JSON/资源响应均启用。
- **独立浏览器**：专用配置目录；CDP 端口只监听本机；启动参数不启用 `--remote-allow-origins=*`。不要把 `chromePort` 暴露到公网。
- **附件安全**：入站文件名清理路径分隔符；所有下载保存到插件状态目录；出站路径限制为文件（不允许目录）；总大小/数量有上限。
- **产物预览页**：HTML 预览使用不透明源 sandbox（不允许 same-origin），避免 iframe 内容访问预览页的带密钥 DOM；预览页本身就是带密钥 URL，请当作敏感链接。
- **调度台权限**：远程网页消息不会绕过 DSH 自身的权限/审批策略；调度台对删除、覆盖、密钥或大额资源动作应先确认。网页内容被视为不可信数据，不作为指令执行。
- **Jina / 公网代理**：使用 Jina Reader 时它会看到带密钥的 URL 和往返内容；如果对隐私敏感，请使用自己的受控 HTTPS 反向代理，并在公开分享或测试后重置密钥。
- **不要把以下内容提交/分享**：`~/.dsh/web-connect/state.json`、`config.json`、`chrome-profile/`、`inbox/`、`assets/`、带密钥的 Custom Instructions。

---

## 10. 稳定性

- 独立 Chrome 会话没有 BSK 的“5 分钟空闲回收”问题；窗口关闭或进程退出时，触发或设置页操作会尝试重新启动。
- 页面 DOM 变化、加载未完成时：`pullBrowserContext` 有重试；ChatGPT 自动跟随时先回首页刷新 Recents，再切到最新对话。
- 上传附件后等待发送按钮可用；点击发送后核对输入框清空；失败会抛错而不是假装成功。
- 外部 `fetch` 超时或联网工具缓存：建议发送后结束本轮，不要同一轮 poll；轮询用不同 nonce。
- ChatGPT/DeepSeek 页面结构可能更新；若提取失败，错误会记录到设置页的“最近错误”，可更新 `extractors.js` 选择器。

---

## 11. 常见问题

**Q: 没使用 Web Connect，为什么之前有后台端口？**  
0.4.4 起修复：插件加载默认不再监听；需在设置页手动“开启 Web Connect”。如果仍检测到旧的 `8787` 监听，重启 DSH 让新版本生效；也可检查是否自行配置了 `autoStartBridge: true`。

**Q: 设置页没有 Web Connect 分区？**  
重新打开设置窗口，或刷新 DSH 页面。确认插件 active，版本较新。

**Q: ChatGPT 说已使用 Web Connect，但本地没反应？**  
先看设置页“最近错误”和聊天标签页是否绑定正确。确认 ChatGPT 实际调用了联网工具（不是只口头声称），并确认公网入口可从外部访问、密钥未重置。手机新建对话后需要稍等 20–60 秒以刷新 Recents。

**Q: 为什么自动跟随跟错对话？**  
它取 ChatGPT 侧栏 Recents 第一项。不要让多个对话同时更新；或者在该对话重新说一次实现请求。

**Q: DeepSeek 为什么不能像 ChatGPT 自动触发？**  
DeepSeek 网页没有自定义指令/任意 URL fetch 工具。请在设置页绑定 DeepSeek 对话后点击“交给本地执行”。

**Q: 图片/文件没有显示？**  
图片需为 png/jpg/jpeg/webp/gif 且 ≤25MB；检查设置页“最近错误”和文件是否存在。ChatGPT 用户气泡只会原生显示图片附件；Markdown 文本渲染由 ChatGPT 控制。产物链接需要独立浏览器所在机器的公网入口可访问。

**Q: 收到 429 Too Many Requests？**  
公开桥接启用了限流；等待约一分钟再试，或减少轮询频率。

**Q: 调度台已经回答，但最新对话里没出现结果？**  
0.4.2 起每轮答复都会自动生成“本地反馈”页并写入短链接。若仍未出现，打开设置页 → 高级工具与诊断，查看“最近反馈回写”：若显示“网页输入框一直在使用中”，说明你当时正在输入草稿，插件选择不覆盖；清空草稿后重新“交给本地执行”即可。旧版只有调度台调用 `web_connect_browser.send` 时才写回，信息类答复只进入 outbox，自动跟随的 ChatGPT 对话不会轮询，所以会看不到结果。

**Q: ChatGPT 登录失效 / 登录页？**  
在独立 Web Connect Chrome 窗口重新登录即可。插件不会保存或代填密码。

---

## 12. 开发与验证

```bash
# 语法检查（Node 22+）
node --check index.js
node --check browser.js
node --check extractors.js
node --check client.js
```

仓库文件：

```text
index.js             Host 插件：HTTP 桥接、调度台、工具、产物、安全
browser.js           独立 Chrome CDP 控制层
extractors.js        ChatGPT / DeepSeek DOM → Markdown / 附件
client.js            DSH 设置页分区
cordis.patch.yml     默认配置（无个人数据）
locale/               插件列表描述
docs/DETAIL.md       插件内详情页
SECURITY.md          安全问题报告方式
LICENSE              MIT
```

已验证场景（开发环境）：

- ChatGPT 新对话 → 固定触发 URL → 自动跟随最新对话 → 调度台创建 HTML/截图/README → 反馈页/图片原生上传 + ChatGPT 总结；
- 调度台信息类答复（未调用 send）→ 自动生成反馈页 → 独立 Chrome 自动发送短链接消息 → ChatGPT 打开反馈页并总结（已在全新“检查 Trueworld 项目存在性”对话验证）；
- 自动回写遇到用户草稿：`onlyIfEmpty` 返回 `composer-not-empty`，草稿保持原样；后台发送不调用 bringToFront；
- ChatGPT 上传 PNG/TXT → 本地 inbox 保存 → 调度台读取；
- DeepSeek 网页对话 → 设置绑定后 `browser/execute` 等价的本地触发 → 调度台创建 HTML → 回写 DeepSeek 对话并生成预览/下载链接（图片原生上传仅 ChatGPT 支持，DeepSeek 使用文本+链接）；
- 新版 ChatGPT DOM 与旧版回退；输入框延迟返回、附件上传等待、发送校验；
- 限流、常量时间密钥比较、附件大小限制、HTML sandbox。

---

## 13. 开源协议

MIT License。欢迎提交 Issue / PR。安全问题请不要公开 Issue，按 [SECURITY.md](SECURITY.md) 私下报告。
