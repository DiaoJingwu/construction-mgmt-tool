# API 参考 — `window.api` 与 IPC 通道

> 受众：要在渲染层写代码 / 扩展业务功能的开发者。
> 本文是**接口清单**；系统怎么分层见 [architecture.md](architecture.md)，红线见 [`CLAUDE.md`](../CLAUDE.md)。
>
> **核对基准**：本文与 `src/main/preload.js` + `src/main/ipc/` 一一对应。
> 改动 preload 或新增 handler 时**必须同步更新本文**（见 `CLAUDE.md` R9）。

---

## 1. 总览

- 渲染层**没有** `require`，**不能**直接碰 Node / 文件系统 / 数据库。
- 所有能力都通过 `window.api.*` 具名方法调用，preload 用 `contextBridge` 暴露。
- **没有通用写通道**：`window.api.db.run` 已移除（R1 重构）。写操作一律走具名业务 API。
- 读通道 `db.query` 受主进程只读白名单约束（§4）。

## 2. 读通道

```js
window.api.db.query(sql, params)   // SELECT → rows array
```

- 主进程 `src/main/ipc/db.js` 强制：必须以 `SELECT` / `WITH` 开头、禁分号多语句、
  19 个写关键字按**词边界**拉黑、SQL 长度 ≤ 20000、`params` 长度受限。
- 扫描前先剥离字符串字面量与注释，所以 `WHERE name = 'UPDATE'` 不会被误判。
- 关键字黑名单：`INSERT UPDATE DELETE DROP ALTER CREATE REPLACE TRUNCATE PRAGMA ATTACH DETACH
  VACUUM BEGIN COMMIT ROLLBACK SAVEPOINT RELEASE REINDEX ANALYZE`。

## 3. 写通道（10 个业务域）

参数一律是**单个对象**。

### 3.0 contract 的只读列表

```js
window.api.contract.list()   // → 合同行数组（created_at 倒序）；无入参
```

> 全应用**只有这一处**加载合同列表（`renderer/context/ContractContext.jsx` 持有），
> 渲染层不自己写 SELECT（R1）。

### 3.1 contract

```js
window.api.contract.create({ name })             // → { id }
window.api.contract.remove({ id })               // → { changes }
window.api.contract.recalcAmount({ contractId }) // → { amount }
window.api.contract.update({ id, fields })      // fields 必须是元数据白名单内的键
window.api.contract.setStatus({ id, status })   // status ∈ '进行中' | '归档' → { changes }
```

> `contract.setStatus` 是**归档项目唯一放行的写操作**（归档 ↔ 恢复）。
> 归档后该项目的其余一切写入都会被 `services/contractGuard.js` 拒绝（抛「项目已归档，不可修改」）。

### 3.2 contractItems

```js
window.api.contractItems.create({ contractId, item })
window.api.contractItems.update({ id, contractId, fields })
window.api.contractItems.remove({ id, contractId, is_supplement, sort_order })
window.api.contractItems.bulkDelete({ ids, contractId })
window.api.contractItems.bulkMarkSupplement({ ids, contractId, startSortOrder })
window.api.contractItems.reorder({ ids, contractId })
window.api.contractItems.bulkImport({ contractId, items })
```

### 3.3 shipment

```js
window.api.shipment.create({ contractId, header, items })
window.api.shipment.update({ shipmentId, header, items })
window.api.shipment.remove({ shipmentId })
window.api.shipment.batchImport({ contractId, imports })
```

`header` 字段：`recordDate`（必填）、`remark`（发货「备注」，2026-12-11 起取代原「发货单号」）、
`deliveryDate`、`serviceEntryDate`。⚠️ 表单**不再写** `doc_no`；该列仅作历史遗留保留，
由 v11 迁移把存量值复制进 `remark`（见 architecture.md §5.2）。

> ⚠️ 没有 `setConfirmed` —— 发货的确认状态只由验收上传单驱动（见 §3.9）。

