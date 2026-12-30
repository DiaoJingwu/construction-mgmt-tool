# CLAUDE.md

> **规则手册，不是变更日志。** 只写「下次写代码看不到就会犯错」的内容；历史叙事进 git log / `docs/`。
> 架构 [docs/architecture.md](docs/architecture.md) · 接口 [docs/api-reference.md](docs/api-reference.md) · 发版 [docs/release-and-distribution.md](docs/release-and-distribution.md)
> 验收 [docs/测试场景与成功标准.md](docs/测试场景与成功标准.md) · 索引 [docs/README.md](docs/README.md)

## Project Overview

本地桌面端 Electron + React 应用：管理施工合同、跟踪发货/安装进度、记录外协人工成本。数据存**本地 SQLite（sql.js）**，无云依赖、无服务端。

## Commands

```bash
npm run build       # 编译 main / preload / renderer（三个 config 一次出）
npm run start       # 构建后启动 Electron
npx electron .      # 已构建 bundle 直接启动（npm run dev 不可用，见下）
npm test            # 全量单测
npm run test:watch  # watch 模式
npm run seed:demo   # 往本地库灌一套演示/验收测试数据（--reset 可重灌）
npm run pack        # 仅打 unpacked 目录 → release/win-unpacked/
npm run dist        # NSIS 安装包 → release/智慧工地项目管理工具 Setup <version>.exe
npm run dist:signed # 签名包 → release-signed/（需 WIN_CERT_FILE / WIN_CERT_PASSWORD）
```

单文件测试：`npx jest src/__tests__/database.test.js`

- ⚠️ **`npm run dev` 不可用**：`dev` 脚本用 `cross-env`，仓库没装这个依赖 → 报 `'cross-env' is not recognized`。开发启动用
  `npx electron .`（`启动.bat` 同此），它跑的是**已构建的 bundle**，改代码后须先 `npm run build`。
- ⚠️ **工作树（`.worktrees/**`）里跑测试**：`jest.config.js` 的 `testPathIgnorePatterns` 含 `/\.worktrees/`，直接 `npm test` 报
  `No tests found`。用 `npx jest --testPathIgnorePatterns "/node_modules/" "/dist/" --runInBand`（`--runInBand` 避开既有
  scenario-11.3 的 jsdom 定时器竞态）。工作树 `node_modules` 应是指向主仓库的**目录联接（junction）**，否则 scenario-12.x
  找不到 `node_modules/sql.js/dist/sql-wasm.wasm`；在工作树里 `npm install` 会写进主仓库 `node_modules`，不要执行。

## Architecture

### 分层（R1 安全重构后的形态）

| 层 | 位置 | 职责 | 渲染层能否碰 |
|---|---|---|---|
| 路由层 | `src/main/ipc/*` | 入参校验（R2）+ 转发，**不含业务 SQL** | 否 |
| 业务层 | `src/main/services/*` | **唯一持有写入 SQL 的地方**，事务边界 | 否 |
| 接缝 | `src/main/services/db.js` | 数据库访问接缝（生产转发真实 DB，测试注入替身） | 否 |
| 渲染层 | `renderer/**` | 只发具名业务 API + 受限只读 SELECT | 只能调 `window.api` |

- **写**：渲染层 **0 处写 SQL**。11 个业务域（contracts / contractItems / shipments / installations / outsource /
  outsourceUnits / credentials / attachments / acceptanceUploads / express / projectFiles）的具名函数全在 `src/main/services/`。
- **读**：渲染层只发 `window.api.db.query`，主进程强制只读白名单。
- **事务**：多表写（发货/安装/外协/凭据）在 services 层**同一个 `transaction()`** 内完成，失败整单回滚。

### 进程模型与路由

主进程 `src/main/`：`main.js` · `preload.js` · `paths.js` · `database.js` · `init.sql` · `updater.js` · `ipc/`（**71 个 channel**）·
`services/`（11 业务域 + `db.js` 接缝 + `contractGuard.js`）。渲染进程 `renderer/`：`index.js` → `App.jsx`(HashRouter) →
`AppShell`(顶栏 + 侧栏 + 工作区) → `pages/(Dashboard, ContractDetail, ContractsPage)` + `context/ContractContext.jsx` +
`components/ui/`（astryx 封装）+ `components/DataTable.jsx`（通用表格）+ `components/RecordDrawer.jsx`（右侧只读抽屉）+
`components/SearchInput.jsx`（共用搜索框）+ `components/Toast.jsx`（全局悬浮提醒，见 UI 层约定）+ `hooks/`（列宽持久化 `useColumnWidths`、保存后滚动定位 + 高亮 `useRecordFlash`、拖拽导入 `useDropImport`）
+ `utils/`（金额 `recordAmounts.formatCurrency`、日期 `formatDate`、设备行文本 `formatDeviceLine`、图片 LRU `imageCache`）
+ `styles/`（业务视觉样式只写 `global.css`；`layers` / `base-layer` / `astryx-theme` 只管层序与令牌桥接）。

| Path | Component | 说明 |
|---|---|---|
| `#/` | Dashboard | 项目总览：统计卡、进度条、最近动态（当前项目由 `?contractId=` 决定） |
| `#/contracts` | ContractsPage | 项目管理：合同列表 + 新建 / 编辑 / 删除 |
| `#/contract/:id` | ContractDetail | 合同详情（**模块由左侧导航切换**，无页内 Tab 条）；`?tab=` 指向模块，`?filter=` 指向上传视图筛选 |
| `#/settings/outsource-units` | SettingsUnitsPage | 基础设置 · 外协单位库（**v17，全局页面**：不选项目也能进，侧栏一级「基础设置」的子项） |

### 数据库

- **sql.js**（纯 JS SQLite），**不是 better-sqlite3**。好处：不需要原生模块重编译；代价：**没有可靠的只读模式**
  （`PRAGMA query_only` 实测不生效）→ 读侧靠应用层白名单。
- WAL 开启；`PRAGMA foreign_keys = ON`；新库吃 `init.sql` 全量 DDL，旧库走 `runMigrations()`；测试用 `initInMemory()` 避免落盘。
- ⚠️ **sql.js 坑**：`db.export()` 会把 `last_insert_rowid()` / `getRowsModified()` **重置为 0**，也把 `PRAGMA foreign_keys` 置 0
  → **真实 App 里 FK 级联全程不生效**，内存库不 export 所以单测是假绿。`run()` 里必须在 `saveDb()` **之前**取 rowid /
  rowsModified；「父删子应随之消失」处要在 service 层**显式清理**，不能只靠 `ON DELETE CASCADE`。回归用例：
  `database.lastInsertRowid.test.js`、`express-delete-cascade.test.js`（**必须走真实落盘路径**）。

### 数据目录（唯一出口：`src/main/paths.js`）

所有路径经 `paths.js`；`database.js` 与 IPC handler **不碰** `process.env.APPDATA`。目录 `<installDir>/data/{db,files}` + 迁移标记
`.migrated-from-appdata`；打包后 `installDir = dirname(exe)`，开发模式 = 仓库根 `data/`（gitignored）。

- 首次启动 `src/main/migrate.js`（在 `initDatabase` 之前）把旧 `%APPDATA%/construction-mgmt-tool/` 迁入：弹模态询问、复制库与附件、把 `attachments.file_path` 改写为相对路径、写标记；失败回滚 `data/` 并抛错。
- 写探针：`initDatabase()` 先 `isDataDirWritable()`，安装目录只读时弹错误框并退出。
- **导出模板定位**：模板文件在 `src/templates/`；定位统一走 `src/main/templatePath.js` 的 `requireTemplatePath(filename)`
  （列候选路径 + 逐个试存在性）。**不要用 `path.join(__dirname, '..', '..', '..', 'src/templates', f)`** 这类数目录层级的写法——
  `__dirname` 深度随运行形态变化，数层级会错位（曾导致导出报「模板文件缺失」）。
- ⚠️ **附件路径是相对路径**（`files/<uuid>.<ext>`）。主进程做任何 `fs.*` / `shell.openPath` 前必须先 `resolveAttachmentPath(file_path)`；
  渲染层**不能**用 `<img src={'file:///' + file_path}>`，要用 `renderer/components/AttachmentImage.jsx`（走 `window.api.file.readFile` 取 base64）。

### 业务不变量（改数据逻辑前必看）

- **安装量 ≤ 发货量、发货量 ≤ 合同量**：超量**保存硬拦截**（2026-12-30 修正旧「只标红提示、不阻止保存」误述，代码实况早已是 BLOCK）：发货 / 安装整页表单 `handleSave` 校验失败即 Toast 逐行列出问题明细并 `return` 阻止保存——发货超合同量（`ShipmentFormPage.jsx:284-305`，文案「以下设备发货量超出合同量，请修改数量后重试」）、安装超已发货量（`InstallationFormPage.jsx:357-358`，文案「以下设备安装量超出已发货量，请修改数量后重试」）；行内「超出!」标红与拦截并存。
  ⚠️ **拦截只在渲染层表单，service 层不校验超量**（负数兜底除外）：`qa-form-negative` B11 钉住 service 直连仍可写入超量行——本不变量的守卫点是整页表单保存校验，不是 service，改表单校验逻辑时勿依赖 service 兜底。
  明细行超量问题文字的常驻展示口径见「UI 层约定 · Toast 豁免三」（2026-12-30 六表单 grill 定稿，账本 ws-03499322dc / ws-efe327b5a9）。
