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
│      ├ pages/(Dashboard, ContractDetail, ContractsPage) │
│      ├ components/DataTable.jsx（通用表格）             │
│      ├ components/RecordDrawer.jsx（右侧只读抽屉）      │
│      ├ components/SearchInput.jsx（共用搜索框）         │
│      ├ hooks/useColumnWidths.js（列宽持久化）            │
│  styles/global.css → 业务 UI 样式（设计令牌 + 语义类）    │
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
- **建库脚本进产物**：`webpack.config.js` 的 `CopyInitSqlPlugin` 把 `src/main/init.sql` 复制到 `dist/main/init.sql`
  （`database.js` 用 `path.join(__dirname, 'init.sql')` 读它）——打包后必须实地确认这个文件在产物里。
- **导出模板进产物**：`webpack.config.js` 的 `CopyTemplatesPlugin` 把 `src/templates/` 下的三个模板
  （到货确认单.docx / 项目验收单.docx / 请购单模板.xlsx）复制到 `dist/main/templates/`。
  模板定位统一走 `src/main/templatePath.js`（**列候选路径、逐个试存在性**，不要数目录层级 ——
  `__dirname` 深度随「打包 / 跑 bundle / 直跑源码」变化，数层级必然错位，曾导致导出报「模板文件缺失」）。

> ⚠️ **附件路径是相对路径**（`files/<uuid>.<ext>`）。主进程做任何 `fs.*` / `shell.openPath` 前必须先
> `resolveAttachmentPath(file_path)`；渲染层**不能**用 `<img src={'file:///' + file_path}>`，
> 要用 `renderer/components/AttachmentImage.jsx`（走 `window.api.file.readFile` 取 base64）。

## 5. 数据库

### 5.1 表结构（19 张表）

```
contracts ──→ contract_items
contracts ──→ shipments ──→ shipment_items ──→ contract_items
contracts ──→ installations ──→ installation_items ──→ contract_items
contracts ──→ outsource_orders (is_settled + unit_id/unit_contact/unit_phone, v17 单位快照) ──→ outsource_items (remark)
outsource_units（外协单位库 v17：全 app 共享，**不挂 contract_id** 的全局表；记录按 unit_id + 四列快照引用）
contracts ──→ outsource_orders ──→ outsource_record_links ──→ installations（外协单 ↔ 关联记录，可多条；图片自动复制过来）
contracts ──→ credential_platforms ──→ credential_accounts
contracts ──→ acceptance_uploads ──→ acceptance_upload_items ──→ shipments/installations/outsource_orders
contracts ──→ shipment_express ──→ shipment_express_items ──→ contract_items（发货运单：快递单号 ↔ 货物明细 多对多）
contracts ──→ project_files（项目文件：文件名称 + 文件大小 + 上传日期 + 收藏标记；文件本体在 data/files）
attachments (多态：source_type + source_id，用于 shipments/installations/outsource/credential/acceptance_upload)
db_version (迁移版本追踪)
```

### 5.2 迁移

新库直接吃 `init.sql` 的全量 DDL；旧库走 `database.js` 的 `runMigrations()`，
按 `db_version` 表逐版本升级，并用 `PRAGMA table_info` 判列是否存在。**当前版本：17**。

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
| v12 | `project_files`（项目文件管理：按项目上传 PDF / Word / Excel / PPT，记录留「文件名称 + 备注 + 日期」，文件本体在 data/files）+ `idx_project_files_contract` |
| v13 | `project_files.remark`（项目文件备注列：`ALTER TABLE ADD COLUMN remark TEXT NOT NULL DEFAULT ''`；新库 `init.sql` 已带该列，迁移判到列存在就跳过） |
| v14 | `acceptance_uploads.construction_amount` + `acceptance_uploads.purchase_amount`（验收上传单的施工金额 / 采购金额：`ALTER TABLE ADD COLUMN ... REAL NOT NULL DEFAULT 0`；**实际结算金额不入库**，由两者相加得出） |
| v15 | `outsource_record_links`（外协单 ↔ 关联记录：一条外协单可关联**多条**安装记录；图片改为从关联记录自动拉取并复制成外协单自己的附件）。迁移同时**幂等回填**存量 `outsource_orders.installation_id` → 关联行 |
| v16 | `project_files.file_size`（文件大小，字节；导入时落库，存量为 NULL）+ `project_files.is_favorite`（收藏标记 0/1） |
| v17 | `outsource_units`（外协单位库新表：name/contact/phone/is_active，名称唯一索引；**全库第一个不挂 contract_id 的业务表**）+ `outsource_orders` 加 `unit_id` / `unit_contact` / `unit_phone`（名称快照沿用 `outsourcer` 列）+ **历史自由文本单位名 TRIM 去重一次性导入**（INSERT OR IGNORE 幂等；老记录原文不改写，无需用户确认） |