### 3.4 installation（与 shipment 同构，主键字段名是 `recordId`）

```js
window.api.installation.create({ contractId, recordId, header, items })
window.api.installation.update({ recordId, header, items })
window.api.installation.remove({ recordId })
window.api.installation.batchImport({ contractId, imports })
```

### 3.5 outsource

```js
window.api.outsource.create({ contractId, header, items })
window.api.outsource.update({ orderId, header, items })
window.api.outsource.remove({ orderId })
```

`header` 字段：

| 字段 | 说明 |
|---|---|
| `outsourcer` / `orderDate` / `remark` / `totalAmount` | 外协单主表字段（必填项按原口径） |
| `installationId` | **兼容字段**：主进程改写为「第一条关联记录」，一般不用渲染层自己算 |
| `linkedRecordIds` | **关联记录 id 数组（v15 起，可多条）** —— 关联的安装记录；主进程写 `outsource_record_links`，并把这些记录下面的图片复制成这条外协单的附件（`attachments`，`source_type='outsource'`） |

> ⚠️ 没有 `setSettled` —— 外协的结算状态只由验收上传单驱动（见 §3.9）。
> ⚠️ 外协弹窗**不再有图片上传控件**：图片一律来自关联记录（`linkedRecordIds`）。

### 3.6 credential

```js
window.api.credential.createPlatform({ contractId, platform, accounts, attachments })
window.api.credential.updatePlatform({ platformId, platform, accounts, attachments, deletedAttachmentIds })
window.api.credential.removePlatform({ platformId })
window.api.credential.removeAccount({ accountId })
window.api.credential.bulkImport({ contractId, groups })
```

### 3.7 attachment

```js
window.api.attachment.create({ sourceType, sourceId, fileType, filePath, originalName })
window.api.attachment.remove({ id })
window.api.attachment.removeByPath({ sourceType, sourceId, filePath })
window.api.attachment.listBySource({ sourceType, sourceId })
```

`sourceType` 取值：`shipment` / `installation` / `outsource` / `credential_platform` / **`acceptance_upload`**。

### 3.8 express（发货运单 / 快递单号）

```js
window.api.express.create({ contractId, shipmentId, expressNo, carrier, remark, items })
window.api.express.update({ id, expressNo, carrier, remark, items })
window.api.express.remove({ id })
window.api.express.openTracking({ id })   // 主进程查库 → 拼快递100查询页 → 复制电话后四位 → 开系统浏览器
```

入参明细与幂等规则见 §5.1。

### 3.9 acceptanceUpload（验收上传单）

一张上传单关联多条同类型记录，**并独家驱动这些记录的确认 / 结算状态**。