- **发货「备注」取代「发货单号」**：表单与展示一律读写 `shipments.remark`；`shipments.doc_no` 仅作历史遗留列保留（不再由表单
  写入，也不 DROP），v11 迁移幂等复制存量 `doc_no` → `remark`。展示出口（发货卡片/明细、详情标题、到货确认单列、Dashboard
  最近动态、验收上传候选）统一读 remark；`acceptanceUploads` 候选 SQL 的 `s.remark AS doc_no` 只是沿用旧字段名，不读该列。
- **发货运单（快递单号）**：一个运单可对应多条货物明细，一条明细也可拆到多个运单（多对多）。
  - ⚠️ `shipment_express_items.item_id` 指向 **`contract_items`**（清单项）而**不是** `shipment_items`：编辑发货单会删旧建新地重建
    `shipment_items` 行、其 id 每次都变，指向它会让运单关联全部悬空。
  - 同一发货单内重复录入同一单号 → **合并**（不新增行）。运单数量只是把既有发货量再切分：单行数量与多运单数量之和都不得
    超过该行本次发货量。
  - 查快递**不接 API**：`express:openTracking` 在主进程构造快递100查询页 URL（单号自动带入），并把项目联系电话后四位复制到
    剪贴板（该页不保留 `phone` 参数，需手工粘贴）。⚠️ **删除运单 / 发货单 / 合同必须显式删关联行**（见上面 sql.js 坑）。
- **归档项目只读**：`contracts.status = '归档'` 的项目，一切写入被 `src/main/services/contractGuard.js` 拒绝（抛「项目已归档，
  不可修改」）。**唯一放行的是 `contract.setStatus`（归档 ↔ 恢复）**。判定**仅 `'归档'` 视为归档**，其余取值（含历史遗留
  `'已完成'`、空串、NULL）一律视为进行中 → 存量数据零改动，**归档判定本身不需要迁移**。闸门在 **service 层**，不是只靠
  渲染层隐藏按钮；`update` / `remove` 这类只传记录 id 的接口靠 `assertEntityWritable` 反查所属合同。顶栏切换栏只列进行中项目，
  查看归档项目时用灰色「XXX（已归档）」`disabled` option 承接；项目管理页归档行置灰，只剩「恢复」。
- **发货 / 安装 / 外协只保留图片**：这三个模块的「附件」区（新增/编辑弹窗的附件上传区 + 详情抽屉的附件区）
  已整体下线，界面只保留图片（弹窗内图片以缩略图方块显示，右上角小叉一点即移除，点缩略图放大预览）。
  ⚠️ **只改界面，不动数据库**：`attachments` 表里的历史附件数据保留不动（不删表、不写迁移）。
  确认单文件统一在验收上传工作台管理（`?tab=shipment-accept` / `installation-accept` / `outsource-accept`）。
  **确认单附件白名单 = PDF / Word / Excel / 图片**（2026-12-29 放开 Excel：`SELECT_FILE_FILTERS.document`、
  `DOCUMENT_EXTS`、`acceptanceUploadFiles.EXT_TO_FILE_TYPE` 三处同步；`attachments.FILE_TYPES` 枚举扩为
  `image/pdf/word/excel`，`file_type` 是无约束 TEXT 列**不需要迁移**；发货/安装/外协弹窗维持只收图片）。
  编辑时是「复选框 + 标题行红色『批量删除』」，批量删除走既有通道（`file:deleteFile` 删物理文件 +
  `attachment:remove` 删附件行），不做「只是前端消失」。
  ⚠️ **上传单弹窗里文件行末尾没有「×」移除按钮，标题行也没有「N 个文件」计数**（实机反馈下线）——
  删「刚拖进来还没保存」的文件同样走「勾选 + 批量删除」，物理文件一并真删，不留孤儿。
- **级联删除（⚠️ 不靠外键）**：删合同 → **service 层显式 DELETE** 清单 / 发货 / 安装 / 外协 / 凭据 /
  验收上传单 / 附件（`services/contracts.js` 的 `purgeContractData`，按依赖顺序删）。
  **不要指望 `ON DELETE CASCADE`**：sql.js 的 `db.export()` 会把 `PRAGMA foreign_keys` 重置为 0，
  真实 App 里级联全程不生效（实测：删合同后各子表残留 1 行）。回归用例必须走**真实落盘路径**：
  `src/__tests__/uat-1.3.0-disk.test.js`（UAT-21）。
- **`contract_amount` = Σ(清单项 `total_price`)，排除「合同外」项**（`is_supplement != 1`）→ 只含「普通 + 增补」；「合同外」
  合计在 Dashboard 与合同详情**单独展示**。
- **`is_supplement` 三态**：`0` 普通 / `1` 合同外（蓝底 `#e3f2fd`，前缀「外:」）/ `2` 增补（黄底 `#fffde7`，前缀「补:」）。排序恒为
  `ORDER BY CASE is_supplement WHEN 0 THEN 0 WHEN 2 THEN 1 ELSE 2 END, sort_order, id`；`sort_order` 按组内各自连续编号，
  界面用 `idx+1` 跨组连续显示；由 `1→2`（外转补）要重算 `sort_order`，排到已有增补项之后。
- **发货 90% 报警**：发货产值（含合同外）≥ 合同金额（不含合同外）的 90% 时三处标红（Dashboard 合同金额卡 / 发货进度条 /
  合同详情页脚已发货单元格）。阈值常量：`renderer/utils/threshold.js` 的 `SHIPMENT_ALARM_THRESHOLD = 0.9`。
- **外协记录「图片来自关联记录」（v15）**：外协弹窗**没有图片上传控件**（DropZone 已下线），图片一律
  从**关联记录**（安装记录）自动拉取 → 多条关联记录按记录顺序**合并去重**展示。关联行落
  `outsource_record_links`（一条外协单可关联多条；`outsource_orders.installation_id` 继续写第一条，兼容旧口径）。
  保存时主进程把关联记录下的图片**复制**一份进 `data/files/`（文件名 `outsource_<orderId>_<来源附件id>.<ext>`，确定性 → 重复保存不重复复制）
  并登记为 `attachments`（`source_type='outsource'`）；**必须复制不能共用**——删安装记录会删掉它的物理图片，共用会让外协图变「无图」。
  取消关联 → 自动副本被清理；手动上传的历史图片（文件名不带该前缀）不动。写入口：
  `services/outsourceLinks.js`（关联行 + 图片同步），归档拦截仍走 `contractGuard`。
- **外协单位 = 全局单位库引用（v17）**：新表 `outsource_units`（名称 / 联系人 / 电话 / `is_active`），全 app 共享、
  **不挂项目不挂合同**——全库第一个不挂 `contract_id` 的业务表，因此**不受 contractGuard 归档闸门约束**，也不随删合同清理。
  外协单**头级一单一个单位**：`outsource_orders` 加 `unit_id` + `unit_contact` / `unit_phone`，名称快照**沿用 `outsourcer` 列**
  （v17 后不再手输，下游四处按 outsourcer 文本读取的统计 / 导出 / 候选 SQL 零改动）；**单位库以后改动不回写历史单**。
  头部形态 = 右侧放大镜 lookup 调 picker（**只能库选禁手输**；停用单位在 picker 直接隐藏；「新增单位」入口只在 picker
  底部左下角一个，空态只留文案引导；嵌套单位表单浮于 picker 之上，z 堆叠 录入<单位独立<picker<单位from-picker，
  类名 `z-unit-*`，关闭即卸载无残留），联系人 / 电话自动带出、可编辑、随单存快照；换选单位重新带出覆盖。
  单位库页：5 列（名称/联系人/电话/状态/操作），**不显示引用记录数列、无来源标签/提示条**；「停用 / 启用」每行恒在，
  「删除」仅未被 `unit_id` 引用时可删（历史自由文本单不算引用，文本快照自存），删除走应用内确认弹窗。
  历史自由文本单位名由 **v17 迁移**一次性 TRIM 去重导入（无需用户确认、老记录原文不改写）；粘贴解析**不自动匹配单位**
  （头部单位留空由用户选）。
- **确认状态只由验收上传单驱动**：`shipments.customer_confirmed` / `installations.customer_confirmed` / `outsource_orders.is_settled`
  只能被 `services/acceptanceUploads.js` 写。建单置 1，删单 / 移除关联回退 0，新建记录恒为 0。`shipments.update` /
  `installations.update` 的 SQL **不写** `customer_confirmed`（早前写表单值，勾选框下线后会把已确认记录清零）。
- **验收上传单的施工 / 采购金额（v14）**：`acceptance_uploads` 有 `construction_amount`（施工金额）与
  `purchase_amount`（采购金额）两列，**手填、非负、最多两位小数**（service 层 `normalizeAmount` 兜底）。
  「实际结算金额」= 两者之和，**只读且不入库** —— 渲染层现算，避免第三个值与两个输入不一致。
  外协结算上传的列表 / 抽屉另有「施工金额 / 采购金额 / 实际结算金额」三列（**只在外协来源出现**）。
- **外协两个成本口径（不可混用）**：
  - **外协总提出成本** = 当前项目下所有外协记录（`outsource_orders`）的 `total_amount` 合计。
    显示在「外协管理 → 外协记录」页工具栏（原「外协总成本」只是改名，数值口径不变）。
  - **外协总实际发生成本** = 当前项目下所有**外协结算上传单据**的「实际结算金额」总额，
    即 `Σ(acceptance_uploads.construction_amount + purchase_amount)`，且只算 `source_type = 'outsource'`
    的单据（发货 / 安装验收上传不计入）。显示在「外协管理 → 外协结算上传」页工具栏，
    **总览页的「外协成本」项数值也取这个口径**。
  - 取数：service `services/acceptanceUploads.js` 的 `actualCostTotal(contractId, sourceType)`
    → IPC `acceptanceUpload:actualCostTotal` → `window.api.acceptanceUpload.actualCostTotal`。
    合计按当前项目过滤、实时按库里现存单据算（单据增删改后刷新即变），不在前端维护常量。
  - 金额展示统一用 `renderer/utils/recordAmounts.js` 的 `formatCurrency`（千分位、无货币符号、最多两位小数）。
