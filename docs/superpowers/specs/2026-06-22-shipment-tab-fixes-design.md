# 发货记录与清单项修复 — 设计文档

**日期**：2026-06-22
**范围**：合同清单录入、发货记录 Tab、客户确认 PDF 上传

## 1. 背景与目标

用户在日常使用中发现 4 个阻塞问题：

1. 增补设备只能逐条手动新增，缺少批量入口
2. 发货录入时选择合同清单项，所有项被默认勾选
3. 发货记录保存后，卡片不显示明细；数量不反显到合同清单；安装记录无法引用
4. 发货记录的"客户确认"无法上传 PDF

目标：一次性修复以上问题，删除冗余 UI，统一数据流。

## 2. 根因分析

### 2.1 React 异步陷阱（问题 3 主因）

`renderer/components/ShipmentsTab.jsx` `handleSave` 存在 `forEach(async ...)` fire-and-forget：

| 位置 | 代码 | 后果 |
|------|------|------|
| `handleSave` L51-56 | `validLines.forEach(async (line) => await db.run(insert))` | 父组件 `onDataChange()` 调用时，`shipment_items` 可能还没插入完成；后续 `loadData()` 查询不到这些 items，`shipmentItems` 始终为空，卡片明细行不渲染；`ContractDetail.shippedMap` 也不刷新，安装 Tab 看不到可发货项 |

`loadData` 本身（当前 L26-35）已使用 `for...of`+`await`，逻辑正确，但因 `handleSave` 的时序问题，导致 `loadData` 在 `shipment_items` 写入完成前就已读取，得到空结果。

### 2.2 UI 冗余与选择器默认值错误（问题 1 + 2）

- `ContractDetail.jsx` 第 337 行同时存在「新增清单项」和「增补设备」两个按钮，但弹窗内已经有"标记为增补设备"复选框，按钮冗余。
- `ShipmentsTab.jsx` 第 91-100 行 `openSelectItems` 把所有合同项一次性塞进 `formLines`，且 `renderItemSelector` 第 278 行的 `checked={line.item_id ? true : false}` 让所有项默认勾选。

### 2.3 PDF 上传链路缺失（问题 4）

第 153-158 行的"📋 客户确认并上传PDF"按钮只调用 `handleConfirm` 更新数据库，未触发文件选择器，未写入 `attachments` 表。

## 3. 设计方案

### 3.1 问题 1：合并「增补设备」入口 + Excel 模板升级

#### 3.1.1 工具栏

`renderer/pages/ContractDetail.jsx`：

- **删除**第 337 行 `<button>增补设备</button>` 及其 `openNewItemModal(true)` 调用
- 保留「新增清单项」按钮，调用 `openNewItemModal(false)`
- `openNewItemModal` 仍接受 `isSupplement` 参数（默认 false），编辑模式下保留

#### 3.1.2 弹窗

`renderItemModal`（第 412-490 行）无需修改 —— 新增时已展示"标记为增补设备"复选框（第 472-482 行）。

#### 3.1.3 Excel 导出 — `handleExportItems`

**新表头**（12 列）：

```
['序号', '系统分类', '设备名称', '规格型号', '单位', '合同数量', '单价', '总价', '已发货', '已安装', '增补', '备注']
```

**移除**：`item.is_supplement ? '补:' + (item.category || '') : ...` 前缀拼接
**新增**：`item.is_supplement ? '是' : ''` 写入第 11 列（增补列）

**完整 widths 数组**（12 项）：

```js
[{ wch: 6 }, { wch: 10 }, { wch: 18 }, { wch: 14 }, { wch: 6 },
 { wch: 10 }, { wch: 10 }, { wch: 12 }, { wch: 8 }, { wch: 8 },
 { wch: 8 }, { wch: 20 }]
```

#### 3.1.4 Excel 导入 — `handleImportItems`

**完整新行到字段映射**（12 列）：