```js
// 列该合同该类型的上传单（含关联金额、关联日期区间、附件、关联记录 id）
window.api.acceptanceUpload.list({ contractId, sourceType })
// → [{ id, upload_date, remark, source_type, total_amount, date_from, date_to,
//      construction_amount, purchase_amount,
//      attachments: [{ id, file_type, file_path, original_name }],
//      record_ids: [number] }]
//   · construction_amount / purchase_amount：施工金额 / 采购金额（手填，v14 起）
//   · 「实际结算金额」**不入库**，由这两个字段相加得出（渲染层现算）

// 实际发生成本合计：该合同该来源的验收上传单据「施工金额 + 采购金额」总额
window.api.acceptanceUpload.actualCostTotal({ contractId, sourceType })
// → { total }
//   · 外协口径：sourceType = 'outsource' → **外协总实际发生成本**
//     （发货 / 安装验收上传不计入；只统计 source_type = 'outsource' 的单据）
//   · 合计按 contract_id 过滤，实时按库里现存单据算（单据增删改后随之变化）

// 候选记录（未被其它上传单占用的）；编辑时传 uploadId，本单自己关联的记录也返回
window.api.acceptanceUpload.candidates({ contractId, sourceType, uploadId })
// → [{ id, record_date, label, remark, outsourcer, item_count, amount, status_label,
//      items: [{ name, quantity, unit_price }] }]
//   · remark：该条记录的备注（「关联记录」列表 / 选择记录弹窗的**备注列**只显示它）
//   · outsourcer：外协单位（外协来源取 outsource_orders.outsourcer；发货 / 安装来源为空串）
//   · amount：该条记录的金额（外协 = 该单金额 outsource_orders.total_amount；
//     发货 / 安装 = 明细合计，数量 × 合同项单价）
//   · items：该条记录的设备明细行 —— 渲染层用 renderer/utils/recordAmounts.js
//     的 sumRecordValue(items) 算金额，口径与发货 / 安装记录列表的金额列一致

// 建单：复制文件 → 建单 / 建关联 / 置状态 / 建附件（同一事务）
window.api.acceptanceUpload.create({
  contractId, sourceType,        // 'shipment' | 'installation' | 'outsource'
  uploadDate,                    // YYYY-MM-DD
  remark,                        // 可空
  constructionAmount,            // 施工金额：非负数字，最多两位小数；缺省按 0
  purchaseAmount,                // 采购金额：同上
  recordIds,                     // 正整数数组，非空
  sources: [{ path, name }],     // 外部文件绝对路径（须本会话授权，或本就在 data 目录内）
  files: [{ filePath }],         // 已导入文件的相对路径（见 file:importFiles），可空
})
// → { id }

// 改单：recordIds 是完整列表（替换语义）；keepAttachmentIds 是要保留的已有附件 id
window.api.acceptanceUpload.update({
  uploadId, uploadDate, remark, recordIds,
  constructionAmount,            // 施工金额：非负数字，最多两位小数；缺省按 0
  purchaseAmount,                // 采购金额：同上
  keepAttachmentIds,             // 数组，可空
  addSources: [{ path, name }],
  addFiles: [{ filePath }],      // 已导入文件的相对路径，可空
})
// → { id }

// 删单：删关联 / 删附件 + 物理文件 / 状态回退 / 删单（同一事务）
window.api.acceptanceUpload.remove({ uploadId })
// → { changes }
```

**金额校验口径**：`constructionAmount` / `purchaseAmount` 必须是**非负的有限数字**（最多两位小数，
按分四舍五入），缺省（undefined / null / ''）按 0 处理 —— 存量上传单没有这两个字段。
IPC 层（`requireNonNegativeNumber`）与 service 层（`normalizeAmount`）各兜一道，
负数 / 非数字一律拒绝。「实际结算金额」由两者相加得出，**不入库、不走 IPC**。

**状态联动**：

| 记录类型 | 字段 | 建单 | 删单 / 移除关联 |
|---|---|---|---|
| 发货 | `shipments.customer_confirmed` | → 1 | → 0 |
| 安装 | `installations.customer_confirmed` | → 1 | → 0 |
| 外协 | `outsource_orders.is_settled` | → 1 | → 0 |

一条记录**同时只能被一张上传单关联**（service 层校验，跨类型同号 id 不互相影响）。

### 3.10 projectFile（项目文件）

项目文件 = 用户按项目（合同）上传的 PDF / Word / Excel / PPT 文件。记录留「文件名称 + 文件大小 + 上传日期 +
收藏标记」，文件本体在 `data/files`（相对路径）。

```js
// 新增一条项目文件记录（文件本体已由 file:importFiles 复制进 data/files）
window.api.projectFile.create({ contractId, fileName, filePath, fileSize })
// → { id }

// 设置 / 取消收藏（文件级星标）
window.api.projectFile.setFavorite({ id, favorite })   // favorite: boolean
// → { changes }

// 导出单个文件到用户选定的位置（主进程弹保存对话框，复制与校验在 service 层）
window.api.projectFile.export({ id, name })
// → { path } | null（用户取消）

// 删除记录 + 物理文件（单个与批量共用同一入口）
window.api.projectFile.remove({ ids })
// → { changes }
```