- **一条记录同时只能被一张验收上传单关联**（service 层校验）。`acceptance_upload_items.source_id` 是多态引用（三张主表 id
  空间重叠），按 `source_id` 查关联的 SQL **必须** join `acceptance_uploads` 并限定 `au.source_type`。
- **拖拽 / 外部文件导入（⚠️ 不许有同步 IPC）**：`preload` 的 `webUtils.getPathForFile` **只解析路径、不发任何 IPC**
  （旧实现在这里 `sendSync` 授权路径 → 同步 IPC 阻塞渲染进程 → 拖大文件时整个窗口卡死）。
  「授权 + 复制进 data/files」合并成 `file:importFiles` **一次异步**完成（`fs.promises`），渲染层只 await。
  安全模型不变：preload 只接受**真实 File 对象**并现场解析路径（渲染层无法凭空指定磁盘路径），
  主进程再叠扩展名白名单 + uuid 文件名 + data 目录落点；`source='dialog'` 未授权路径**整个请求拒绝**。
  导入成功的文件登记进主进程「本会话导入登记表」，验收上传单的 `files`/`addFiles` 只能引用登记表里的文件。
- **四个拖拽区共用一套实现**：发货 / 安装 / 外协的**新增·编辑弹窗** + 验收上传弹窗都用
  `renderer/hooks/useDropImport.js` + `renderer/components/DropZone.jsx`（类型白名单 / 批量 / 不支持类型的
  可见提示规则统一）；新增拖拽区**照抄这套**，不要再各写一份。
- **预览与批量下载不再把整文件同步读进内存**：`file:readFile` 走 `fs.promises`；批量下载 `file:downloadToDirectory`
  每次弹系统目录选择框，用 `fs.promises.copyFile` 把**原文件直落**所选文件夹——2026-12-29 起 **zip 打包通道
  （`file:downloadZip`）已彻底下线**（不留第二个按钮、不记上次目录），同名自动加 (1)(2) 不覆盖不报错，
  512MB 总量上限随内存打包一起取消。adm-zip 依赖仍被 Word 导出（`ipc/word.js`）使用，不是死依赖。
- **图片 base64 缓存有上限**：渲染层看图必须经 `window.api.file.readFile` 取 base64，
  统一走 `renderer/utils/imageCache.js`（LRU，条目数 + 总体积双上限，超出淘汰）——
  不要把 base64 永久留在组件 state 里（旧 `ImageViewer` 就是这么把内存吃穿的）。
- **全 app 图片入口统一走一个查看器 `renderer/components/ImageViewer.jsx`**：发货 / 安装 / 外协列表与抽屉、
  三个弹窗内缩略图、验收上传工作台附件区、**项目文件管理（列表与卡片，按扩展名判定图片）**点图片一律进它，
  **不许再造第二个预览浮层**。交互（2026-12-29 定稿）：滚轮缩放（0.2x~8x，非被动监听）、按住拖动平移（鼠标事件）、
  「旋转」拆「左转 / 右转」90° 步进（2026-12-30 新批①取代原单个「旋转」按钮）、双击复位（另有环形复位图标）、缩放比例常显、工具栏缩放/旋转/下载全图标化且单张下载弹系统保存框（定稿块①）、同一批图上一张/下一张（按钮 + ←/→ 键），换图后变换复位；
  变换是手写 CSS transform（translate→scale→rotate），**不新增第三方依赖**。关闭手势只认
  「未发生拖动（位移 ≥4px 即算拖动）且点在图片以外的背景自身」；点图片 / 工具条不关闭，Esc 与 ✕ 始终可关。
  项目文件里 PDF / Word / Excel / PPT 仍走系统默认程序（`shell.openPath`），**不引 pdf.js**。
  回归用例：`src/__tests__/image-viewer.test.jsx` + `project-files-tab.test.jsx`（图片行进查看器、PDF 行走 openPath）。
- **document 级拖放兜底**：`renderer/components/DragDropGuard.jsx` 在 document 上 `preventDefault`
  dragover/drop，挡掉「拖到空白处 → Chromium 导航到被拖文件」的默认行为（会表现为界面卡死 / 白屏）；
  主进程 `main.js` 的 `will-navigate` 是第二道防线，两道都留着。

### 数据库迁移

`runMigrations()` 按 `db_version` 逐版本升级，用 `PRAGMA table_info` 判列是否存在。**当前版本 17**（v17 = 新增 `outsource_units` 外协单位库（全局表，不挂 contract_id）+ `outsource_orders` 加 `unit_id` / `unit_contact` / `unit_phone` 单位快照列 + 历史自由文本单位名 TRIM 去重一次性导入（无需确认、老记录原文不改写）；v16 = `project_files.file_size` 文件大小列 + `project_files.is_favorite` 收藏标记列；v15 = 新增 `outsource_record_links` 外协关联记录表 + 幂等回填 `installation_id`；v14 = `acceptance_uploads` 加施工金额 / 采购金额两列；v13 = `project_files.remark` 备注列（已从界面下线，列保留）；v12 = 新增 `project_files` 表；v11 = 幂等复制 `doc_no` → `remark`）。
逐版本清单见 [docs/architecture.md §5](docs/architecture.md)。

> ⚠️ **新增表必须同时写进 `init.sql`** —— 新库只跑 `init.sql`、不跑迁移。共 **19 张表**（含 `db_version`）。

### Preload API 与 Webpack

**没有通用写通道**（`window.api.db.run` 已移除）。写操作一律走 11 个业务域的具名 API，参数是单个对象。

```js
window.api.db.query(sql, params)              // 读：受限 SELECT → rows
window.api.contract.list()                     // 读：合同列表——全应用唯一加载合同列表处
window.api.<域>.create / update / remove / …   // 写：11 个业务域（含 v17 outsourceUnit，全局数据无 contractId）
window.api.file / dialog / excel / word / shell / webUtils   // 文件、导出、系统
```

完整接口清单 + **71 个 IPC channel 注册表** + 校验工具清单 → **[docs/api-reference.md](docs/api-reference.md)**；改 preload 或新增
handler 时**必须同步更新那份文档**（R9）。`webpack.config.js` 导出 **3 个 config**：`mainConfig` / `preloadConfig` /
`rendererConfig`（web → `dist/renderer/`）。`sql.js` 与 `electron-updater` 是 `externals`，不打进 bundle。

### 测试

- Jest，`testEnvironment: 'node'`；`@testing-library/jest-dom` 在 `setupFilesAfterEnv`；CSS 走 `identity-obj-proxy`；测试文件在
  `src/__tests__/`（**不与源码同目录**）。
- **service-backed 基座**：`jest-setup.js` 造出完整 `window.api` 替身，业务域 API 的默认实现**直连真实 service**
  （`jest-service-backend.js`），所以「渲染层发了什么业务调用 → service 发了什么 SQL」整条链都被覆盖。SQL 落点在
  `src/main/services/db.js` 这个接缝注入替身，**不用 `jest.mock('../database')`**（会污染真库用例）。
- `db.run` 落点带 **R1 守卫**（调用栈出现 `renderer/` 且无 `src/main/services/` 就抛错——渲染层直连写库当场炸）；mock 可复位：`global.resetWriteMocks()`、`global.writeApiMock('contract.create')`。
- **Toast 基座**：组件用例大多直接 render 页面 / 弹窗，jest-setup 已另挂一个 `<ToastHost/>` 根供断言（模块级单例认领，
  即使再渲染完整 App 也只一份生效）；跨用例残留靠「发起方卸载释放」兼容 RTL 自动 cleanup，勿在测试里裸调
  `showToast` 后不加 act 包裹。
- **模块切换替身**：合同详情页没有页内 Tab 条，场景测试用根目录 `jest-module-nav.jsx`（`<ModuleNav />`）模拟左侧导航切换
  （点击 → `navigate(/contract/<id>?tab=xxx)`，同一路由实例、不重挂载）。
- **当前基线：159 套件 / 1573 用例**（2026-12-30 六表单文档批复测核实，取代 12-29 的 157 / 1546 旧数：全量串行首跑
  失败 2 例＝flaky 名单内 ipc-excel-export（5000ms 纯超时）+ project-files-tab（渲染时序竞态），串行复跑 52/52 全过——纯超时复跑能过、
  且该批为纯文档改动不落在改动路径，按发版闸门口径放行，「全绿」取复跑后口径；
  工作树里跑用 `npx jest --testPathIgnorePatterns "/node_modules/" "/dist/" --runInBand`；
  ⚠️ 已知 flaky 名单 6 个：ipc-excel-export / scenario-11.3 / scenario-6.1 / project-files-tab /
  outsource-auto-images.tab / record-list-view——全量闸门仅「纯超时 + 串行复跑能过 + 不在本轮改动路径」可放行）
  ⚠️ **工作树里跑 jest 时，忽略模式里不要再加 `\.worktrees`** —— jest 按**绝对路径**匹配忽略模式，
  命中的是工作树自己 → 所有用例都被排除 → `No tests found`。仓库 `jest.config.js` 已经把
  「嵌套工作树」锚定到 rootDir，在工作树里跑不用额外处理。

### 状态管理

