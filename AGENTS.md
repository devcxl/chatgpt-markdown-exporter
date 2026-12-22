# ChatGPT Markdown Exporter — AGENTS.md

## Quick commands

| Command | Purpose |
|---|---|
| `pnpm dev` | WXT dev server (HMR) |
| `pnpm dev:firefox` | WXT dev server (Firefox) |
| `pnpm build` | 构建 Chrome：解包目录 + `.zip` → `dist/` |
| `pnpm build:firefox` | 构建 Firefox：解包目录 + `.zip` + sources `.zip` |
| `pnpm build:all` | 构建 Chrome + Firefox |
| `pnpm verify:artifact` | 校验产物 `_locales` 与 manifest `__MSG_` 占位符（release 流程强制） |
| `pnpm typecheck` | `tsc --noEmit` (strict, noUnusedLocals, noUnusedParameters) |
| `pnpm lint` | ESLint flat config: 2-space, single quotes, semicolons |
| `pnpm lint:fix` | Auto-fix lint |
| `pnpm test` | Vitest (jsdom 环境，含覆盖率阈值检查) |
| `pnpm test:coverage` | Vitest + v8 覆盖率报告（阈值 90%） |

## Build

`build` 系列基于 `wxt zip`，**一次同时产出解包目录与 `.zip`**：

- 解包目录：`dist/chrome-mv3/`、`dist/firefox-mv3/`（用于加载调试）
- 压缩包：`dist/chatgpt-markdown-exporter-<version>-<browser>.zip`（用于上传商店）
- Firefox 额外产出 `-sources.zip`（AMO 源码审核用）

没有「仅解包不产 zip」的命令；需要解包目录直接取上述路径即可。

产物目录由 `wxt.config.ts` 的 `outDir: 'dist'` + `outDirTemplate` 拼出（WXT 默认是`.output/`）。
Chrome 与 Firefox 都构建为 **Manifest V3**（`manifestVersion: 3`），所以两边目录都是 `-mv3`。
需要临时回退 MV2 时用 CLI 覆盖（产物会落到 `dist/firefox-mv2/`）：

```bash
pnpm exec wxt build -b firefox --mv2
```

WXT framework — entrypoints are auto-detected from `src/entrypoints/`:

1. `src/entrypoints/background.ts` → Background
2. `src/entrypoints/chatgpt.content/` → Content script (chatgpt.com pages)
3. `src/entrypoints/popup/` → Extension popup

Output: `dist/{browser}-mv{2,3}/`

### Firefox MV3 的特殊之处

