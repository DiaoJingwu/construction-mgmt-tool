# 智慧工地项目管理工具 — 系统架构

> 受众：第一次接触本项目的开发者 / 运维 / 下游同事。
> 本文讲**系统怎么工作**。
> 规则红线见仓库根 [`CLAUDE.md`](../CLAUDE.md)；接口清单见 [api-reference.md](api-reference.md)；
> 打包发布见 [release-and-distribution.md](release-and-distribution.md)；人工验收场景见 [测试场景与成功标准.md](测试场景与成功标准.md)。

---

## 1. 一句话概览

本地桌面端 Electron + React 应用：管理施工合同 → 跟踪发货 / 安装进度 → 记录外协人工成本。
全部数据存在**本地 SQLite**（sql.js，纯 JS 移植），**无云依赖、无服务端**。

## 2. 技术栈与关键取舍

| 层 | 选型 | 注意 |
|---|---|---|
| 桌面壳 | Electron | NSIS 打包，数据跟安装目录走（§4） |
| 数据库 | **sql.js**（Emscripten 纯 JS SQLite） | **不是 better-sqlite3**——设计文档写的是 better-sqlite3，实现换成了 sql.js。好处：不需要原生模块重编译；代价：**没有可靠的只读模式**（§5） |
| 前端 | React + HashRouter（3 个路由） | 无 Redux / 状态库，组件各自 `useState` / `useCallback`，父子通信靠 `onDataChange` 回调；跨组件只共享「合同上下文」（`context/ContractContext.jsx`） |
| 构建 | Webpack，**3 个独立 config** | main / preload / renderer 分开打包，产物在 `dist/` |
| 测试 | Jest + @testing-library/jest-dom | 单测集中在 `src/__tests__/`（**不与源码同目录**） |

## 3. 进程模型与分层

```
┌──────────────────────────────────────────────────────┐
│ 主进程 src/main/                                      │
│  main.js        → 生命周期、窗口、迁移、更新器接线      │
│  preload.js     → contextBridge 暴露 window.api       │
│  paths.js       → 所有路径的唯一出口（含边界断言）      │
│  database.js    → sql.js 封装 + 迁移                   │
│  init.sql       → 新库 schema DDL                     │
│  ipc/           → IPC 路由层：入参校验 + 转发（无业务 SQL）│
│  services/      → 业务层：唯一持有写入 SQL + 事务边界   │
│  updater.js     → electron-updater 客户端              │
├──────────────────────────────────────────────────────┤
│ 渲染进程 renderer/                                    │
│  index.js → App.jsx(HashRouter)                       │
│    └ AppShell.jsx = 通栏顶栏 + 深色侧栏 + 工作区        │
│      ├ context/ContractContext.jsx（合同列表 + 当前项目）│
│      └ pages/(Dashboard, ContractDetail, ContractsPage) │
│  styles/global.css → 全部 UI 样式（设计令牌 + 语义类）    │
└──────────────────────────────────────────────────────┘
```

### 3.1 R1 分层（R1 安全重构后）

| 层 | 位置 | 职责 | 渲染层能否碰 |
|---|---|---|---|
| 路由层 | `src/main/ipc/*` | 入参校验（R2）+ 转发 | 否 |
| 业务层 | `src/main/services/*` | 持有全部写入 SQL，事务边界 | 否 |
| 接缝 | `src/main/services/db.js` | 数据库访问接缝（生产转发真实 DB，测试注入替身） | 否 |
| 渲染层 | `renderer/**` | 只发具名业务 API + 受限只读 SELECT | 只能调 `window.api` |

### 3.2 一次写操作的完整路径

```
renderer 组件
  → window.api.shipment.create({ contractId, header, items })   ← preload 薄封装
  → ipcMain.handle('shipment:create')                            ← ipc/shipments.js：入参校验
  → services/shipments.create()                                  ← 业务层：拼 SQL、开事务
  → services/db.js → database.js → sql.js                       ← 接缝 → 真实 DB
```

多表写（发货单主表 + 明细、安装单、外协单、凭据）都在 services 层的**同一个 `transaction()`** 内完成，
失败整单回滚，不会留半截数据。

## 4. 数据目录：所有路径的唯一出口

路径**全部**经由 `src/main/paths.js`
（`getInstallDir / getDataDir / getDbDir / getFilesDir / getDbPath / resolveAttachmentPath / isDataDirWritable`）。
`database.js` 与 IPC handler **不直接碰** `process.env.APPDATA`。