无 Redux / 状态库。各组件自己 `useState` / `useCallback`，父子通信靠 `onDataChange` 回调触发父级重载；**跨组件共享的只有两处**：
「合同上下文」（`renderer/context/ContractContext.jsx`：合同列表、当前项目 id 与 URL `?contractId=` 双向同步、列表刷新）
与「操作反馈 Toast」（`renderer/components/Toast.jsx` 模块级单例 store，不是 Context，任意页面 / 弹窗直接触发）。

### UI 设计原则（25 条长期基准，2026-12-30 14:48 用户给定，账本 ws-8660aa24c0）

六表单重设计与后续全部 UI 工作的判定基准。**适用范围（2026-12-30 15:10 定稿，账本 ws-7bcc606f34）**：作为**全局 token 一次性重调**的依据——间距 / 圆角等按原则阶梯（4 / 8 / 12 / 16 / 24 / 32 / 48）重排，影响所有页面，需全 app 回归；**具体 token 映射数值待用户过目重设计方案后另行落档，本批文档不写**。与既有规则冲突处经 grill 对齐后由文档任务统一更新。全文 25 条：

- **一、圆角与形状**：1 不同大小的组件使用不同的圆角；2 内层圆角根据外层圆角和间距调整；3 不要把所有按钮和标签做成胶囊形；4 同类组件保持统一的圆角。
- **二、间距与留白**：5 优先使用像素间距 4、8、12、16、24、32、48；6 组内间距小于组间间距；7 文字不能紧贴卡片边缘；8 避免无意义的大面积留白。
- **三、对齐与布局**：9 标题、正文、图标和按钮严格对齐；10 统一图标大小、粗细和文字间距；11 通过缩进区分菜单层级；12 不要把所有内容都做成等大的卡片。
- **四、字体与信息层级**：13 每个区域都要有明确的视觉重点；14 避免所有文字同时加粗；15 辅助文字弱化但必须清晰可读；16 突出核心数字，统一数字对齐方式。
- **五、颜色与装饰**：17 不默认使用蓝紫渐变和发光效果；18 不要给每个图标都加彩色背景；19 减少卡片套卡片和重复边框（**2026-12-30 六表单定稿例外**：数据录入型明细网格按 Excel 式网格线（单层外框＋单元格细线）执行，同合同清单先例；禁止的是双层卡框堆叠，不是网格线本身）；20 阴影轻柔自然，避免厚重阴影；21 不能只靠颜色区分不同状态。
- **六、产品辨识度**：22 避免千篇一律的首页设计模板；23 根据产品用途决定设计风格；24 使用真实内容，不编造数据和功能；25 保持品牌、字体和交互风格一致。

### UI 层约定

- **业务视觉样式只写 `renderer/styles/global.css`**（`layers.css` / `base-layer.css` / `astryx-theme.css` 只负责 `@layer` 层序、基线降层与令牌桥接，不放业务类）：
  颜色/间距/圆角/阴影/动效走 `:root` 的 CSS 变量（`--color-primary`、
  `--space-2`、`--radius-md`、`--duration-base`…）。**新增样式不要写新的裸 hex**，先找语义令牌；确实没有再在 `:root` 加一个。
  风格定位：Data-Dense Dashboard，主色 `#1e40af` + 琥珀 `#d97706`。常用语义类：`.card` `.toolbar` `.stat-card`
  `.modal-content` `.modal-body` `.table-wrap` `.matrix-wrap` `.detail-table` `.num` `.col-right` `.col-check`。
- **字体与可访问性**：纯系统栈（`-apple-system / Segoe UI / PingFang SC / Microsoft YaHei`），**不要引 Google Fonts**——违反 CSP
  R6 且离线不可用；正文/辅助文字对比度 ≥ 4.5:1（辅助色用 `--color-text-muted` `#475569`，不要 `#888/#999`）；可交互元素有
  `:focus-visible` 焦点环；`prefers-reduced-motion` 下自动关动画。
- **弹窗关闭规则**：`.modal-overlay` **不得挂 `onClick`**——点蒙版/空白区域一律不关闭，避免误触丢失未保存的表单数据；唯一关闭
  入口是弹窗头部的关闭图标（`.modal-close`，`Icons.jsx` 的 `IconClose`），`.modal-content` 上的 `stopPropagation` 保留作兜底——同一弹窗只允许一个关闭入口。
  ⚠️ 记录详情**不再是弹窗**，而是右侧只读抽屉 `RecordDrawer`（点蒙版 / Esc / 底部「关闭」三个入口都合法）。
  ⚠️ 例外：`ImageViewer` 的 `.image-viewer-overlay` 仍支持点背景关闭（但**拖动图片后落点的点击不算**——见下条统一查看器口径）。
- **弹窗底部操作条**：底部按钮**不得贴弹窗边缘**（会被圆角裁切）。两种 DOM 形态各一条 CSS 规则，**不要写裸 `.form-actions`
  规则**（会把内边距打回 0）：**满幅通栏**（`.modal-content` 直接子元素 `.modal-footer` / `.form-actions`）左右 `--space-5`、
  底部 `--space-4`；**正文内嵌**（`.modal-body` 内部 `.form-actions`）由 `.modal-body` 内边距提供，不重复加宽。契约由
  `src/__tests__/modal-action-bar.test.jsx` 锁住（改 CSS 后必须跑）。
- **弹窗层级**：astryx Dialog 渲染成原生 `<dialog>`（top layer，会把其余文档标记 `inert`）。**所有弹窗外壳必须走 `ui/Modal`**，
  不能自造普通流里的 `div.modal-overlay` 叠在原生 dialog 之上——会被压住或点不到。快递单号回填弹窗曾因此「被详情弹窗盖住 +
  关联货物勾选框落在 inert 区点不动」，改用 `ui/Modal` + `ui/Checkbox` 后两个缺陷都消除；新弹窗沿用同一做法。
  同理，**图片预览 `ImageViewer` 必须是原生 `<dialog>`**（自己 `showModal()` 进 top layer）：
  普通 `position: fixed` 浮层会被 top layer 的弹窗盖住，表现为「在弹窗里点图片，大图预览看不见」。
  **记录详情抽屉 `RecordDrawer` 同样用原生 `<dialog>`**（抽屉里要开大图预览，普通浮层会被 top layer 盖住）。
- **原生 `<dialog>` 内禁止调 `window.alert()`**：在 Windows Electron 下，原生 `<dialog>.showModal()` 处于 top layer 且将文档其余部分置为 `inert`；在弹窗或抽屉内调用同步阻塞的 `window.alert()` 关闭后会导致窗口焦点/鼠标命中丢失，表现为整个应用卡死点不动。弹窗内校验与操作反馈一律使用非阻塞悬浮 Toast。
  - **统一入口 `renderer/components/Toast.jsx`**（全站唯一操作反馈形态，旧 `InlineNotice.jsx` / `ModalNotice` /
    `ui/Modal topNotice` / `.modal-alert-slot` 已整体删除，不要再各写一套）：模块级单例 store + `<ToastHost/>`
    （App 根挂一次，单例认领防双渲染；jest-setup 为组件用例另挂宿主）。`useNotice()` 返回形态与旧 hook 兼容
    （`[notice, setNotice]`，notice 恒 null，UI 一律由宿主渲染）；非组件模块可直接 `showToast({ type, text })`。
  - **形态口径（2026-12-29 用户定稿，ADR-0007，取代旧「弹窗内提示放顶部固定框」）**：**顶部居中悬浮 Toast**——
    非模态、无遮罩、不锁页面；图标（`IconAlert`/`IconInfo`，复用 Icons.jsx 不新增）+ 一句话文案 + 关闭钮
    （`IconClose` + `aria-label="关闭提示"`）；danger→`role="alert"` / info→`role="status"`；类名 `.toast` /
    `.toast-danger` / `.toast-info` / `.toast-leaving`。**统一 3 秒自动淡出（含 danger，不再常驻）**，淡出时长
    `TOAST_FADE_MS` 与 CSS `toast-out` 同值；3 秒内可点关闭提前收起；消失后不保留、不刷新页面、不改变页面状态。
    **同时只 1 条**：新提醒替换旧提醒并重新计时；同类（type+text 全等）在当前条展示期内重复触发只弹一次、不叠加。
    **路由 / 模块切换（hashchange）立即清除**；发起方组件卸载 → 自己那条一并释放（弹窗关了不留残条）；自动关闭
    定时器由 ToastHost 独管、effect 卸载清理。**层级**：浮层容器由 ToastHost 命令式挂进「最后打开且仍打开」的
    `<dialog>`（top layer 跟随——普通 fixed + 高 z-index 会被原生弹窗盖住，同 ImageViewer 教训），无 dialog 时回
    body；`--z-toast: 3000` 只管文档内堆叠。术语「悬浮提醒 / Toast」区别于模态「弹窗」（尺寸固定、只能 ✕ 关、
    有遮罩），属 UI 机制不入 GLOSSARY。
  - **豁免一：导入预览的常驻派生校验块不走 Toast**——发货 / 安装「预览导入数据」picker 弹窗
    `.modal-picker-notice` 常驻提示区中，带标题 + 多行明细的派生校验块（超量明细 `.alert-block-danger`、
    名称不匹配 `.alert-block-info`、摘要行）属于**导入预览的常驻校验内容，等价于预览摘要的一部分，
    不是操作反馈提示**，维持手写 `.alert-block` 形态（用户拍板的长期豁免，理由已进 ADR-0007：Toast 只接
    单行文案且 3 秒会消失，承载不了持续对照的校验摘要）。其位置已合规：标题栏之下、列表之上、不随列表滚动。
  - **豁免二：常显派生校验提示不走 Toast**——验收上传弹窗「金额格式非法」提示（保存按钮 disabled 的唯一解释）
    同理是常驻校验内容而非瞬时反馈，直接写 `.alert-block alert-block-danger` 在金额输入区下方，不经提示组件。
  - **豁免三：整页表单明细「说明」列的问题文字不走 Toast（2026-12-30 六表单 grill 第二轮定稿，账本 ws-efe327b5a9）**——发货 / 安装明细新增「说明」列，超量时只显示问题文字（如「超出已发货量 N」），不超量留空，撤输入框旁红字、发货 / 安装文案统一；该列文字属**行级常驻派生校验**，与豁免一同源——持续对照的校验摘要，Toast 单行 3 秒承载不了（ws-c047055800），维持随行走的常驻形态、不经 Toast。保存被硬拦截时的瞬时反馈（逐行问题清单）仍走 Toast，见「业务不变量」超量条，两者不冲突。