Firefox 不支持 `background.service_worker`（[bug 1573659](https://bugzilla.mozilla.org/show_bug.cgi?id=1573659)），
MV3 下用的是 **event page**（`background.scripts`，非持久）。WXT 的 `addEntrypoints`
已经按目标浏览器自动选择形式，因此 **不要手写 `manifest.background`**，否则会覆盖掉这段分支逻辑。

对代码的实际影响：background 会被随时卸载，内存状态与定时器不可依赖。
当前实现中相关约束：

- `readyTabs`（已就绪标签页集合）只是缓存，丢失后可重新探活恢复
- `revokeObjectUrlAfterDownload` 的兜底定时器在卸载时会消失，但对象 URL 本身属于
  被卸载的文档，不需要跨生命周期保留
- 下载结果通过 `runtime.onMessage` 返回 Promise 传递，不依赖全局状态

## Loading the extension

- **Chrome**: `chrome://extensions` → Load unpacked → select `dist/chrome-mv3/`
- **Firefox**: `about:debugging#/runtime/this-firefox` → Load Temporary Add-on → select `dist/firefox-mv3/manifest.json`

## Key architecture

```
src/
├── wxt.config.ts                # WXT configuration
├── entrypoints/                 # WXT entrypoints
│   ├── background.ts            # Service Worker: message routing, download logic
│   ├── chatgpt.content/         # Content script (injected into chatgpt.com pages)
│   │   ├── index.ts             # Entry: mount export button, handle messages
│   │   ├── api.ts               # ChatGPT backend API calls
│   │   ├── process-conversation.ts
│   │   ├── current-export-button.ts
│   │   ├── images.ts            # Image resolution
│   │   ├── page.ts              # Page utilities
│   │   └── toast.ts             # Toast notifications
│   └── popup/                   # Extension popup
│       ├── index.html
│       └── index.ts
├── markdown/
│   └── conversation-to-markdown.ts
├── shared/
│   ├── messages.ts
│   ├── files.ts
│   ├── zip-core.ts
│   ├── zip.ts
│   ├── chatgpt-types.ts         # Shared ChatGPT API types
│   └── zip-core.test.ts
├── locales/                     # i18n 文案唯一来源（zh_CN.json / en.json）
└── i18n/                        # t() 门面；底层用 @wxt-dev/i18n
```

## CI pipeline (`.github/workflows/ci.yml`)

Order: `pnpm install` → `pnpm typecheck` → `pnpm lint` → `pnpm build` (no tests run in CI).

## Testing

- 测试文件与被测模块同目录、同名 `.test.ts`；`test/setup.ts` 注入 WXT 自动导入的 stub（`defineBackground` / `defineContentScript`）与 `@webext-core/fake-browser` 的 `browser`
- `vitest.config.ts`：`environment: 'jsdom'`，覆盖率阈值 90%（statements/branches/functions/lines）
- **注意**：WXT 会把 `src/entrypoints/*.test.ts` 当作入口点，`wxt.config.ts` 的 `entrypoints:found` hook 负责过滤，新增测试文件无需额外配置
- 纯类型文件（`shared/chatgpt-types.ts`）已在 coverage 中排除
- `#i18n` 别名由 @wxt-dev/i18n 模块在构建时注入，vitest 里由 `vitest.config.ts` 的 `resolve.alias` 手动指向 `.wxt/i18n/index.ts`
- `test/setup.ts` 给 fake-browser 补了一个按真实语义工作的 `browser.i18n.getMessage`（读 `src/locales`，点号展平为下划线，未知 key 返回空串）

## Release flow

**约定：用户说「Release / 发版本」时，执行改版本号 + 打标签 + 创建草稿 release，且一律创建草稿，不自行发布。**
Draft-first 两阶段流程（`.github/workflows/release.yml`）：

1. 本地：`package.json` 版本号递增 → commit → 推送 master
2. 打并推送 `v<version>` 标签 → `draft` 任务校验 tag 与 `package.json` 版本一致，
   跑 typecheck / lint / test / zip，创建**草稿** release 并附上两个 zip
3. **人工复核草稿**（确认产物与发布说明）后，在 GitHub 上点「Publish release」
   → 触发 `submit` 任务，正式提交 Chrome Web Store（STAGED_PUBLISH）与 AMO

关键点：

- 草稿 release 不会触发 release 事件，因此「发布草稿」天然成为上架前的人工闸门；
  仅推标签不会向商店提交任何内容
- `submit` 任务在 `published` 事件上运行，靠 release 事件重新构建产物并提交
- Chrome 提交需要 4 个 secret（缺任一则自动跳过，不报错），配置步骤见下节
- AMO 提交需要 `AMO_JWT_ISSUER` / `AMO_JWT_SECRET`
- tag 与 `package.json` 版本必须一致（先改版本再打标签），`draft` 任务会硬校验

### Chrome Web Store 自动发布配置

需在 GitHub 仓库配置 4 个 secret：

| Secret | 说明 |
|---|---|
| `CHROME_EXTENSION_ID` | 扩展 ID（商店链接中 32 位小写串） |
| `CHROME_PUBLISHER_ID` | 发布者 UUID（v2 API 路径 `publishers/{id}/items/{id}` 必需） |
| `CHROME_SERVICE_ACCOUNT_CLIENT_EMAIL` | 服务账号邮箱 |
| `CHROME_SERVICE_ACCOUNT_PRIVATE_KEY` | 服务账号私钥（**PEM 文本**，含真实换行，见下） |

获取方式：

1. Google Cloud Console 新建项目 → 启用 **Chrome Web Store API**
2. 创建服务账号（无需授予任何 IAM 权限），生成 **JSON 密钥**并下载
3. CWS 开发者后台 → **设置 → 账号 → 服务账号**，填入服务账号邮箱（漏做会 403）
   - **每个发布者只能绑定一个服务账号**；换绑需先在后台删除旧的
4. 后台地址栏 `.../devconsole/<PUBLISHER_ID>` 中即为 Publisher ID

当前三个扩展共用同一套凭证（同一发布者账号）：

| 项 | 值 |
|---|---|
| GCP 项目 | `devcxlcn-cws-publish` |
| 服务账号 | `cws-publisher@devcxlcn-cws-publish.iam.gserviceaccount.com` |
| Publisher ID | `8abf8c9c-7c9b-4a70-95d4-e6b7733fd70b` |
| 本地密钥备份 | `~/.config/cws/cws-publisher.json`（600，**不要入库**） |

配置命令（推荐，从 GCP 下载的 JSON 密钥文件直接提取）：

```bash
KEY=~/Downloads/<项目ID>-<key-id>.json   # GCP 下载的服务账号密钥

gh secret set CHROME_EXTENSION_ID --body "<32 位扩展 ID>"
gh secret set CHROME_PUBLISHER_ID --body "<发布者 UUID>"
jq -r .client_email "$KEY" | gh secret set CHROME_SERVICE_ACCOUNT_CLIENT_EMAIL
jq -r .private_key  "$KEY" | gh secret set CHROME_SERVICE_ACCOUNT_PRIVATE_KEY
```

`jq -r` 会把 JSON 中的字面量 `\n` 还原为真实换行，得到的 PEM 可直接用于签名（已实测）。
`gh secret set` 不带 `--body` 时从 stdin 读取，完整保留多行内容。

**为什么不能直接存整个 JSON**：`private_key` 在 JSON 文件里是字面量 `\n`，
直接当环境变量传入会得到不含换行的 PEM，签名时报 `DECODER routines::unsupported`
（已实测）。所以只传私钥字符串本身，不做 base64 包装；workflow 里也加了 PEM 格式的前置校验，
让这个错误在提交前就暴露。

提交行为：使用 `STAGED_PUBLISH`，即提交后**不自动上架**，需在开发者后台手动发布。
Chrome 不支持通过 API 写商店文案（listing），详细说明只能手动填，见 `docs/store-listing.md`。

#### 为什么 `package.json` 里要 `pnpm.overrides` 锁 publish-browser-extension

三个扩展统一用 `wxt submit` 提交。`wxt submit` 的实现只是
`await import('publish-browser-extension/cli')`，按 **wxt 自己声明的依赖范围**解析 CLI；
本项目 wxt 0.20.27 的范围是 `^2.3.0 || ^3.0.2 || ^4.0.5`，不含 6.x。只把它写成直接依赖不够 ——
实测此时 `wxt submit --chrome-api-version v2` 直接报 `Unknown option --chromeApiVersion`，
因为加载到的仍是 wxt 范围内的旧版本。所以必须用 `pnpm.overrides` 把解析强制到 6.1.1。
将来 wxt 的范围放宽到 6.x 后，这个 override 可以删掉。

## i18n 机制（统一为一套）

`src/locales/*.json` 是**唯一文案来源**，扩展名/描述/工具栏标题与界面文案共用它：

```
src/locales/en.json + zh_CN.json
        │
        ├─ @wxt-dev/i18n 构建时 → 产物 _locales/<locale>/messages.json
        │                          ↑ manifest 的 __MSG_extName__ 等占位符读这里
        └─ 代码侧 i18n.t('common.export')
                                   ↑ 内部调用 browser.i18n.getMessage('common_export')
```

要点：

- **不要**再建 `public/_locales/`：它会被模块生成的 `_locales` 覆盖而互相冲突
- key 中的点号在生成时展平为下划线（Chrome message name 只允许 `[A-Za-z0-9_]`），
  调用处仍写 `t('common.export')` 这种可读形式
- 支持 `{name}` 命名占位符，缺失的占位符保留原文
- 语言由**浏览器 UI 语言**决定（`browser.i18n`），不是 `navigator.language`；
  Chrome 与 Firefox 行为一致。支持的语言只有 `en` / `zh_CN`，其余回退 `en`
- key 有类型约束（`.wxt/i18n/structure.d.ts`），拼错会在 `pnpm typecheck` 报错
- 改文案只改 `src/locales/*.json`；新增语言加一个同名文件即可（须是 Chrome 支持的 locale 名）

## Store metadata（商店文案）

商店页文案与包内 i18n 是**两套独立机制**，详细说明见 [`docs/store-listing.md`](docs/store-listing.md)：

| 字段 | 来源 | 自动化 |
|---|---|---|
| 包内文案（扩展名/标题/界面） | `src/locales/*.json`（唯一来源） | 随包生效 |
| CWS 简短说明 | `manifest.json` 的 `description` | 拖包自动填入 |
| CWS 详细说明 | 只能后台手填 | ❌ API 不支持 |
| AMO name/summary/description | `amo-metadata.json` | ✅ release 流程自动写入 |

- 改 AMO 文案：编辑 `amo-metadata.json`（保持 `supported_locales` 与翻译字段语言键一致）
- 改包内名称/简短说明：编辑 `src/locales/en.json`，**英文 ≤ 132 字符**（CWS manifest 硬上限）
- `version.release_notes` 由 `scripts/prepare-amo-metadata.mjs` 从当次 GitHub Release
  说明动态注入，**不要在 amo-metadata.json 中手写**（其中的値仅作兜底）
- `src/store-metadata.test.ts` 校验上述约束
- **不要尝试自动化 CWS listing**：写能力仅存于已废弃的 API V1.1（2026-10-15 停用），
  V2 无任何 listing 字段

## Extension constraints

- Manifest V3（Chrome 与 Firefox 同构）
- `downloads` + `scripting` permissions
- Host permissions: `chatgpt.com`, `chat.openai.com`（MV3 下单独放在 `host_permissions`）
- Firefox 最低版本 `109.0`（MV3 支持起点），并声明 `data_collection_permissions: none`
- Content script runs at `document_idle`