| 索引 | 字段 | 处理 |
|------|------|------|
| 0 | 序号 | 忽略（重新生成 sort_order） |
| 1 | 系统分类 | `category = String(row[1] || '').trim()` |
| 2 | 设备名称 | `name = String(row[2] || '').trim()` |
| 3 | 规格型号 | `spec = String(row[3] \|\| '')` |
| 4 | 单位 | `unit = String(row[4] \|\| '')` |
| 5 | 合同数量 | `quantity = Number(row[5]) \|\| 0` |
| 6 | 单价 | `unit_price = Number(row[6]) \|\| 0` |
| 7 | 总价 | 忽略（程序计算） |
| 8 | 已发货 | 忽略（程序计算） |
| 9 | 已安装 | 忽略（程序计算） |
| 10 | 增补 | `is_supplement = /^(是\|yes\|1\|true)$/i.test(String(row[10] \|\| '').trim()) ? 1 : 0` |
| 11 | 备注 | `remark = String(row[11] \|\| '')` |

**移除**：原 `catRaw.replace(/^补:/)` 与 `catRaw.startsWith('补:')` 判断
**新增**：读取 `row[10]` 判断增补

不向下兼容旧"补:"前缀逻辑（用户已确认）。

### 3.2 问题 2：发货选择器默认不勾选

**修改文件**：`renderer/components/ShipmentsTab.jsx`

#### 3.2.1 新增 state

```js
const [availableItems, setAvailableItems] = useState([]);  // 待选合同项全量
const [selectedMap, setSelectedMap] = useState({});         // { [item_id]: true }
```

#### 3.2.2 重构 `openSelectItems`

```js
const openSelectItems = async () => {
  const shippedMap = {};
  (await window.api.db.query(...)).forEach(r => { shippedMap[r.item_id] = r.total; });

  const available = items.map(item => ({
    item_id: item.id,
    name: item.name,
    spec: item.spec,
    unit: item.unit,
    contract_qty: item.quantity,
    shipped: shippedMap[item.id] || 0,
  }));

  setAvailableItems(available);
  setSelectedMap({});              // 全部不勾选
  setFormLines([]);                // 不预填
  setShowSelectItems(true);
};
```

#### 3.2.3 重构 `renderItemSelector`

- 数据源：`availableItems`（不是 `formLines`）
- 复选框：`checked={!!selectedMap[item.item_id]}`，默认全 false
- 切换：`onChange` 写 `selectedMap`
- 确定按钮：把 `selectedMap` 中为 true 的项，从 `availableItems` 拷贝到 `formLines`，`quantity: 0`；同时清空 `selectedMap`
- **取消按钮语义**（YAGNI 决策）：清空 `selectedMap`，但**保留 `formLines` 已有数据不变**。即用户可以在 formLines 已勾选若干项的情况下再次打开选择器补充选更多项；如果在选择器内取消勾选某项，已添加到 `formLines` 的项不会被移除。简化心智模型，避免"来回勾选丢数据"的困扰。

#### 3.2.4 现有功能保留

- 单条 formLines 的"本数量"输入、"已发货"反显、行删除按钮保持不变
- 增补项的 `is_supplement` 黄色背景渲染由 `ContractDetail` 的 `items` 数组提供，无需在 ShipmentsTab 重复处理

### 3.3 问题 3：发货卡片明细展示 + 数据反显

**修改文件**：`renderer/components/ShipmentsTab.jsx`

#### 3.3.1 修复 `handleSave` 的 fire-and-forget（**问题 3 的真正根因**）

```js
const result = await window.api.db.run(
  'INSERT INTO shipments (...) VALUES (...)', [...]
);
const shipmentId = result.lastInsertRowid;

for (const line of validLines) {            // ← for...of 替换 forEach(async)
  await window.api.db.run(
    'INSERT INTO shipment_items (shipment_id, item_id, quantity) VALUES (?, ?, ?)',
    [shipmentId, line.item_id, line.quantity]
  );
}

// 等所有 inserts 完成后再 reload + 通知父组件
setShowModal(false);
resetForm();
loadData();
if (onDataChange) onDataChange();
```