### 5.3 关键不变量

- **安装量 ≤ 发货量**：超量只标红「超出!」提示，**不阻止保存**（设计如此，非 bug）。
- **发货「备注」取代「发货单号」**：表单与展示一律读写 `shipments.remark`；
  `shipments.doc_no` 仅作历史遗留列保留（不再由表单写入，也不 DROP），
  v11 迁移把存量 `doc_no` 复制进 `remark`（幂等：仅当 remark 为空且 doc_no 非空才写）。
  展示处（发货抽屉标题、列表备注列、到货确认单列、首页最近动态、验收上传候选标签）统一读 remark。
- **归档项目只读**：`contracts.status = '归档'` 的项目，一切写入被
  `src/main/services/contractGuard.js` 拒绝（抛「项目已归档，不可修改」）；
  **唯一放行的是 `contract.setStatus`（归档 ↔ 恢复）**。
  归档判定：**仅 `'归档'` 视为归档**，其余取值一律视为进行中 → 存量数据零改动。
  （归档判定本身不需要迁移；`db_version` 现为 17，v10 引入发货运单、v11 是发货「备注」改名、v12 新增 `project_files` 表、v13 加 `project_files.remark`，v14 加验收上传单的施工 / 采购金额两列，v15 加 `outsource_record_links` 外协关联记录表，v16 加 `project_files.file_size` / `project_files.is_favorite`，v17 加 `outsource_units` 全局单位库与外协单单位快照列——单位库是全局数据，**不受归档闸门约束**。）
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
- **外协两个成本口径（不可混用）**：
  - **外协总提出成本** = Σ `outsource_orders.total_amount`（当前项目）→ 外协记录页工具栏（原「外协总成本」只改名）。
  - **外协总实际发生成本** = Σ(`acceptance_uploads.construction_amount + purchase_amount`)，
    且只算 `source_type = 'outsource'` 的单据 → 外协结算上传页工具栏，**总览页「外协成本」项也取这个口径**。
  - 取数走 `services/acceptanceUploads.js` 的 `actualCostTotal()`（IPC `acceptanceUpload:actualCostTotal`），
    按 `contract_id` + `source_type` 过滤，实时按库里现存单据算。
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