```
<installDir>/
└── data/
    ├── db/construction.db [+ -wal / -shm]   ← paths.getDbPath()
    ├── files/<uuid>.<ext>                   ← paths.getFilesDir()（附件）
    └── .migrated-from-appdata               ← 迁移标记（仅迁移过时生成）
```

- **打包后**：`installDir = dirname(app.getPath('exe'))` → 数据库跟着安装包走，便于整体迁移 / 分享。
- **开发模式**（`npx electron .`；`npm run dev` 因缺 `cross-env` 不可用）：`installDir = app.getAppPath()` → 落在仓库根 `data/`（已 gitignore）。
- **首次启动迁移**（`src/main/migrate.js`，在 `main.js` 里 `initDatabase` 之前调用）：
  检测到旧 `%APPDATA%/construction-mgmt-tool/` 数据时弹模态询问「迁移 / 跳过」；
  迁移会复制库与附件、把 `attachments.file_path` 改写成相对路径 `files/<uuid>.<ext>`、写迁移标记；
  失败则回滚 `data/` 并抛错。
- **写探针**：`database.initDatabase()` 先 `isDataDirWritable()`，安装目录只读（如装在 `C:\Program Files\`）时弹错误框并退出。

> ⚠️ **附件路径是相对路径**（`files/<uuid>.<ext>`）。主进程做任何 `fs.*` / `shell.openPath` 前必须先
> `resolveAttachmentPath(file_path)`；渲染层**不能**用 `<img src={'file:///' + file_path}>`，
> 要用 `renderer/components/AttachmentImage.jsx`（走 `window.api.file.readFile` 取 base64）。

## 5. 数据库

### 5.1 表结构（16 张表）

```
contracts ──→ contract_items
contracts ──→ shipments ──→ shipment_items ──→ contract_items
contracts ──→ installations ──→ installation_items ──→ contract_items
contracts ──→ outsource_orders (is_settled) ──→ outsource_items (remark)
contracts ──→ credential_platforms ──→ credential_accounts
contracts ──→ acceptance_uploads ──→ acceptance_upload_items ──→ shipments/installations/outsource_orders
contracts ──→ shipment_express ──→ shipment_express_items ──→ contract_items（发货运单：快递单号 ↔ 货物明细 多对多）
attachments (多态：source_type + source_id，用于 shipments/installations/outsource/credential/acceptance_upload)
db_version (迁移版本追踪)
```

### 5.2 迁移

新库直接吃 `init.sql` 的全量 DDL；旧库走 `database.js` 的 `runMigrations()`，
按 `db_version` 表逐版本升级，并用 `PRAGMA table_info` 判列是否存在。**当前版本：11**。

> ⚠️ 新增表**必须同时写进 `init.sql`** —— 新库只跑 `init.sql`、不跑迁移（`database.js` 的 `initDatabase()`），
> 单测的内存库同理。

| 版本 | 内容 |
|---|---|
| v1 | 基础 schema（`init.sql`） |
| v2 | `outsource_items.remark` + `outsource_orders.is_settled` |
| v3 | 7 个合同元数据列（`contract_no`/`party_a`/`party_b`/`signing_date`/`start_date`/`end_date`/`acceptance_standard`） |
| v4 | 旧 `is_supplement=1` 语义改为「合同外」，「增补」值迁移到 `2` |
| v5 | `outsource_orders.installation_id` 外键 + 唯一索引（外协单关联安装记录） |
| v6 | `credential_platforms` + `credential_accounts` |
| v7 | `shipments.delivery_date` + `shipments.service_entry_date` |
| v8 | 重算 `contracts.contract_amount`，排除「合同外」项 |
| v9 | `acceptance_uploads` + `acceptance_upload_items`；存量确认附件（pdf/word）按 `(source_type, source_id)` 收编为历史单据 |
| v10 | `shipment_express` + `shipment_express_items`（发货运单 / 快递单号）+ `contracts.contact_phone`（联系电话，查快递取后四位） |
| v11 | 发货「发货单号」改名为「备注」：把存量 `shipments.doc_no` 复制进 `shipments.remark`（**幂等**：仅当 remark 为空且 doc_no 非空才写；`doc_no` 列保留不删） |

### 5.3 关键不变量

- **安装量 ≤ 发货量**：超量只标红「超出!」提示，**不阻止保存**（设计如此，非 bug）。
- **发货「备注」取代「发货单号」**：表单与展示一律读写 `shipments.remark`；
  `shipments.doc_no` 仅作历史遗留列保留（不再由表单写入，也不 DROP），
  v11 迁移把存量 `doc_no` 复制进 `remark`（幂等：仅当 remark 为空且 doc_no 非空才写）。
  展示处（发货卡片副标题、详情弹窗标题、到货确认单列、首页最近动态、验收上传候选标签）统一读 remark。
- **归档项目只读**：`contracts.status = '归档'` 的项目，一切写入被
  `src/main/services/contractGuard.js` 拒绝（抛「项目已归档，不可修改」）；
  **唯一放行的是 `contract.setStatus`（归档 ↔ 恢复）**。
  归档判定：**仅 `'归档'` 视为归档**，其余取值一律视为进行中 → 存量数据零改动。
  （归档判定本身不需要迁移；`db_version` 现为 11，v10 引入发货运单、v11 是发货「备注」改名。）
  闸门放在 **service 层**（唯一持有写 SQL 的地方），渲染层隐藏按钮只是体验层；
  `update` / `remove` 这类只传记录 id 的接口靠 `assertEntityWritable` 反查所属合同。
  详见 [CLAUDE.md 业务不变量](../CLAUDE.md#业务不变量改数据逻辑前必看)。
- **级联删除**：删合同 → FK 级联清掉清单、发货、安装、外协、凭据、验收上传单。
- **`contract_amount` = Σ(合同清单项 `total_price`)，排除「合同外」项**（`is_supplement != 1`），
  即只含「普通 + 增补」；「合同外」合计在 Dashboard 与合同详情单独展示。
- **`is_supplement` 是三态**：`0` 普通 / `1` 合同外（蓝底 `#e3f2fd`，前缀「外:」）/ `2` 增补（黄底 `#fffde7`，前缀「补:」）。
  排序恒为 `ORDER BY CASE is_supplement WHEN 0 THEN 0 WHEN 2 THEN 1 WHEN 1 THEN 2 END, sort_order, id`
  （普通 → 增补 → 合同外）；`sort_order` 按组内各自连续编号，界面用 `idx+1` 跨组连续显示。