- `filePath` 必须是 `files/<uuid>.<ext>` 形态的**相对路径**（`file:importFiles` 的产物）；
  绝对路径 / 越界路径在 service 层直接拒绝。
- `fileSize`（字节）**可缺省**：缺省落 NULL，界面显示「—」；非法值（非负整数）在 service 层拒绝。
- `file_type` **渲染层不传**：由主进程按扩展名判定（`pdf` / `word` / `excel` / `ppt`），
  不在白名单内的类型拒绝写入。
- 归档项目（`contracts.status = '归档'`）下两个动作都被 `services/contractGuard.js` 拒绝
  （渲染层同时隐藏「新增 / 删除 / 批量删除」入口）。

### 3.11 outsourceUnit（外协单位库 · v17，全局）

单位库为**全 app 共享**数据——不分项目不分合同（全库第一个不挂 `contract_id` 的业务表），
因此这五个通道**没有 `contractId` 入参，也不受归档闸门约束**。外协记录按
`unit_id` + 四列快照引用：名称快照 = `outsource_orders.outsourcer`（下游统计 / 导出继续读它），
另加 `unit_contact` / `unit_phone`；**单位库以后改动不回写历史单**。
历史自由文本单位名由 **v17 迁移**一次性 TRIM 去重导入（无需用户确认，老记录原文不改写）。

```js
// 全量列表（含停用行）；referenced = 是否被外协记录以 unit_id 引用（驱动删除按钮显隐，不展示计数）
window.api.outsourceUnit.list()
// → [{ id, name, contact, phone, is_active, referenced, created_at }]

// 新增单位（名称必填、全局唯一；重名抛「单位名称已存在」；字段去首尾空格）
window.api.outsourceUnit.create({ name, contact, phone })   // → { id }

// 编辑单位（只改单位库自身，不回写任何历史单据的快照）
window.api.outsourceUnit.update({ id, name, contact, phone }) // → { changes }

// 删除：仅未被 unit_id 引用时可删（历史自由文本单不算引用——文本快照自存）；被引用抛「已被引用…改用停用」
window.api.outsourceUnit.remove({ id })                      // → { changes }

// 停用 / 启用：停用 = 新记录 picker 里直接隐藏；历史单据按快照原样显示；与删除解耦，恒可用
window.api.outsourceUnit.setStatus({ id, isActive })         // isActive: 0 | 1 → { changes }
```

外协单头部 `outsource:create` / `outsource:update` 的 header 同步新增
`unitId` / `unitContact` / `unitPhone` 三个可选字段（`outsourcer` 仍必填 = 单位名称快照，
渲染层改为单位 lookup：放大镜调 picker 只能库选禁手输）。

---

## 4. 文件 / 对话框 / 导出 / 系统

```js
window.api.file.selectFiles(type)            // 'image' | 'pdf' | 'document'（PDF/Word/Excel/图片，2026-12-29 放开 Excel）
                                             // | 'project'（PDF/Word/Excel/PPT）| 'all' → 文件路径数组
window.api.file.saveFile(src)                // 复制到 <installDir>/data/files/<uuid>.<ext>
                                             // → 返回**相对路径** "files/<uuid>.<ext>"（可直接入库）
window.api.file.importFiles(entries)         // 一次性导入外部文件（拖拽 / 对话框选中）
                                             // entries: File 对象[]（拖拽）或 绝对路径[]（对话框）
                                             // → { files: [{name, filePath, fileType}], failed: [{name, reason}] }
window.api.file.readFile(path)               // 接受相对或绝对路径 → { data: base64, ext }
window.api.file.deleteFile(path)             // 接受相对或绝对路径
window.api.file.downloadAttachment(opts)     // { filePath, defaultName } → 另存为路径（取消则 null）
window.api.file.downloadToDirectory(opts)  // { entries: [{filePath, name}] } → { dir, saved: [{name, path}] }（取消则 null；每次弹目录选择框，原文件直落，无 zip）
window.api.dialog.selectExcel()              // → 文件路径或 null
window.api.dialog.saveFile(opts)             // { data: base64, defaultName, filters } → 保存路径
window.api.excel.generateWorkbook(opts)      // { sheets, defaultName } → 保存路径
window.api.excel.parseWorkbook(filePath)     // → 2D 数组
window.api.excel.generateRequisition(opts)   // { shipmentId, contractId } → 保存路径（请购单）
window.api.excel.generateOutsourceDetail(opts) // { orderId, contractId } → 保存路径（外协明细）
window.api.word.generateConfirmation(opts)    // { shipmentIds, contractId } → 保存路径（到货确认单）
window.api.word.generateAcceptance(opts)      // { installationIds, contractId } → 保存路径（项目验收单）
window.api.shell.openPath(filePath)          // 打开 data 内附件或本会话导出的文件
window.api.shell.openExternal(url)            // 仅放行 http: / https:
window.api.webUtils.getPathForFile(file)      // 拖拽文件的绝对路径（**只解析路径，不发 IPC**）
window.api.ai.parseWorkload(text)           // 解析外协工作量文本 → { rows, hints, dateCandidate }（只读，不写库）
```

