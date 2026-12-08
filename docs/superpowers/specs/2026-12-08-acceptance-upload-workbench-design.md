# 验收上传工作台 — 设计文档

- 日期：2026-12-08
- 状态：已定稿（用户逐条确认）
- 影响模块：发货记录 / 安装记录 / 外协记录 三个 Tab + 三个新工作台模块

---

## 1. 背景与目标

### 1.1 现状问题

现场经常出现「多条发货记录或多条安装记录合并成一张单子，让对方一次性签字确认」的情况。签完之后回到系统，
必须把同一份资料**逐条**上传到每一条记录上，还要逐条跟对方核对，重复且容易漏。

现有代码里，发货 / 安装 / 外协三条链路的「上传确认单」入口分别散落在三个详情弹窗中：

| 位置 | 现状 |
|---|---|
| `ShipmentDetailModal.jsx:106-121` | 「客户确认单」区：📋 上传 PDF 确认 / 重传 / 删除 |
| `InstallationDetailModal.jsx:104-120` | 「客户确认单」区：📋 上传 PDF 确认 / 重传 / 删除 |
| `OutsourceDetailModal.jsx:167-211` | 「结算状态」区（💰 确认结算）+「确认单」区（上传 PDF/Word/图片） |

三条链路各写一遍，逻辑高度重复，且**一次只能处理一条记录**。

### 1.2 目标

新增一个「验收上传」概念：**一张上传单 = 一次上传动作 = 一次多记录关联**。

用户在上传单里勾选若干条同类型记录，一次性上传签好的确认单文件；保存后这些记录的状态同步变为
「已确认 / 已结算」。删除上传单时，关联记录的状态同步回退。

原先散落在三个详情弹窗里的确认单上传入口与状态操作入口全部收敛到工作台，详情弹窗只保留
**明细 + 图片库**。

### 1.3 非目标（本轮不做）

- 不做跨类型的混选（一张上传单只能关联发货 / 安装 / 外协 **其中一类**）。
- 不动图片库。现场照片仍按**单条记录**上传，留在三个详情弹窗里。
- 不动 Word 导出。「📋 导出到货确认单」「📋 导出项目验收单」留在记录 Tab 的工具栏。
- 不改状态标签文案。发货 / 安装仍是「已确认 / 待确认」，外协仍是「已结算 / 未结算」。

  > 需求最初的口径是「标记为『已安装』或『已发货确认』」，逐条确认时用户明确改选
  > 「已确认 / 待确认」与「已结算 / 未结算」，以保持与现有卡片一致。本文档以后者为准。
- 不做验收记录这种新记录类型。库里只有发货、安装、外协三类。

---

## 2. 模块形态

侧栏**已有**三个入口（`renderer/components/Sidebar.jsx:36-50`），但它们现在只是三个记录 Tab 的
**筛选视图**（`?filter=pending-confirm` / `?filter=pending-settle`），只能看、不能上传。

本轮把这三个入口**升级为独立模块**（三个新 tab），不再复用 filter 视图：

| 侧栏入口 | 新 tab key | 数据源 |
|---|---|---|
| 发货验收上传 | `shipment-accept` | `shipments` |
| 安装验收上传 | `installation-accept` | `installations` |
| 外协结算上传 | `outsource-accept` | `outsource_orders` |

三个工作台共用一个组件 `renderer/components/AcceptanceWorkbench.jsx`，按 `sourceType` 参数化
（`shipment` / `installation` / `outsource`），差异只有：状态字段、金额口径、日期字段、列标题文案。

---

## 3. 数据模型

### 3.1 新增两张表（db_version v9）

```sql
CREATE TABLE acceptance_uploads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  contract_id INTEGER NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  source_type TEXT NOT NULL,              -- 'shipment' | 'installation' | 'outsource'
  upload_date TEXT NOT NULL,
  remark TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE acceptance_upload_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  upload_id INTEGER NOT NULL REFERENCES acceptance_uploads(id) ON DELETE CASCADE,
  source_id INTEGER NOT NULL             -- shipments.id / installations.id / outsource_orders.id
);

CREATE INDEX idx_acc_items_upload ON acceptance_upload_items(upload_id);
CREATE INDEX idx_acc_items_source ON acceptance_upload_items(source_id);
```

`source_id` 不建外键（多态引用，与 `attachments.source_type + source_id` 的既有风格一致）。
「一条记录同时只能被一张上传单关联」由 **service 层校验**保证，不靠数据库唯一索引
——因为 `source_id` 在三张主表里 id 空间会重叠，跨表建唯一索引会误判。

