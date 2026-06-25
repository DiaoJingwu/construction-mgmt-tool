# 发货记录导出功能设计

## 概述

在 ShipmentsTab 中增加导出功能：
1. **导出请购单** — 每个发货记录卡片上一个按钮，基于参考模板生成单条发货的 Excel (.xlsx)
2. **导出到货确认单** — 工具栏一个总按钮，支持多选发货记录，合并生成一份 Word (.docx)

同时扩展合同数据模型，存储导出所需的元数据字段。

## 新增依赖

| 包名 | 用途 |
|------|------|
| `adm-zip` | 解压/重新打包 docx（ZIP 格式）进行 XML 替换 |

```bash
npm install adm-zip
```

## 模板文件

| 文件 | 路径 | 用途 |
|------|------|------|
| 请购单模板 | `src/templates/请购单模板.xlsx` | 保留全部格式，替换数据行 |
| 到货确认单模板 | `src/templates/到货确认单模板.docx` | 保留全部格式，替换收货清单表格 |

模板由用户提供标准文件，放入 `src/templates/` 目录。

**模板格式要求：**
- Excel 模板：表头行必须包含文本 `序号`（用于定位数据起始行），数据区之后必须有一行包含 `填表人`
- Word 模板：收货清单表格的表头行必须包含文本 `设备名称`，表格末行必须包含 `合计`

### 模板运行时路径解析

Electron 打包后资源在 ASAR 内，模板文件需通过 `extraResources` 放到 ASAR 外部：

```js
// ipc-handlers.js
const { app } = require('electron');
const path = require('path');

function getTemplatePath(filename) {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'templates', filename);
  }
  return path.join(__dirname, '..', '..', 'src', 'templates', filename);
}
```

### electron-builder extraResources 配置

在 `package.json` 的 `build` 段中添加：

```json
{
  "build": {
    "extraResources": [
      { "from": "src/templates", "to": "templates" }
    ]
  }
}
```

## 数据库变更 (v3 Migration)

在 `contracts` 表新增 7 个字段：

```sql
ALTER TABLE contracts ADD COLUMN contract_no TEXT;
ALTER TABLE contracts ADD COLUMN client_name TEXT;
ALTER TABLE contracts ADD COLUMN signing_org TEXT;
ALTER TABLE contracts ADD COLUMN delivery_address TEXT;
ALTER TABLE contracts ADD COLUMN contact_person TEXT;
ALTER TABLE contracts ADD COLUMN our_rep TEXT;
ALTER TABLE contracts ADD COLUMN project_overview TEXT;
```

## 数据字段映射

### Excel 请购单 — 字段 → 模板位置

模板结构（基于参考文件 `20260624-请购单-中劲建工青浦公路项目.xlsx`）：

| 模板行 | 内容 | 数据来源 | 说明 |
|--------|------|----------|------|
| Row 0 | 项目设备材料请购单 | 固定标题 | 合并 A1:J1 |
| Row 1 | 项目名称及编号： | `contracts.name` | 左标签，右值合并 |
| Row 2 | 销售合同编号： | `contracts.contract_no` | 左标签，右值合并 |
| Row 3 | 签约单位： | `contracts.signing_org` | 左标签，右值合并 |
| Row 4 | 配送地址： | `contracts.delivery_address` | 左标签，右值合并 |
| Row 5 | 收货联系人： | `contracts.contact_person` | 左标签，右值合并 |
| Row 6 | 表头行 | 固定文本 | 序号\|设备区域/类型\|产品名称\|...\|备注 |
| Row 7+ | 数据行 | shipment_items JOIN contract_items | 见下方数据列映射 |
| 末行 | 填表人 / 填表日期 | `contracts.our_rep` / `shipment.record_date` | 两个独立单元格 |

数据行列映射（表头 → contract_items 字段）。quantity <= 0 的项自动跳过不导出：

| 列 | 表头 | 字段 |
|----|------|------|
| A | 序号 | 自增 1, 2, 3...（跳过 quantity <= 0 的行后重新编号） |
| B | 设备区域/类型 | `category`（可为空） |
| C | 产品名称 | `name`（补项 is_supplement=1 时前加 `补:` 前缀） |
| D | 品牌 | 留空（数据库中无此字段） |
| E | 规格/型号 | `spec` |
| F | 单位 | `unit` |
| G | 数量 | `shipment_items.quantity`（仅导出 > 0 的行） |
| H | 设备材料到货日期 | `shipments.record_date` |
| I | 施工服务进场日期 | 留空 |
| J | 备注 | 补项时填"补项"，否则留空 |

