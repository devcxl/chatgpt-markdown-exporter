import { t } from '../../i18n';
import { getChatIdFromUrl } from './page';

/* 页内「导出当前对话」入口。
 *
 * 契约（ADR 2026-12-19-inline-entry-toolbar-mount）：
 * 按钮优先挂在会话页右上角「分享」按钮的左侧（与原生工具栏图标按钮同款），
 * 锚点按稳定性依次降级：
 *   1. 可见的 [data-chat-share-button] 的直接父容器（分享按钮所在按钮组）
 *   2. 可见的 [data-app-shell-main-titlebar] 内 .ms-auto 按钮带末尾（仅会话页）
 *   3. 固定浮层（挂 document.body 右下角，兜底保证入口永不消失）
 * 首页 / 项目页 / 空的新聊天页没有当前会话，不显示按钮。
 *
 * 历史：2026-11 曾整体删除寄宿策略、只保留浮层（ADR 2026-11-24），理由是当时
 * 两代锚点同时归零、寄宿代码全是死路径。2026-12-19 真机复查发现：
 * - 右下角浮层会与 composer 右侧「听写 / 语音」重叠；
 * - 页面重新出现语义化锚点 [data-chat-share-button] 与 [data-app-shell-main-titlebar]；
 * - SPA 导航后会留下多个 0×0 的旧标题栏副本，锚点必须过滤可见性。
 * 结论：锚点永远可能再变，"稳定"靠的是降级链 + 轻量自动重挂，而不是某个选择器。
 *
 * 观察器只做轻量重挂检查（不读几何布局、不做避让），MutationObserver 触发后
 * 用 rAF 合并，reconcile 幂等，宿主重建 / SPA 切页后自动迁移。 */

const CURRENT_EXPORT_BUTTON_ID = 'cgpt-export-current-button';
const CURRENT_EXPORT_BUTTON_STYLE_ID = 'cgpt-export-current-button-style';
const MOUNT_ATTRIBUTE = 'data-cgpt-mount';

/* 主锚点：会话页右上角分享按钮。data-chat-share-button 是功能语义属性，
 * 与界面语言无关（不能依赖「分享 / Share」这类 aria-label）。 */
const SHARE_BUTTON_SELECTOR = '[data-chat-share-button]';
/* 降级锚点：应用外壳主标题栏里的右侧按钮带（首页 / 项目页也有，只会在会话页用）。 */
const TITLEBAR_TOOLBAR_SELECTOR = '[data-app-shell-main-titlebar] .ms-auto';

/* 浮层与视口边缘保留的边距（兜底模式使用）。 */
const FLOATING_OFFSET = 16;

/* 样式自包含注入：新版页面的按钮样式来自 CSS Modules，旧版工具类
 * （btn-ghost、text-token-*）已失效。颜色优先取宿主 CSS 变量，附带回退值。 */
const BUTTON_STYLES = `
#${CURRENT_EXPORT_BUTTON_ID} {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  gap: 6px;
  font-family: inherit;
  cursor: pointer;
  pointer-events: auto;
  user-select: none;
}
#${CURRENT_EXPORT_BUTTON_ID} svg {
  flex: none;
}

/* 工具栏模式：与 ChatGPT 右上角原生图标按钮同款（36×36 圆形、透明底、hover 灰底） */
#${CURRENT_EXPORT_BUTTON_ID}[${MOUNT_ATTRIBUTE}="toolbar"] {
  width: 36px;
  height: 36px;
  padding: 0;
  border: 0;
  border-radius: 9999px;
  background: transparent;
  color: var(--color-text-toolbar-action, inherit);
  font-size: 14px;
  line-height: 20px;
}
#${CURRENT_EXPORT_BUTTON_ID}[${MOUNT_ATTRIBUTE}="toolbar"]:hover {
  background-color: var(--color-secondary-ghost-hover, rgba(128, 128, 128, 0.15));
}
/* 工具栏里只显示图标；可访问名称与 title 提示仍保留完整描述 */
#${CURRENT_EXPORT_BUTTON_ID}[${MOUNT_ATTRIBUTE}="toolbar"] [data-cgpt-export-label] {
  display: none;
}

/* 浮层模式：锚点都找不到时的兜底，固定在右下角 */
#${CURRENT_EXPORT_BUTTON_ID}[${MOUNT_ATTRIBUTE}="floating"] {
  position: fixed;
  right: ${FLOATING_OFFSET}px;
  bottom: ${FLOATING_OFFSET}px;
  z-index: 2147483000;
  height: 32px;
  padding: 0 10px;
  border: 1px solid var(--color-border-light, rgba(128, 128, 128, 0.3));
  border-radius: 8px;
  background: var(--color-surface-elevated, Canvas);
  color: var(--color-text-toolbar-action, inherit);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.18);
  font-size: 14px;
  line-height: 18px;
  white-space: nowrap;
}
#${CURRENT_EXPORT_BUTTON_ID}[${MOUNT_ATTRIBUTE}="floating"]:hover {
  /* 浮层悬停不能用半透明底色：正文会透出来。改为在自带底色上叠一层淡色渐变，
     保持 surface 不透明的同时给出悬停反馈。 */
  background-image: linear-gradient(
    var(--color-primary-ghost-hover, rgba(128, 128, 128, 0.15)),
    var(--color-primary-ghost-hover, rgba(128, 128, 128, 0.15))
  );
}
#${CURRENT_EXPORT_BUTTON_ID}:focus-visible {
  outline: 2px solid var(--color-ring, currentColor);
  outline-offset: 1px;
}
@media (max-width: 639px) {
  #${CURRENT_EXPORT_BUTTON_ID}[${MOUNT_ATTRIBUTE}="floating"] {
    display: none;
  }
}
`;