- **选择器类弹窗统一 `.modal-picker` 三段式（`ui/Modal` 的 `variant="picker"`）**：头部与底部操作条（`.form-actions`）
  是 `.modal-content` 直接子元素常驻可见可点，**唯一滚动容器是 `.modal-picker-list`**（纵向记录 + 横向宽表），表头 sticky；
  因此 picker 形态**不套 `.modal-body`**（套了会与 `.modal-content:not(:has(> .modal-body))` 的整体滚动分支打架）；
  global.css 中 `.modal-picker` 新规则必须排在 `.modal-content:not(:has(> .modal-body))` 之后，否则静默回退成整体滚动
  （契约由 `modal-picker-scroll` 用例钉住）。操作反馈不再挂弹窗内部，一律走全局悬浮 Toast（见上条）。
- **按钮入口收敛**：同一功能全站**只保留一个主入口**；每页/每区域**最多一个 `btn-primary`**；次要操作保持描边按钮。
  - **导航入口唯一 = 左侧导航栏**：顶栏只有品牌名 + 项目切换器，侧栏放全部模块入口；页面内**没有页眉条**（`.page-header` 已删）、
    **没有页内 Tab 条**（`.tab-bar` 已删），合同详情页模块切换一律走左侧导航（`?tab=`，非法值回落「合同清单」）。
  - **侧栏收起（需求⑤，2026-12-29 定稿）**：侧栏可收成**窄图标栏约 56px**，开关按钮固定在**侧栏底端**（2026-12-30 新批④推翻旧「顶部」口径：菜单区自行滚动、开关恒可见，见下方定稿块）
    （`.sidebar-collapse-toggle`：展开态图标+文字「收起侧栏」，收起态纯图标 + `aria-label`，图标复用
    `Icons.jsx` 的 `IconChevronLeft` / `IconChevronRight`，不新增）。状态记 `localStorage['sidebar.collapsed']`
    （`'1'`/`'0'`；读写与非法值静默回落默认展开走 `renderer/utils/viewPreference.js` 的
    `readSidebarCollapsed` / `writeSidebarCollapsed`），**下次启动保持**。收起态：一级项只显图标
    （`.sidebar-label` 由 CSS 隐藏，可访问名走 `aria-label` + `title`）；二级子项（无图标）渲染为小圆点，
    **悬停 / 键盘聚焦浮出文字标签**（`.sidebar-flyout`：portal 到 body + `position:fixed`，与 `.marker-menu`
    同形态，`pointer-events:none`，只显文字不依赖图标）；收起态二级恒全部可见（忽略分组折叠态），
    分组标题点击 = 展开侧栏。右侧 `.workspace` 本就 flex:1 自适应，收起不需要改工作区布局；
    展开态维持「导航项图标+文字」口径不变。
  - 「新增项目」只在**项目管理页**工具条 `.toolbar-left` 里；项目管理页行内**没有「打开」按钮**——整行点击打开，`<tr>` 带
    `tabIndex={0}` + `onKeyDown`（Enter / Space）。**工具栏已有主按钮时，空态里不再重复放同一个主按钮**（账号管理页的空态
    「新增」按钮已删除，只保留说明文字）。
  - **确认单上传入口唯一 = 验收上传工作台**：发货/安装/外协的**抽屉与编辑弹窗**里**没有**「上传确认单」「确认结算」按钮，
    也**没有**「客户已确认」勾选框；全部走侧栏「发货验收上传 / 安装验收上传 / 外协结算上传」（`?tab=shipment-accept` /
    `installation-accept` / `outsource-accept`）。⚠️ 抽屉里的**图片库**保留不动。
- **记录类页面一律用通用表格 `renderer/components/DataTable.jsx`；项目文件管理模块例外，提供列表 / 卡片两种展示方式**：
  发货 / 安装 / 外协三个记录页 + 三个验收上传工作台接同一套 `DataTable`（`colgroup` 百分比 + `table-layout: fixed` + 吸顶表头，
  表头样式以合同清单为标准：浅灰底 + 细边框）。
  **吸顶口径**：各模块主视图工具条用 `.toolbar-sticky`（粘顶，z-index 20）；合同清单表体容器用 `.table-wrap-scroll`
  （限高内滚 + thead 吸顶，z 低于工具条）；保存后滚动定位（`useRecordFlash`）在 Electron 窗口未激活时平滑滚动
  可能不执行 → 直接设容器 scrollTop 定位。
- **合同清单行内录入（需求⑦，2026-12-29 定稿）**：清单项的新增 / 编辑一律是**表格行内编辑行**，没有清单项录入弹窗
  （表尾追加可编辑行 / 行级「编辑」切行内形态，整行填完点「保存」才落库，Enter 不提交；同时只允许一行处于编辑态，
  已有编辑行时再点新增 / 编辑弹悬浮 Toast 拦止）；校验失败 = 当前格红内描边（行高不跳）+ 悬浮 Toast，
  原因不静默；已发货行合同数量不可改到小于已发量。顶部「全部 / 未完成」为**导航类分段控件**（需求⑥：图标+文字保留，
  不适用「动作按钮只留文字」条；未完成 = 已发<合同量 或 已装<合同量，列与表头与「全部」完全相同仅过滤行；
  选择记忆 localStorage，非法值回落「全部」）。长文本走 `TruncatedText`（单行省略号截断 + 悬停浮层看全文，
  不撑高行高），行内图片走 `RecordThumbnails`（点击进大图预览）。
  ⚠️ 例外只有**项目文件管理**（`ProjectFilesTab.jsx`）：工具栏右侧「列表 / 卡片」分段按钮切换，
  列表走 `DataTable`，卡片走**独立网格组件** `renderer/components/ProjectFileCards.jsx`
  （飞书云盘式：上半块预览区＝类型图标 + **左上角 ⭐ 收藏开关（可点击，唯一星标，已收藏常显）** + 右上角勾选框，
  下半条信息栏＝类型小图标 + 文件名 +「文件大小 · 上传时间」+ 「…」菜单；卡面**不放**「查看 / 删除」按钮，
  右下不再重复放 ⭐（实机反馈去重）。「…」菜单 portal 到 body + fixed 定位，**默认向右下展开、右缘与按钮右缘对齐，
  下方放不下向上翻转仍右对齐**，定位实现共用 `renderer/hooks/useFloatingPosition.js`）。
  **卡片视图不塞进 `DataTable`** —— 那个组件只管表格（表头 / 列宽拖拽 / 复选框 / 省略号浮层 / 行点击）。
  ⚠️ `renderer/components/RecordTable.jsx` 与三个旧详情弹窗（`ShipmentDetailModal` / `InstallationDetailModal` /
  `OutsourceDetailModal`）**已删除**，不要引用；`ShipmentCard` / `InstallationCard` / `OutsourceCard`
  与 `.record-card*` / `.card-thumbs` / `.thumb-*` 样式段亦已删（2026-12-28 冗余清理），改这三个页面时不要再引入卡片。
- **详情载体 = 右侧只读抽屉 `renderer/components/RecordDrawer.jsx`**：宽 560px、半透明蒙版覆盖列表、
  内容单栏纵向滚动、底部一个「关闭」；**点蒙版或按 Esc 退出**（原生 `<dialog>` + `showModal()`，走 top layer，
  层级永远盖得住弹窗）。抽屉里**不放编辑 / 删除 / 上传**——写操作只在列表操作列与新增·编辑表单（六处录入弹窗自 2026-12-30 新批⑥改整页表单）。
- **查看入口 = 点单行**：点任意一行打开对应记录的抽屉，**操作列没有「查看」按钮**
  （发货 = 编辑 / 删除 / 回填快递单 / 请购单；安装、外协 = 编辑 / 删除；验收上传单 = 编辑 / 删除）。
- **上传入口通常只在新增·编辑弹窗内；项目文件管理模块例外：工具栏「上传文件」按钮 + 列表区拖拽直接上传**：
  发货 / 安装 / 外协弹窗（各 2 个 `DropZone`）+ 验收上传弹窗（1 个）；
  文件走 `file:importFiles` 返回的 `filePath`。列表与抽屉**一律没有上传入口**。
  ⚠️ 项目文件管理（`ProjectFilesTab.jsx`）的两条上传入口**并存**：
  ① 工具栏「上传文件」→ 调系统文件选择器（可多选）→ **选完直接导入并入库，不弹任何窗口**
  （不改名、不填备注）；② 列表 / 卡片区空白处拖入文件 → 直接导入并入库（悬停时列表区高亮）。
  两条路都走仓库现成的共用实现 `renderer/hooks/useDropImport.js` + `renderer/components/DropZone.jsx`
  （授权 / 扩展名白名单 / 一次异步导入都在那一层，**不要另写一份**）。