### Word 到货确认单 — 字段 → 模板位置

模板结构（基于参考文件 `20260615-硬件收货确认单-中劲.docx`）：

**信息表（文档中第一个 `<w:tbl>` 表格）:**

| 标签关键词 | 替换为 |
|------------|--------|
| 甲方单位名称 后的值 | `contracts.client_name` |
| 所在项目名称 后的值 | `contracts.name` |
| 甲方收货人 后的值 | `contracts.contact_person` |
| 乙方负责人 后的值 | `contracts.our_rep` |
| 合同编号 后的值 | `contracts.contract_no` |
| 项目地址 后的值 | `contracts.delivery_address` |
| 项目概况 后的值 | `contracts.project_overview` |

替换策略：在 document.xml 中按标签文本搜索相邻的 `<w:t>` 空值单元格，将空值替换为实际数据。
如果某字段在数据库中为空，则对应 XML 单元格留空。

**收货清单表格（文档中第二个 `<w:tbl>` 表格，即含"设备名称"表头的表格）:**

| 列 | 字段 | 说明 |
|----|------|------|
| 设备名称 | `name` | 补项加"补:"前缀 |
| 型号规格 | `spec` | |
| 数量 | `shipment_items.quantity` | 仅导出 > 0 的项 |
| 单价 | `unit_price` | |
| 总价 | `quantity × unit_price` | 动态计算 |
| 合计行 | Σ 所有数据行 total_price | 保留合计行末列的值替换 |

**签名区:** 日期填 `shipments.record_date`（搜索含"日期"文本后的空 `<w:t>` 元素填入）。

## 技术方案

### Excel 请购单 — 模板拷贝 + 数据替换

```js
// 伪代码流程
const wb = XLSX.readFile(templatePath);
const ws = wb.Sheets[wb.SheetNames[0]];

// 1. 保留原始格式元数据
const merges = ws['!merges'] || [];    // 合并单元格
const cols = ws['!cols'] || [];         // 列宽

// 2. 转为二维数组操作
let aoa = XLSX.utils.sheet_to_json(ws, { header: 1 });

// 3. 定位数据区域
const headerRow = aoa.findIndex(row => row.some(cell => String(cell).includes('序号')));
const dataStart = headerRow + 1;
const dataEnd = aoa.findIndex((row, i) => i > headerRow && row.some(cell => String(cell).includes('填表人')));
const footerRow = dataEnd;  // 填表人行

// 4. 构建新数据行（排好序，跳过 quantity <= 0）
const items = sortedShipmentItems.filter(it => it.quantity > 0);
const newDataRows = items.map((it, i) => [
  i + 1, it.category, it.name, '', it.spec, it.unit,
  it.quantity, it.record_date, '', it.is_supplement ? '补项' : ''
]);

// 5. 替换数据区域
const deletedCount = dataEnd - dataStart;
aoa.splice(dataStart, deletedCount, ...newDataRows);

// 6. 计算行数偏移，更新合并单元格索引
const rowDelta = newDataRows.length - deletedCount;
const adjustedMerges = merges.map(m => {
  const adjusted = { s: { ...m.s }, e: { ...m.e } };
  if (m.s.r >= dataEnd) { adjusted.s.r += rowDelta; adjusted.e.r += rowDelta; }
  return adjusted;
});

// 7. 写回工作表
const newWs = XLSX.utils.aoa_to_sheet(aoa);
newWs['!merges'] = adjustedMerges;
newWs['!cols'] = cols;

// 8. 生成并保存
const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
// → dialog.showSaveDialog({ defaultPath: ... }) → fs.writeFileSync
```

**注意：** `sheet_to_json` / `aoa_to_sheet` 往返会丢失单元格数字格式（日期、货币等）。如果模板数据区的日期/金额格式很重要，改用 `XLSX.utils.sheet_add_aoa` 在原 sheet 上原地覆盖数据单元格的值，避免重建整个 sheet。

### Word 到货确认单 — 多选合并生成

用户从工具栏点击"导出到货确认单"→ 弹出多选 Modal → 勾选多条发货记录 → 确认。

**数据合并规则：** 多条发货记录中相同的 contract_item（相同 item_id）合并为一行，数量累加，总价重新计算（合并后数量 × 单价）。