### 3.1.1 `init.sql` 必须同步加这两张表

`database.js` 的 `initDatabase()` 对**新库只跑 `init.sql`、不跑 `runMigrations()`**
（`database.js:48-55`），`initInMemory()`（单测基座）同样只跑 `init.sql`。
所以这两张表**既要在 v9 迁移里建，也要在 `init.sql` 里建**——只写迁移的话，
全新安装的库和内存测试库都会缺表。

### 3.2 附件

复用现有多态表 `attachments`，新增一个 `source_type` 取值：

```
source_type = 'acceptance_upload'   source_id = acceptance_uploads.id
```

- `services/attachments.js` 的 `SOURCE_TYPES` 数组加入 `'acceptance_upload'`
- `ipc/attachments.js` 的入参枚举直接复用 `attachmentService.SOURCE_TYPES`，自动放行
- 物理文件仍走 `file:saveFile` → `data/files/<uuid>.<ext>`（相对路径，可移植）

### 3.3 状态归属

**状态字段保留不变**，但**只由上传单驱动**：

| 记录类型 | 字段 | 建单时 | 删单 / 移除关联时 |
|---|---|---|---|
| 发货 | `shipments.customer_confirmed` | → 1 | → 0 |
| 安装 | `installations.customer_confirmed` | → 1 | → 0 |
| 外协 | `outsource_orders.is_settled` | → 1 | → 0 |

保留字段的好处：卡片、报表、Dashboard 读状态的代码**一行都不用改**，现有断言也不用动。
上传单是唯一写入口，不存在双写不一致。

### 3.3.1 两个必须同时做的配套改动

**① 编辑记录不能重置确认状态**

`services/shipments.js:39-58` 与 `services/installations.js:38-55` 的 `update` 现在会写
`customer_confirmed = ?`（值来自表单）。录入表单的「客户已确认到货」勾选框被删掉后，
`header.customerConfirmed` 不存在 → 已确认的记录**每次编辑都会被重置为 0**。

处理：`update` 的 SQL 里**去掉 `customer_confirmed` 字段**（连同参数），
`create` 恒写入 0。确认状态从此只由上传单写。

**② 三个状态 IPC 通道与 service 函数要删掉**

`shipment:setConfirmed` / `installation:setConfirmed` / `outsource:setSettled` 的**唯一调用方**
就是本次要删掉的那几个渲染层入口（`ShipmentsTab.jsx:228,281`、`InstallationsTab.jsx:257,310`、
`OutsourceTab.jsx:460`）。删完即成死代码。

而且**必须删**：`database.js:228` 的 `transaction()` 用 `db.exec('BEGIN')` 实现，**不可重入**。
`acceptanceUploads` service 要在自己的事务里直接写状态字段，不能调用
`shipments.setConfirmed()`（那会再开一个事务 → BEGIN 嵌套报错）。
service 里的 `setConfirmed` / `setSettled` 同步删除。

删除清单：`src/main/ipc/shipments.js`、`src/main/ipc/installations.js`、
`src/main/ipc/outsource.js` 的对应 handler；`src/main/preload.js` 的对应方法；
`services/shipments.js` / `services/installations.js` / `services/outsource.js` 的对应函数；
`jest-setup.js` 的替身条目。

### 3.4 记录被删除时的连带处理

`shipments.remove` / `installations.remove` / `outsource.remove` 三个 service 函数里，
先删除 `acceptance_upload_items` 中指向该记录的行（按 `source_type` 匹配）。
否则上传单的关联金额 / 日期会统计到已不存在的记录。

删除记录**不**连带删除整张上传单——上传单保留，只少一条关联。

---

## 4. 工作台页面规格

### 4.1 页面结构

```
┌─ 工具栏 ─────────────────────────────────────────────────────┐
│ [📋 新建验收上传单]（btn-primary，本页唯一主按钮）              │
└──────────────────────────────────────────────────────────────┘
┌─ 上传单列表 ─────────────────────────────────────────────────┐
│ 上传日期  │ 关联金额   │ 关联日期   │ 备注  │ 附件      │ 操作        │
│ 2026-12-08│¥128,500.00 │12-01~12-05│ 海电… │ 到货确认单 │[查看附件]   │
│           │            │            │       │ +1 个     │[编辑][删除] │
└──────────────────────────────────────────────────────────────┘
```

### 4.2 列定义