> ⚠️ `file.readFile` / `file.deleteFile` / `shell.openPath` 内部走 `paths.resolveAttachmentPath()`，
> 越界（`../`）直接抛错。`file.saveFile` 与 `excel.parseWorkbook` 走「会话内授权路径集合」，
> **不要**拿 data 目录边界去卡它们。

## 5. IPC 通道注册表（71 个）

全部走 `ipcMain.handle`（invoke / await），**没有裸事件通道**。注册入口 `src/main/ipc/index.js`。

| 文件 | 通道 |
|---|---|
| `ipc/db.js` | `db:query` |
| `ipc/files.js` | `file:selectFiles` `file:saveFile` `file:importFiles` `file:readFile` `file:deleteFile` `file:downloadAttachment` `file:downloadToDirectory` `dialog:selectExcel` `dialog:saveFile` `shell:openPath` `shell:openExternal` |
| `ipc/excel.js` | `excel:parseWorkbook` `excel:generateWorkbook` `excel:generateRequisition` `excel:generateOutsourceDetail` |
| `ipc/word.js` | `word:generateConfirmation` `word:generateAcceptance` |
| `ipc/contracts.js` | `contract:list` `contract:create` `contract:remove` `contract:recalcAmount` `contract:update` `contract:setStatus` `contractItem:create` `contractItem:update` `contractItem:remove` `contractItem:bulkDelete` `contractItem:bulkMarkSupplement` `contractItem:reorder` `contractItem:bulkImport` |
| `ipc/shipments.js` | `shipment:create` `shipment:update` `shipment:remove` `shipment:batchImport` |
| `ipc/express.js` | `express:create` `express:update` `express:remove` `express:openTracking` |
| `ipc/installations.js` | `installation:create` `installation:update` `installation:remove` `installation:batchImport` |
| `ipc/outsource.js` | `outsource:create` `outsource:update` `outsource:remove` |
| `ipc/outsourceUnits.js` | `outsourceUnit:list` `outsourceUnit:create` `outsourceUnit:update` `outsourceUnit:remove` `outsourceUnit:setStatus` |
| `ipc/ai.js` | `ai:parseWorkload` |
| `ipc/credentials.js` | `credential:createPlatform` `credential:updatePlatform` `credential:removePlatform` `credential:removeAccount` `credential:bulkImport` |
| `ipc/attachments.js` | `attachment:create` `attachment:remove` `attachment:removeByPath` `attachment:listBySource` |
| `ipc/acceptanceUploads.js` | `acceptanceUpload:list` `acceptanceUpload:candidates` `acceptanceUpload:actualCostTotal` `acceptanceUpload:create` `acceptanceUpload:update` `acceptanceUpload:remove` |
| `ipc/projectFiles.js` | `projectFile:create` `projectFile:setFavorite` `projectFile:export` `projectFile:remove` |

