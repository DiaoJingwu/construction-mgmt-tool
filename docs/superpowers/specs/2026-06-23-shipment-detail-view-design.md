# 发货记录详情视图与图片库 — 设计文档

日期：2026-06-23
范围：发货记录（ShipmentsTab）+ 合同清单 tab 数据反显

## 1. 背景与动机

当前 `ShipmentsTab` 实现存在两个用户可见问题：

1. **发货记录卡片不显示明细**：保存发货记录后，卡片虽然存在但其中的明细表格不渲染。
2. **合同清单 tab"已发货"列无数据显示**：保存发货后切回合同清单 tab，"已发货"列没有正确反映累计已发货数量。

同时用户希望：
- 发货记录卡片改为精简摘要样式
- 点击单条记录打开详情视图（模态框）
- 详情视图内、确认单下方提供图片库，支持拖拽和点击上传

## 2. 目标

| ID | 目标 | 优先级 |
|----|------|--------|
| G1 | 发货记录卡片显示精简摘要（日期/单号/项数/累计件数/状态） | 必须 |
| G2 | 点击卡片打开详情模态框 | 必须 |
| G3 | 详情模态框包含三段：发货明细 / 客户确认单 / 图片库 | 必须 |
| G4 | 图片库支持多张图片、缩略图网格、拖拽+点击上传 | 必须 |
| G5 | 修复合同清单 tab"已发货"列的数据反显问题 | 必须 |
| G6 | 删除发货记录时级联清理附件（PDF + 图片） | 必须 |

非目标（YAGNI）：
- 图片压缩 / EXIF 处理
- 图片标注 / 涂鸦
- 多 PDF 上传
- 图片库搜索 / 筛选

## 3. 架构

### 3.1 组件拆分

```
ContractDetail                       (现有，不变)
  └─ ShipmentsTab                    (现有，改为容器)
       ├─ ShipmentCard               (新增)
       ├─ ShipmentDetailModal        (新增)
       ├─ ShipmentFormModal          (现有，作为内部函数保留)
       └─ ItemSelectorModal          (现有，作为内部函数保留)
```

### 3.2 接口契约

**ShipmentCard** — 纯展示组件
```jsx
<ShipmentCard
  shipment={shipment}               // shipments 行
  summary={{ itemCount, totalQty }} // 预计算摘要
  onClick={() => openDetail(id)}
/>
```

**ShipmentDetailModal** — 受控模态框
```jsx
<ShipmentDetailModal
  shipment={shipment}               // 单条发货
  items={shipmentItems}             // 该 shipment 的明细数组
  attachments={attachmentsArray}    // 该 shipment 的附件数组（含 PDF + image）
  onClose={() => setDetailId(null)}
  onDelete={handleDelete}
  onUploadPdf={(id) => handleConfirm(id)}
  onDeletePdf={(att) => handleDeleteAttachment(att)}
  onUploadImages={(items) => handleUploadImages(shipmentId, items)}
  onDeleteImage={(att) => handleDeleteAttachment(att)}
  onOpenFile={(path) => shell.openPath(path)}
/>
```

**职责边界：**
- `ShipmentsTab` 持有所有数据 state 和副作用 handler
- 子组件只接收 props + 触发回调，不直接访问 `window.api`

## 4. UI 设计

### 4.1 卡片样式

```
┌─────────────────────────────────────────┐
│ 📦 2026-06-20   SH-001      [已确认]    │
│ 3 项 · 共 12 件                         │
└─────────────────────────────────────────┘
```

- 整个 `div.card` 可点击，`cursor: pointer`
- 鼠标 hover 时背景色变浅（如 `#fafafa`）
- 状态标签：已确认 = 绿色，待确认 = 黄色

### 4.2 详情模态框结构

```
┌─ modal-content maxWidth: 800 ───────────┐
│ modal-header                            │
│   "发货详情  ·  2026-06-20  ·  SH-001" ✕ │
├─────────────────────────────────────────┤
│ Section 1: 发货明细                      │
│   <h4>发货明细 (3 项)</h4>               │
│   表格 5 列（同现有内联表格结构）：       │
│     设备 | 规格 | 合同量 | 累计 | 本次   │
├─────────────────────────────────────────┤
│ Section 2: 客户确认单                    │
│   <h4>客户确认单</h4>                    │
│   已上传：                               │
│     📎 xxx.pdf [查看] [重传] [删除]     │
│   未上传：                               │
│     [📋 上传 PDF 确认]                  │
├─────────────────────────────────────────┤
│ Section 3: 图片库                        │
│   <h4>图片库</h4>     [+ 上传图片]      │
│   ┌──┬──┬──┐                            │
│   │缩│缩│缩│  ← 缩略图右上角 ✕ 删除     │
│   └──┴──┴──┘                            │
│   拖拽区（虚线边框，dragOver 时高亮）    │
│   "拖拽图片到此处或点击上传"             │
├─────────────────────────────────────────┤
│ modal-footer                            │
│   [关闭]              [删除发货记录]    │
└─────────────────────────────────────────┘
```