| 列 | 来源 | 说明 |
|---|---|---|
| 上传日期 | `acceptance_uploads.upload_date` | 建单当天为默认值，可改 |
| **关联金额** | 关联记录自动汇总 | 见 §4.3。格式 `¥1,234,567.89` |
| **关联日期** | 关联记录自动汇总 | 见 §4.4 |
| 备注 | `acceptance_uploads.remark` | 可空 |
| 附件 | `acceptance_uploads` 的附件行 | 只显示首个文件名 + 「+N 个」；**不放按钮** |
| 操作 | — | **查看附件** · **编辑** · **删除** |

金额 / 关联日期两列的位置：**在「上传日期」之后、「备注」之前**。

### 4.3 关联金额口径

自动汇总关联记录的金额，**含合同外项**（与现有 Word 到货确认单 / 项目验收单的合计口径一致）。

| 记录类型 | 计算式 |
|---|---|
| 发货 | `Σ(shipment_items.quantity × contract_items.unit_price)` |
| 安装 | `Σ(installation_items.quantity × contract_items.unit_price)` |
| 外协 | `Σ(outsource_orders.total_amount)` |

### 4.4 关联日期口径

| 记录类型 | 日期字段 |
|---|---|
| 发货 | `shipments.record_date` |
| 安装 | `installations.record_date` |
| 外协 | `outsource_orders.order_date` |

多条关联记录：
- 全部同一天 → 显示单个日期，如 `2026-12-05`
- 跨天 → 显示区间，如 `2026-12-01~2026-12-05`（min ~ max）

### 4.5 明确不做

- **不显示**待处理记录区
- **不显示**「新增单据 N 条」统计
- **不显示**关联记录条数
- **不显示**关联记录的明细摘要
- 附件列**不显示**「查看 / 打开」按钮（统一收到操作列的「查看附件」弹窗里）

空状态：`还没有上传单，点击右上角「新建验收上传单」`。

---

## 5. 四条操作流程

### 5.1 新建上传单

弹窗（`.modal-content.modal-lg`）：

```
上传日期*  [2026-12-08]      ← 默认打开当天，可改
备注      [________________]

── 关联记录 ────────────────────────────
[🔗 选择记录]                     ← 打开「引用弹窗」勾选
  已选：SH-001  2026-12-01  塔吊×2   [移除]
        SH-002  2026-12-02  塔吊×3   [移除]

── 上传确认单文件 ─────────────────────
┌──────────────────────────────────┐
│   拖拽文件到此处，或点击选择        │  ← drop-zone
└──────────────────────────────────┘
  到货确认单.pdf                     [移除]

                    [取消]  [确定]
```

- **关联记录用引用弹窗选择**（复用「从合同清单选择」的选择器模式）。选择弹窗内**只列出未被
  其它上传单占用的记录**——已被占用的连行都不出现。
- **文件用拖拽方式移入**，同时支持点击选择。接受的类型 = `attachments.file_type` 枚举的
  三类：**PDF**（`.pdf`→`pdf`）、**Word**（`.doc`/`.docx`→`word`）、**图片**（→`image`）。
  其它扩展名（含 `.xls/.xlsx`）拒绝并提示——`file.saveFile` 虽然放行 Excel 扩展名，
  但 `attachments.file_type` 只有 image/pdf/word 三个值，存不进去。
- 拖拽取真实路径沿用既有做法：`window.api.webUtils.getPathForFile(file)`（preload 内部同步
  `file:authorizeDropped` 授权路径）。
- 校验：至少 1 条关联记录 + 至少 1 个文件，否则「确定」不可用。

保存成功后：刷新工作台列表 + 触发 `onDataChange`（让 Dashboard / 合同详情统计同步）。

### 5.2 查看附件

操作列点「查看附件」→ **只读弹窗**：

```
标题：验收上传单附件 · 2026-12-08
  到货确认单.pdf                [查看]
  验收单扫描件.pdf              [查看]
```

- 只读，不提供上传 / 删除 / 重命名
- 「查看」= `window.api.shell.openPath(file_path)`，用系统默认程序打开
- 弹窗关闭入口只有头部的 ✕（遵循 `.modal-overlay` 不挂 onClick 的既定规则）

### 5.3 编辑上传单

弹窗结构与新建一致，**全部内容可改**：

| 字段 | 可改 | 连带影响 |
|---|---|---|
| 上传日期 | ✅ | — |
| 备注 | ✅ | — |
| 关联记录 | ✅ 增删 | 新增关联 → 该记录状态置 1；移除关联 → 该记录状态置 0 |
| 附件 | ✅ 增删 | —（删单个附件**不**回退记录状态；状态由上传单存在与否决定） |

