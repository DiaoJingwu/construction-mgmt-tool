# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

智慧工地项目管理工具 — a local desktop Electron + React app for managing construction contracts, tracking shipment/installation progress, and recording outsourced labor costs. All data is stored locally in SQLite with no cloud dependency.

## Commands

```bash
# Build all targets (main process, preload, renderer)
npm run build

# Start the app (builds then launches Electron)
npm run start

# Development mode (sets NODE_ENV=development, opens DevTools)
npm run dev

# Run all tests
npm test

# Run tests in watch mode
npm run test:watch

# Package for distribution
npm run pack
npm run dist
```

To run a single test file: `npx jest src/__tests__/database.test.js`

## Architecture

### Process Model

```
┌──────────────────────────────────────────────────────┐
│ Main Process (src/main/)                             │
│  main.js        → Electron app lifecycle, window mgmt│
│  preload.js     → contextBridge API (window.api)     │
│  ipc-handlers.js → IPC handler registration          │
│  database.js    → SQLite via sql.js (not native)     │
│  init.sql       → Schema DDL                         │
├──────────────────────────────────────────────────────┤
│ Renderer Process (renderer/)                         │
│  index.js       → React entry point                  │
│  App.jsx        → HashRouter, 2 routes               │
│  pages/          → Dashboard, ContractDetail         │
│  components/    → Tabs & reports                     │
│  styles/global.css → All UI styles (single CSS file) │
└──────────────────────────────────────────────────────┘
```

**Security**: `contextIsolation: true`, `nodeIntegration: false`. The renderer never gets `require` or direct Node access — it can only call the named APIs exposed via preload (`window.api.{db, file, dialog, excel, contract, shipment, installation, word, shell, webUtils}`). **Any change in this area must satisfy the *Electron 安全红线* section at the end of this file.**

### Routes

| Path | Component | Description |
|------|-----------|-------------|
| `#/` | Dashboard | Project overview with stats, progress bars, recent activity |
| `#/contract/:id` | ContractDetail | 6-tab contract detail page |

### Database (sql.js — NOT better-sqlite3)

The design doc references `better-sqlite3`, but the implementation uses **sql.js** (pure JS SQLite via Emscripten). This means:
- No native module rebuilding needed — `sql.js` is declared as `externals` in webpack main config
- **DB lives next to the .exe** — `<installDir>/data/db/construction.db` (portable; see *Portable data directory* below). Legacy APPDATA location `%APPDATA%/construction-mgmt-tool/db/construction.db` is migrated on first run.
- WAL mode enabled; PRAGMA foreign_keys = ON
- Tests use `initInMemory()` to avoid touching disk

⚠️ **sql.js gotcha**: `db.export()` resets **both** `last_insert_rowid()` and `getRowsModified()` to 0. In `run()`, capture these values **before** calling `saveDb()`. InMemory tests never catch this because `saveDb()` is a no-op — write tests against `initDatabase()` with a temp `dataDir` to exercise the real saveDb path.

### Portable data directory (single source: `src/main/paths.js`)

All paths funnel through `paths.js` (`getInstallDir / getDataDir / getDbDir / getFilesDir / getDbPath / resolveAttachmentPath / isDataDirWritable`). Database and IPC handlers never touch `process.env.APPDATA` directly.

Layout under `<installDir>/`:

```
data/
├── db/construction.db [+ -wal / -shm]   ← paths.getDbPath()
├── files/<uuid>.<ext>                   ← paths.getFilesDir() — attachments
└── .migrated-from-appdata               ← marker (only if migrated from APPDATA)
```