`loadData` 当前实现（`for...of`+`await`）已正确，无需修改。

#### 3.3.2 卡片正面以表格展示明细

替换当前 `{sItems.map(...)}` 内联文本，改为：

```jsx
{sItems.length > 0 && (
  <table style={{ fontSize: 12, width: '100%', marginTop: 6, marginBottom: 4 }}>
    <thead>
      <tr style={{ background: '#f5f5f5' }}>
        <th style={{ textAlign: 'left' }}>设备</th>
        <th>规格</th>
        <th style={{ textAlign: 'right' }}>合同量</th>
        <th style={{ textAlign: 'right' }}>累计已发</th>
        <th style={{ textAlign: 'right' }}>本次</th>
      </tr>
    </thead>
    <tbody>
      {sItems.map(si => (
        <tr key={si.id}>
          <td>{si.name}</td>
          <td style={{ color: '#888' }}>{si.spec}</td>
          <td style={{ textAlign: 'right' }}>{si.contract_qty || '-'}</td>
          <td style={{ textAlign: 'right' }}>{si.cumulative || '-'}</td>
          <td style={{ textAlign: 'right', fontWeight: 600 }}>{si.quantity}</td>
        </tr>
      ))}
    </tbody>
  </table>
)}
```

**新增字段说明**：
- `si.contract_qty` = 该合同项的合同数量（来自 `contract_items.quantity`）
- `si.cumulative` = 截至当前日期、该合同项在所有发货单中的累计已发数量（**该合同累计，不止本单**），便于一眼看出本次发货后是否已发完
- "累计已发"列头明确表明是跨发货单累计，避免与"本次"混淆

**修改后的查询 SQL**：

```sql
SELECT si.*, ci.name, ci.spec, ci.unit, ci.quantity as contract_qty,
       (SELECT SUM(si2.quantity) FROM shipment_items si2
        JOIN shipments s2 ON si2.shipment_id = s2.id
        WHERE s2.contract_id = s.contract_id AND si2.item_id = si.item_id) as cumulative
FROM shipment_items si
JOIN shipments s ON si.shipment_id = s.id
JOIN contract_items ci ON si.item_id = ci.id
WHERE si.shipment_id = ?
```

#### 3.3.3 数据反显的自动修复

修复 `handleSave` 的 fire-and-forget 后：
- 父组件 `ContractDetail.loadData()` 被 `onDataChange` 调用
- `shippedMap` 重新查询，包含最新插入的 shipment_items
- 合同清单 Tab 的「已发货」列立即正确
- `InstallationsTab.openSelectItems` 通过相同 SQL 查询 `shippedMap`，过滤 `shipped > 0` 的项 —— 安装 Tab 自动可引用

### 3.4 问题 4：客户确认 PDF 上传

#### 3.4.1 新增 IPC：`shell:openPath`

**新增 IPC 命名空间**：`shell`（与 `db`/`file`/`dialog`/`excel` 并列）

`src/main/ipc-handlers.js`（在文件顶部 `require` 区域添加）：

```js
const { shell } = require('electron');
```

注册 handler：

```js
ipcMain.handle('shell:openPath', (_event, filePath) => {
  return shell.openPath(filePath);  // 返回 '' 表示成功，非空字符串为错误消息
});
```

`src/main/preload.js` 新增 `shell` 命名空间：

```js
shell: {
  openPath: (filePath) => ipcRenderer.invoke('shell:openPath', filePath),
}
```

#### 3.4.2 重构 `handleConfirm(shipmentId)`

`renderer/components/ShipmentsTab.jsx`：

