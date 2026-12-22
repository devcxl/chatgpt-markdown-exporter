# 技术方案：页内导出入口挂回工具栏（锚点链 + 自动重挂）

- 状态：已实现
- 关联 ADR：`docs/adr/2026-12-19-inline-entry-toolbar-mount.md`
- 取代：`docs/dev/specs/inline-entry-floating-button.md`
- 涉及模块：`src/entrypoints/chatgpt.content/current-export-button.ts`、`current-export-button.test.ts`

## 1. 目标

页内「导出当前对话」按钮不再永久固定在右下角浮层，而是优先挂到会话页右上角「分享」按钮左侧（与原生工具栏图标按钮同款）；锚点失效时按级别降级，最差回到固定浮层。页面结构变化时自动重挂/移除。

## 2. 真机观测（2026-12-19，Chromium 159）

| 项 | 结果 |
|---|---|
| `[data-app-shell-header-obstacle]`、`#conversation-header-actions` | 仍为 0（旧锚点未恢复） |
| `[data-chat-share-button]` | 会话页 1 个（可见）；首页 / 项目页 / 空新聊天页 0 个 |
| `[data-app-shell-main-titlebar]` | 首页、项目页、会话页都有；SPA 后 DOM 有 3 个副本（2 个 0×0 隐藏） |
| 分享按钮位置 | 位于 `[data-app-shell-main-titlebar] .ms-auto` → `gap-toolbar-action` 按钮组内，36×36 圆形图标 |
| 切会话 | 标题栏容器保留，分享按钮节点重建；旧页面副本变 0×0 保留在 DOM |
| 窄屏 | 400px 视口下标题栏、分享按钮仍可见 |
| 右下角浮层 | 1280 视口下与 composer 右侧「听写 / 语音」按钮重叠 |

## 3. 实现

### 3.1 锚点链

```ts
resolveMountTarget():
  1. findVisible('[data-chat-share-button]')?.parentElement
     → { mode: 'toolbar', parent: 按钮组, before: 分享按钮 }
  2. 若 getChatIdFromUrl() 为空 → { mode: 'none' }   // 首页 / 项目页 / 空新聊天页
  3. findVisible('[data-app-shell-main-titlebar] .ms-auto')
     → { mode: 'toolbar', parent: 按钮带, before: null }  // 追加到末尾
  4. → { mode: 'floating' }  // body 右下角兜底
```

- 可见性：`getBoundingClientRect()` 宽高都 > 0（0×0 隐藏副本不算可见）
- `reconcile()`：获取/创建按钮 → 按目标设置 `data-cgpt-mount` → 已就位不动，否则 `insertBefore` / `appendChild` / `remove`
- 按钮创建一次，监听 `click`，`isTrusted` 为 true 时才调用当前导出回调

### 3.2 自动重挂

- `MutationObserver` 观察 `document.body`（`childList + subtree`）
- 回调只调度 rAF（无 rAF 时 setTimeout 兜底），`reconcile()` 幂等：已就位时不写 DOM，不会自激
- 清理函数（`mountCurrentExportButton` 返回值）断开观察器并清空回调

### 3.3 样式（自包含，两套模式）

- 基础：`inline-flex`、`pointer-events: auto`、`font-family: inherit`
- `[data-cgpt-mount="toolbar"]`：36×36、`border-radius: 9999px`、透明底、hover `--color-secondary-ghost-hover`（fallback 中性灰）、隐藏 `[data-cgpt-export-label]`
- `[data-cgpt-mount="floating"]`：沿用原浮层样式（`position: fixed; right/bottom: 16px`、白色底、阴影、`@media (max-width: 639px)` 隐藏）
- `:focus-visible` 沿用 outline；颜色优先取宿主 CSS 变量并带 fallback

## 4. 测试

`current-export-button.test.ts` 覆盖：

| 用例 | 断言 |
|---|---|
| 会话页主锚点 | 按钮在分享按钮父组内、紧邻分享之前、`data-cgpt-mount="toolbar"` |
| 可访问名称 | `aria-label` / `title` 非空，含文字标签与图标 |
| 幂等 | 多次挂载只有一个按钮、一份样式、一个观察器 |
| 隐藏副本 | 0×0 的分享按钮/按钮带被跳过，选择可见锚点 |
| 降级 1 | 无分享按钮时挂到可见 `.ms-auto` 末尾 |
| 降级 2 | 无锚点时挂 body 浮层，CSS 含两种模式与 `position: fixed` |
| 非会话页 | 首页不显示按钮 |
| SPA 切换 | `/` → 会话页自动挂载；锚点重建自动迁移；切回 `/` 自动移除 |
| 样式自愈 | style 节点被清掉后重新挂载补注入 |
| rAF 缺失 | setTimeout 兜底仍能重挂 |
| 点击语义 | 可信点击触发回调、不可信点击忽略、重复挂载不重复监听 |
| 清理 | 清理后观察器停止工作 |

## 5. 边界与风险

| 场景 | 处理 |
|---|---|
| 分享页 `/share/*` | `getChatIdFromUrl()` 可识别为会话页；有分享按钮走主锚点，否则标题栏/浮层 |
| 新聊天发送第一条消息后 | URL 变 `/c/...`、分享按钮出现 → 观察器自动挂载 |
| 右下角被宿主控件占用 | 只在浮层兜底模式出现；工具栏模式不受影响 |
| 宿主重建按钮组容器 | 观察器 rAF 后自动重挂至新容器 |
| 多副本隐藏标题栏 | 所有锚点查询均过滤 0×0 元素 |
| 移动端窄屏 | 工具栏图标不隐藏（400px 实测可容纳）；浮层模式沿用隐藏 |

## 6. 运维：每日巡检

用 OpenCode 内置 automation 每天凌晨 04:30（Asia/Shanghai）启动一个 `developer` 子智能体做真机检查：

- 启动/复用 headless Chromium（加载 `dist/chrome-mv3`，使用本机 Chromium profile 的登录态）
- 打开真实会话页，核对按钮挂载层级、位置、可见性、与 composer 无重叠
- 若锚点或位置异常：更新锚点/样式并跑 `pnpm typecheck && pnpm lint && pnpm test`；无法确定时输出诊断供人工处理
- 修复后自动 `git commit`（只提交本次巡检产生的改动，Conventional Commits 格式），不 push、不打 tag、不发版