### 4.3 缩略图交互

- 缩略图尺寸：80×80px，`object-fit: cover`
- 渲染：通过 `file:readFile` 读取 base64 → `<img src={dataUri}>`
- 点击缩略图：`shell.openPath(file_path)` 在系统查看器打开原图
- 删除按钮：hover 时显示（CSS `:hover .delete-btn { display: block }`），位置右上角

### 4.4 拖拽上传逻辑

模态框内只做路径提取（通过 webUtils），实际文件保存由父组件回调处理：

```js
function handleDragOver(e) {
  e.preventDefault();
  e.stopPropagation();
  setIsDragOver(true);
}

function handleDragLeave(e) {
  e.preventDefault();
  setIsDragOver(false);
}

function handleDrop(e) {
  e.preventDefault();
  setIsDragOver(false);
  const files = Array.from(e.dataTransfer.files);
  // 过滤：必须是图片 + 必须能拿到本地路径
  const items = files
    .filter(f => f.type.startsWith('image/'))
    .map(f => {
      const path = window.api.webUtils.getPathForFile(f);
      return path ? { name: f.name, path } : null;
    })
    .filter(Boolean);
  if (items.length === 0) {
    alert('请拖入有效的图片文件');
    return;
  }
  onUploadImages(items);  // 统一格式 {name, path}[]
}
```

### 4.5 视觉规范

- 模态框 `max-width: 800px`，3 个 section 之间用 `<hr>` 或 margin 分隔
- 缩略图网格：`display: grid; grid-template-columns: repeat(auto-fill, 80px); gap: 8px`
- 拖拽区：常态透明虚线 `2px dashed #ccc`，dragOver 时 `2px dashed #1a237e; background: #f0f4ff`

## 5. 数据流

### 5.1 保存发货记录（修复 Bug 2）

```jsx
const handleSave = async () => {
  if (!formDate) return;
  const validLines = formLines.filter(l => l.item_id && l.quantity > 0);
  if (validLines.length === 0) return;

  const result = await window.api.db.run(
    'INSERT INTO shipments (contract_id, record_date, doc_no, customer_confirmed) VALUES (?, ?, ?, ?)',
    [contractId, formDate, formDocNo, formConfirmed ? 1 : 0]
  );
  const shipmentId = result.lastInsertRowid;

  for (const line of validLines) {
    await window.api.db.run(
      'INSERT INTO shipment_items (shipment_id, item_id, quantity) VALUES (?, ?, ?)',
      [shipmentId, line.item_id, line.quantity]
    );
  }

  setShowModal(false);
  resetForm();

  // 关键：等待本地 loadData 与父组件刷新都完成
  // 任一失败要 alert，避免 UI 与 DB 长期不一致
  try {
    await Promise.all([loadData(), onDataChange?.()]);
  } catch (e) {
    alert('刷新数据失败，请手动刷新页面: ' + (e.message || e));
  }
};
```

**修复 Bug 2 根因：**
- 之前 `onDataChange()` 紧跟 `await loadData()` 但没有用 `Promise.all`，逻辑上等价于"先 await 本地刷新再 fire 父刷新"，但 React state 提交是异步的，可能导致 parent loadData 读到 stale state
- 改用 `Promise.all` 同时触发两端刷新

### 5.2 删除发货记录

```jsx
const handleDelete = async (shipmentId) => {
  if (!window.confirm('确定删除此发货记录？所有附件（PDF 和图片）将一并删除。')) return;

  // 1. 查询所有附件
  const atts = await window.api.db.query(
    `SELECT * FROM attachments WHERE source_type = 'shipment' AND source_id = ?`,
    [shipmentId]
  );
  
  // 2. 删除文件 + 数据库记录
  for (const att of atts) {
    await window.api.file.deleteFile(att.file_path);
    await window.api.db.run('DELETE FROM attachments WHERE id = ?', [att.id]);
  }

  // 3. 删除发货（FK cascade 删除 shipment_items）
  await window.api.db.run('DELETE FROM shipments WHERE id = ?', [shipmentId]);

  // 4. 刷新
  try {
    await Promise.all([loadData(), onDataChange?.()]);
  } catch (e) {
    alert('刷新数据失败，请手动刷新页面: ' + (e.message || e));
  }
};
```

