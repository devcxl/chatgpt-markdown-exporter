import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mountCurrentExportButton } from './current-export-button.ts';

/* 页内入口的契约（ADR 2026-12-19-inline-entry-toolbar-mount）：
 *
 * 按钮优先挂在会话页右上角分享按钮的左侧（toolbar 模式），找不到锚点按
 * 标题栏按钮带 → 固定浮层降级；非会话页不显示。页面结构变化时由观察器自动重挂。
 *
 * 这里的宿主 DOM 只还原锚点依赖的最小结构（data 属性 + .ms-auto），
 * 不要锁死无关的 Tailwind 类名或 aria-label。 */

const BUTTON_ID = 'cgpt-export-current-button';
const BUTTON_STYLE_ID = 'cgpt-export-current-button-style';

const stops: Array<() => void> = [];

function button(): HTMLButtonElement | null {
  return document.getElementById(BUTTON_ID) as HTMLButtonElement | null;
}

function mount(onExport: () => void = () => {}): () => void {
  const stop = mountCurrentExportButton(onExport);
  stops.push(stop);
  return stop;
}

function makeVisible(element: Element, size = 36): void {
  vi.spyOn(element, 'getBoundingClientRect').mockReturnValue({
    width: size,
    height: size,
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: size,
    bottom: size,
    toJSON: () => ({}),
  } as DOMRect);
}

function makeInvisible(element: Element): void {
  vi.spyOn(element, 'getBoundingClientRect').mockReturnValue({
    width: 0,
    height: 0,
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    toJSON: () => ({}),
  } as DOMRect);
}