**生成流程：**
```
1. adm-zip 打开模板 docx，读取 word/document.xml 为字符串
2. XML 转义所有用户数据（& < > " ' → &amp; &lt; &gt; &quot; &apos;）
3. 信息表替换：按标签文本搜索，替换对应空 <w:t> 元素
4. 收货清单表格定位：
   - 搜索含文本"设备名称"的 <w:t> 元素
   - 向上找到所属 <w:tr>（表头行），再向上找到所属 <w:tbl>
5. 识别表格内行：
   - 第一个 <w:tr>（含"设备名称"）→ 表头行，保留
   - 最后一个含"合计"文本的 <w:tr> → 合计行，保留结构
   - 表头与合计之间的所有 <w:tr> → 数据行，全部删除
6. 取第一个被删除的数据行 <w:tr> XML 字符串作为结构模板
7. 合并多发货记录的同 item_id：数量求和，按 is_supplement/sort_order 排序
8. 为每个合并后的 item（quantity > 0）clone 模板行
9. 更新合计值
10. 签名区日期填当前日期（多记录合并无单一日期，以生成日期为准）
11. 重新打包为 docx buffer
12. dialog.showSaveDialog → fs.writeFileSync → 返回路径
```

**XML 转义函数：**
```js
function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
```

所有插入 document.xml 的文本都必须先经过 `escapeXml()` 处理。

**默认文件名：** `到货确认单-{contract.name}-{选中条数}批.docx`

### 补项（is_supplement）处理

与 UI 一致：`is_supplement=1` 的设备名称前加 `补:` 前缀（如 `补:8路千兆交换机`），Excel 备注列填"补项"。
补项数据行排在普通项之后（先按 is_supplement 排序，再按 sort_order）。
quantity <= 0 的行一律不导出。

## 合同编辑 UI

在 ContractDetail 页（`#/contract/:id`）增加"编辑合同信息"按钮，弹出 Modal 编辑所有合同元数据字段。
表单字段：

- 合同编号 `contract_no`
- 甲方单位名称 `client_name`
- 签约单位 `signing_org`
- 配送地址 `delivery_address`（textarea）
- 收货联系人 `contact_person`
- 乙方负责人 `our_rep`
- 项目概况 `project_overview`（textarea）

保存通过统一的 `window.api.contract.update({ id, fields })` 调用。

## UI 交互

### ShipmentCard 按钮

每个卡片底部一个按钮，使用 `e.stopPropagation()` 阻止冒泡：

```jsx
<div className="card-actions" onClick={e => e.stopPropagation()}>
  <button className="btn btn-sm" onClick={() => onExportRequisition(shipment.id)}>
    📋 请购单
  </button>
</div>
```

`onExportRequisition` 回调通过 props 从 ShipmentsTab 传递下来，导出完成后用 `window.api.shell.openPath` 打开文件。

### 工具栏 — 导出到货确认单按钮

ShipmentsTab 工具栏增加"导出到货确认单"按钮：

```jsx
<div className="toolbar-right">
  <button className="btn" onClick={openConfirmExport}>📋 导出到货确认单</button>
</div>
```

### 多选发货记录 Modal

点击"导出到货确认单"后弹出 Modal。

**数据来源：** 复用 ShipmentsTab 中已有的 `shipments` state 和 `shipmentItems` map（已在组件加载时查询），无需额外 IPC 调用。

**列表展示：**

| 列 | 字段 | 说明 |
|----|------|------|
| checkbox | — | 勾选/取消 |
| 日期 | `record_date` | |
| 单号 | `doc_no` | shipments 表已有字段，空则显示 `-` |
| 设备项数 | shipment_items 数量 | quantity > 0 的项数 |
| 总件数 | Σ quantity | |
| 确认状态 | `customer_confirmed` | 已确认/待确认 tag |

**交互行为：**
- 顶部"全选"checkbox（根据列表中 quantity > 0 项数 > 0 的记录计算）
- 底部状态栏：实时显示"已选 X 条，共 Y 件设备"
- "生成确认单"按钮：至少选 1 条**且**所选记录的总有效件数 > 0 才可点击
- 点击生成 → 调用 `word:generateConfirmation` IPC → **成功后 Modal 关闭**
- 用户取消或点击遮罩层 → Modal 关闭

**有效项数预处理：** Modal 打开时，遍历 shipments 列表，标记每条记录的 `effectiveCount`（quantity > 0 的项数）。列表中显示该项数，全选时自动跳过 `effectiveCount === 0` 的记录。

## IPC 接口

所有新增 handler 的 input 统一使用单对象参数 `(_event, opts)` 模式。

### `contract:update`

```
Input:  { id: number, fields: { contract_no?, client_name?, signing_org?,
          delivery_address?, contact_person?, our_rep?, project_overview? } }
Output: { changes: number }
Handler: 动态构建 SET 子句，执行 UPDATE contracts SET ... WHERE id = ?
```