- **Packaged app**: `installDir = dirname(app.getPath('exe'))` (so DB travels with the installer).
- **Dev (`npm run dev`)**: `installDir = app.getAppPath()` → `<repo>/data/`, gitignored.
- **First-run migration** (`src/main/migrate.js`, called from `main.js` before `initDatabase`): detects legacy APPDATA DB + files, copies them into the new `data/`, rewrites `attachments.file_path` to relative `files/<uuid>.<ext>`, writes the marker file. Pops a `dialog.showErrorBox` + `app.quit` on failure.
- **Attachments in DB**: stored as **relative** paths (`files/<uuid>.<ext>`); `file.readFile / file.deleteFile / shell.openPath` IPC handlers call `resolveAttachmentPath()` to turn them into absolutes at runtime.
- ⚠️ **Never touch `attachments.file_path` raw.** A relative path silently resolves against `process.cwd()` in the main process (which is *not* the data dir in a packaged app) and against the page origin in the renderer — both work in `npm run dev` (cwd = repo = installDir) and both break in the installed build.
  - Main process: always `resolveAttachmentPath(file_path)` before any `fs.*` / `shell.openPath` call.
  - Renderer: never `<img src={'file:///' + file_path}>`. Use `renderer/components/AttachmentImage.jsx`, which loads via `window.api.file.readFile` → base64 data URL (same pattern as `ShipmentCard` / `InstallationCard` thumbnails and `ImageViewer`).
  - Regression tests: `src/__tests__/word-export-attachment-paths.test.js`, `src/__tests__/detail-modal-image-paths.test.jsx`.