- **确认状态只由验收上传单驱动**：`shipments.customer_confirmed` / `installations.customer_confirmed` /
  `outsource_orders.is_settled` 只能被 `services/acceptanceUploads.js` 写。
  建单置 1，删单 / 移除关联回退 0；新建记录恒为 0。
- **编辑记录不重置确认状态**：`shipments.update` / `installations.update` 的 SQL **不写** `customer_confirmed`
  （早前写表单值，勾选框下线后会把已确认记录清零）。
- **一条记录同时只能被一张上传单关联**：service 层校验。
  `acceptance_upload_items.source_id` 是多态引用（三张主表 id 空间重叠），
  任何按 `source_id` 查关联的 SQL **必须** join `acceptance_uploads` 并限定 `au.source_type`。

### 5.4 sql.js 的坑（必读）

`db.export()` 会把 **`last_insert_rowid()` 和 `getRowsModified()` 一起重置为 0**。
`database.run()` 里必须在 `saveDb()` **之前**把这两个值取出来。
内存库测试永远抓不到这个 bug（`saveDb()` 是空操作）——要验证真实落盘路径，
必须用临时 `dataDir` 调 `initDatabase()`。回归用例：`src/__tests__/database.lastInsertRowid.test.js`。

- **`db.export()` 还会把 `PRAGMA foreign_keys` 重置为 OFF** → **真实 App 里外键级联全程不生效**
  （`saveDb()` 每次写库都会 export）。内存库不 export，所以单测里 FK 级联是好的，
  **单测全绿也掩盖不了这个问题**。
  - 后果：删合同后，其清单项 / 发货记录 / 运单等子行会变成孤儿（实测真实库有 355 处外键违例）。
  - **约定**：凡是「父记录删除 → 子记录应随之消失」的地方，都要在 service 层**显式清理**，
    不能只靠 `ON DELETE CASCADE`。示例见 `services/express.js` 的 `remove()` /
    `removeByShipment` / `removeByContract` / `removeItemLinks`，以及 `services/shipments.js`
    的 `remove()`。
  - **测试这类逻辑必须走真实落盘路径**（临时 `dataDir` + `initDatabase()`）：
    内存库不 export，FK 始终为 ON，级联会替我们把关联行删掉 → 测试是**假绿**。
    回归用例：`src/__tests__/express-delete-cascade.test.js`。

## 6. 业务域

