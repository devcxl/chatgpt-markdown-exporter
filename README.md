<div align="center">

# ChatGPT Markdown Exporter

<img src="public/icons/icon-128.png" width="128" height="128" />

> English: [README.en.md](./README.en.md)

[![CI](https://github.com/devcxl/chatgpt-markdown-exporter/actions/workflows/ci.yml/badge.svg)](https://github.com/devcxl/chatgpt-markdown-exporter/actions/workflows/ci.yml)
[![Version](https://img.shields.io/github/package-json/v/devcxl/chatgpt-markdown-exporter)](https://github.com/devcxl/chatgpt-markdown-exporter/releases)
[![License](https://img.shields.io/github/license/devcxl/chatgpt-markdown-exporter)](./LICENSE)
[![Chrome Web Store](https://img.shields.io/badge/Chrome-Web%20Store-blue?logo=googlechrome)](https://chromewebstore.google.com/detail/chatgpt-markdown-exporter/dmgehjjgabifepdkoilhaokaojohfbpm)
[![Firefox Add-on](https://img.shields.io/badge/Firefox-Add--on-orange?logo=firefoxbrowser)](https://addons.mozilla.org/zh-CN/firefox/addon/chatgpt-markdown-exporter1/)

浏览器扩展：将 ChatGPT 对话导出为 Markdown 文件。支持 Chrome 和 Firefox。

</div>

## 功能

- 一键导出当前 ChatGPT 对话
- 支持批量导出多段对话
- 支持按 ChatGPT Project 整包导出（ZIP 内按项目分目录，frontmatter 记录项目名与 id）
- 可选把每条消息渲染为围栏代码块（适合需要「消息块更醒目」的阅读场景）
- 通过 ChatGPT 后端 API 获取数据，而非脆弱地抓取 DOM
- 保留 User / Assistant 角色标注
- 保留代码块、数学公式
- 保留多模态内容（图片、音频）占位符
- 保留网页引用链接
- 支持分享页导出
- Manifest V3，兼容 Chrome 和 Firefox

## 安装

**Chrome Web Store：** [点击安装](https://chromewebstore.google.com/detail/chatgpt-markdown-exporter/dmgehjjgabifepdkoilhaokaojohfbpm)

<a href="https://chromewebstore.google.com/detail/chatgpt-markdown-exporter/dmgehjjgabifepdkoilhaokaojohfbpm"><img src="https://storage.googleapis.com/web-dev-uploads/image/WlD8wC6g8khYWPJUsQceQkhXSlv1/iNEddTyWiMfLSwFD6qGq.png" height="60" alt="Chrome Web Store"></a>

### Chrome / Edge / Arc 等 Chromium 浏览器

1. 从 [Releases](https://github.com/devcxl/chatgpt-markdown-exporter/releases) 下载 `*-chrome.zip`
2. 解压到本地目录
3. 打开 `chrome://extensions`，开启「开发者模式」
4. 点击「加载已解压的扩展程序」，选择解压后的目录

### Firefox

**已上架 Firefox Add-ons：** [点击安装](https://addons.mozilla.org/zh-CN/firefox/addon/chatgpt-markdown-exporter1/)

<a href="https://addons.mozilla.org/zh-CN/firefox/addon/chatgpt-markdown-exporter1/"><img src="https://extensionworkshop.com/assets/img/documentation/publish/get-the-addon-178x60px.png" height="60" alt="Get the addon"></a>

或从 [Releases](https://github.com/devcxl/chatgpt-markdown-exporter/releases) 下载 `*-firefox.zip` 手动安装：

1. 解压到本地目录
2. 打开 `about:debugging#/runtime/this-firefox`
3. 点击「临时载入附加组件」，选择解压目录中的 `manifest.json`

## 使用

1. 打开 [chatgpt.com](https://chatgpt.com)
2. 在会话页点击右上角分享按钮旁的 **下载图标（导出当前会话 Markdown）** 即可导出当前对话（锚点失效时会自动降级为右下角「导出」浮动按钮），或点击扩展图标打开批量导出面板
3. 批量面板里可以勾选多个会话，也可以在顶部下拉里选一个 **项目**，一键导出整个项目
4. 只有单个会话且不含图片等附件时，直接下载 `.md` 文件；包含附件、一次导出多个会话或项目时打包为 `.zip`
5. 导出的 `.md` 文件可直接用任何 Markdown 编辑器或笔记应用（Obsidian、Notion、Typora 等）打开

## 技术架构

```
src/
├── background.ts         # Service Worker：消息路由、下载、Tab 管理
├── content/              # Content Script：注入 ChatGPT 页面
│   ├── index.ts          #   入口：挂载按钮、分发消息
│   ├── api.ts            #   调用 ChatGPT 后端 API（/backend-api/...）
│   ├── process-conversation.ts  #   原始数据 → 结构化 Conversation
│   ├── current-export-button.ts #   页面顶部「导出」按钮
│   └── panel.ts          #   批量导出悬浮面板
├── popup/                # 扩展弹窗 UI
│   └── index.ts          #   会话列表、全选、批量导出触发
├── markdown/             # 结构化数据 → Markdown 字符串
│   └── conversation-to-markdown.ts
├── shared/               # 跨 context 共享工具
│   ├── messages.ts       #   消息类型定义
│   └── files.ts          #   文件名构建 / 去重
└── types.d.ts            # Chrome/Firefox 扩展 API 类型声明
```

**核心流程**：Content Script 通过 `fetch` 调用 ChatGPT 的后端 API（`/backend-api/conversation/{id}`）获取原始对话数据，经 `process-conversation` 转为结构化模型，再由 `conversation-to-markdown` 渲染为 Markdown 字符串，最终通过 Service Worker 的 `downloads.download()` 写入文件。

## 开发

```bash
# 安装依赖
pnpm install

# 开发模式（文件变更自动构建）
pnpm dev

# 构建 Chrome：解包目录 + .zip 包
pnpm build

# 构建 Firefox：解包目录 + .zip + 源码包
pnpm build:firefox

# 同时构建 Chrome + Firefox
pnpm build:all

# 类型检查
pnpm typecheck

# 代码检查
pnpm lint

# 自动修复
pnpm lint:fix

# 单元测试（含覆盖率阈值检查）
pnpm test
pnpm test:coverage
```

### 加载到 Chrome

1. 打开 `chrome://extensions`
2. 开启「开发者模式」
3. 点击「加载已解压的扩展程序」
4. 选择 `dist/chrome-mv3` 目录

### 加载到 Firefox

1. 打开 `about:debugging#/runtime/this-firefox`
2. 点击「临时载入附加组件」
3. 选择 `dist/firefox-mv3/manifest.json`

## License

MIT

本项目灵感来源于 [pionxzh/chatgpt-exporter](https://github.com/pionxzh/chatgpt-exporter)。