- **附件在抽屉里看与取走**：列表**不显示附件列**（验收上传页原有的「查看附件」按钮也一并下线）；
  抽屉内可**单个下载**（`file:downloadAttachment`）与**勾选后批量下载**（`file:downloadToDirectory`，
  弹目录选择框原文件直落，**无 zip**）。
- **导出由列表勾选直接驱动**：发货「导出到货确认单」→ `word:generateConfirmation`；
  安装「导出项目验收单」→ `word:generateAcceptance`；外协「导出外协明细表」→ `excel:generateOutsourceDetail`。
  导出用的「选择记录」多选弹窗已删除，**未勾选任何行时导出按钮禁用**（不是点了没反应）。
  ⚠️ 验收上传工作台**没有批量导出接口**——那里的复选框列只做选择状态与表头全选（工具栏显示「已选 N 条」）。
- **报表导出恒全量**（2026-12-30 用户定稿）：发货 / 安装报表（矩阵报表）的「导出」**不跟随**界面
  「按设备名称筛选」，始终导出全量合同清单与全部日期列（`ShipmentReport.jsx` / `InstallReport.jsx` 的
  `exportItems = items`，非 `visibleItems`）；**界面**合计行仍跟随筛选。其余导出口径不受本条约束：
  发货 / 安装 / 外协单据按列表勾选驱动，合同清单与账号管理导出本就取全量 `rows` / `items`。
- **列表列形硬约定**：发货记录**没有数量列**、安装记录**保留数量列**；**备注列固定在操作列前一格**。
  ⚠️ **项目文件管理模块没有备注列**（也不做「上传人」列 —— 应用没有用户体系，拿不到真值）。
- **列宽按百分比持久化**：`renderer/hooks/useColumnWidths.js` 把**百分比**存 `localStorage`
  （key = `datatable.columns.<tableId>`，只存可拖拽列；复选框列与操作列固定不可拖）。
  快照非法（缺列 / 多列 / 值 ≤0 或 >100 / 合计与默认不符）→ **静默回落默认列宽**；
  拖拽时总宽恒为 100%；不做双击恢复默认。⚠️ 存百分比不存像素，换机器 / 清缓存即回默认。**合同清单列宽为自适应百分比**（2026-12-30 新批⑤推翻原「写死列宽」定稿：宽屏摊满免横滚、窄屏截断不横滚，[ADR-0008](docs/adr/0008-合同清单列宽自适应百分比.md)），表格对齐口径见定稿块⑤。
- **图标**：`renderer/components/Icons.jsx` 提供统一内联 SVG（1.5px 描边、`currentColor`）。**不要用 emoji 当结构性图标**。
  纯图标按钮（关闭、翻页、移除缩略图）保持图标形态，但**不许用文字字符（`✕` 等）冒充图标**——一律用
  `Icons.jsx` 里已有的 `IconClose` / `IconTrash`，并补上 `aria-label`；不删除既有导出，也不新增——**唯一明文豁免 = 图片查看器工具栏**（2026-12-30 新批①新增 6 图标、24 → 30，边界与理由见下方定稿块与 [ADR-0009](docs/adr/0009-图片查看器图标豁免.md)）。
- **按钮文案（封闭动作词表）**：按钮**只留文字**——文字里不含任何符号字符（emoji / 箭头 / 加号 / `✕` 等），左侧也不放图标组件。
  本条**只管动作按钮**：**分段切换控件**（项目文件管理「列表 / 卡片」、合同清单「全部 / 未完成」）与
  **左侧导航项**属导航类控件，**保留图标 + 文字，明文排除在本条之外**（长期口径，非临时豁免）；
  其图标仍只能复用 `Icons.jsx` 现有导出，不新增。
  侧栏**收起态**下导航项只显图标、文字隐藏，属布局形态变化（见上「侧栏收起」条），不算违反本条。
  全 app 同一动作**只有一个说法**：去掉格式后缀与限定词（新增单个→新增、新建→新增、导入Excel→导入、导出Excel→导出），
  对象名保留（新增项目 / 新增验收上传单 / 导出到货确认单 / 导出项目验收单 / 请购单 / 下载模板…）。
  弹窗底部：保存 / 更新→**保存**（新增态与编辑态统一），确定→**确认**，取消保持不变；
  带对象或数量的文案保持（确认导入 / 确认删除 / 确认归档 / 确认恢复 / 批量删除 (N) / 批量下载 (N)）。
  动作词全集（28 个）：新增 / 保存 / 确认 / 取消 / 导入 / 导出 / 下载模板 / 删除 / 编辑 / 移除 / 批量删除 / 批量下载 / 批量导出 /
  批量更改标记 / 添加一行 / 解析 / 上传 / 复制 / 重试 / 归档 / 恢复 / 停用 / 启用 / 关闭 / 查物流 / 选择记录 / 从合同清单选择 /
  引用发货记录。新增动作词前先确认不在此表里，并同步改测试断言（v17 外协单位库加入「停用 / 启用」）。
- ⚠️ **被测试钉死、必须保留行内 style 的位置**（改成 class 会挂测试）：Dashboard 进度条填充 div 的行内 `width` + `background`
  （绿 `#2e7d32` / 橙 `#e65100`，`scenario-2.7` 按 `div[style]` 过滤）；清单行 `<tr>` 的行内 `background: #fffde7`（增补）与
  `<span>` 的行内 `color: #f57f17`（`补:` 前缀，`scenario-3.6`）；安装超量的「超出!」行内 `color: #c62828`（`scenario-5.3`）；
  `tag-green` / `tag-orange` / `tag-gray` 类名必须保留（颜色可改，`scenario-2.8`）。
- **所有列表的标题行以合同清单为标准**：浅灰表头 + 细边框 + 吸顶。通用表格是 `.datatable thead th`，
  报表矩阵表是 `.matrix-wrap .matrix-table thead th`（弹窗里的 `.matrix-table` 保持原配色）——不要各页各写一套表头样式。
- **共用搜索框 `renderer/components/SearchInput.jsx`**：框内左侧放大镜 + 有内容时出现的清空按钮，宽 300px；
  账号管理 / 发货报表 / 安装报表三处统一用它。⚠️ **汇总计数文字已全删**（账号管理的「共 N 个平台 · M 个账号」、
  报表的「显示 N / M 项」）——要加计数先问用户。
- **外壳结构**（`AppShell.jsx`）：**纵向滚动在 `.workspace` 里，不是 window**；表格横向滚动靠 `.table-wrap` / `.matrix-wrap`（限高
  `calc(100vh - var(--space-6) * 7)`，表头 sticky）；深底上的焦点环用 `--color-sidebar-active-bar`。布局与侧栏令牌清单见 [docs/architecture.md §6.1](docs/architecture.md)。
- ⚠️ **合同详情页内不许出现原生 `<select>`**：`scenario-3.6` 断言页内 `combobox` 唯一、`scenario-6.4` 断言为 2。合同切换器只在
  顶栏（`ContractSwitcher`），空列表时**不渲染 select**——`scenario-1.1` 断言全应用无 combobox。
- **astryx 现状**：`renderer/components/ui/` 下 9 个封装在用（Button / Badge / Checkbox / EmptyState / IconButton / Modal /
  Selector / TextField / AppTheme），令牌桥接在 `renderer/styles/astryx-theme.css`。**批次 1–4 保留；批次 5「视觉接管」已
  `git revert --no-ff -m 1` 撤销**（撤销提交 `c826a99`：`global.css` 里 `.btn` / `.modal-close` / `.tag` 三段 `@layer project`
  降层包裹归零，`astryx-theme.css` 相对 `d1092c4` 零差异），**批次 6「报表表格区域自适应」保留**。结论：**组件封装在用，但
  项目全局视觉没有被 astryx 接管**——改样式前先确认目标选择器在不在 `@layer project` 里。详见
  [docs/ui/astryx-token-mapping.md](docs/ui/astryx-token-mapping.md)。