9 个业务域，对应 `src/main/services/` 下的模块（外加接缝 `db.js`）：
`contracts` / `contractItems` / `shipments` / `installations` / `outsource` / `credentials` / `attachments` /
`acceptanceUploads` / `express`（发货运单 / 快递单号）。
每个域的具名函数列表见 [api-reference.md](api-reference.md#3-写通道9-个业务域)。

## 6.1 前端外壳与导航

```
┌─────────────────────────────────────────────────────────────┐
│ 智慧工地项目管理工具                    [ 项目名称 ▾ 支持切换 ]  │ .app-topbar
├──────────────┬──────────────────────────────────────────────┤
│ 总览          │                                              │
│ 合同清单      ├──────────────────────────────────────────────┤
│ 发货管理 ▾    │                                              │
│  ├ 发货记录   │            工作区（自适应铺满）               │ .page-content
│  └ 发货验收上传│                                             │
│ 安装管理 ▾    │   （无页眉条、无页内 Tab 条：导航入口唯一）      │
│ 外协管理 ▾    │                                              │
│ 项目账号管理  │                                              │
│ 发货报表      │                                              │
│ 安装报表      │                                              │
│ 项目管理      │                                              │
└──────────────┴──────────────────────────────────────────────┘
   .sidebar（深色 220px 固定）        .workspace（纵向滚动容器）
```

- **路由**：`#/` 项目总览、`#/contracts` 项目管理、`#/contract/:id?tab=` 合同详情。
- **合同上下文**：`context/ContractContext.jsx` 持有合同列表与当前项目 id，与 URL `?contractId=`
  双向同步；顶栏切换器（`ContractSwitcher`）与侧栏共用它。合同列表只由主进程具名读
  `contract:list` 加载（渲染层不自己写 SELECT）。
- **模块可寻址**：合同详情页的 10 个模块同步到 `?tab=`。侧栏「发货验收上传 / 安装验收上传 /
  外协结算上传」是**独立模块**（`shipment-accept` / `installation-accept` / `outsource-accept`），
  各自渲染 `AcceptanceWorkbench` —— 确认单的上传与关联记录的确认状态都从这里驱动。
- **项目归档状态（进行中 / 归档）**：
  - 「项目管理」页行内提供「归档 / 恢复」，列表顶部有状态筛选（全部 / 进行中 / 归档）；
    归档行整行置灰（`.row-archived`），只剩「恢复」。
  - 顶栏切换器**只列进行中的项目**；正在查看归档项目时用灰色「XXX（已归档）」`disabled` option 承接。
  - 归档项目详情页顶部有只读提示条（`.readonly-banner`），`readOnly` 向下传给
    5 个 Tab + 3 个验收工作台 → 所有写入口隐藏，**查看与导出全部保留**。
  - 真正的闸门在主进程 `services/contractGuard.js`（见 §5.3）。

## 7. 已知技术债与未修缺陷

### 7.1 未修缺陷（会真实影响用户）

| 项 | 影响 | 说明 |
|---|---|---|
| **`src/main/init.sql` 未打进产物** | 新装环境首次启动缺表 | `database.js` 从 `path.join(__dirname, 'init.sql')` 读 DDL，而 `webpack.config.js` 只打包 `dist/**/*`，`src/main/init.sql` **不会**被复制到 `dist/main/` → 新库走 `initDatabase()` 的「isNew」分支时读不到文件。修法：在 webpack 加 copy 步骤，或把 DDL 内联进 `database.js` |
| **`npm run dev` 不可用** | 开发启动报 `'cross-env' is not recognized` | `package.json` 的 `dev` 脚本用 `cross-env`，但该依赖未安装。开发启动改用 `npx electron .`（用旧 bundle，改代码后须先 `npm run build`） |
| **`release/win-unpacked` 的 `app.asar` 被占用** | 覆盖式打包失败 | 系统进程（疑似安全软件 / 索引器）持有句柄，删不掉也覆盖不了。绕行：`npx electron-builder --config.directories.output=release-temp`，再把产物搬回 `release/`（`release-*/` 已在 `.gitignore`） |

### 7.2 技术债（不阻塞使用）

| 项 | 现状 | 建议 |
|---|---|---|
| `src/main/ipc/excel.js`、`word.js` | 单文件偏大 | 继续加导出逻辑前按「生成器」维度拆 |
| 无 Electron 层 E2E（Playwright / Spectron） | 迁移、`saveDb`、updater、NSIS 安装无自动化覆盖 | 改动这几段时靠人工兜底 |
| astryx 改造停在批次 6 | 批次 5「视觉接管」已撤销；全局样式未降层，astryx 组件封装与令牌桥接仍在用 | 详见 [ui/astryx-token-mapping.md](ui/astryx-token-mapping.md) 的「接入状态」 |