约束：新增关联时，若目标记录已被**其它**上传单占用 → 拒绝并提示。

编辑态的引用弹窗会额外列出**本单自己已关联**的记录（它们不算「被占用」），
这样才能在编辑时取消某条关联。其余被别的单占用的记录仍然不出现。

### 5.4 删除上传单

- 二次确认，提示文案包含将回退的记录条数，例如：
  `确定删除此上传单？关联的 3 条发货记录将回退为「待确认」。`
- **事务内**：删 `acceptance_upload_items` → 删 `attachments` 行 → 关联记录状态置 0 →
  删 `acceptance_uploads`
- **事务提交成功后**再删物理文件（`fs.unlinkSync` + `paths.resolveAttachmentPathSafe` 边界校验）。
  顺序不能反：先删文件再提交事务，一旦事务回滚就会出现「文件没了、记录还在」的不一致。
  文件已不存在时静默跳过。
- 渲染层不直接碰 fs。

---

## 6. 记录侧要拆掉的入口

| 文件 | 改动 |
|---|---|
| `ShipmentDetailModal.jsx` | 删「客户确认单」区（含 `📋 上传 PDF 确认` / 重传 / 删除）；删 `onUploadPdf` / `onDeletePdf` props。**图片库保留不动** |
| `InstallationDetailModal.jsx` | 同上 |
| `OutsourceDetailModal.jsx` | 删「结算状态」区（`💰 确认结算` / 取消结算）；删「确认单」区（上传 PDF/Word/图片）；删 `onUploadConfirmation` / `onToggleSettlement` props。**图片库保留不动** |
| `ShipmentsTab.jsx` | 删 `formConfirmed` 勾选框及其状态；删 `handleConfirm`（PDF 上传）；`handleDeleteAttachment` 去掉 PDF 分支的 `setConfirmed(false)` 回退逻辑 |
| `InstallationsTab.jsx` | 同上 |
| `OutsourceTab.jsx` | 删 `handleUploadConfirmation`、`handleToggleSettlement`；外协卡片的结算状态标签保留（只读展示） |
| `src/main/services/shipments.js` / `installations.js` | `update` 的 SQL 去掉 `customer_confirmed`；删 `setConfirmed` 函数（§3.3.1） |
| `src/main/services/outsource.js` | 删 `setSettled` 函数（§3.3.1） |
| `src/main/ipc/shipments.js` / `installations.js` / `outsource.js` | 删三个状态 handler（§3.3.1） |
| `src/main/preload.js` | 删三个状态方法；新增 `window.api.acceptanceUpload.*` 五个具名方法 |
| `jest-setup.js` | 删三个状态替身；新增五个 acceptanceUpload 替身（接真实 service） |
| `Sidebar.jsx` | 三个入口的 `tab` 改为新的独立 tab key，移除 `filter` 参数 |
| `ContractDetail.jsx` | 新增三个模块分支，渲染 `AcceptanceWorkbench`；`MODULE_KEYS` 增补三个 key |

### 6.1 保留不动

- 三个详情弹窗的**图片库**（拖拽上传 + 缩略图 + 删除）——现场照片仍按单条记录上传
- 记录 Tab 工具栏的「📋 导出到货确认单」「📋 导出项目验收单」
- 状态标签文案：发货 / 安装「已确认 / 待确认」，外协「已结算 / 未结算」
- Word 导出的附件附录逻辑（`word-export-utils.js` 读 `source_type IN ('shipment','installation') AND file_type='image'`）——图片仍在记录上，不受影响

---

## 7. 存量数据迁移（v9）

详情弹窗里的确认单区删掉后，老的确认单附件会变成「文件还在、但界面点不到」。所以 v9 迁移把老附件
**收编成历史单据**：

1. 找出 `attachments` 中 `source_type IN ('shipment','installation','outsource')` 且
   `file_type IN ('pdf','word')` 的行
2. 按 `(source_type, source_id)` 分组，每组生成一张 `acceptance_uploads`
   - `upload_date` = 来源记录的日期（发货/安装 `record_date`，外协 `order_date`）
   - `remark` = `历史迁移`
3. 建一条 `acceptance_upload_items` 关联该来源记录
4. 把这些 `attachments` 行改为 `source_type='acceptance_upload'`、`source_id=新单 id`

**不迁移的情况**：