- **新批界面改版定稿口径（2026-12-30 grill 三轮 + 澄清 + 11:28/11:52 拍板，①–⑦；实现与后续验收依据）**：
  本文档中凡指**外协 / 发货 / 安装录入与三个验收 / 结算上传单**的「新增·编辑弹窗 / 上传弹窗」，自 ⑥ 起一律读作「整页表单」；被本批推翻的旧句已就地更新，历史描述与本块冲突时**以本块为准**。
  - **① 图片查看器工具栏全图标化（明文豁免）**：缩放 / 旋转 / 复位 / 下载操作一律图标，造型照用户参考图（放大＋ / 缩小－ / 向左转 ↩ / 向右转 ↪ / 环形复位 ↻ / 下载↓带底托），渲染成 app 现有**细线描边 1.5px + currentColor** 风格（不用灰圆底实心，参考图只取造型不取风格）。旋转拆**左转 / 右转**两个按钮；复位为环形 ↻；**单张下载弹系统保存框**另存一份。本条是「不新增图标」规则的**明文豁免**，范围**仅限查看器工具栏**：`Icons.jsx` 图标 **24 → 30**（新增 plus / minus / rotLeft / rotRight / resetRing / download 六个，具体导出名以实现为准），其余场景仍禁新增（取舍见 [ADR-0009](docs/adr/0009-图片查看器图标豁免.md)）。项目文件图片同样走应用内统一查看器；PDF / Office 维持系统默认程序，口径不变。
  - **② 三页图片区批量下载**：发货 / 安装 / 外协三个页面的图片区新增「批量下载」——选目标文件夹后**原文件直落**（复用 `file:downloadToDirectory`），同名自动加 (1)(2)，**无 zip、无 512MB 上限**（与既有批量下载口径同源）；单张下载由查看器保存框承担（①），列表侧不重复放按钮。
  - **③ 外协单位库页留白**：嫌紧凑的表 = 外协单位库页（`SettingsUnitsPage`），只把该页**页面四周留白加大至 40px**；**只改这一页**——不动全局 `.page-content`、不动行高、不动单元格内边距。
  - **④ 侧栏收起开关移到底端固定**：开关按钮从侧栏顶端移到**底端固定**（菜单区自行滚动、开关恒可见），推翻 2026-12-29 需求⑤「开关放侧栏顶部」旧口径。其余收起口径不变：约 56px 窄图标栏、二级项悬停 / 聚焦浮出文字、`localStorage['sidebar.collapsed']` 记忆、分组标题点击 = 展开侧栏。
  - **⑤ 合同清单列宽自适应百分比 + 表格对齐口径**：推翻「列宽写死」定稿（[ADR-0008](docs/adr/0008-合同清单列宽自适应百分比.md)）——列宽按默认宽度**等比换算成百分比**：宽屏摊满可用宽度**不出现横向滚动**，窄屏文字以 … 截断、**仍不横滚**；复选框列与操作列固定不可拖；拖拽持久化**只存百分比**（快照非法静默回落，沿用「列宽按百分比持久化」条）。**对齐口径**：文字列左对齐；数字列（合同数量 / 已发货 / 已安装）与金额列（单价 / 总价）**右对齐**（数量列纯数字非金额也右对齐，11:52 拍板）；复选框列居中；超出列宽内容 … 截断 + 悬停显示全文（复用 `TruncatedText`）。
  - **⑥ 六处录入全改整页表单**：**外协记录 / 发货记录 / 安装记录**三个录入 + **发货验收上传 / 安装验收上传 / 外协结算上传**三个上传单——新增与**编辑现有记录**一律改为整页表单：独立页面取代模态弹窗，操作区在**页头**（保存 / 取消，`FullPageFormShell` 的 `pageform-head`，无底部操作条）；明细行的名称 / 备注两个长文本字段**摊满整屏宽度**。表单内部口径整体平移：校验、悬浮 Toast、DropZone 共用实现、`.modal-picker` 三段式选择弹窗等均不变，只换承载形态；「弹窗关闭规则」对整页不再适用（无蒙版）。
    **退出与关闭入口（2026-12-30 六表单 grill 第一轮定稿修订，推翻本条原「整页关闭入口 = 顶部『返回』」定义；账本 ws-03499322dc）**：撤页头「← 返回XX」按钮（含「返回发货记录」等 6 个文案），**「取消」为唯一显式退出**——有未保存内容（dirty）时点「取消」弹「尚未保存」应用内确认（`ConfirmDialog`）；**新增路由级守卫**——dirty 时经侧栏 / hash 切走同样拦截并弹**同一**确认框（现状代码只有按钮级确认、无路由守卫，切换会静默丢内容，属本批待补实现）；**错误态与归档只读页的两个兜底「返回」按钮保留**（深链入口）。
  - **⑦ 新增项目弹窗：保持弹窗、只压缩布局**：字段改名——签约单位 → **乙方单位名称**、收货联系人 → **收货人姓名**、联系电话 → **收货人联系方式**；新增**甲方负责人**与**乙方负责人**并排两列（乙方负责人不再独占一行，推翻原⑦该部分）。并排共四行：项目名称+合同编号 / 甲方单位名称+乙方单位名称 / 收货人姓名+收货人联系方式 / 甲方负责人+乙方负责人；配送地址与项目概况各独占一行。**甲方负责人入库已定（11:52 答）**：`contracts` 新增列 + `init.sql` 双写、走迁移（预期 **v18**，实现时以实际版本为准），**不是仅前端展示字段**。
  - **维持既有豁免与实数**：分段切换控件与导航项保留图标 + 文字（导航类控件，明文排除在「动作按钮只留文字」之外，2026-12-29 定稿不变）；导入预览的常驻派生校验块维持手写 `.alert-block`；操作反馈走悬浮 Toast（ADR-0007）。本批实数核对：`Icons.jsx` 现状 **24** → 定稿后 **30**（①）；封闭动作词表现文实数 **28**，本批**不新增动作词**（「批量下载」已在表内）。
- **六表单重设计定稿口径（2026-12-30 grill 第二轮 + 15:46 / 16:55 / 17:15 三批用户过目修订；17:32 用户「就这样」终定，Q5 / Q6 同轮定稿；账本 ws-efe327b5a9 + 方案会话 mvs_a6b04896）**：
  范围 = 发货 / 安装 / 外协三个记录整页表单 + 发货验收 / 安装验收 / 外协结算三个验收上传整页表单（承载壳 FullPageFormShell）。
  承载与退出口径见上一块⑥的第一轮修订，本块只记三批过目后的**终态**——凡与方案早期表述（含 15:07 轮二初稿、16:55 新③的灰表头保留）冲突处，以本块为准。
  - **上传区终态（轮二⑤经 15:46 修①：推翻「上传与批量下载并排」）**：六表单图片 / 文件区撤独立通栏虚线框，**整个区域即拖拽靶区**、
    缩略图网格保留；子标题行**只留「上传」文字按钮**——表单区内三处「批量下载」入口（ShipmentFormPage / InstallationFormPage / OutsourceFormPage 图片区）全撤；
    **记录列表 Tab 三处（ShipmentsTab / InstallationsTab / OutsourceTab）与验收工作台抽屉（AcceptanceWorkbench + RecordAttachments）的批量下载不在用户点名范围，一律保留**
    （这些入口属既有实现、不在用户点名范围；共用件 `utils/batchDownload.js` 仍被保留入口引用、不删）；单张图片下载仍由查看器保存框承担。
    空态一行文字引导；六处统一改造共用件 DropZone（region 形态转正），不许各写一份；三道扩展名白名单与安全模型（无同步 IPC、导入登记表）不动。
  - **明细列标题统一左对齐（15:46 修②，Q5 17:32 定稿）**：六表单明细网格 thead **所有列标题一律左对齐**（含数量 / 金额 / 合同量 / 序号等原右对齐表头，
    CSS 删 `thead th.num/.seq right` 类规则）；**单元格值对齐不变**（数字 / 金额右、复选框居中、序号右）。15:46 截图内无表格、「标题列」无法定位，
    按用户原话落实为此推荐解读并经 17:32 确认定稿。**只管六表单明细网格，不触碰合同清单 DataTable 的对齐口径**（上块⑤维持：文字列左、数字 / 金额列右）。
  - **验收文件行显示上传时间＋文件大小（15:46 修③）**：三验收上传表单文件行不显示文件类型标签，改「上传时间 · 文件大小」
    （落点 AcceptanceUploadFormPage 的 TYPE_LABEL 表与文件 chip）；大小口径沿用既有（B 取整、KB 及以上 1 位小数）；TYPE_LABEL 缺 excel 键的既有缺陷随标签替换自然消除；
    工作台抽屉 RecordAttachments 的类型标签（已含 excel）不在范围、不动。
  - **区题标题带（16:55 新①② + 17:15 三批①）**：验收表单「上传确认单文件」「关联记录」两区段头，与记录表单图片区 / 明细区标题行，统一为明显标题带
    （14px 加粗区题 + 分隔线；**底色随三批②取白底**，16:55 原浅灰底作废）；文件区标题行**不加文件计数**（沿用「上传弹窗标题行无 N 个文件」既有下线口径）；
    「选择记录」等标题行右侧按钮排布不变。
  - **明细网格 Excel 式网格线（16:55 新③）**：发货 / 安装 / 费用三个明细网格改「**单层外框 + 每格横竖细线**」（外框 `--color-border-strong` 加深一档、
    单元格细线 `--color-border`、末列去重复右线、合计行吸底维持），样式同合同清单 `.matrix-wrap` 先例；此形态是 **25 原则第 19 条的明文例外**
    （例外句已补进「UI 设计原则」节），禁止的是双层卡框堆叠、不是网格线本身。
  - **配色终选：方向 A「白底线条分层」（17:15 三批②提出，Q6 17:32 定稿）**：表头白底 + 头行底线加重（border-strong）+ 文字加深；区题带全部白底、
    靠加粗 + 分隔线分层；整页表单画布统一白底（消灭区段灰缝与上白下灰割裂）；缩略图 / chip 去灰底；合计行浅黄、超量行浅红等**语义色保留**（不触原则 16 / 21）。
    B（极浅色带）/ C（品牌浅蓝带）否决。**作用范围仅限六表单（`.pageform` 作用域），全局画布色未动**——日后若升全局须改 `--color-surface-muted`（#f8fafc，
    DataTable / matrix 表头、区段头、chip / 缩略图底等全 app 用点）与 `--color-bg`（#f1f5f9，页面画布）两个颜色 token，且 token-retune 盘点报告只覆盖间距 / 圆角、
    **未含颜色映射**，届时须请 token 批补颜色映射或单列「色彩批」并做全 app 视觉回归；合同清单 `.matrix-wrap` 灰表头现状本次不动。

### 已知未修缺陷（会真实影响用户）

- **`npm run dev` 不可用**（缺 `cross-env`），见「Commands」。
- **`release/win-unpacked` 的 `app.asar` 可能被系统进程占用**，删不掉也覆盖不了 → 打包改走
  `npx electron-builder --config.directories.output=release-temp`，再把产物搬回 `release/`。