### 5.3 图片上传

`items` 统一格式：`{name: string, path: string}[]`。拖拽和点击都规整成此格式后传入。

```jsx
const handleUploadImages = async (shipmentId, items) => {
  const newAttachments = [];
  
  for (const item of items) {
    try {
      const dest = await window.api.file.saveFile(item.path);
      const result = await window.api.db.run(
        `INSERT INTO attachments (source_type, source_id, file_type, file_path, original_name)
         VALUES (?, ?, 'image', ?, ?)`,
        ['shipment', shipmentId, dest, item.name]
      );
      newAttachments.push({
        id: result.lastInsertRowid,
        source_type: 'shipment',
        source_id: shipmentId,
        file_type: 'image',
        file_path: dest,
        original_name: item.name,
      });
    } catch (e) {
      // 单张失败：仅 alert，跳过该张，不影响其他
      alert(`上传 ${item.name} 失败: ${e.message || e}`);
    }
  }
  
  if (newAttachments.length > 0) {
    // 更新本地 state
    setAttachmentsMap(prev => ({
      ...prev,
      [shipmentId]: [...(prev[shipmentId] || []), ...newAttachments],
    }));
  }
};
```

### 5.4 图片删除

```jsx
const handleDeleteAttachment = async (shipmentId, attachment) => {
  if (!window.confirm(`确定删除 ${attachment.original_name}？`)) return;
  
  try {
    await window.api.file.deleteFile(attachment.file_path);
  } catch {}  // 文件可能已不存在，忽略
  
  await window.api.db.run('DELETE FROM attachments WHERE id = ?', [attachment.id]);
  
  setAttachmentsMap(prev => ({
    ...prev,
    [shipmentId]: (prev[shipmentId] || []).filter(a => a.id !== attachment.id),
  }));
  
  // 如果删除的是 PDF，清除 customer_confirmed
  if (attachment.file_type === 'pdf') {
    await window.api.db.run(
      'UPDATE shipments SET customer_confirmed = 0 WHERE id = ?',
      [shipmentId]
    );
    // 重新查询 shipments 以更新状态
    const data = await window.api.db.query(
      'SELECT * FROM shipments WHERE contract_id = ? ORDER BY record_date DESC, created_at DESC',
      [contractId]
    );
    setShipments(data);
  }
};
```

### 5.5 PDF 上传（沿用现有）

保留现有 `handleConfirm(shipmentId)` 流程：选择 PDF → saveFile → 插入 attachments → UPDATE shipments SET customer_confirmed = 1。

### 5.6 数据流图

```
[User clicks 保存]
        │
        ▼
ShipmentsTab.handleSave
        │
        ├─ INSERT shipments        → lastInsertRowid
        ├─ for...of INSERT shipment_items (await each)
        │
        ▼
Promise.all([loadData(), onDataChange()])
        │
        ├─► ShipmentsTab.loadData
        │    ├─ query shipments
        │    ├─ query shipment_items + cumulative
        │    └─ query attachments
        │
        └─► ContractDetail.loadData  (via onDataChange)
             ├─ query contract
             ├─ query contract_items
             ├─ query shipment_items SUM  ◄─ 重新统计已发货
             └─ query installation_items SUM
                  │
                  ▼
             ContractDetail re-renders
             items tab 显示新已发货数
```

## 6. 错误处理

| 场景 | 处理 |
|------|------|
| 单张图片上传失败 | alert 后跳过该张，不影响已上传的 |
| 全部图片上传失败 | state 不变，关闭加载态 |
| DB 写入失败 | 不删除已保存文件，由下次 GC 清理（V2: 加 orphan file cleanup） |
| 文件读取失败（缩略图） | 显示占位图标 |
| 删除附件时文件已丢失 | 仅删数据库记录 |
| 拖入非图片文件 | alert "请拖入图片文件"，不处理 |

## 7. 测试策略

### 7.1 新单元测试

- `ShipmentCard.test.jsx`
  - 渲染：日期、单号、项数、累计件数、状态标签
  - 点击触发 onClick
  - 已确认/待确认样式区分

- `ShipmentDetailModal.test.jsx`
  - 渲染 3 个 section
  - PDF 已上传：显示查看/重传/删除按钮
  - PDF 未上传：显示上传按钮
  - 图片库：缩略图渲染、删除按钮存在
  - 关闭按钮触发 onClose