- 老记录 `customer_confirmed=1` / `is_settled=1` 但**没有**确认附件 → 不生成单据，状态保持不变
  （不凭空造单，也不动用户已有数据）
- 外协的图片附件（`file_type='image'`）→ **不迁移**，留在 `source_type='outsource'` 上，
  它们本来就同时出现在「确认单」区和「图片库」里，删掉确认单区后图片库照常显示

迁移后，老附件在工作台的「已上传单据」列表里可见、可查看、可删除（删除则该记录状态回退）。

---

## 8. 服务层与 IPC 接口

### 8.1 新增 service：`src/main/services/acceptanceUploads.js`

| 函数 | 说明 |
|---|---|
| `list(contractId, sourceType)` | 列出上传单，含关联金额、关联日期区间、附件列表 |
| `candidates(contractId, sourceType, uploadId?)` | 列出候选记录（供引用弹窗用）。传 `uploadId` 时（编辑场景）额外包含**本单自己已关联**的记录 |
| `create({ contractId, sourceType, uploadDate, remark, recordIds, sources })` | 建单：复制文件 → 事务内建单 / 建关联 / 置状态 / 建附件 |
| `update({ uploadId, uploadDate, remark, recordIds, keepAttachmentIds, addSources })` | 改单：同步关联与状态、增删附件 |
| `remove(uploadId)` | 删单：删关联 / 删附件 + 物理文件 / 状态回退 |

**关联记录与附件的替换语义**（update 用）：

- `recordIds`：**完整**的关联记录 id 列表。列表中新增的记录 → 状态置 1；原有关联但不在列表里的
  → 状态置 0
- `keepAttachmentIds`：要**保留**的已有附件 id 列表
- `addSources`：本次新上传的文件 `[{ path, name }]`
- 该单现有附件中不在 `keepAttachmentIds` 里的 → 连同物理文件一起删除（不影响记录状态）

约定：

- 所有写 SQL 在 service 层（**R1**：渲染层零写通道）
- 多表写用同一个 `transaction()`，失败整单回滚（**R1**：事务边界）
- `transaction()` 回调内用 `runInTransaction`（不是 `run`）
- 文件复制在事务**外**先做（`fs.copyFileSync` 到 `data/files/<uuid>.<ext>`），
  事务失败时由 catch 分支删除已复制文件（沿用 `ShipmentsTab.handleConfirm` 的回滚模式）
- **删文件一律在事务提交成功之后执行**（删除上传单 / 编辑时移除附件都遵守）：
  事务内只改数据库记录；提交成功后再 unlink 物理文件。反过来做会在事务回滚时留下
  「文件没了、记录还在」的不一致。文件已不存在时静默跳过。

### 8.2 新增 IPC 通道（5 个，channel 总数 50 − 3 + 5 = **52**）

删除 `shipment:setConfirmed` / `installation:setConfirmed` / `outsource:setSettled` 三个通道
（死代码，见 §3.3.1），新增 5 个：

| 通道 | 入参 | 出参 |
|---|---|---|
| `acceptanceUpload:list` | `{ contractId, sourceType }` | 上传单数组（含汇总字段 + 附件） |
| `acceptanceUpload:candidates` | `{ contractId, sourceType, uploadId? }` | 候选记录数组 |
| `acceptanceUpload:create` | `{ contractId, sourceType, uploadDate, remark, recordIds, sources:[{path,name}] }` | `{ id }` |
| `acceptanceUpload:update` | `{ uploadId, uploadDate, remark, recordIds, keepAttachmentIds, addSources:[{path,name}] }` | `{ id }` |
| `acceptanceUpload:remove` | `{ uploadId }` | `{ changes }` |

入参校验（R2）：

- `contractId` / `uploadId` / `recordIds` / `keepAttachmentIds` → `requireInt` / `requireIntArray`
- `sourceType` → `requireEnum(['shipment','installation','outsource'])`
- `uploadDate` → `requireString`，须匹配 `YYYY-MM-DD`
- `remark` → `optionalString`
- `sources[].path` / `addSources[].path` → 必须是**本会话内经对话框选中或拖拽授权**的绝对路径
  （沿用 `ipc/files.js` 的 `isAuthorizedPath` 机制，在主进程校验）

`ipc-handlers-registry.test.js` 的 `EXPECTED_CHANNELS` 清单与 `EXPECTED_CHANNELS.length`
断言同步更新（50 → 52）。

### 8.3 preload

新增 `window.api.acceptanceUpload.{ list, candidates, create, update, remove }` 五个具名方法。
**不得**暴露通用 channel 转发（R4）。