```js
const handleConfirm = async (shipmentId) => {
  // 1. 选择 PDF
  const files = await window.api.file.selectFiles('pdf');
  if (!files || files.length === 0) return;

  const src = files[0];
  const originalName = src.split(/[\\/]/).pop();

  let dest = null;
  try {
    // 2. 复制到 APPDATA/files/{uuid}.pdf
    dest = await window.api.file.saveFile(src);

    // 3. 写入 attachments 表
    await window.api.db.run(
      `INSERT INTO attachments (source_type, source_id, file_type, file_path, original_name)
       VALUES (?, ?, 'pdf', ?, ?)`,
      ['shipment', shipmentId, dest, originalName]
    );

    // 4. 标记已确认
    await window.api.db.run(
      'UPDATE shipments SET customer_confirmed = 1 WHERE id = ?', [shipmentId]
    );

    loadData();
  } catch (e) {
    // 失败时清理：尝试删除已复制的 PDF（若有），避免 APPDATA 遗留
    if (dest) {
      try { await window.api.file.deleteFile(dest); } catch {}
    }
    // 尝试清理已插入的 attachment 记录
    try {
      await window.api.db.run(
        `DELETE FROM attachments WHERE source_type = 'shipment' AND source_id = ? AND file_path = ?`,
        [shipmentId, dest]
      );
    } catch {}
    alert('上传失败: ' + (e.message || e));
  }
};
```

按钮文案保持"📋 客户确认并上传PDF"不变。

#### 3.4.3 卡片显示附件链接

`loadData` 扩展：加载 shipments 后，同时查询每个 shipment 的附件。

```js
const attachmentsMap = {};
for (const s of data) {
  const atts = await window.api.db.query(
    `SELECT * FROM attachments WHERE source_type = 'shipment' AND source_id = ?`,
    [s.id]
  );
  attachmentsMap[s.id] = atts;
}
setAttachments(attachmentsMap);
```

新增 state：`const [attachmentsMap, setAttachments] = useState({});`

卡片新增渲染：

```jsx
{s.customer_confirmed && attachmentsMap[s.id]?.length > 0 && (
  <button className="btn btn-sm" onClick={async () => {
    const err = await window.api.shell.openPath(attachmentsMap[s.id][0].file_path);
    if (err) alert('打开失败: ' + err);
  }}>
    📎 查看确认单 ({attachmentsMap[s.id][0].original_name})
  </button>
)}
```

按钮位置：`handleDelete` 同一行。

**YAGNI 决策**：同一发货单只展示第一个附件。`attachments` 表支持多附件（同一 `source_id` 可对应多行），但 UI 仅展示第一个。如未来需要支持多次上传/版本管理，可扩展附件列表渲染。

#### 3.4.4 删除发货记录时清理附件

`handleDelete` 改造：

```js
const handleDelete = async (shipmentId) => {
  if (!window.confirm('确定删除此发货记录？已上传的客户确认单 PDF 将一并删除。')) return;

  // 1. 查附件，删除文件 + 记录
  const atts = await window.api.db.query(
    `SELECT * FROM attachments WHERE source_type = 'shipment' AND source_id = ?`,
    [shipmentId]
  );
  for (const att of atts) {
    await window.api.file.deleteFile(att.file_path);
    await window.api.db.run('DELETE FROM attachments WHERE id = ?', [att.id]);
  }

  // 2. 删 shipment（FK 级联删 shipment_items）
  await window.api.db.run('DELETE FROM shipments WHERE id = ?', [shipmentId]);

  loadData();
  if (onDataChange) onDataChange();
};
```

`file.deleteFile` 已存在容错（catch 返回 `false`），文件若已被外部删除则忽略；attachment 记录仍会被清理。少量文件残留由 OS GC，不阻塞主流程。

#### 3.4.5 数据库无 DDL 变更

`attachments` 表已存在（`init.sql` L88-96），`source_type='shipment' + source_id=shipment_id` 即可关联。

`idx_attachments_source` 索引（`init.sql` L107）已存在 `(source_type, source_id)` 复合索引，新查询自动走索引。

## 4. 测试策略

### 4.1 单元/集成测试更新