### 7.2 更新现有场景测试

- `scenario-3.6.test.jsx` — 清单 Excel 导入（不变）
- `scenario-3.8.test.jsx` — 清单 Excel 导出（不变）
- `scenario-4.3.test.jsx` — **更新**：保存发货后，期望卡片显示摘要，点击打开模态框看到明细
- `scenario-4.5.test.jsx` — **更新**：客户确认流程改为在模态框内完成
- `scenario-11.1.test.jsx` — **更新**：发货记录列表卡片样式变了（摘要式）

### 7.3 新增场景测试

- `scenario-image-upload.test.jsx`
  - 拖拽上传：模拟 drop event，处理多文件
  - 点击上传：触发文件选择对话框
  - 上传成功后缩略图出现
  - 删除缩略图：从 state 和 DB 都移除
  - 非图片文件被过滤

- `scenario-shipment-detail-modal.test.jsx`
  - 点击卡片 → 模态框打开
  - 模态框 3 个 section 都渲染
  - 关闭按钮 → 模态框消失
  - 删除发货 → 模态框关闭 + 列表减少

### 7.4 验证清单

- [ ] 所有现有 48 个 jest 测试套件通过
- [ ] 新增 ShipmentCard + ShipmentDetailModal 单元测试套件通过
- [ ] 新增 scenario-image-upload + scenario-shipment-detail-modal 通过
- [ ] 更新后的 scenario-4.3 / 4.5 / 11.1 通过
- [ ] 手动冒烟测试通过：
  1. 新建合同 + 录入清单项
  2. 进入发货记录 → 记录发货 → 选 2 项 → 保存
  3. 卡片显示 "2 项 · 共 N 件"
  4. 点击卡片 → 模态框显示明细表 + PDF 区 + 图片库
  5. 点击 [+ 上传图片] → 选 3 张 → 缩略图出现
  6. 拖拽 1 张图到拖拽区 → 缩略图新增
  7. 删除某缩略图 → 状态更新
  8. 上传 PDF → 客户确认
  9. 返回合同清单 tab → "已发货"列正确显示累计
  10. 删除发货记录 → PDF 和图片全部清理

## 8. 基础设施改动（preload + 主进程）

Electron ^42 已移除 `File.path`，渲染进程拿不到拖入文件的本地路径。需要：

### 8.1 preload.js 新增 webUtils 桥接

```js
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('api', {
  // ... 现有桥接 ...
  webUtils: {
    getPathForFile: (file) => webUtils.getPathForFile(file),
  },
});
```

### 8.2 拖拽与点击上传统一接口

```js
// 拖拽入口（ShipmentDetailModal 内）
function handleDrop(e) {
  e.preventDefault();
  setIsDragOver(false);
  const files = Array.from(e.dataTransfer.files);
  const items = files
    .map(f => {
      const path = window.api.webUtils.getPathForFile(f);
      return path ? { name: f.name, path } : null;
    })
    .filter(Boolean);
  if (items.length === 0) {
    alert('请拖入有效的图片文件');
    return;
  }
  onUploadImages(items);
}

// 点击上传入口（同模态框内）
async function handleClickUpload() {
  const paths = await window.api.file.selectFiles('image');
  if (!paths || paths.length === 0) return;
  const items = paths.map(p => ({
    name: p.split(/[\\/]/).pop(),
    path: p,
  }));
  onUploadImages(items);
}
```

`onUploadImages` 接收统一格式 `{name, path}[]`，不直接处理 File 对象，便于测试。

## 9. 范围之外（明确不做）

- 图片压缩、EXIF 处理
- 图片标注、涂鸦
- 多 PDF 上传
- 图片库搜索、筛选
- 拖拽排序
- 图片预览大图（用 shell.openPath 在系统查看器）
- 图片上传进度条

## 10. 风险与权衡

| 风险 | 缓解 |
|------|------|
| sql.js 异步 I/O 累积延迟 | 用 Promise.all 并发刷新两端 |
| 缩略图 base64 内存占用 | 仅在打开模态框时按需读取，关闭时释放 |
| 拖拽兼容性 | 标准 HTML5 drag/drop API，所有 Electron 内核（Chromium）支持 |
| React state 大对象 | 单次 setAttachmentsMap 用 spread，O(n) 仍可接受 |
| Electron 42 不支持 File.path | 通过 webUtils.getPathForFile 桥接 |
| webUtils 路径返回空 | 拖入时 filter 掉空路径的项 |
| Promise.all 失败模式（fail-fast） | 任一刷新失败时 try/catch 回滚，避免半新半旧状态 |