### 打包与分发（踩坑警示）

- `npm run dist` → `release/智慧工地项目管理工具 Setup <version>.exe`（NSIS, x64, ~117 MB / 123,089,638 字节，v1.4.8 实测）。`electron` / `electron-builder` 在
  **devDependencies**；**`electron-updater` 必须留在 dependencies**（运行期要用，且是 webpack `externals`，有动态 require 且会读
  自己的 package.json）。NSIS：`oneClick:false`、`perMachine:false`、`allowToChangeInstallationDirectory:true`，默认装到
  `D:\智慧工地项目管理工具`（D 盘不存在则回退用户目录）。
- ⚠️ **`build/installer.nsh` 必须是带 BOM 的 UTF-8**（NSIS 遇无 BOM 的 UTF-8 报 `Bad text encoding`，打包直接失败）。它的
  `customRemoveFiles` 替换 electron-builder 默认的 `RMDir /r $INSTDIR`，让 `data/` 在升级/卸载后保留。⚠️ 升级时执行删除动作的
  是**旧版本**的卸载器 → 宏只保护**从 v1.0.4 起**的升级；**从 v1.0.3 及更早版本升上来仍会删掉 `data/`**，必须先手工备份。
  副作用（有意）：普通卸载会在安装目录留下 `data/`。
- ✅ **`src/main/init.sql` 会进产物**：`webpack.config.js` 的 `CopyInitSqlPlugin` 把它复制到 `dist/main/init.sql`
  （`database.js` 用 `path.join(__dirname, 'init.sql')` 读它）——打包后仍要实地确认 `dist/main/init.sql` 在不在。
- ✅ **导出模板会进产物**：`webpack.config.js` 的 `CopyTemplatesPlugin` 把 `src/templates/` 的三个模板
  （到货确认单.docx / 项目验收单.docx / 请购单模板.xlsx）复制到 `dist/main/templates/`。
  ⚠️ **模板定位必须走 `src/main/templatePath.js`（`requireTemplatePath`），不要自己按 `__dirname` 数目录层级**：
  `__dirname` 深度随「打包 / 跑 bundle(dist/main) / 直跑源码(src/main) / handler 在 ipc/ 下更深」变化，
  数层级必然有一处错位 → 报「模板文件缺失，请联系管理员」。这是已发生过的真实故障（导出到货确认单/验收单/请购单全废）。
- ⚠️ **证书不能写进 `package.json` 的 `build.win.certificateFile`**：electron-builder 的 `${env.X}` 宏在变量缺失时抛
  `InvalidConfigurationError`，会让「没证书也要能出包」的默认流程挂掉。签名配置放 `build/electron-builder.signed.cjs`。
- 发版：`npm version patch --no-git-tag-version` → `npm test && npm run build` → `GH_TOKEN=<token> npm run dist -- --publish always`。
  发布目标是 GitHub **公开**仓库 `DiaoJingwu/construction-mgmt-tool`（`releaseType: "release"`）——公开是为了让 electron-updater
  能**匿名**下载（R8）。自动更新：`src/main/updater.js`，仅 `app.isPackaged` 生效；先问用户再下载，**失败只记日志、不阻塞使用**。
- `release/` `release-*/` `release-signed/` `data/` 均 gitignore。详细发版与排障 → [docs/release-and-distribution.md](docs/release-and-distribution.md)。

## Electron 安全红线

> 改动 `src/main/`、`src/main/preload.js`、`renderer/` 中任何涉及进程边界、IPC、文件、网络的代码前，先读这一节。配套通用规范：
> `electron-development` 技能（`~/.minimax/skills/electron-development/`）；本节是它的**项目级落版**，冲突以本节为准。

**R1 · 渲染层不得执行任意 SQL**
- 现状：`window.api.db.run` **已从 preload 移除**；写 SQL 全在 `src/main/services/`，`src/main/ipc/` 只做校验 + 转发。
- 读侧：渲染层的 SELECT 走 `ipc/db.js` 强制关键字白名单（必须以 `SELECT`/`WITH` 开头、禁分号多语句、19 个写关键字按词边界拉黑）。
  ⚠️ sql.js 没有可靠只读模式，应用层白名单是**唯一**可靠的主防线。
- 红线：新增查询 / 写入一律走「主进程具名业务函数」，preload 只暴露薄封装，渲染层不出现 SQL 字符串。回归防线：
  `src/__tests__/r1-renderer-no-write.test.js` 断言 preload 无 `db.run`、渲染层源码无 `api.db.run`。

**R2 · IPC 入参一律在主进程校验**
- 现状：校验工具集中在 `src/main/ipc/validate.js`（19 项），每个 `ipcMain.handle` 都过一遍，不通过就 reject。
- 红线：新增 / 修改 handler 时同步补校验（正常路径 + 拒绝路径）。`shell:openExternal` 只允许 `http:` / `https:`（`ipc/files.js` 的
  `assertSafeExternalUrl`）——校验必须落在主进程，渲染层自己拼 `https://` 前缀不构成防护。键名白名单：`contract:update` /
  `contractItem:*` 的字段名走 `requireAllowedKeys`，防止键名被拼进 SQL（services 层再校验一次）。

**R3 · 文件路径必须限制在 data 目录内**
- 现状：`paths.resolveAttachmentPathSafe()` 做 `path.resolve()` + 边界断言（`abs === base || abs.startsWith(base + path.sep)`），越界抛错。
  适用范围：`file:readFile` / `file:deleteFile` / `shell:openPath`。
- 例外：`file:saveFile` 与 `excel:parseWorkbook` 的外部文件靠「会话内授权路径集合」（`file:selectFiles` / `dialog:selectExcel` /
  本进程导出），不要误用 data 目录边界去卡它；`file:importFiles` 的 `source='dialog'` 条目同样要求在授权集合内。

**R4 · 不得放宽渲染进程的 Node 权限**
- 红线：`webPreferences` 必须写死 `contextIsolation: true`、`nodeIntegration: false`；禁止 `enableRemoteModule`、`webSecurity: false`、
  `allowRunningInsecureContent`。preload 暴露的每个方法都要是**具名**的，禁止「任意 channel 转发」式通用 send/on。

**R5 · 必须管控窗口导航与新开窗口**
- 现状：`main.js` 创建窗口后加了 `webContents.setWindowOpenHandler()`（仅 http/https 走 `shell.openExternal`，其余 deny）与
  `webContents.on('will-navigate')`（只允许当前同源地址）。红线：新增窗口或链接跳转时这两处必须同步处理。

**R6 · CSP 不得放宽**
- 红线：`script-src` 保持 `'self'`，不得加 `unsafe-eval` / `unsafe-inline`；`style-src 'unsafe-inline'` 仅因 style-loader 运行时注入
  而保留，不得升级为全局 `unsafe-inline`。新增图片 / 字体 / 接口来源时按单项精确添加 `img-src` / `font-src` / `connect-src`，禁止 `*`。

**R7 · 打包必须做代码签名**
- 现状：仓库**没有**代码签名证书 → `npm run dist` 出的是未签名包，会被 Windows SmartScreen 拦截。已就位脚手架：
  `build/electron-builder.signed.cjs` + `npm run dist:signed`，证书经 `$env:WIN_CERT_FILE` / `$env:WIN_CERT_PASSWORD` 注入
  （不落盘、不进 git 历史），产物在 `release-signed\`。步骤见 [`scripts/sign-release.md`](scripts/sign-release.md)。
- 红线：对外发布前配置签名；确未配置时**必须在发布说明中明确告知用户需手动放行**（「更多信息 → 仍要运行」），不得默认「先发了再说」。

**R8 · 自动更新的发布目标必须可匿名下载**
- 现状（已核实）：仓库 `DiaoJingwu/construction-mgmt-tool` 为 **public**，electron-updater 可匿名拉取 release 资产。
- 红线：改动更新链路前先人工核实一次仓库可见性，不要凭文档推断；若将来转私有，必须开启 Settings → General → Features →
  「Allow users to download release assets without a GitHub account」。

**R9 · 新增或修改 IPC handler 必须配测试**
- 现状：`src/__tests__/ipc-handlers-registry.test.js` 断言 71 个 channel 全部注册、没有 `db:run`，并对每个域给出「非法入参被拒」
  用例；`ipc-files-handlers.test.js` 覆盖文件 / 链接 handler 的正常与拒绝路径。
- 红线：新增 / 修改 `ipcMain.handle` 时同步补测试（正常路径 + 入参非法被拒路径）。任何入参校验类改动必须有一条「拒绝」用例。

### 改动本项目时的检查清单

- [ ] 新增 `ipcMain.handle` → 入参在主进程校验了吗？（R2）
- [ ] 涉及 `fs.*` / `shell.openPath` → 路径做过 data 目录边界断言吗？（R3）
- [ ] 新增窗口或链接跳转 → `setWindowOpenHandler` / `will-navigate` 处理了吗？（R5）
- [ ] 动过 `webPreferences` → `contextIsolation` / `nodeIntegration` 仍是原值吗？（R4）
- [ ] 动过 `renderer/index.html` → CSP 是不是被放宽了？（R6）
- [ ] 新增数据库读写 → 是不是把 SQL 字符串写回渲染层了？（R1）
- [ ] 新增表 → 同时写进 `init.sql` 了吗？打包后 `dist/main/init.sql` 在不在？
- [ ] 新增 handler → 测试补了吗？`docs/api-reference.md` 的 channel 表更新了吗？（R9）
- [ ] 要发新版 → 代码签名配了吗？更新源能匿名下载吗？（R7 / R8）
