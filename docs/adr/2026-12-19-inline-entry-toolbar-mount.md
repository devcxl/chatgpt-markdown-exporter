# ADR：页内导出入口挂回工具栏（锚点链 + 自动重挂）

- 日期：2026-12-19
- 状态：已接受
- 取代：`docs/adr/2026-11-24-inline-entry-floating-button.md`（D1 / D3 部分）
- 关联方案：`docs/dev/specs/inline-entry-toolbar-mount.md`

## 背景

2026-11-24 的 ADR 因为两代锚点同时失效，把页内导出按钮改成了永久 `fixed` 浮层（右下角 16px），并删除了寄宿策略与观察器。当时的前提是「ChatGPT 头部没有稳定信号，追新锚点只是把下一次失效推后」。

2026-12-19 真机复查（Chromium 159，`chatgpt.com/c/...` 与项目会话页）发现前提变了：

1. **右下角浮层确实与 composer 重叠**：1280 视口下压在 composer 右侧的「听写 / 语音」按钮上——「右下角空闲」这个假设不成立。
2. **页面出现了新的语义锚点**：
   - `button[data-chat-share-button]`（会话页的分享按钮，功能语义属性，与界面语言无关）
   - `header[data-app-shell-titlebar]` / `[data-app-shell-main-titlebar]`（首页、项目页、会话页都有）
   - 分享按钮位于 `[data-app-shell-main-titlebar] .ms-auto` 右侧按钮带的 `gap-toolbar-action` 按钮组内
3. **SPA 导航会保留多个 0×0 的旧标题栏副本**：`header[data-app-shell-titlebar]` 与 `[data-app-shell-main-titlebar]` 各有 3 个，只有 1 个可见；切换会话时分享按钮节点会重建，标题栏容器保留。
4. **首页 / 项目页 / 空的新聊天页没有 `[data-chat-share-button]`**；会话建立（URL 变 `/c/...` 或项目会话路径）后才出现。
5. 侧栏收起、400px 窄视口下标题栏和分享按钮仍然存在。

结论：**不存在对外承诺的稳定锚点**——`data-*` 属性是 ChatGPT 的内部实现，两个月内已经换过一代（`data-app-shell-header-obstacle` → `data-app-shell-titlebar`）。要解决的不是「找一个更稳的选择器」，而是「锚点链 + 自动重挂 + 永不消失的兜底」这套机制。

## 决策

### D1：主锚点是分享按钮左侧，逐级降级

| 层级 | 锚点 | 位置 |
|---|---|---|
| 主 | 可见的 `[data-chat-share-button]` 的直接父容器 | 分享按钮前的按钮组内（`insertBefore(btn, shareBtn)`） |
| 降级 1 | 可见的 `[data-app-shell-main-titlebar] .ms-auto` 按钮带末尾 | 标题栏右侧按钮带最右（仅会话页使用） |
| 降级 2 | `document.body` | 右下角 `fixed` 浮层（保留现有兜底形态） |

- 只在会话页显示（`getChatIdFromUrl()` 可解析出会话 ID）；首页、项目页、空的新聊天页不显示按钮。
- 主锚点不看 URL 直接生效（有分享按钮基本就是会话页）。
- 所有查询都过滤可见性：`getBoundingClientRect()` 宽高都 > 0。隐藏副本是 0×0 空壳（不是 `display:none`），只看 `getClientRects().length` 会误判。

### D2：工具栏模式做成 36×36 圆形图标按钮

- 与原生分享按钮同款：透明底、`rounded-full`、hover 灰色底、下载图标；`aria-label` 与 `title` 用 `panel.exportCurrentMd`
- 按钮内保留 `<span data-cgpt-export-label>` 文案，工具栏模式 CSS 隐藏（只显示图标），浮层模式显示
- 窄屏不隐藏工具栏图标（400px 实测可放下）；浮层模式沿用 `@media (max-width: 639px)` 隐藏
- 模式通过 `data-cgpt-mount` 属性切换样式（`toolbar` / `floating`），不写行内样式

### D3：轻量 MutationObserver 自动重挂

- 观察 `document.body` 的 `childList + subtree`，rAF 合并后执行一次 `reconcile()`
- `reconcile()` 幂等：锚点已就位时不碰 DOM；按钮丢失、锚点重建、SPA 路由切换时自动迁移或移除
- 只做轻量查询与位置比较，不做几何计算 / 避让 / 观察器重入保护（旧代码 1000+ 行的来源）
- 不做拖动、滚动淡出、位置持久化

### D4：运行时自动修复，代码修复走人工确认

- 锚点失效时运行时自动降级到浮层，用户入口不丢，这本身就是自动修复。
- 选择器更新不静默自动上线：由每日 OpenCode automation 巡检子智能体做真机检查，发现锚点/位置问题后修复代码并跑测试，或输出诊断（需人工确认发版）。

## 后果

- 正面：按钮回到原生工具栏同一排，视觉协调且不再遮挡 composer；锚点失效时仍自动退回浮层，入口永不消失；SPA 切页自动挂载/移除。
- 负面：重新引入了宿主 DOM 依赖与一个观察器（与 2026-11-24 ADR D1/D3 的「Clean Break」相反）；观察器虽然轻量，但每次 DOM 变化会跑一次幂等检查。
- 风险：若 ChatGPT 重建分享按钮容器时清掉未受管理的子节点，按钮会被移除并由观察器立即重挂（可能产生一次抖动）；若未来连 `[data-chat-share-button]` / `[data-app-shell-main-titlebar]` 都消失，按钮会自动回到右下角浮层（会和 composer 重叠，但功能仍在），并由每日巡检发现后更新锚点。