10 个业务域，对应 `src/main/services/` 下的模块（外加接缝 `db.js`）：
`contracts` / `contractItems` / `shipments` / `installations` / `outsource` / `credentials` / `attachments` /
`acceptanceUploads` / `express`（发货运单 / 快递单号）/ `projectFiles`（项目文件）。
每个域的具名函数列表见 [api-reference.md](api-reference.md#3-写通道10-个业务域)。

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
   .sidebar（深色 220px；可收起为 56px 窄图标栏）        .workspace（纵向滚动容器）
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

## 6.2 记录类页面：通用表格 + 右侧只读抽屉

2026-12-12 起的界面改版把「发货 / 安装 / 外协」三个记录页与三个「验收上传」工作台统一到同一套表格
与同一套详情载体。新增的共用组件 / hooks 各只干一件事：

| 组件 | 文件 | 职责 |
|---|---|---|
| `DataTable` | `renderer/components/DataTable.jsx` | 只管表格：`colgroup` 百分比 + `table-layout: fixed` + 吸顶表头 + 列宽拖拽热区 + 最左复选框列（表头带全选）+ 长文本省略号与悬停浮层（`TruncatedText`）+ 行点击回调。操作列内容由各页通过列定义的 `render` 插槽传入，组件本身不认识业务 |
| `RecordDrawer` | `renderer/components/RecordDrawer.jsx` | 右侧只读抽屉：宽 560px、半透明蒙版、单栏纵向滚动、底部一个「关闭」；点蒙版或 Esc 退出。原生 `<dialog>` + `showModal()`，走 top layer，层级盖得住任何弹窗 |
| `SearchInput` | `renderer/components/SearchInput.jsx` | 共用搜索框：框内左侧放大镜 + 有内容时出现的清空按钮，宽 300px |
| `useColumnWidths` | `renderer/hooks/useColumnWidths.js` | 列宽拖拽计算与持久化：只存**百分比**到 `localStorage`（key = `datatable.columns.<tableId>`）；固定列（复选框列 / 操作列）不参与拖拽也不进存储；快照非法时静默回落默认 |
| `useRecordFlash` | `renderer/hooks/useRecordFlash.js` | 保存后滚动定位 + 新/改行高亮闪烁：发货 / 安装 / 外协三页原先三份近拷贝，2026-12-28 冗余清理时收敛于此（行为时序不变） |

交互规则（代码里就是这样，不要另起一套）：

- **点单行**打开对应记录的抽屉；**操作列没有「查看」按钮**
  （发货 = 编辑 / 删除 / 回填快递单 / 📋 请购单；安装、外协 = 编辑 / 删除；验收上传单 = 编辑 / 删除）。
- **抽屉只读**：不放编辑 / 删除 / 上传。所有写操作只在列表操作列与新增·编辑弹窗里。
- **新增与编辑仍用居中弹窗**（`ui/Modal`）；**图片与附件的拖拽上传入口只在这个弹窗里**
  （发货 / 安装 / 外协弹窗各 2 个 `DropZone`，验收上传弹窗 1 个），文件走 `file:importFiles` 返回的 `filePath`。
- **附件在抽屉里看与取走**：列表**不显示附件列**（验收上传页原有的「查看附件」按钮也下线了）；
  抽屉里可单个下载（`file:downloadAttachment`）与勾选后批量下载（`file:downloadToDirectory`——
  每次弹系统目录选择框，原文件直落所选文件夹，同名自动加 (1)(2)，**不再有 zip 打包**）。
- **导出由列表勾选直接驱动**：发货「📋 导出到货确认单」→ `word:generateConfirmation`；
  安装「📋 导出项目验收单」→ `word:generateAcceptance`；外协「导出外协明细表」→ `excel:generateOutsourceDetail`。
  导出用的「选择记录」多选弹窗已删除；**未勾选任何行时导出按钮禁用**。
  ⚠️ 验收上传工作台**没有批量导出接口**——那里的复选框只做选择状态与表头全选（工具栏显示「已选 N 条」）。
- **报表导出恒全量**（2026-12-30 定稿）：发货 / 安装报表的「导出」不跟随界面「按设备名称筛选」，
  始终导出全量清单与全部日期列；界面合计行仍跟随筛选。回归用例：`report-filter-sticky.test.jsx`。
- **列形约定**：发货记录**没有数量列**，安装记录**保留数量列**；**备注列固定在操作列前一格**。
- **标题行全站统一到合同清单标准**：浅灰表头 + 细边框 + 吸顶（通用表格 `.datatable thead th`，
  报表矩阵表 `.matrix-wrap .matrix-table thead th`）。

被这一轮删掉的旧组件：`renderer/components/RecordTable.jsx`、`ShipmentDetailModal.jsx`、
`InstallationDetailModal.jsx`、`OutsourceDetailModal.jsx`、`AttachmentViewerModal.jsx`。
`ShipmentCard.jsx` / `InstallationCard.jsx` / `OutsourceCard.jsx` 与 `.record-card*` / `.card-thumbs` /
`.thumb-*` 样式段已于 2026-12-28 冗余清理时删除。

## 6.3 拖拽上传链路（无同步 IPC）

2026-12-12 修掉的 P0：从外部拖文件进窗口会**整个界面卡死**。根因是 preload 在拖放回调里 `sendSync`
授权路径 —— 同步 IPC 阻塞渲染进程，拖大文件时窗口失去响应。

现在的链路（**全程没有同步 IPC**）：

```
用户拖入文件
  → 渲染层 DropZone / useDropImport：webUtils.getPathForFile 解析真实磁盘路径（纯本地调用，无 IPC）
  → 扩展名白名单过滤，不合格的给可见提示（不静默丢弃）
  → window.api.file.importFiles([...File])   ← 一次异步 IPC
  → 主进程：source='dialog' 校验会话授权集合 → fs.promises 复制进 data/files/<uuid>.<ext>
  → 登记进「本会话导入登记表」→ 返回 { files:[{name,filePath,fileType}], failed:[{name,reason}] }
  → 渲染层只 await，把 filePath 存进表单
```

- **四个拖拽区共用一套实现**：`renderer/components/DropZone.jsx` + `renderer/hooks/useDropImport.js`
  （发货 / 安装 / 外协的新增·编辑弹窗 + 验收上传弹窗）；类型白名单 / 批量导入 / 不支持类型的提示规则统一
  （白名单按调用方传参：记录弹窗只收图片；验收上传弹窗收 PDF / Word / Excel / 图片，2026-12-29 放开 Excel）。
- **document 级兜底**：`renderer/components/DragDropGuard.jsx` 在 document 上 `preventDefault`
  dragover / drop，挡掉「拖到空白处 → Chromium 导航到被拖文件」（会表现为卡死 / 白屏）；
  主进程 `main.js` 的 `will-navigate` 是第二道防线。
- **内存**：预览走 `renderer/utils/imageCache.js`（LRU，条目数 + 体积双上限）+
  `renderer/hooks/useImageDataUrl.js`；`file:readFile` 用 `fs.promises`；
  `file:downloadToDirectory` 用 `fs.promises.copyFile` **把原文件直落用户所选目录**（2026-12-29 去 zip），不再整读进内存，也不设总大小上限。
- **安全模型不变**：preload 只接受**真实 File 对象**并现场解析路径（渲染层无法凭空指定磁盘路径）；
  主进程叠扩展名白名单 + uuid 文件名 + data 目录落点；`source='dialog'` 未授权路径**整个请求拒绝**；
  导入成功的文件登记进主进程「本会话导入登记表」，验收上传单的 `files` / `addFiles` 只能引用登记表里的文件。

## 7. 已知技术债与未修缺陷

### 7.1 未修缺陷（会真实影响用户）

| 项 | 影响 | 说明 |
|---|---|---|
| **`npm run dev` 不可用** | 开发启动报 `'cross-env' is not recognized` | `package.json` 的 `dev` 脚本用 `cross-env`，但该依赖未安装。开发启动改用 `npx electron .`（用旧 bundle，改代码后须先 `npm run build`） |
| **`release/win-unpacked` 的 `app.asar` 被占用** | 覆盖式打包失败 | 系统进程（疑似安全软件 / 索引器）持有句柄，删不掉也覆盖不了。绕行：`npx electron-builder --config.directories.output=release-temp`，再把产物搬回 `release/`（`release-*/` 已在 `.gitignore`） |

### 7.2 技术债（不阻塞使用）

| 项 | 现状 | 建议 |
|---|---|---|
| `src/main/ipc/excel.js`、`word.js` | 单文件偏大 | 继续加导出逻辑前按「生成器」维度拆 |
| 无 Electron 层 E2E（Playwright / Spectron） | 迁移、`saveDb`、updater、NSIS 安装无自动化覆盖 | 改动这几段时靠人工兜底 |
| astryx 改造停在批次 6 | 批次 5「视觉接管」已撤销；全局样式未降层，astryx 组件封装与令牌桥接仍在用 | 详见 [ui/astryx-token-mapping.md](ui/astryx-token-mapping.md) 的「接入状态」 |