- **Write-probe**: `database.initDatabase()` calls `isDataDirWritable()` before opening; surfaces `dialog.showErrorBox` + `app.quit` if the install dir is read-only (e.g. installed under `C:\Program Files\`).

### Data Model (9 tables)

```
contracts ──→ contract_items
contracts ──→ shipments ──→ shipment_items ──→ contract_items
contracts ──→ installations ──→ installation_items ──→ contract_items
contracts ──→ outsource_orders (is_settled) ──→ outsource_items (remark)
attachments (polymorphic: source_type + source_id, used by shipments/installations/outsource)
db_version (migration tracking)
```

Key invariants:
- **Install ≤ Ship**: Installation quantity cannot exceed shipped quantity (warning on violation)
- **Cascade delete**: Deleting a contract cascades to all child records via FK
- **contract_amount** is auto-calculated as Σ(contract_items.total_price) **excluding 合同外 items** (`is_supplement != 1`). It reflects the contract scope only (普通 + 增补). 合同外 total is shown separately in Dashboard/ContractDetail — see "Outside-contract total display" below.
- **Item markers** (is_supplement) are three-state: 0=regular, 1=outside-contract (合同外, blue bg `#e3f2fd`, "外:" prefix), 2=supplement (增补, yellow bg `#fffde7`, "补:" prefix). Always grouped in `ORDER BY CASE is_supplement WHEN 0 THEN 0 WHEN 2 THEN 1 WHEN 1 THEN 2 END, sort_order, id` (regular first, supplement second, outside-contract last). sort_order is per-group (regular 1..N, supplement 1..M, outside-contract 1..K). Display uses `idx+1` for consecutive numbering across the flat list. When is_supplement changes from 1→2 (外转补), sort_order is recalculated to go after existing supplement items.

### Database Migrations

`database.js` has a `runMigrations()` function called on existing DBs (new DBs get full `init.sql`). Migrations are version-tracked via `db_version` table and guarded by `PRAGMA table_info` column-exists checks. Current version: 8.

- **v1** — base schema (`init.sql`).
- **v2** — `outsource_items.remark` + `outsource_orders.is_settled`.
- **v3** — 7 contract metadata columns (`contract_no`, `party_a`, `party_b`, `signing_date`, `start_date`, `end_date`, `acceptance_standard`).
- **v4** — converts old `is_supplement=1` (which used to mean "supplement") to free value `1` for the new "合同外" marker; the supplement value shifts to `2`.
- **v5** — `outsource_orders.installation_id` FK with UNIQUE INDEX, linking outsource orders to installations with `ON DELETE SET NULL`.
- **v6** — `credential_platforms` + `credential_accounts` tables for the Credentials tab.
- **v7** — `shipments.delivery_date` + `shipments.service_entry_date`.
- **v8** — recalculates `contracts.contract_amount` for existing contracts to exclude `is_supplement = 1` (合同外) items.

### Preload API (`window.api`)

```js
window.api.db.query(sql, params)          // SELECT → rows array
window.api.db.run(sql, params)            // INSERT/UPDATE/DELETE → { changes, lastInsertRowid }
window.api.file.selectFiles(type)         // 'image' | 'pdf' | 'document' | 'all' → file paths
window.api.file.saveFile(src)             // copy to <installDir>/data/files/<uuid>.<ext> → RELATIVE path "files/<uuid>.<ext>" (DB-storable)
window.api.file.readFile(path)            // accept RELATIVE or absolute; resolves via paths.js → { data: base64, ext }
window.api.file.deleteFile(path)          // accept RELATIVE or absolute; resolves via paths.js
window.api.dialog.selectExcel()           // → file path or null
window.api.excel.generateWorkbook(opts)   // { sheets, defaultName } → saved path
window.api.excel.parseWorkbook(filePath)  // → 2D array
window.api.excel.generateRequisition(opts)// { shipmentId, contractId } → saved path (请购单)
window.api.word.generateConfirmation(opts)// { shipmentIds, contractId } → saved path (到货确认单)
window.api.word.generateAcceptance(opts)  // { installationIds, contractId } → saved path (项目验收单)
window.api.contract.update(opts)          // partial update contract metadata
window.api.shell.openPath(filePath)       // open file with OS default app
```

### Webpack Config

Single `webpack.config.js` exports an array of **3 configs**:
1. **mainConfig** — target `electron-main`, entry `src/main/main.js`
2. **preloadConfig** — target `electron-preload`, entry `src/main/preload.js`
3. **rendererConfig** — target `web`, entry `renderer/index.js`, outputs to `dist/renderer/`

### Testing

- Jest with `testEnvironment: 'node'`
- `jest-setup.js` mocks the entire `window.api` bridge with Jest fns
- `@testing-library/jest-dom` set up in `setupFilesAfterEnv`
- CSS imports mapped via `identity-obj-proxy`
- Test files live in `src/__tests__/` (NOT colocated)

### State Management

No Redux or external state library. Each component manages its own state via `useState`/`useCallback`. Parent-child communication uses prop callbacks (`onDataChange`) to trigger parent reloads.

### UI 层约定（设计令牌 + 图标）

- **样式唯一来源是 `renderer/styles/global.css`**：所有颜色/间距/圆角/阴影/动效都走 `:root` 里的 CSS 变量（`--color-primary`、`--space-2`、`--radius-md`、`--duration-base`…）。**新增样式不要写新的裸 hex**，先找语义令牌；确实没有再在 `:root` 加一个。
- **风格定位**：Data-Dense Dashboard（数据密集型仪表盘）。主色 `#1e40af` 深蓝 + `#d97706` 琥珀强调，页面底 `#f1f5f9`、卡片白底 + 1px 边框 + 极淡阴影。
- **字体**：纯系统栈（`-apple-system / Segoe UI / PingFang SC / Microsoft YaHei`）。**不要引 Google Fonts**——会违反 CSP 红线 R6（`default-src 'self'`）且离线不可用。
- **可访问性基线**：正文与辅助文字对比度 ≥ 4.5:1（辅助色用 `--color-text-muted` `#475569`，不要用 `#888/#999`）；所有可交互元素有 `:focus-visible` 焦点环；`prefers-reduced-motion` 下自动关闭动画。
- **弹窗关闭规则（2026-12-04 起）**：`.modal-overlay` **不得挂 `onClick`**——点蒙版/空白区域一律不关闭弹窗，避免误触丢失未保存的表单数据。唯一关闭入口是弹窗头部的 ✕ 按钮（`.modal-close` / `btn btn-sm`）。`.modal-content` 上的 `onClick={e => e.stopPropagation()}` 保留作为祖先点击的兜底防护。⚠️ 例外：`ImageViewer` 的 `.image-viewer-overlay` 仍支持点背景关闭（灯箱，无表单数据）。
- **图标**：`renderer/components/Icons.jsx` 提供统一内联 SVG（1.5px 描边、`currentColor`）。**不要用 emoji 当结构性图标**。⚠️ 但带 emoji 的**按钮文案是测试钉死的**（`📋 请购单` / `📋 导出到货确认单` / `📋 导出项目验收单` / `📥 下载模板` / `📤 从Excel导入` / `💰 确认结算` / `✕` 关闭按钮），**不要动这些文案**。
- ⚠️ **被测试钉死、必须保留行内 style 的位置**（改成 class 会挂测试）：
  - Dashboard 进度条填充 div：行内 `width` + `background`（绿 `#2e7d32` / 橙 `#e65100`）——`scenario-2.7` 按 `div[style]` 含 `width:` 与 `background:` 过滤。
  - 清单行 `<tr>` 的行内 `background: #fffde7`（增补）、`<span>` 的行内 `color: #f57f17`（`补:` 前缀）——`scenario-3.6`。
  - 安装超量的「超出!」行内 `color: #c62828`——`scenario-5.3`。
  - `tag-green` / `tag-orange` / `tag-gray` 类名必须保留（颜色可改）——`scenario-2.8`。
- 常用语义类：`.card` `.toolbar` `.stat-card` `.tab-bar` `.modal-content` `.modal-body` `.modal-footer` `.form-actions`（弹窗底部吸底）`.table-wrap` `.matrix-table` `.record-card` `.detail-table` `.drop-zone` `.num`（右对齐 + 等宽数字）`.col-right` `.col-check` `.cell-muted`。

### Feature Implementation Status

Working:
- Contract item list — Excel import (scenario 3.7) and Excel export (scenario 3.8)
- ShipmentsTab — cards show device names×quantities (e.g. 摄像头×4、交换机×2) and up to 4 image thumbnails; detail-modal with in-app ImageViewer (replaces OS viewer for images), PDF upload, customer confirmation; per-card 请购单 (Excel) export; toolbar 导出到货确认单 (Word) with multi-select
- InstallationsTab — same card device names + thumbnails + in-app ImageViewer pattern as ShipmentsTab; toolbar 导出项目验收单 (Word) with multi-select
- ImageViewer component — reusable lightbox loads images as base64 via `readFile`, supports arrow key nav, preloads adjacent, Escape/backdrop close
- OutsourceTab — card+detail-modal with image gallery (click & drag-drop), PDF upload, settlement toggle, Excel import/export from detail modal; optional installation record linking (one-to-one via UNIQUE INDEX) with device summary in card and detail modal, install selector modal for picking unlinked installations
- Contract metadata editing — 7-field modal (contract_no, party_a, party_b, signing_date, start_date, end_date, acceptance_standard)
- Two-layer delete confirmation — requires typing full contract name to delete
- Database migrations — `runMigrations()` in database.js handles schema evolution (current v8)
- **Portable data dir + first-run APPDATA→installDir migration** (`src/main/paths.js` + `src/main/migrate.js`, see *Portable data directory* above). Tested by `src/__tests__/paths.test.js` and `src/__tests__/migrate.test.js`.
- **NSIS installer + GitHub Release distribution** — `npm run dist` produces `release/智慧工地项目管理工具 Setup 1.0.0.exe` (~113 MB). NSIS: `oneClick:false`, `perMachine:false`, default install to `D:\智慧工地项目管理工具`, fallback `${USERPROFILE}\智慧工地项目管理工具`. Publishing target: private repo `DiaoJingwu/construction-mgmt-tool`, first release `v1.0.0` (see *Installer & Distribution* below).
- **Outside-contract total display** — Dashboard shows two stat cards side-by-side: "合同金额 (不含合同外)" (= `contracts.contract_amount`) and "合同总额 (含合同外)" (= Σ all items, runtime-computed). ContractDetail items-tab footer has 3 rows: 合同内小计 (普通+增补) / 合同外小计 (blue text/bg matching marker color) / 总计. Constants in `renderer/utils/threshold.js` (`SHIPMENT_ALARM_THRESHOLD = 0.9`).
- **Shipment 90% alarm** — When 发货产值 (includes 合同外) ≥ 90% of 合同金额 (excludes 合同外), three locations show red alarm: Dashboard 合同金额 card (red value + ⚠️), Dashboard 发货进度 bar (red fill + "⚠️ 已达 X%"), ContractDetail footer 合同内小计行 已发货 cell (red + ⚠️ prefix).

Stub (button exists, no `onClick` — see `docs/测试场景与成功标准.md` §"已知的「未实现」清单"):
- ShipmentReport / InstallReport "导出Excel" buttons (B4, B5)
- Date range filtering on records (B9)
- Contract status switching (进行中/已完成) — UI entirely missing (B7)

Design choice (not a bug):
- Installation > Shipped quantity: shows red "超出!" label but does **not** block save (B10 — needs product confirmation)

### Installer & Distribution

- **Build**: `npm run dist` → `release/智慧工地项目管理工具 Setup <version>.exe` (NSIS, x64). `electron` + `electron-builder` are **devDependencies** (electron-builder 26.x quirk — production deps aren't needed at runtime). `electron-updater` **must stay in `dependencies`** — it is required at runtime and is declared as a webpack `externals` entry (it has dynamic requires and reads its own package.json, so it must not be bundled).
- **NSIS config** (`package.json` → `build.nsis`): `oneClick:false`, `perMachine:false`, `allowToChangeInstallationDirectory:true`. User can pick where to install (default prompt is `D:\智慧工地项目管理工具`, then `${USERPROFILE}\智慧工地项目管理工具` if D: missing).
- **`build/installer.nsh`** — custom NSIS include (auto-picked up from `buildResources`). Defines `customRemoveFiles`, which replaces electron-builder's default `RMDir /r $INSTDIR` so that **`data/` survives upgrades and uninstalls**. Without it, every install/update wipes the DB and all attachments, because `data/` lives inside `$INSTDIR`.
  - ⚠️ The file **must be UTF-8 with BOM**. electron-builder injects it via `!include`, and NSIS rejects BOM-less UTF-8 with `Bad text encoding`.
  - ⚠️ On upgrade, the **old** version's uninstaller does the deleting (`installUtil.nsh` → `ExecWait '... --updated _?=$installationDir'`). So the macro only protects upgrades *from* a build that already shipped it — v1.0.0 → v1.0.1 still needs a manual `data/` backup.
  - Consequence: a normal uninstall now leaves `data/` behind on purpose.

### 在线更新 (electron-updater)

- **Client**: `src/main/updater.js`, wired from `main.js` after the window is created. No-op unless `app.isPackaged`. Flow: check on startup → `update-available` → confirm dialog → `downloadUpdate()` → progress on the window taskbar → `update-downloaded` → confirm dialog → `quitAndInstall(true, true)`. Errors (offline, GitHub unreachable) are logged only, never shown — updates must not block using the app. Tests: `src/__tests__/updater.test.js`.
- **Update feed**: `package.json` → `build.publish` → GitHub provider, owner `DiaoJingwu`, repo `construction-mgmt-tool`. The repo is **public** — electron-updater downloads release assets anonymously, so a private repo would require shipping a token inside the app. Verified before going public: no DB/attachments/credentials in the 96-commit history, no PII in docs, Word/Excel templates are blank forms.
- `releaseType: "release"` — publish immediately rather than as a draft (electron-updater ignores drafts).
- **Publishing a new version**:
  ```bash
  npm version patch --no-git-tag-version   # or edit package.json version
  npm test && npm run build
  GH_TOKEN=<token> npm run dist -- --publish always
  ```
  electron-builder uploads `Setup <version>.exe`, its `.blockmap`, and `latest.yml` (the file electron-updater polls) to the release.
- `release/` and `data/` are gitignored — never commit build artifacts or dev-time DB.
- **GitHub publish target** (`package.json` → `build.publish`): owner `DiaoJingwu`, repo `construction-mgmt-tool` (private).
- **GitHub repo**: https://github.com/DiaoJingwu/construction-mgmt-tool
- **First release**: https://github.com/DiaoJingwu/construction-mgmt-tool/releases/tag/v1.0.0
- **Anonymous download setting** (USER TODO, not code): Repo → Settings → General → Features → ✅ "Allow users to download release assets without a GitHub account". Without this, the public download URL returns 404.
- **`release/` and `data/` are gitignored** — never commit build artifacts or dev-time DB.

### Test Suite

- **63 test suites / 485 tests** (as of 2026-08-06).
- New since portable-data+release plan: `paths.test.js`, `migrate.test.js`, `database.migration-v8.test.js`.

## Electron 安全红线

> 改动 `src/main/`、`src/main/preload.js`、`renderer/` 中任何涉及进程边界、IPC、文件、网络的代码前，先读这一节。
> 配套通用规范：`electron-development` 技能（`~/.minimax/skills/electron-development/`）。本节是该技能的**项目级落版**，与通用规范冲突时以本节为准。

### 现状基线（已达标，不要回退）

| 项 | 位置 | 状态 |
|---|---|---|
| `contextIsolation: true` / `nodeIntegration: false` | `src/main/main.js:16-20` | ✅ 保持 |
| preload 只用 `contextBridge` 暴露具名方法 | `src/main/preload.js:3-44` | ✅ 保持 |
| CSP `default-src 'self'`，无 `unsafe-eval` | `renderer/index.html:6` | ✅ 保持 |
| 全部 IPC 走 `ipcMain.handle`（invoke/await），无裸事件通道 | `src/main/ipc-handlers.js`（19 个 handler） | ✅ 保持 |
| 自动更新先问用户再下载、失败不阻塞使用 | `src/main/updater.js` | ✅ 保持 |

### 红线清单

**R1 · 渲染层不得执行任意 SQL**
- 现状：`window.api.db.query(sql, params)` 与 `db.run(sql, params)` 把渲染层传来的 SQL 原样交给 sql.js（`src/main/ipc-handlers.js:16-22`），渲染层因此拥有整库读写权——XSS 等价于 `DROP TABLE`。
- 红线：新增查询/写入一律走「主进程具名业务函数」——在 `src/main/` 里写 `getContracts()` / `insertShipment()` 这类函数，preload 只暴露这层薄封装，渲染层不出现 SQL 字符串。
- 例外（仅存量）：`SELECT` 且参数化（`?` 占位 + params 数组）。任何 `INSERT/UPDATE/DELETE` 不得由渲染层直接发起。

**R2 · IPC 入参一律在主进程校验**
- 红线：每个 `ipcMain.handle` 的入参都必须在主进程做类型/枚举/边界校验后再使用，不通过就 reject，不要信任渲染层。
- 重点：`shell:openExternal` 只允许 `http:` / `https:`（现状 `src/main/ipc-handlers.js:159-161` 完全不校验）。校验必须落在主进程——渲染层靠「自己拼 `https://` 前缀」不构成防护（现状 `renderer/components/CredentialsTab.jsx:631-633`）。

**R3 · 文件路径必须限制在 data 目录内**
- 现状：`paths.resolveAttachmentPath()`（`src/main/paths.js:26-29`）对绝对路径直接返回、对相对路径直接 `path.join`，`../` 可越出 `<installDir>/data/`；而 `file:deleteFile`（`src/main/ipc-handlers.js:58-66`）会直接 `unlinkSync`。
- 红线：解析后必须 `path.resolve()` 并断言 `abs === base || abs.startsWith(base + path.sep)`，否则拒绝。
- 适用范围：`file:readFile` / `file:deleteFile` / `shell:openPath` / `excel:parseWorkbook`（现状 `src/main/ipc-handlers.js:145-151` 直接 `readFileSync(filePath)`）。
- 例外：`file:saveFile` 的 `src` 是用户经系统对话框选出的外部文件，本就在 data 目录外——它靠「对话框选出来」这一事实保证安全，不要误用 data 目录边界去卡它。

**R4 · 不得放宽渲染进程的 Node 权限**
- 红线：`webPreferences` 必须写死 `contextIsolation: true`、`nodeIntegration: false`；禁止 `enableRemoteModule`、`webSecurity: false`、`allowRunningInsecureContent`。
- preload 暴露的每个方法都要是**具名**的，禁止「任意 channel 转发」式的通用 send/on。

**R5 · 必须管控窗口导航与新开窗口**
- 现状：`src/main/main.js` 创建窗口后没有 `setWindowOpenHandler` / `will-navigate` 拦截。HashRouter 不阻止 `window.open` 与 `<a target="_blank">`，新窗口会继承 preload，也就继承了全部 IPC 能力。
- 红线：创建窗口后必须加
  - `webContents.setWindowOpenHandler()` → 外部地址走 `shell.openExternal`（并遵守 R2 的协议白名单），其余一律 `return { action: 'deny' }`；
  - `webContents.on('will-navigate')` → 只允许当前同源地址，其余拦截。

**R6 · CSP 不得放宽**
- 红线：`script-src` 保持 `'self'`，不得加 `unsafe-eval` / `unsafe-inline`；`style-src 'unsafe-inline'` 仅因 style-loader 运行时注入而保留，不得升级为全局 `unsafe-inline`。
- 新增图片/字体/接口来源时按单项精确添加 `img-src` / `font-src` / `connect-src`，禁止 `*`。

**R7 · 打包必须做代码签名**
- 现状：`package.json` → `build.win` 只有 `target` 与 `icon`，没有证书配置 → 安装包被 Windows SmartScreen 拦截。
- 红线：对外发布前配置 `certificateFile` / `signtoolOptions`；确未配置时必须在发布说明中明确告知用户需手动放行，不得默认「先发了再说」。

**R8 · 自动更新的发布目标必须可匿名下载**
- electron-updater 匿名拉取 release 资产，要求仓库公开，或开启 Settings → General → Features →「Allow users to download release assets without a GitHub account」。
- ⚠️ 本文件现有描述自相矛盾：*在线更新* 一节先写 "The repo is **public**"，同节末尾又写 "(private)"。**以仓库实际设置为准**，改动更新链路前先人工核实一次，不要凭文档推断。

**R9 · 新增或修改 IPC handler 必须配测试**
- 现状：`src/__tests__/ipc-handlers.test.js` 只测了 `escapeXml`，没有针对 handler 本身的用例。
- 红线：新增/修改 `ipcMain.handle` 时同步补测试（正常路径 + 入参非法被拒路径）。任何入参校验类改动必须有一条「拒绝」用例。

### 改动本项目时的检查清单

- [ ] 新增 `ipcMain.handle` → 入参在主进程校验了吗？（R2）
- [ ] 涉及 `fs.*` / `shell.openPath` → 路径做过 data 目录边界断言吗？（R3）
- [ ] 新增窗口或链接跳转 → `setWindowOpenHandler` / `will-navigate` 处理了吗？（R5）
- [ ] 动过 `webPreferences` → `contextIsolation` / `nodeIntegration` 仍是原值吗？（R4）
- [ ] 动过 `renderer/index.html` → CSP 是不是被放宽了？（R6）
- [ ] 新增数据库读写 → 是不是把 SQL 字符串写回渲染层了？（R1）
- [ ] 新增 handler → 测试补了吗？（R9）
- [ ] 要发新版 → 代码签名配了吗？更新源能匿名下载吗？（R7 / R8）

### 同源但非安全的两点（供参考，不强制）

- `src/main/ipc-handlers.js` 已是 44 KB 单文件，继续加 handler 前先考虑按业务域拆到 `src/main/ipc/`。
- 目前没有 Electron 层 E2E（Playwright / Spectron），迁移、`saveDb`、updater、NSIS 安装这几段没有自动化覆盖，改动风险目前靠人工兜底。