| 测试文件 | 新增/修改 |
|---------|----------|
| `ContractDetail.test.jsx` | 「增补设备」按钮已移除（`queryByText` 返回 null）；新增清单项中勾选"标记为增补设备"后保存，行显示黄色背景 |
| `ShipmentsTab.test.jsx` | 选择器默认所有 checkbox `checked === false`；PDF 上传 mock 测试（mock `file.selectFiles`/`saveFile`/`db.run` 的 attachment insert） |
| `scenario-3.x.test.jsx` | 导出含「增补」列；导入读 `row[10]` |

### 4.2 不变的回归测试

`ShipmentsTab.test.jsx` 现有的 "Bug D regression: 卡片正文必须渲染「设备名 × 数量」" 测试已覆盖 loadData 异步等待问题，验证修复后明细行渲染。

### 4.3 关键场景手动验收

1. 新增清单项时勾选"标记为增补设备" → 列表显示黄色背景 + 分类前"补:"
2. 导出 Excel → 重新导入 → 增补项仍正确识别
3. 打开发货选择器 → 所有项均未勾选 → 勾选 2 项 → "本数量"输入 5 → 保存 → 卡片立即显示明细表格
4. 切到合同清单 Tab → 「已发货」列显示 5
5. 切到安装记录 Tab → "从合同清单选择" → 看到刚发货的设备可勾选
6. 发货记录点"📋 客户确认并上传PDF" → 选 PDF → 已确认卡片显示"📎 查看确认单"
7. 删除已确认的发货记录 → PDF 文件被删除，attachment 记录被清理

## 5. 风险与边界

### 5.1 数据兼容性

- **存量 Excel 文件**：用户的旧 Excel 用了"补:"前缀，重新导入会全部识别为非增补。已与用户确认接受此行为。
- **存量数据**：发货记录、attachment 都不需要数据迁移。`attachments` 表无既有 shipment 类型记录（功能上线前无此能力）。

### 5.2 PDF 文件管理

- 文件存储：`%APPDATA%/construction-mgmt-tool/files/{uuid}.pdf`
- `original_name` 仅用于显示，真实路径以 `file_path` 为准
- 删除发货单时清理对应文件，避免遗留

### 5.3 性能

- 加载 attachment 用 for...of 串行查询，与 loadData 其他查询保持一致风格。如果后续发货记录量很大（>100），可改为 `Promise.all` 或单次 SQL JOIN。当前规模无需优化。

### 5.4 错误处理

- `selectFiles` 返回空数组（用户取消）→ 直接 `return`，不弹错误
- `shell.openPath` 返回非空字符串 → 视为失败，`alert` 提示
- `handleConfirm` 流程中 `saveFile`/`db.run` 失败 → 走 3.4.2 的 catch 清理分支：删除已复制文件 + 清理 attachment 记录 + alert
- `handleDelete` 中 `file.deleteFile` 失败（文件已被外部删除）→ 忽略错误，继续清理 attachment 记录
- `loadData` 中 attachment 查询失败 → `attachmentsMap[s.id] = []`，卡片不显示附件按钮（acceptable degradation）

## 6. 验收清单

- [ ] 工具栏只显示「新增清单项」按钮
- [ ] 弹窗勾选"标记为增补设备"保存后，清单行黄色背景 + "补:"前缀
- [ ] 导出 Excel 含「增补」列，重新导入能识别
- [ ] 打开发货选择器，所有项未勾选
- [ ] 选择器确定后，formLines 包含勾选项，本数量默认 0
- [ ] 发货单保存后，卡片立即显示明细表格
- [ ] 合同清单 Tab「已发货」列反显
- [ ] 安装 Tab 可引用刚发货的设备
- [ ] 发货单"客户确认并上传PDF"可选 PDF 并保存
- [ ] 已确认卡片显示"📎 查看确认单"链接，点击用系统默认应用打开
- [ ] 删除发货记录时，附件 PDF 文件 + attachment 记录一并清理
