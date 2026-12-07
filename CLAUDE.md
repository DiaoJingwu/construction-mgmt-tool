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
│  ipc/           → IPC 路由层：校验入参 + 转发         │
│    ├ db.js      → 只读 SELECT 通道（关键字白名单）     │
│    ├ files.js   → 文件/对话框/外部链接（R2+R3）        │
│    ├ excel.js / word.js → 导出                        │
│    └ contracts / shipments / installations /         │
│      outsource / credentials / attachments → 业务域    │
│  services/      → 业务函数层：唯一持有写入 SQL 的地方  │
│    ├ db.js      → 数据库接缝（可注入测试替身）         │
│    └ contracts / contractItems / shipments /          │
│      installations / outsource / credentials /        │
│      attachments                                     │
│  database.js    → SQLite via sql.js (not native)     │
│  paths.js       → 所有路径的唯一出口（含边界断言）     │
│  init.sql       → Schema DDL                         │
│  ipc-handlers.js → 已废弃的兼容 shim（转发到 ./ipc）   │
├──────────────────────────────────────────────────────┤
│ Renderer Process (renderer/)                         │
│  index.js       → React entry point                  │
│  App.jsx        → HashRouter, 2 routes               │
│  pages/          → Dashboard, ContractDetail         │
│  components/    → Tabs & reports                     │
│  styles/global.css → All UI styles (single CSS file) │
└──────────────────────────────────────────────────────┘
```

**Security**: `contextIsolation: true`, `nodeIntegration: false`. The renderer never gets `require` or direct Node access — it can only call the named APIs exposed via preload (`window.api.{db, file, dialog, excel, contract, contractItems, shipment, installation, outsource, credential, attachment, word, shell, webUtils}`). **Any change in this area must satisfy the *Electron 安全红线* section at the end of this file.**

**R1 分层（R1 重构后）**：

| 层 | 位置 | 职责 | 渲染层能否碰 |
|---|---|---|---|
| 路由层 | `src/main/ipc/*` | 入参校验（R2）+ 转发 | 否 |
| 业务层 | `src/main/services/*` | 持有全部写入 SQL，事务边界 | 否 |
| 接缝 | `src/main/services/db.js` | 数据库访问接缝（生产转发真实 DB，测试注入替身） | 否 |
| 渲染层 | `renderer/**` | 只发具名业务 API + 受限只读 SELECT | 只能调 `window.api` |

- **写**：渲染层 0 处 SQL。63 处写操作全部下沉为 7 个业务域的具名函数。
- **读**：68 处 SELECT 保留在渲染层，但主进程 `ipc/db.js` 强制关键字白名单
  （sql.js 没有可靠只读模式，`PRAGMA query_only` 在纯 JS 移植里不生效 —— 已实测）。
- **事务**：多表写（发货/安装/外协/凭据）现在在 services 层一个 `transaction()` 内完成，
  失败整单回滚，不再留半截数据。


### Routes

| Path | Component | Description |
|------|-----------|-------------|
| `#/` | Dashboard | Project overview with stats, progress bars, recent activity |
| `#/contract/:id` | ContractDetail | Contract detail — **modules switch via the left sidebar** (no in-page tab bar). `?tab=` selects the module, `?filter=` the upload view |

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

R1 重构后：**没有通用写通道**。`db.run` 已移除，写操作全部走具名业务 API。

```js
// —— 读（受限：主进程强制 SELECT 白名单，见 src/main/ipc/db.js）——
window.api.db.query(sql, params)              // SELECT → rows array

// —— 写（7 个业务域，参数为单个对象）——
window.api.contract.create({ name })           // → { id }
window.api.contract.remove({ id })             // → { changes }
window.api.contract.recalcAmount({ contractId })// → { amount }
window.api.contract.update({ id, fields })    // fields 必须是元数据白名单内的键

window.api.contractItems.create({ contractId, item })
window.api.contractItems.update({ id, contractId, fields })
window.api.contractItems.remove({ id, contractId, is_supplement, sort_order })
window.api.contractItems.bulkDelete({ ids, contractId })
window.api.contractItems.bulkMarkSupplement({ ids, contractId, startSortOrder })
window.api.contractItems.reorder({ ids, contractId })
window.api.contractItems.bulkImport({ contractId, items })

window.api.shipment.create({ contractId, header, items })
window.api.shipment.update({ shipmentId, header, items })
window.api.shipment.remove({ shipmentId })
window.api.shipment.setConfirmed({ shipmentId, confirmed })
window.api.shipment.batchImport({ contractId, imports })

window.api.installation.create/update/remove/setConfirmed/batchImport  // 同上，id 字段为 recordId

window.api.outsource.create({ contractId, header, items })
window.api.outsource.update({ orderId, header, items })
window.api.outsource.remove({ orderId })
window.api.outsource.setSettled({ orderId, settled })

window.api.credential.createPlatform({ contractId, platform, accounts, attachments })
window.api.credential.updatePlatform({ platformId, platform, accounts, attachments, deletedAttachmentIds })
window.api.credential.removePlatform({ platformId })
window.api.credential.removeAccount({ accountId })
window.api.credential.bulkImport({ contractId, groups })

window.api.attachment.create({ sourceType, sourceId, fileType, filePath, originalName })
window.api.attachment.remove({ id })
window.api.attachment.removeByPath({ sourceType, sourceId, filePath })
window.api.attachment.listBySource({ sourceType, sourceId })

// —— 文件 / 对话框 / 导出 / 系统 ——
window.api.file.selectFiles(type)         // 'image' | 'pdf' | 'document' | 'all' → file paths
window.api.file.saveFile(src)             // copy to <installDir>/data/files/<uuid>.<ext> → RELATIVE path "files/<uuid>.<ext>" (DB-storable)
window.api.file.readFile(path)            // accept RELATIVE or absolute; resolves via paths.js → { data: base64, ext }
window.api.file.deleteFile(path)          // accept RELATIVE or absolute; resolves via paths.js
window.api.dialog.selectExcel()           // → file path or null
window.api.dialog.saveFile(opts)          // { data: base64, defaultName, filters } → saved path
window.api.excel.generateWorkbook(opts)   // { sheets, defaultName } → saved path
window.api.excel.parseWorkbook(filePath)  // → 2D array
window.api.excel.generateRequisition(opts)// { shipmentId, contractId } → saved path (请购单)
window.api.excel.generateOutsourceDetail(opts) // { orderId, contractId } → saved path (外协明细)
window.api.word.generateConfirmation(opts)// { shipmentIds, contractId } → saved path (到货确认单)
window.api.word.generateAcceptance(opts)  // { installationIds, contractId } → saved path (项目验收单)
window.api.shell.openPath(filePath)       // 附件（data 内）或本会话导出的文件
window.api.shell.openExternal(url)        // 仅 http / https
window.api.webUtils.getPathForFile(file)  // 拖拽路径（同步在 preload 内授权给主进程）
```

### Webpack Config

Single `webpack.config.js` exports an array of **3 configs**:
1. **mainConfig** — target `electron-main`, entry `src/main/main.js`
2. **preloadConfig** — target `electron-preload`, entry `src/main/preload.js`
3. **rendererConfig** — target `web`, entry `renderer/index.js`, outputs to `dist/renderer/`

### Testing

- Jest with `testEnvironment: 'node'`
- `@testing-library/jest-dom` set up in `setupFilesAfterEnv`
- CSS imports mapped via `identity-obj-proxy`
- Test files live in `src/__tests__/` (NOT colocated)

**service-backed 测试基座**（R1 重构后）：

- `jest-setup.js` 造出完整的 `window.api` 替身：
  - `db.query` / `db.run` 是 **SQL 落点**（mock），`db.run` 带 **R1 守卫**：
    调用栈里出现 `renderer/` 且没有 `src/main/services/` 就抛错 —— 渲染层直连写库会当场炸掉。
  - 七组业务域 API 的**默认实现直连真实 service**（`jest-service-backend.js`），
    所以「渲染层发了什么业务调用 → service 发了什么 SQL」整条链都被覆盖。
- `jest-service-backend.js` 通过 `src/main/services/db.js` 这个接缝注入 SQL 落点替身
  （**不用 `jest.mock('../database')`** —— 那会污染 `database.test.js` 等真库用例）。
- 所有 mock 都是「可复位」的：`mockReset()` 会自动恢复默认实现
  （Jest 30 的 `mockReset()` 会把实现整个清掉，不还原 `jest.fn(impl)` 的初始实现）。
- `global.resetWriteMocks()` 复位全部业务域 mock；`global.writeApiMock('contract.create')` 取 mock。
- **模块切换替身**：合同详情页没有页内 Tab 条了，场景测试里用根目录 `jest-module-nav.jsx`
  （`<ModuleNav />`）模拟左侧导航栏的切换动作（点击 → `navigate(/contract/<id>?tab=xxx)`，
  同一路由实例、不重挂载）——场景测试原有的 `fireEvent.click(screen.getByText('发货记录'))` 断言照常可用。


### State Management

No Redux or external state library. Each component manages its own state via `useState`/`useCallback`. Parent-child communication uses prop callbacks (`onDataChange`) to trigger parent reloads.

### UI 层约定（设计令牌 + 图标）

- **样式唯一来源是 `renderer/styles/global.css`**：所有颜色/间距/圆角/阴影/动效都走 `:root` 里的 CSS 变量（`--color-primary`、`--space-2`、`--radius-md`、`--duration-base`…）。**新增样式不要写新的裸 hex**，先找语义令牌；确实没有再在 `:root` 加一个。
- **风格定位**：Data-Dense Dashboard（数据密集型仪表盘）。主色 `#1e40af` 深蓝 + `#d97706` 琥珀强调，页面底 `#f1f5f9`、卡片白底 + 1px 边框 + 极淡阴影。
- **字体**：纯系统栈（`-apple-system / Segoe UI / PingFang SC / Microsoft YaHei`）。**不要引 Google Fonts**——会违反 CSP 红线 R6（`default-src 'self'`）且离线不可用。
- **可访问性基线**：正文与辅助文字对比度 ≥ 4.5:1（辅助色用 `--color-text-muted` `#475569`，不要用 `#888/#999`）；所有可交互元素有 `:focus-visible` 焦点环；`prefers-reduced-motion` 下自动关闭动画。
- **弹窗关闭规则（2026-12-04 起）**：`.modal-overlay` **不得挂 `onClick`**——点蒙版/空白区域一律不关闭弹窗，避免误触丢失未保存的表单数据。唯一关闭入口是弹窗头部的 ✕ 按钮（`.modal-close` / `btn btn-sm`）。`.modal-content` 上的 `onClick={e => e.stopPropagation()}` 保留作为祖先点击的兜底防护。⚠️ 例外：`ImageViewer` 的 `.image-viewer-overlay` 仍支持点背景关闭（灯箱，无表单数据）。⚠️ 记录详情弹窗（发货 / 安装 / 外协）**页脚不再有「关闭」按钮**——同一弹窗只允许一个关闭入口。
- **按钮入口收敛**（2026-12-07 定稿，改动前先读这段）：
  - 同一功能全站**只保留一个主入口**；每个页面/区域**最多一个 `btn-primary`**；次要操作保持描边按钮（不做文字化）。
  - **导航入口唯一 = 左侧导航栏**：顶栏放品牌名 + 项目切换器，侧栏放全部模块入口。
    页面内**不再有页眉条**（`.page-header` 已删除），也**不再有页内 Tab 条**（`.tab-bar` 已删除）——
    合同详情页的模块切换一律走左侧导航（`?tab=`，非法值回落「合同清单」）。
  - 「新建项目」只在**项目管理页**（`ContractsPage`）：按钮放在**列表左上方的工具条**里（`.toolbar > .toolbar-left`），
    不再是页眉右上角；空状态另有引导按钮，二者互斥渲染。
  - 项目管理页行内**没有「打开」按钮**——整行点击打开，`<tr>` 带 `tabIndex={0}` + `onKeyDown`（Enter / Space）保证键盘可达。
  - 账号管理平台行只剩「编辑」「删除」两个动作（原先「添加账号」与「编辑平台」绑同一个 `openEditModal`，已删）。
  - 记录详情弹窗只有页头 ✕ 一个关闭入口（页脚「关闭」已删）；删除仍是页脚 `btn-danger`。
  - 合同详情页**不再有**「编辑项目信息」「删除项目」「返回总览」「查看项目详情」「导出项目报表」——
    前两个收敛到项目管理页行内，后两个与侧栏/顶栏重复。
  - ⚠️ 外协 Tab 空状态**不要**再放「导出外协明细表」——它原先是恒 `disabled` 的死按钮。
- **侧栏视觉约定**：菜单项用 `grid-template-columns: auto 1fr auto`（图标列固定 → 文字左对齐，分组标题不再被顶到中间）；
  选中态 = 左侧 3px 高亮条 + 淡蓝底（**不是**整块实心蓝）；子项缩进 + 左侧 1px 引导线；
  三段分隔线（概览与清单 │ 业务数据 │ 工具与项目）；深底上的焦点环用 `--color-sidebar-active-bar`（全局蓝环在深底上看不见）。
- **图标**：`renderer/components/Icons.jsx` 提供统一内联 SVG（1.5px 描边、`currentColor`）。**不要用 emoji 当结构性图标**。⚠️ 但带 emoji 的**按钮文案是测试钉死的**（`📋 请购单` / `📋 导出到货确认单` / `📋 导出项目验收单` / `📥 下载模板` / `📤 从Excel导入` / `💰 确认结算` / `✕` 关闭按钮），**不要动这些文案**。
- ⚠️ **被测试钉死、必须保留行内 style 的位置**（改成 class 会挂测试）：
  - Dashboard 进度条填充 div：行内 `width` + `background`（绿 `#2e7d32` / 橙 `#e65100`）——`scenario-2.7` 按 `div[style]` 含 `width:` 与 `background:` 过滤。
  - 清单行 `<tr>` 的行内 `background: #fffde7`（增补）、`<span>` 的行内 `color: #f57f17`（`补:` 前缀）——`scenario-3.6`。
  - 安装超量的「超出!」行内 `color: #c62828`——`scenario-5.3`。
  - `tag-green` / `tag-orange` / `tag-gray` 类名必须保留（颜色可改）——`scenario-2.8`。
- 常用语义类：`.card` `.toolbar` `.toolbar-left` `.stat-card` `.modal-content` `.modal-body` `.modal-footer` `.form-actions`（弹窗底部吸底）`.table-wrap` `.matrix-table` `.record-card` `.detail-table` `.drop-zone` `.num`（右对齐 + 等宽数字）`.col-right` `.col-check` `.cell-muted`。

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
- **NSIS installer + GitHub Release distribution** — `npm run dist` produces `release/智慧工地项目管理工具 Setup 1.0.0.exe` (~113 MB). NSIS: `oneClick:false`, `perMachine:false`, default install to `D:\智慧工地项目管理工具`, fallback `${USERPROFILE}\智慧工地项目管理工具`. Publishing target: **public** repo `DiaoJingwu/construction-mgmt-tool`, first release `v1.0.0` (see *Installer & Distribution* below).
- **Outside-contract total display** — Dashboard shows two stat cards side-by-side: "合同金额 (不含合同外)" (= `contracts.contract_amount`) and "合同总额 (含合同外)" (= Σ all items, runtime-computed). ContractDetail items-tab footer has 3 rows: 合同内小计 (普通+增补) / 合同外小计 (blue text/bg matching marker color) / 总计. Constants in `renderer/utils/threshold.js` (`SHIPMENT_ALARM_THRESHOLD = 0.9`).
- **Shipment 90% alarm** — When 发货产值 (includes 合同外) ≥ 90% of 合同金额 (excludes 合同外), three locations show red alarm: Dashboard 合同金额 card (red value + ⚠️), Dashboard 发货进度 bar (red fill + "⚠️ 已达 X%"), ContractDetail footer 合同内小计行 已发货 cell (red + ⚠️ prefix).
- **R1 安全重构（2026-12-04）** — 写操作整体下沉主进程（`src/main/services/` + `src/main/ipc/`），渲染层零写通道、读通道受限只读；多表写改为单事务（失败整单回滚，修复场景 11.3 的部分写入缺陷）。详见本文件 *Electron 安全红线* R1–R9 与 `docs/重构说明-R1安全重构.md`。

Stub (see `docs/测试场景与成功标准.md` §"已知的「未实现」清单"):
- Date range filtering on records (B9)
- Contract status switching (进行中/已完成) — UI entirely missing (B7)

Note: ShipmentReport / InstallReport "导出Excel" (B4, B5) is **implemented** (`handleExportExcel`) — 2026-12-07.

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
- **GitHub publish target** (`package.json` → `build.publish`): owner `DiaoJingwu`, repo `construction-mgmt-tool`（**public**，见上方"Update feed"）。
- **GitHub repo**: https://github.com/DiaoJingwu/construction-mgmt-tool
- **First release**: https://github.com/DiaoJingwu/construction-mgmt-tool/releases/tag/v1.0.0
- **Anonymous download setting**: 仓库已公开，release 资产可匿名下载（实测 v1.0.4 的 `latest.yml` 匿名下载计数 29）。
- **`release/` and `data/` are gitignored** — never commit build artifacts or dev-time DB.
- **代码签名（R7）**：当前**没有**签名证书，`npm run dist` 出的是未签名包（用户需「更多信息 → 仍要运行」）。
  - 签名脚手架：`build/electron-builder.signed.cjs` + `npm run dist:signed`，证书通过
    `$env:WIN_CERT_FILE` / `$env:WIN_CERT_PASSWORD` 传入，产物落到 `release-signed\`。
    详见 **`scripts/sign-release.md`**。
  - ⚠️ 证书**不能**写进 `package.json` 的 `build.win.certificateFile`：electron-builder 的
    `${env.X}` 宏在变量缺失时会直接抛 `InvalidConfigurationError`，会让"没证书也要能出包"的
    默认流程挂掉。

### Test Suite

- **76 test suites / 679 tests**（2026-12-07 复测全绿）。
- R1 重构新增的专项单测：
  `ipc-db-readonly.test.js`（只读白名单）、`ipc-validate.test.js`（入参校验）、
  `ipc-paths-boundary.test.js`（R3 路径边界）、`ipc-files-handlers.test.js`（R2/R3/R9）、
  `ipc-handlers-registry.test.js`（R9 channel 注册表 + 非法入参被拒）、
  `r1-renderer-no-write.test.js`（preload 无写通道 + 渲染层直连写库守卫）、
  `services-business.test.js`（业务函数跑真实内存 SQLite，含事务回滚验证）。
- 更早新增：`paths.test.js`、`migrate.test.js`、`database.migration-v8.test.js`。

## Electron 安全红线

> 改动 `src/main/`、`src/main/preload.js`、`renderer/` 中任何涉及进程边界、IPC、文件、网络的代码前，先读这一节。
> 配套通用规范：`electron-development` 技能（`~/.minimax/skills/electron-development/`）。本节是该技能的**项目级落版**，与通用规范冲突时以本节为准。

### 现状基线（已达标，不要回退）

| 项 | 位置 | 状态 |
|---|---|---|
| `contextIsolation: true` / `nodeIntegration: false` | `src/main/main.js` | ✅ 保持 |
| preload 只用 `contextBridge` 暴露具名方法 | `src/main/preload.js` | ✅ 保持 |
| preload **不暴露任何写通道**（无 `db.run`） | `src/main/preload.js:12-14` | ✅ 保持 |
| CSP `default-src 'self'`，无 `unsafe-eval` | `renderer/index.html` | ✅ 保持 |
| 全部 IPC 走 `ipcMain.handle`（invoke/await），无裸事件通道 | `src/main/ipc/`（49 个 channel） | ✅ 保持 |
| 写 SQL 只存在于 `src/main/services/` | `src/main/services/*` | ✅ 保持 |
| 读通道强制 SELECT 白名单 | `src/main/ipc/db.js` | ✅ 保持 |
| 每个 handler 入参在主进程校验 | `src/main/ipc/validate.js` | ✅ 保持 |
| 附件路径做 data 目录边界断言 | `src/main/paths.js` + `src/main/ipc/files.js` | ✅ 保持 |
| `shell:openExternal` 只放行 http/https | `src/main/ipc/files.js` | ✅ 保持 |
| `setWindowOpenHandler` / `will-navigate` 已加 | `src/main/main.js` | ✅ 保持 |
| 自动更新先问用户再下载、失败不阻塞使用 | `src/main/updater.js` | ✅ 保持 |

### 红线清单

**R1 · 渲染层不得执行任意 SQL**
- 现状（已整改）：`window.api.db.run` **已从 preload 移除**，渲染层没有任何写通道。
  63 处写操作全部下沉到 `src/main/services/` 的 7 个业务域具名函数；
  `src/main/ipc/` 只做入参校验 + 转发，不含业务 SQL。
- 读侧：68 处 `SELECT` 仍留在渲染层，但主进程 `src/main/ipc/db.js` 强制关键字白名单
  （必须以 `SELECT`/`WITH` 开头、禁分号多语句、19 个写关键字按词边界拉黑），
  渲染层因此**拿不到任何写入通道**。
  ⚠️ sql.js 没有可靠只读模式（`PRAGMA query_only` 在纯 JS 移植里不生效，已实测），
  应用层白名单是唯一可靠的主防线。
- 红线：新增查询/写入一律走「主进程具名业务函数」，preload 只暴露这层薄封装，渲染层不出现 SQL 字符串。
- 回归防线：`src/__tests__/r1-renderer-no-write.test.js` 断言 preload 无 `db.run`、
  渲染层源码无 `api.db.run`；测试基座的 `db.run` 落点带守卫，渲染层直连写库当场抛错。

**R2 · IPC 入参一律在主进程校验**
- 现状（已整改）：校验工具集中在 `src/main/ipc/validate.js`，每个 `ipcMain.handle` 都在主进程
  过一遍类型/枚举/边界校验，不通过就 reject。
- 红线：新增/修改 handler 时同步补校验（正常路径 + 拒绝路径）。
- 重点：`shell:openExternal` 只允许 `http:` / `https:`（`src/main/ipc/files.js` 的 `assertSafeExternalUrl`）。
  校验必须落在主进程——渲染层靠「自己拼 `https://` 前缀」不构成防护。
- 键名白名单：`contract:update` / `contractItem:*` 的字段名走 `requireAllowedKeys`，
  防止键名被拼进 SQL（`src/main/services/contracts.js` 再校验一次，纵深防御）。

**R3 · 文件路径必须限制在 data 目录内**
- 现状（已整改）：`paths.resolveAttachmentPathSafe()` 做 `path.resolve()` + 边界断言
  （`abs === base || abs.startsWith(base + path.sep)`），越界直接抛错。
- 适用范围：`file:readFile` / `file:deleteFile` / `shell:openPath`。
- 例外：`file:saveFile` 与 `excel:parseWorkbook` 的外部文件靠「会话内授权路径集合」
  （`file:selectFiles` / `dialog:selectExcel` / 本进程导出 / 拖拽同步授权）保证安全，
  不要误用 data 目录边界去卡它。

**R4 · 不得放宽渲染进程的 Node 权限**
- 红线：`webPreferences` 必须写死 `contextIsolation: true`、`nodeIntegration: false`；禁止 `enableRemoteModule`、`webSecurity: false`、`allowRunningInsecureContent`。
- preload 暴露的每个方法都要是**具名**的，禁止「任意 channel 转发」式的通用 send/on。

**R5 · 必须管控窗口导航与新开窗口**
- 现状（已整改）：`src/main/main.js` 创建窗口后加了
  `webContents.setWindowOpenHandler()`（仅 http/https 走 `shell.openExternal`，其余 deny）
  与 `webContents.on('will-navigate')`（只允许当前同源地址）。
- 红线：新增窗口或链接跳转时，这两处必须同步处理。

**R6 · CSP 不得放宽**
- 红线：`script-src` 保持 `'self'`，不得加 `unsafe-eval` / `unsafe-inline`；`style-src 'unsafe-inline'` 仅因 style-loader 运行时注入而保留，不得升级为全局 `unsafe-inline`。
- 新增图片/字体/接口来源时按单项精确添加 `img-src` / `font-src` / `connect-src`，禁止 `*`。

**R7 · 打包必须做代码签名**
- 现状：仓库**没有**代码签名证书 → `npm run dist` 出的是未签名包，会被 Windows SmartScreen 拦截。
- 已就位的脚手架：`build/electron-builder.signed.cjs` + `npm run dist:signed`，
  证书经 `$env:WIN_CERT_FILE` / `$env:WIN_CERT_PASSWORD` 注入（不落盘、不进 git 历史），
  产物在 `release-signed\`。操作步骤见 **`scripts/sign-release.md`**。
- ⚠️ 证书**不能**写进 `package.json` 的 `build.win.certificateFile`：electron-builder 的
  `${env.X}` 宏在变量缺失时抛 `InvalidConfigurationError`，会让默认（无证书）出包流程挂掉。
- 红线：对外发布前配置签名；确未配置时**必须在发布说明中明确告知用户需手动放行**
  （「更多信息 → 仍要运行」），不得默认「先发了再说」。

**R8 · 自动更新的发布目标必须可匿名下载**
- 现状（已核实）：仓库 `DiaoJingwu/construction-mgmt-tool` 为 **public**
  （GitHub API 返回 `"private": false, "visibility": "public"`），
  v1.0.4 的 `latest.yml` 匿名下载计数 29 → electron-updater 可匿名拉取，**R8 已达标**。
- 红线：改动更新链路前先人工核实一次仓库可见性，不要凭文档推断；
  若将来转私有，必须开启 Settings → General → Features →「Allow users to download release assets without a GitHub account」。

**R9 · 新增或修改 IPC handler 必须配测试**
- 现状（已整改）：`src/__tests__/ipc-handlers-registry.test.js` 断言 49 个 channel 全部注册、
  没有 `db:run`，并对每个域给出「非法入参被拒」用例；
  `src/__tests__/ipc-files-handlers.test.js` 覆盖文件/链接 handler 的正常与拒绝路径。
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

- `src/main/ipc/` 已按业务域拆开，但 `excel.js`（16 KB）与 `word.js`（18 KB）仍偏大；
  继续加导出逻辑前可再按「生成器」维度拆。
- 目前没有 Electron 层 E2E（Playwright / Spectron），迁移、`saveDb`、updater、NSIS 安装这几段没有自动化覆盖，改动风险目前靠人工兜底。