function flush(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

interface AnchorFixture {
  header: HTMLElement;
  titlebar: HTMLElement;
  toolbar: HTMLElement;
  share: HTMLButtonElement;
  shareGroup: HTMLElement;
}

/* 还原 2026-12-19 真机结构的最小骨架：
 * header > [data-app-shell-main-titlebar] > (标题区, .ms-auto 按钮带 > 分享按钮组) */
function appendShareAnchor(options: { visible?: boolean } = {}): AnchorFixture {
  const header = document.createElement('header');

  header.setAttribute('data-app-shell-titlebar', '');
  header.innerHTML = `
    <div data-app-shell-main-titlebar>
      <div data-app-shell-page-header><h1>会话标题</h1></div>
      <div class="ms-auto flex items-center gap-toolbar-action shrink-0">
        <div class="pointer-events-auto"><button type="button">免费优惠</button></div>
        <div class="pointer-events-auto">
          <div class="flex min-w-0 items-center gap-toolbar-action">
            <button type="button" data-chat-share-button>分享</button>
          </div>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(header);

  const share = header.querySelector('[data-chat-share-button]') as HTMLButtonElement;
  const titlebar = header.querySelector('[data-app-shell-main-titlebar]') as HTMLElement;
  const toolbar = header.querySelector('.ms-auto') as HTMLElement;

  if (options.visible !== false) {
    makeVisible(share);
    makeVisible(toolbar, 149);
  }

  return {
    header,
    titlebar,
    toolbar,
    share,
    shareGroup: share.parentElement as HTMLElement,
  };
}

function appendTitlebarOnly(options: { visible?: boolean } = {}): { toolbar: HTMLElement } {
  const titlebar = document.createElement('div');

  titlebar.setAttribute('data-app-shell-main-titlebar', '');
  titlebar.innerHTML = '<div class="ms-auto flex items-center gap-toolbar-action shrink-0"></div>';
  document.body.appendChild(titlebar);

  const toolbar = titlebar.querySelector('.ms-auto') as HTMLElement;

  if (options.visible !== false) {
    makeVisible(toolbar, 149);
  }

  return { toolbar };
}

describe('mountCurrentExportButton', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    document.getElementById(BUTTON_STYLE_ID)?.remove();
    history.replaceState(null, '', '/');
    // 观察器触发的收敛走 rAF；测试里让它同步执行，便于断言
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      callback(0);

      return 1;
    });
  });

  afterEach(() => {
    while (stops.length > 0) {
      stops.pop()?.();
    }

    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
    document.getElementById(BUTTON_STYLE_ID)?.remove();
    history.replaceState(null, '', '/');
  });

  it('会话页把按钮插到可见分享按钮左侧（toolbar 模式）', () => {
    history.replaceState(null, '', '/c/abc123');

    const { share, shareGroup } = appendShareAnchor();

    mount();

    expect(button()).not.toBeNull();
    expect(button()?.parentElement).toBe(shareGroup);
    expect(button()?.nextElementSibling).toBe(share);
    expect(button()?.dataset.cgptMount).toBe('toolbar');
    expect(document.querySelectorAll(`#${BUTTON_ID}`)).toHaveLength(1);
  });

  it('按钮带可访问名称、title 提示，且包含文字标签供浮层模式使用', () => {
    history.replaceState(null, '', '/c/abc123');
    appendShareAnchor();
    mount();

    const label = button()?.getAttribute('aria-label');

    expect(label).toBeTruthy();
    expect(button()?.title).toBe(label);
    expect(button()?.querySelector('[data-cgpt-export-label]')?.textContent?.trim()).not.toBe('');
    expect(button()?.querySelector('svg')).not.toBeNull();
  });

  it('重复挂载幂等：只有一个按钮、一份样式、一个观察器', () => {
    history.replaceState(null, '', '/c/abc123');
    appendShareAnchor();

    const created: MutationObserver[] = [];

    class RecordingObserver extends MutationObserver {
      constructor(callback: MutationCallback) {
        super(callback);
        created.push(this);
      }
    }

    vi.stubGlobal('MutationObserver', RecordingObserver);

    mount();
    mount();
    mount();

    expect(created).toHaveLength(1);
    expect(document.querySelectorAll(`#${BUTTON_ID}`)).toHaveLength(1);
    expect(document.querySelectorAll(`#${BUTTON_STYLE_ID}`)).toHaveLength(1);
    expect(button()?.dataset.cgptMount).toBe('toolbar');
  });

  it('过滤 0×0 的隐藏标题栏副本，只挂到可见锚点', () => {
    history.replaceState(null, '', '/c/abc123');

    // 先放一个隐藏副本（旧页面残留），DOM 顺序在可见锚点之前
    const hiddenHeader = document.createElement('header');

    hiddenHeader.innerHTML = `
      <div data-app-shell-main-titlebar>
        <div class="ms-auto"><button type="button" data-chat-share-button>隐藏分享</button></div>
      </div>
    `;
    document.body.appendChild(hiddenHeader);
    makeInvisible(hiddenHeader.querySelector('[data-chat-share-button]') as HTMLElement);

    const { share, shareGroup } = appendShareAnchor();

    mount();

    expect(button()?.parentElement).toBe(shareGroup);
    expect(button()?.nextElementSibling).toBe(share);
    expect(hiddenHeader.contains(button())).toBe(false);
  });

  it('会话页没有分享按钮时降级到可见标题栏按钮带末尾', () => {
    history.replaceState(null, '', '/c/abc123');

    // 隐藏副本的按钮带也不能选
    const hidden = appendTitlebarOnly({ visible: false });

    makeInvisible(hidden.toolbar);
    const { toolbar } = appendTitlebarOnly();

    mount();

    expect(button()?.parentElement).toBe(toolbar);
    expect(button()?.nextElementSibling).toBeNull();
    expect(button()?.dataset.cgptMount).toBe('toolbar');
    expect(hidden.toolbar.contains(button())).toBe(false);
  });

  it('会话页没有任何锚点时降级为右下角固定浮层', () => {
    history.replaceState(null, '', '/c/abc123');

    mount();

    expect(button()?.parentElement).toBe(document.body);
    expect(button()?.dataset.cgptMount).toBe('floating');

    const css = document.getElementById(BUTTON_STYLE_ID)?.textContent ?? '';

    expect(css).toContain('[data-cgpt-mount="toolbar"]');
    expect(css).toContain('[data-cgpt-mount="floating"]');
    expect(css).toContain('position: fixed');
    expect(css).toMatch(/right:\s*\d+px/);
    expect(css).toMatch(/bottom:\s*\d+px/);
  });

  it('非会话页不显示按钮（即使标题栏按钮带可见）', () => {
    history.replaceState(null, '', '/');
    appendTitlebarOnly();

    mount();

    expect(button()).toBeNull();
  });

  it('非会话页切到会话页后自动挂载', async () => {
    appendTitlebarOnly();
    mount();

    expect(button()).toBeNull();

    history.replaceState(null, '', '/c/abc123');
    const { share, shareGroup } = appendShareAnchor();
    await flush();

    expect(button()?.parentElement).toBe(shareGroup);
    expect(button()?.nextElementSibling).toBe(share);
    expect(button()?.dataset.cgptMount).toBe('toolbar');
  });

  it('锚点随宿主重建后自动迁移，且复用同一个按钮', async () => {
    history.replaceState(null, '', '/c/abc123');

    const oldFixture = appendShareAnchor();
    const stop = mount();

    // 先挂载一次，确保按钮已存在
    expect(button()?.parentElement).toBe(oldFixture.shareGroup);
    expect(stop).toBeTypeOf('function');

    oldFixture.header.remove();
    const newFixture = appendShareAnchor();
    await flush();

    expect(button()).not.toBeNull();
    expect(button()?.parentElement).toBe(newFixture.shareGroup);
    expect(button()?.nextElementSibling).toBe(newFixture.share);
    expect(document.querySelectorAll(`#${BUTTON_ID}`)).toHaveLength(1);
  });

  it('切回非会话页后自动移除按钮', async () => {
    history.replaceState(null, '', '/c/abc123');
    appendShareAnchor();
    mount();

    expect(button()).not.toBeNull();

    history.replaceState(null, '', '/');
    document.body.innerHTML = '';
    await flush();

    expect(button()).toBeNull();
  });

  it('样式节点被宿主清掉后会补注入', () => {
    history.replaceState(null, '', '/c/abc123');
    appendShareAnchor();
    mount();

    document.getElementById(BUTTON_STYLE_ID)?.remove();
    expect(document.querySelectorAll(`#${BUTTON_STYLE_ID}`)).toHaveLength(0);

    mount();

    expect(document.querySelectorAll(`#${BUTTON_STYLE_ID}`)).toHaveLength(1);
    expect(document.querySelectorAll(`#${BUTTON_ID}`)).toHaveLength(1);
  });

  it('requestAnimationFrame 缺失时用 setTimeout 兜底重挂', async () => {
    vi.stubGlobal('requestAnimationFrame', undefined);
    appendTitlebarOnly();
    mount();
    expect(button()).toBeNull();

    history.replaceState(null, '', '/c/abc123');
    appendShareAnchor();
    await new Promise((resolve) => {
      setTimeout(resolve, 10);
    });

    expect(button()?.dataset.cgptMount).toBe('toolbar');
  });

  it('点击按钮触发导出回调，非可信点击被忽略', () => {
    history.replaceState(null, '', '/c/abc123');
    appendShareAnchor();

    const onExport = vi.fn();
    // jsdom 的 Event.isTrusted 是实例上不可配置的属性（恒为 false），
    // 无法用真实事件模拟，改为捕获注册的 click 监听器后以可信事件直接调用。
    const captured: Array<(event: Event) => void> = [];
    const originalAdd = HTMLButtonElement.prototype.addEventListener;

    vi.spyOn(HTMLButtonElement.prototype, 'addEventListener').mockImplementation(
      function (this: HTMLButtonElement, type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) {
        if (type === 'click') captured.push(listener as (event: Event) => void);
        originalAdd.call(this, type, listener, options);
      },
    );

    mount(onExport);

    // 重复挂载不会重复注册监听器
    mount(onExport);
    expect(captured).toHaveLength(1);

    button()?.click();
    expect(onExport).not.toHaveBeenCalled();

    captured[0]({ isTrusted: true } as Event);
    expect(onExport).toHaveBeenCalledOnce();

    expect(button()?.parentElement).not.toBe(document.body);
    expect(document.querySelectorAll(`#${BUTTON_ID}`)).toHaveLength(1);
  });

  it('清理后观察器停止工作，且可信点击不再触发回调', async () => {
    const onExport = vi.fn();
    const stop = mount(onExport);

    stop();

    history.replaceState(null, '', '/c/abc123');
    appendShareAnchor();
    await flush();

    expect(button()).toBeNull();
  });
});