### `excel:generateRequisition`

```
Input:  { contractId: number, shipmentId: number }
Output: string | null

内部流程：
  1. 查询 contracts 全部字段
  2. 查询 shipment + shipment_items JOIN contract_items
  3. 按 is_supplement, sort_order 排序，过滤 quantity > 0
  4. 读取模板 xlsx → 替换数据（按上方 Excel 方案）→ 生成 buffer
  5. dialog.showSaveDialog({ 
       defaultPath: `请购单-${contract.name}-${shipment.record_date}.xlsx`,
       filters: [{ name: 'Excel', extensions: ['xlsx'] }]
     })
  6. 用户取消 → 返回 null
  7. fs.writeFileSync → shell.openPath → 返回路径
```

### `word:generateConfirmation`

```
Input:  { contractId: number, shipmentIds: number[] }
Output: string | null

内部流程：
  1. 查询 contracts 全部字段
  2. 查询所选 shipments（WHERE id IN (...)）
  3. 查询所有 shipment_items JOIN contract_items（WHERE shipment_id IN (...)）
  4. 合并相同 item_id：数量求和，按 is_supplement/sort_order 排序
  5. 过滤 quantity > 0
  6. 读取模板 docx → XML 替换 → 生成 buffer
  7. dialog.showSaveDialog({ 
       defaultPath: `到货确认单-${contract.name}-${shipmentIds.length}批.docx`,
       filters: [{ name: 'Word', extensions: ['docx'] }]
     })
  8. 用户取消 → 返回 null
  9. fs.writeFileSync → shell.openPath → 返回路径
```

## Preload API 扩展

```js
contract: {
  update: (opts) => ipcRenderer.invoke('contract:update', opts),
},
excel: {
  // ... 现有的 generateWorkbook, parseWorkbook
  generateRequisition: (opts) => ipcRenderer.invoke('excel:generateRequisition', opts),
},
word: {
  generateConfirmation: (opts) => ipcRenderer.invoke('word:generateConfirmation', opts),
},
```

## 错误处理

| 场景 | 处理方式 |
|------|----------|
| 模板文件不存在 | IPC handler 检测 `fs.existsSync` → throw new Error，renderer catch → alert |
| 合同元数据为空 | 导出正常进行，对应字段留空（不报错） |
| 发货无明细项 (所有 quantity <= 0) | IPC handler 检测 → throw Error('无有效明细')，renderer alert |
| 模板文件损坏（xlsx read 或 adm-zip 异常） | try-catch → IPC throw → renderer alert |
| 用户取消保存对话框 | `showSaveDialog` 返回 canceled → IPC 返回 null → 静默结束 |
| XML 注入（数据含 & < > 等） | 所有插入 XML 的值经过 `escapeXml()` |
| 补项数据 | 名称加"补:"前缀，排在普通项之后；quantity <= 0 的项不导出 |

## 涉及文件

| 文件 | 变更类型 |
|------|----------|
| `src/main/init.sql` | 新增字段 DDL |
| `src/main/database.js` | v3 migration |
| `src/main/ipc-handlers.js` | 新增 `contract:update`、`excel:generateRequisition`、`word:generateConfirmation` |
| `src/main/preload.js` | 暴露 `contract`、`word` API |
| `renderer/components/ShipmentCard.jsx` | 增加请购单导出按钮 + stopPropagation |
| `renderer/components/ShipmentsTab.jsx` | 工具栏"导出到货确认单"按钮 + 多选 Modal + 导出回调实现 |
| `renderer/pages/ContractDetail.jsx` | 合同元数据编辑 Modal |
| `package.json` | 新增 `adm-zip` 依赖 + `extraResources` 配置 |
| `src/templates/` | 新增目录，存放两个模板文件 |

## 测试要点

- 模板文件 `fs.existsSync` 验证
- Excel 导出：合并单元格保留（含索引偏移调整）、补项排序和标记
- Word 导出：表格结构保留、XML 特殊字符转义、多选合并（同 item_id 数量累加）、可变行数
- 合同元数据 CRUD（`contract:update`）
- 空元数据 → 导出字段留空不报错
- quantity <= 0 项被自动排除
- 用户取消保存对话框 → 返回 null，无文件残留
- ShipmentCard 按钮 `stopPropagation`：点击不触发卡片 onClick
- 到货确认单多选 Modal：全选/单选/至少选 1 条
- 模板缺失 → IPC 抛异常 → renderer alert 明确提示