### 5.1 发货运单域（`ipc/express.js`）

| channel | 入参 | 说明 |
|---|---|---|
| `express:create` | `contractId` `shipmentId` `expressNo` `carrier` `remark` `items[{item_id, quantity}]` | 新建运单；同一发货单内单号已存在 → **合并** |
| `express:update` | `id` `expressNo` `carrier` `remark` `items[]` | 编辑运单（关联货物**覆盖式**替换） |
| `express:remove` | `id` | 删除运单（关联行 FK 级联删除） |
| `express:openTracking` | `id` | **主进程**查库 → 构造快递100查询页 URL → 复制手机号后四位到剪贴板 → `shell.openExternal` |

> ⚠️ `openTracking` 的入参校验必须**同步**抛出（handler 不能写成 `async`）——
> `async` handler 里抛错会变成 Promise rejection，调用方拿不到同步异常。
> 渲染层只传运单 id，**不传 URL** —— URL 在主进程构造，单号经 `encodeURIComponent` 编码，杜绝参数注入。

**读取**走 `window.api.db.query` 的只读 SELECT（运单 + 关联货物按 `shipment_id` 归组），不新增读 channel。

### 5.2 附件导出（`ipc/files.js`）

| channel | 入参 | 说明 |
|---|---|---|
| `file:downloadAttachment` | `filePath` `defaultName` | 单个附件**另存为**：复制一份到用户选定位置，data 里的原件不动 |
| `file:downloadToDirectory` | `entries[{filePath, name}]` | 多个附件**批量下载**：每次弹系统目录选择框，原文件直落所选文件夹（2026-12-29 起**不再有 zip 打包通道**）；同名自动加 (1)(2)，不覆盖不报错；无总大小上限 |

> 两条通道都只碰文件系统、不写数据库，因此放在 `ipc/files.js`（附件落库在 `services/attachments.js`）。
> 每个 `filePath` 都过 `paths.resolveAttachmentPathSafe()`（R3，越界抛错），`name` 过 `sanitizeFileName()`（去路径分隔符）。
> 2026-12-29 起批量下载改「选目录 + 原文件直落」：`file:downloadZip` 通道与 zip 打包**已下线**，
> 512MB 总量上限同步取消（`fs.promises.copyFile` 从磁盘到磁盘，不再进内存），单次最多 500 条。
> 用户取消「另存为」/ 目录选择时返回 `null`，不写文件。

### 5.3 拖拽 / 外部文件导入链路（`ipc/files.js`）

| channel | 入参 | 说明 |
|---|---|---|
| `file:importFiles` | `entries[{ path, name, source }]` | 一次性导入外部文件：`source='drop'` 的路径由 preload 用 `webUtils.getPathForFile` 从**真实 File 对象**现场解析；`source='dialog'` 的路径必须在本会话授权集合内（系统对话框选出来的） |

> ⚠️ **拖拽链路上不允许出现同步 IPC**（`sendSync`）：同步 IPC 会阻塞渲染进程，
> 拖大文件时整个窗口失去响应（P0 卡死）。现在「授权 + 复制进 data/files」合并成
> `file:importFiles` **一次异步**完成（`fs.promises.copyFile`），渲染层只 await。
>
> 安全模型没有放松：preload 只接受 **File 对象**并现场解析路径 —— 渲染层无法凭空指定
> 磁盘路径；主进程再叠一层扩展名白名单（`UPLOAD_EXTENSIONS`）、目标文件名随机化
> （uuid）、落点固定在 `data/files/` 内；`source='dialog'` 未授权的路径**整个请求拒绝**。
>
> 单个文件失败不影响其它：成功进 `files`，失败进 `failed`（带可见原因，渲染层必须提示出来）。
>
> 导入成功的文件会登记进主进程的「本会话导入登记表」，
> `acceptanceUpload:create` / `:update` 的 `files` / `addFiles` **只能引用登记表里的文件**
> （防止把别的记录已有的附件再挂一份 —— 同一物理文件被两条记录引用，删一条就删掉另一条的文件）。
>
> 渲染层四个拖拽区（发货 / 安装 / 外协详情弹窗 + 验收上传弹窗）共用同一套实现：
> `renderer/hooks/useDropImport.js` + `renderer/components/DropZone.jsx`；
> document 级拖放兜底在 `renderer/components/DragDropGuard.jsx`（第一道防线，
> 主进程 `main.js` 的 `will-navigate` 是第二道）。