---

## 9. 测试策略

基线：**76 套件 / 679 用例全绿**（2026-12-08 改动前）。

### 9.1 新增

| 文件 | 覆盖 |
|---|---|
| `database.migration-v9.test.js` | 老 PDF/Word 附件收编为历史单据；老图片附件不迁移；`customer_confirmed=1` 无附件的记录状态不变 |
| `acceptance-uploads.service.test.js` | 建单置状态 / 删单回退状态 / 一条记录不能被两张单关联 / 金额口径（含合同外）/ 日期区间 / 编辑增删关联同步状态 / 文件复制失败时回滚 |
| `acceptance-workbench.test.jsx` | 页面列与空状态 / 新建弹窗默认当天日期 / 引用弹窗只列未占用记录 / 拖拽上传 / 查看附件只读弹窗 / 编辑 / 删除二次确认 |
| `ipc-acceptance-upload-handlers.test.js` | 5 个通道的正常路径 + 非法入参被拒路径 |

### 9.2 需要改写（老测试钉死了被拆掉的入口）

| 文件 | 原因 |
|---|---|
| `scenario-4.3.test.jsx` | 钉死「发货详情弹窗上传 PDF → `UPDATE shipments SET customer_confirmed = 1`」 |
| `scenario-5.3.test.jsx` | 钉死「安装确认 → `customer_confirmed` 0→1」 |
| `scenario-11.1.test.jsx` | 钉死发货确认链路 |
| `scenario-12.1.test.jsx` / `scenario-12.3.test.jsx` | 钉死 `customer_confirmed` 的持久化与 INSERT 形态 |
| `ShipmentDetailModal.test.jsx` / `scenario-shipment-detail-modal.test.jsx` | 钉死详情弹窗的上传 PDF 按钮 |
| `detail-modal-image-paths.test.jsx` | 图片库部分保留，仅需摘掉确认单区的断言 |
| `ipc-handlers-registry.test.js` | `EXPECTED_CHANNELS` 清单增删（50 → 52）；补 5 个新通道的拒绝路径用例；删三个旧通道的用例 |
| `services-business.test.js` | 删 `setConfirmed` / `setSettled` 的用例（函数已删）；补「update 不再写 customer_confirmed」的用例 |
| `r1-renderer-no-write.test.js` | 工作台的读（单据列表、候选记录）全部走 `window.api.acceptanceUpload.*` 具名 API，渲染层**不新增任何 SQL 字符串**，这条断言应保持通过 |

**改写原则**：老测试里「从详情弹窗上传 → 置状态」的断言，改成「从工作台建单 → 置状态」，
断言目标从 `shipment:setConfirmed` 改为 `acceptanceUpload:create` 产生的 SQL 与状态结果。

---

## 10. 文档同步

| 文档 | 改动 |
|---|---|
| `docs/api-reference.md` | §5 通道注册表 50 → **52**；§3 新增 acceptanceUpload 业务域小节；§7 说明新增接口的规矩已遵守 |
| `docs/architecture.md` | §5.1 表结构 12 张 → **14 张**；§5.2 迁移补 v9；§5.3 业务不变量补「状态只由上传单驱动」与「编辑记录不重置确认状态」 |
| `CLAUDE.md` | 进程模型补第 8 个业务域；表数量；业务不变量补状态归属规则；按钮入口收敛段落补「确认单上传入口唯一 = 工作台」 |
| `docs/测试场景与成功标准.md` | 补验收上传工作台的验收标准 |

---

## 11. 风险与边界

| 风险 | 处理 |
|---|---|
| 删掉详情弹窗的确认单区后老附件不可见 | v9 迁移收编为历史单据（§7） |
| `attachments.source_type` 新增值影响既有查询 | `word-export-utils.js` 只查 `shipment/installation` + `file_type='image'`，不受影响 |
| 多态 `source_id` 无外键，删记录会留悬挂关联 | 三个 `remove()` service 里同步清理 `acceptance_upload_items`（§3.4） |
| 拖拽非图片文件的安全边界 | 沿用既有 `webUtils.getPathForFile` + `file:authorizeDropped` 授权机制，主进程再校验 `isAuthorizedPath` |
| 一张单多个附件、删单个附件后状态语义 | 状态只由上传单存在与否决定，删附件不改状态（§5.3） |
| 三个工作台组件重复 | 单一 `AcceptanceWorkbench.jsx` + `sourceType` 参数化 |
