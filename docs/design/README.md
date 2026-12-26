# Relay · 本地对话

双击 `index.html`。右上角三个色点切换强调色，太阳或月亮切换深浅，Tokens 打开变量表。点击一行可复制 CSS 引用。导出按钮输出当前选中的完整主题，即使列表正在筛选也会导出全部变量。

这是离线设计样例。会话、模型名和速度均为示例，输入只在当前页显示。左侧可切换代码、普通文本和列表，Ctrl + K 打开空白页。在空白输入框输入 / 可查看示例指令。

## 设计选择

让用户输入沿左侧提示符对齐，模型回复保持连续阅读，代码块单独滚动。中文用系统无衬线体，模型名、代码和速度用等宽体。侧栏宽 256px，对话最大宽度 800px，正文 16px，代码 14px。强调色用于识别当前操作，错误、连接状态、语法色独立定义。

| 配色 | 深色强调 | 浅色强调 | 固定预览链接后缀 |
| --- | --- | --- | --- |
| 余烬 | #FF906B | #BC4927 | `#dark-ember` 或 `#light-ember` |
| 松石 | #54D6BE | #00766E | `#dark-lake` 或 `#light-lake` |
| 鸢尾 | #AC9BFF | #604BC6 | `#dark-iris` 或 `#light-iris` |

## 复用设计变量

`system.js` 维护全套值和引用。更改配色时编辑 palettes 中的基础色。每组依次对应默认强调、悬停、淡背景、淡背景上的文字、强调按钮上的文字。roles 的每对色值依次为浅色、深色。

- 基础层包含色值、字号、字体、字重、间距、圆角、边线、图标、控件尺寸、断点、动效和层级。
- 语义层包含文字、背景、交互、焦点、状态、编辑器语法、排版、布局与阴影。
- 组件层定义历史记录、用户消息、模型回复、思考、工具调用、代码、差异、输入框、弹窗、菜单和通知等状态。示例页面展示其中的常用组件。
- `relay.tokens.json` 是默认深色余烬的 DTCG 格式快照。其他组合可通过预览页导出。变量名中的路径用点分隔，CSS 使用 --r- 前缀和短横线。

## 接入现有 Vue 项目

在 `src/main.ts` 的主样式导入后加入下面一行即可载入可选皮肤。现有的深浅色开关继续由应用管理。

```ts
import '../docs/design/vue.css'
```

在 `initTheme()` 后设置根元素属性。切换配色只需要改第二行。

```ts
document.documentElement.dataset.design = 'relay'
document.documentElement.dataset.palette = 'ember' // ember / lake / iris
```

删除根元素的 `data-design` 属性可恢复原来的主题。Vue 适配层沿用现有组件结构，预览中的像素头像、搜索、命令菜单与代码行号属于独立示例。仅需要变量时可以单独引入 `relay.css`。预览页导出的单主题 CSS 直接作用于 `:root`。

在项目根目录运行 `node docs/design/build.mjs` 更新 CSS 与默认 JSON，检查引用链和关键文字对比度。运行 `node docs/design/check.mjs` 检查应用与预览的变量覆盖和交互。

## 参考

- [Claude Code 交互模式](https://code.claude.com/docs/en/interactive-mode)
- [OpenCode 主题](https://opencode.ai/docs/themes/)
- [Design Tokens Community Group 2025.10](https://www.designtokens.org/tr/2025.10/format/)

## 接入实际 Ollama 聊天客户端（0.2.0）

实际客户端已经接入 Relay：`src/main.ts` 在主样式后加载 `docs/design/vue.css` 与 `src/styles/relay-app.css`，根元素默认带有 `data-design="relay"`、`data-theme="light"`、`data-palette="blue"`。应用层新增了第四套强调色**澄蓝**：浅色为 `#3666FA`（默认），深色为 `#7E9EFF`，其余令牌轮换、默认值和按钮文字对比度见 `src/styles/relay-app.css` 顶部。右上角色点可切换澄蓝 / 余烬 / 松石 / 鸢尾，深浅切换和配色选择保存在本机浏览器。`docs/design` 的离线预览仍保留原三套配色与六种组合，不受应用层新增配色影响。

应用层的组件映射还包括：输入框内的模型选择与提示符、侧栏标题搜索与连接状态、用户提示符、带行号的代码块、模型作者行与操作图标。离线预览里的像素头像、示例会话与 Tokens 检查器仍保留为设计示例。