### 5.4 导出模板定位（`src/main/templatePath.js`）

模板驱动的导出（`word:generateConfirmation` 到货确认单、`word:generateAcceptance` 项目验收单、
`excel:generateRequisition` 请购单）要读仓库里的模板文件，定位统一走 `src/main/templatePath.js`：

```js
const { requireTemplatePath } = require('../templatePath');
const templatePath = requireTemplatePath('到货确认单模板.docx'); // 找不到直接抛错
```

⚠️ **不要用「数目录层级」定位模板**（`path.join(__dirname, '..', '..', '..', 'src/templates', f)` 之类）。
`__dirname` 的深度随运行形态变化：打包后是 `dist/main`，直跑源码是 `src/main`（handler 放 `ipc/` 下更深），
数层级必然有一处错位 → 报「模板文件缺失，请联系管理员」。`templatePath.js` 改为**列候选路径、逐个试存在性**：

| 候选 | 覆盖场景 |
|---|---|
| `process.resourcesPath/templates/<f>` | 打包后（`build.extraResources` 复制） |
| `__dirname/templates/<f>` | 开发态跑 bundle（webpack `CopyTemplatesPlugin` 复制到 `dist/main/templates`） |
| `__dirname/../templates/<f>` | 直跑源码（`src/main/templates` 不存在时回退到 `src/templates`） |
| `app.getAppPath()/src/templates/<f>` | 开发态，app 根目录 = 仓库根 |

模板源文件在 `src/templates/`（3 个：到货确认单.docx / 项目验收单.docx / 请购单模板.xlsx），
由 `webpack.config.js` 的 `CopyTemplatesPlugin` 复制进产物 `dist/main/templates/`。
**`excel:generateOutsourceDetail`（外协明细）不依赖模板**，代码里不读任何模板文件。

### 5.5 AI / 文本解析（`ipc/ai.js`）

| channel | 入参 | 说明 |
|---|---|---|
| `ai:parseWorkload` | `{ text: string }` | **只读**：把外协工作量文本解析成 `{ rows, hints, dateCandidate }`；纯函数、不写数据库、不接大模型 |

## 6. 入参校验工具

`src/main/ipc/validate.js` 导出 **20 项**（19 个校验工具 + `ValidationError`），
每个 `ipcMain.handle` 都要在主进程过一遍：

`ValidationError` · `requireInt` · `optionalInt` · `optionalNonNegativeInt` · `requireNumber` · `requireNonNegativeNumber` ·
`requirePositiveNumber` · `requireString` ·
`optionalString` · `requireEnum` · `requireArray` · `requireIntArray` · `requireObject` ·
`requireAllowedKeys` · `requireDateString` · `optionalDateString` · `requireExternalExcelPath` ·
`requireAttachmentPath` · `sanitizeFileName` · `requireBase64`

`requireAllowedKeys` 是**键名白名单**：`contract:update` / `contractItem:*` 的 `fields` 只允许白名单内的键，
防止键名被拼进 SQL（services 层会再校验一次，纵深防御）。

## 7. 新增接口的规矩

1. 新增写能力 → 在 `src/main/services/<域>.js` 加具名函数（SQL 只写在这里），
   在 `src/main/ipc/<域>.js` 加 handler（校验 + 转发），在 `preload.js` 暴露具名方法。
2. 新增 / 修改 handler → **必须配测试**（正常路径 + 非法入参被拒路径），见 `CLAUDE.md` R9。
3. 新增 handler → 同步更新本文 §5 表格。
