# 本地对话 · Ollama Chat

![CI](https://github.com/YuhanYan2000/ollama-chat/actions/workflows/ci.yml/badge.svg)

一个为本机 Ollama 模型做的 Relay 风格图形对话界面。模型推理只在本机进行，对话历史也只保存在这台电脑的 SQLite 数据库里。

这个 GitHub 仓库保存应用源码、测试和设计资料。模型、聊天数据库、依赖目录和构建产物都不会入库：GitHub 只托管代码，不会把你的模型或聊天记录上传到云端。

## 预览

默认的浅色澄蓝主题与深色澄蓝主题（1440×900，示例对话）：

![浅色主题](docs/preview-light.png)

![深色主题](docs/preview-dark.png)

窄窗口（390×844）：![窄窗口预览](docs/preview-mobile.png)

Relay 的设计来源、完整令牌与离线预览在 [docs/design](docs/design/README.md)。实际客户端默认使用**浅色 + 澄蓝 `#3666FA`**；右上角的色点可切换澄蓝、余烬、松石、鸢尾四套强调色，月亮 / 太阳按钮切换深浅模式，选择会记在本机浏览器中。

## 快速开始

### 从源码运行

需要 Node.js 25 或更高版本、pnpm 10，以及另行安装并启动的 Ollama。用 `ollama list` 查看本机已有的模型；应用默认连接 `http://127.0.0.1:11434`。

```powershell
git clone https://github.com/YuhanYan2000/ollama-chat.git
cd ollama-chat
pnpm install
pnpm build
pnpm start
```

启动后在浏览器访问 <http://127.0.0.1:3210/>。首次使用模型时会有明显的加载等待。Ollama 没有启动时界面仍可打开并浏览历史，但输入区会禁用，顶部会显示离线提示和重试按钮。

### Windows 便携启动器（可选）

[windows](windows/) 目录保留了当前 Windows 便携版使用的 C# 启动器源码和构建脚本。它面向“启动器与 `ollama-chat`、`apps`、`models` 同级”的发行目录：启动器会复用已运行的服务，按需在后台启动便携版 Ollama 和聊天服务，并优先用 Edge 或 Chrome 独立窗口显示。编译时将 `Ollama-Chat.exe` 输出到 `ollama-chat` 的上一级目录；修改源码后在项目目录运行 `.\windows\Build.ps1` 即可重新编译。

从 GitHub 克隆源码时不需要这个启动器。仓库不包含 Ollama 可执行文件、模型或便携运行时的其余文件；它们需要另外准备。聊天记录保存在 `ollama-chat/data/chat.sqlite`，该目录已排除在 Git 之外。

## 第一版能做什么

- 发现本机 Ollama 已安装的模型；优先使用 `qwen4:35b-a3b-q4_K_M`，否则使用上次选中的模型或最近修改的模型。
- 新建对话、自动标题、浏览器刷新/重启后恢复历史、改名、删除。
- 逐段流式回复、停止生成、保留已生成的部分并标注「已停止生成」。
- 对最后一条回复「重新生成」，失败或中断后也可重试。
- 安全渲染 Markdown：标题、列表、表格、引用、链接、代码高亮与代码复制；模型输出中的原始 HTML 和内联事件会被清洗。
- Relay 界面：左侧提示符标记用户提问、模型回答连续排版，代码块带语言标签、语法高亮、行号和复制按钮；窄窗口下侧栏收为抽屉。
- 浅色 / 深色主题与四套强调色可随时切换；默认浅色 + 澄蓝 `#3666FA`。侧栏可按标题搜索对话。
- 图片消息：在输入框里直接 `Ctrl+V` 粘贴截图，也可用输入栏的图片按钮选择，或把图片拖到输入框。发送前显示缩略图、可移除；发送后图片显示在用户消息里并可点击放大。图片会随消息保存并在后续追问、重新生成时继续发送给支持 vision 的模型。
- Ollama 离线、没有模型、模型缺失、生成失败、上下文不足等状态的明确提示。
- 4096 上下文保护：保留整轮对话（不会只留下孤立回答），自动省略更早的轮次，并在回答上方显示省略了几条消息。

图片格式支持 PNG、JPEG、WebP 和 GIF：每条消息最多 4 张，单张不超过 8 MB、合计不超过 20 MB。图片也会占用模型上下文，当前 4096 上下文中一张大截图通常合适，多张高分辨率大图可能被预算拒绝并提示；暂不做自动压缩/缩放。思考过程展示、工具调用、联网、模型下载/删除、消息编辑、全文搜索和导入导出仍留给后续版本。

## 重启本地服务

左上角「本地对话」右侧的刷新按钮会重启 3210 上的本地对话 Node 服务（不重启 Ollama，也不影响数据库）。点击后按钮旋转，页面会在新服务就绪后自动刷新，当前会话和历史继续保留；尚未发送的草稿/待发送图片会被清空，正在生成的回复会标记为已中断。若新服务未在约 20 秒内恢复，界面会提示重新打开 `Ollama-Chat.exe`。

## 配置

通过环境变量调整，均有合适默认值：

| 变量 | 默认值 | 说明 |
|---|---|---|
| `OLLAMA_CHAT_PORT` | `3210` | 对话服务的端口；始终只绑定 `127.0.0.1` |
| `OLLAMA_CHAT_OLLAMA_URL` | `http://127.0.0.1:11434` | 仅服务端使用的 Ollama 地址 |
| `OLLAMA_CHAT_DATA_DIR` | `ollama-chat/data` | SQLite 数据目录 |
| `OLLAMA_CHAT_CONTEXT_TOKENS` | `4096` | 与 `Start-Ollama.cmd` 中的 `OLLAMA_CONTEXT_LENGTH` 保持一致；改变后者时同步修改此值 |

对话数据在 `ollama-chat/data/chat.sqlite`。停止服务后备份该文件即可保存历史；删除它则清空对话。

## 开发与验证

```powershell
pnpm dev         # Vite(5173) + API(3210)，/api 代理到后端
pnpm typecheck   # vue-tsc
pnpm test        # Vitest：单元 + 假 Ollama 集成测试
pnpm build       # 生产构建到 dist/
```

测试不依赖真实模型：`tests/api.test.ts` 启动一个假的 Ollama 服务，覆盖流式回复、404、流中途错误、离线、停止与上游取消、重新生成、单任务锁、上下文裁剪、图片消息、一键重启、CSRF/Origin/Content-Type 等；`tests/db.test.ts` 覆盖 SQLite v1→v2 图片字段迁移；`tests/markdown.test.ts` 与 `tests/relay.test.ts` 覆盖代码行号、高亮跨行、代码复制文本以及 Relay 主题默认值和持久化；`tests/images.test.ts` 覆盖图片魔数校验。真实模型仅用于最终的短请求与视觉冒烟。当前 8 个测试文件共 46 项测试。

## 实现说明

- 前端：Vue 3 + TypeScript + Vite；沿用 Relay 的 335 个设计令牌（`docs/design/relay.css`）并在 `src/styles/relay-app.css` 中补充实际聊天组件与澄蓝强调色；`markdown-it`（禁用 HTML）+ DOMPurify + highlight.js；不加载外部字体或 CDN。
- 后端：Node.js 25 + Fastify，静态托管 `dist/` 并代理本地 Ollama；`node:sqlite` 保存会话和消息（Node 25 会打印一条 SQLite 实验性警告，功能正常）。
- 与 Ollama 通信：`GET /api/version`、`GET /api/tags`、`POST /api/chat`（`stream: true`、`think: false`、显式 `num_ctx` / `num_predict`）。浏览器不直接访问 Ollama，只访问同源的 `/api/*`。
- 流式协议：后端把上游 NDJSON 归一为 `start` / `delta` / `done` / `error` 事件。即使 Ollama 已开始输出后才出错，也会保留部分内容并把助手消息标成 `error`。
- 取消：浏览器停顿时通过 `AbortController` 断开上游，并把已写出的内容持久化为 `stopped`；服务重启时遗留的 `streaming` 消息会改为 `interrupted`。
- 并发：服务端全局同时只允许一个生成任务（与 `OLLAMA_NUM_PARALLEL=1` 一致）；其他窗口尝试发送会收到 409。生成期间界面会锁定会话切换和模型切换。
- 图片与重启：图片以 base64 存在 `messages.images_json`（SQLite v2 迁移，旧消息保留为空数组），服务端校验格式魔数、大小、尺寸并在发送前计入上下文预算；Ollama 收到 `images: [base64...]`。`POST /api/service/restart` 会在响应后派生一个等待旧 PID 退出的新 Node 进程，`/api/status` 的 `instanceId` 用来确认新实例已就绪。
- 访问保护：只监听环回地址并校验 Host，写请求校验 Origin（若提供）并要求 JSON Content-Type；不使用通配 CORS；响应带 CSP、`nosniff`、`no-referrer`、`X-Frame-Options: DENY`。

## 目录

```
ollama-chat/
  src/                 Vue 界面与浏览器端状态
    components/        侧栏、模型选择、消息、Markdown、输入区、确认框
    lib/               API 客户端、NDJSON 解码、Markdown 渲染、格式化
    styles/main.css    基础布局与旧版兼容样式
    styles/relay-app.css  Relay 组件映射与澄蓝 #3666FA 默认配色
    store.ts           会话/流式/模型/主题状态
  docs/design/         Relay 令牌、离线预览与设计说明
  windows/             Windows 便携启动器源码与构建脚本（可选）
  server/              Fastify API、SQLite、Ollama 客户端、上下文预算
  shared/types.ts      前后端共享类型
  tests/               Vitest 单元与集成测试
  data/                运行后生成的 SQLite（已 gitignore）
  dist/                构建产物
  .github/workflows/    GitHub Actions 持续集成
```