type MountTarget
  = | { mode: 'toolbar'; parent: Element; before: Element | null }
    | { mode: 'floating' }
    | { mode: 'none' };

let currentOnExport: (() => void) | null = null;
let observer: MutationObserver | null = null;
let reconcileScheduled = false;

/**
 * 挂载页内导出按钮。幂等：多次调用只保留一个按钮、一个观察器。
 *
 * 返回清理函数（断开观察器并停止后续 reconcile），供测试与卸载使用。
 */
export function mountCurrentExportButton(
  onExport: () => void,
): () => void {
  currentOnExport = onExport;
  reconcile();
  ensureObserver();

  return () => {
    observer?.disconnect();
    observer = null;
    currentOnExport = null;
    reconcileScheduled = false;
  };
}

/**
 * 收敛到当前锚点：把按钮放到该在的位置，或按模式移除 / 降级。
 * 幂等——位置已经正确时不碰 DOM，避免触发下一轮 MutationObserver。
 */
function reconcile(): void {
  if (!currentOnExport) {
    return;
  }

  injectButtonStyles();

  const target = resolveMountTarget();
  const existing = document.getElementById(CURRENT_EXPORT_BUTTON_ID) as HTMLButtonElement | null;

  if (target.mode === 'none') {
    existing?.remove();
    return;
  }

  const button = existing ?? createButton();

  if (button.dataset.cgptMount !== target.mode) {
    button.dataset.cgptMount = target.mode;
  }

  if (target.mode === 'floating') {
    if (button.parentElement !== document.body) {
      document.body.appendChild(button);
    }

    return;
  }

  if (
    button.parentElement !== target.parent
    || button.nextElementSibling !== target.before
  ) {
    target.parent.insertBefore(button, target.before);
  }
}

/* 锚点优先级：分享按钮 → 标题栏按钮带（仅会话页）→ 浮层；非会话页不显示。
 * SPA 导航会保留 0×0 的旧页面副本，必须只要可见的元素。 */
function resolveMountTarget(): MountTarget {
  const shareButton = findVisible(document.querySelectorAll(SHARE_BUTTON_SELECTOR));

  if (shareButton?.parentElement) {
    return { mode: 'toolbar', parent: shareButton.parentElement, before: shareButton };
  }

  if (!getChatIdFromUrl()) {
    return { mode: 'none' };
  }

  const toolbar = findVisible(document.querySelectorAll(TITLEBAR_TOOLBAR_SELECTOR));

  if (toolbar) {
    return { mode: 'toolbar', parent: toolbar, before: null };
  }

  return { mode: 'floating' };
}

function findVisible(elements: NodeListOf<Element>): Element | null {
  for (const element of elements) {
    if (isVisible(element)) {
      return element;
    }
  }

  return null;
}

/* 只按几何尺寸判断可见：隐藏副本是 0×0 的空壳（不是 display:none），
 * getClientRects().length 仍可能是 1，所以必须看宽高。 */
function isVisible(element: Element): boolean {
  const rect = element.getBoundingClientRect();

  return rect.width > 0 && rect.height > 0;
}

function ensureObserver(): void {
  if (observer) {
    return;
  }

  observer = new MutationObserver(() => {
    scheduleReconcile();
  });
  observer.observe(document.body, { childList: true, subtree: true });
}

function scheduleReconcile(): void {
  if (reconcileScheduled) {
    return;
  }

  reconcileScheduled = true;

  const run = (): void => {
    reconcileScheduled = false;
    reconcile();
  };

  if (typeof globalThis.requestAnimationFrame === 'function') {
    globalThis.requestAnimationFrame(run);
  }
  else {
    setTimeout(run, 0);
  }
}

function createButton(): HTMLButtonElement {
  const button = document.createElement('button');
  button.id = CURRENT_EXPORT_BUTTON_ID;
  button.type = 'button';

  const label = t('panel.exportCurrentMd');

  button.setAttribute('aria-label', label);
  button.title = label;
  button.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" aria-hidden="true" viewBox="0 0 20 20" fill="none">
      <path d="M10 3v8m0 0 3-3m-3 3-3-3M4.75 13.75v1.5A1.75 1.75 0 0 0 6.5 17h7A1.75 1.75 0 0 0 15.25 15.25v-1.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"></path>
    </svg>
    <span data-cgpt-export-label>${t('common.export')}</span>
  `;
  button.addEventListener('click', (event) => {
    // 只接受用户真实点击，忽略脚本派发的合成事件
    if (!event.isTrusted) {
      return;
    }

    currentOnExport?.();
  });

  return button;
}

function injectButtonStyles(): void {
  if (document.getElementById(CURRENT_EXPORT_BUTTON_STYLE_ID)) {
    return;
  }

  const style = document.createElement('style');
  style.id = CURRENT_EXPORT_BUTTON_STYLE_ID;
  style.textContent = BUTTON_STYLES;
  document.head.appendChild(style);
}
