# 合同清单三态标记 & 硬阻塞 — Implementation Plan

> **Spec:** `docs/superpowers/specs/2026-06-26-item-marker-hard-block-design.md`

**Goal:** 将 `contract_items.is_supplement` 从二值扩展为三值（0=普通/1=合同外/2=增补），同时将发货超合同量、安装超发货量的校验从警告升级为硬阻塞。

**Architecture:** 全栈改动，涉及 DB 迁移、IPC Handler、Renderer 组件。

**Tech Stack:** React 18, sql.js, Jest + @testing-library/react

---

## File Structure

| File | Action | Responsibility |
|------|--------|----------------|
| `src/main/database.js` | Modify | 新增 migration v4 |
| `src/main/ipc-handlers.js` | Modify | 三态前缀、阻塞校验、公共函数 |
| `renderer/utils/marker.js` | **Create** | `getItemMarkerInfo()` 共享函数 |
| `renderer/pages/ContractDetail.jsx` | Modify | 工具栏按钮、编辑弹窗、表格行、批量更改弹窗、Excel 导入导出、sort_order 分组 |
| `renderer/pages/Dashboard.jsx` | Modify | Line 138 三态前缀 |
| `renderer/components/ShipmentsTab.jsx` | Modify | 阻塞校验、三态渲染、批量导入阻塞 |
| `renderer/components/InstallationsTab.jsx` | Modify | 阻塞校验、三态渲染、批量导入阻塞 |
| `src/__tests__/database.migration-v4.test.js` | **Create** | 迁移 v4 测试 |
| `src/__tests__/` (21 files) | Modify | mock 数据 is_supplement 值更新 |
| `CLAUDE.md` | Modify | 数据模型说明更新 |

---

## Task 1: Database Migration v4

**File:** `src/main/database.js`

参考现有 `runMigrations()` 中 v2/v3 的模式。

- [ ] **Step 1: 实现 migration v4**

```js
if (currentVersion < 4) {
  db.run(`UPDATE contract_items SET is_supplement = 2 WHERE is_supplement = 1`);
  db.run('INSERT INTO db_version (version) VALUES (4)');
}
```

迁移放在已有 v3 迁移之后、`saveDb()` 之前。

- [ ] **Step 2: 更新 current version 常量** — 文件中 `MAX_VERSION` 或等效常量为 4

---

## Task 2: 新建 renderer/utils/marker.js

**File:** `renderer/utils/marker.js` (新建)

- [ ] **Step 1: 创建文件**

```js
export const MARKER = { REGULAR: 0, OUTSIDE_CONTRACT: 1, SUPPLEMENT: 2 };

export function getItemMarkerInfo(isSupplement) {
  if (isSupplement === 1) return { prefix: '外:', textColor: '#1565c0', bgColor: '#e3f2fd' };
  if (isSupplement === 2) return { prefix: '补:', textColor: '#f57f17', bgColor: '#fffde7' };
  return { prefix: '', textColor: '', bgColor: '' };
}

export function getItemDisplayName(item) {
  const info = getItemMarkerInfo(item.is_supplement);
  return info.prefix ? info.prefix + (item.name || item.category || '') : (item.name || item.category || '');
}
```

---

## Task 3: IPC Handler 更新

**File:** `src/main/ipc-handlers.js`

- [ ] **Step 1: 添加 main 进程公共函数**

在文件顶部（其他 handler 注册之前）添加：

```js
function getItemDisplayName(item) {
  if (item.is_supplement === 1) return '外:' + item.name;
  if (item.is_supplement === 2) return '补:' + item.name;
  return item.name;
}
```

- [ ] **Step 2: 更新三处导出 handler 的名称拼接**

| Handler | 当前代码位置 | 变更 |
|---------|-------------|------|
| `excel:generateRequisition` | `it.is_supplement ? '补:'+it.name : it.name` (~267) | 改为 `getItemDisplayName(it)` |
| `word:generateConfirmation` | 同上 (~449) | 同上 |
| `word:generateAcceptance` | 同上 (~666) | 同上 |

- [ ] **Step 3: shipment:batchImport 添加阻塞校验**

在 `transaction()` 回调内部、INSERT 循环之前添加（参考 spec Section 9）：

```js
// 收集所有超标项
const shippedAcc = {};
const contractQtyMap = {};
const itemNameMap = {};
const errors = [];
for (const imp of imports) {
  for (const item of imp.items) {
    if (item.quantity <= 0) continue;
    if (!(item.item_id in shippedAcc)) {
      const [shipRow] = query(
        `SELECT COALESCE(SUM(si.quantity), 0) as total FROM shipment_items si
         JOIN shipments s ON si.shipment_id = s.id
         WHERE s.contract_id = ? AND si.item_id = ?`,
        [contractId, item.item_id]
      );
      shippedAcc[item.item_id] = shipRow?.total || 0;
      const [ciRow] = query(
        'SELECT name, quantity FROM contract_items WHERE id = ?', [item.item_id]
      );
      contractQtyMap[item.item_id] = ciRow?.quantity || 0;
      itemNameMap[item.item_id] = ciRow?.name || item.item_id;
    }
    shippedAcc[item.item_id] += item.quantity;
    if (shippedAcc[item.item_id] > contractQtyMap[item.item_id]) {
      errors.push(`${itemNameMap[item.item_id]}：累计 ${shippedAcc[item.item_id]} > 合同量 ${contractQtyMap[item.item_id]}`);
    }
  }
}
if (errors.length > 0) {
  throw new Error('以下设备发货量超出合同量：\n' + errors.join('\n'));
}
```

- [ ] **Step 4: installation:batchImport 添加阻塞校验**

与 Step 3 对称，关键差异：校验对象是 `shippedMap`（不是 `contractQtyMap`）：

```js
const installedAcc = {}; // 跨 imports 累积
const shippedMap = {};
const itemNameMap = {};
const errors = [];
// 首次出现时查询 DB：已发货总量 + 已安装总量
// 累积 installedAcc[item_id] += item.quantity
// 校验：installedAcc[item_id] > shippedMap[item_id] → errors.push(...)
if (errors.length > 0) throw new Error('以下设备安装量超出已发货量：\n' + errors.join('\n'));
```

完整逻辑参考 spec Section 9 末尾和 Section 6.1 的 `GROUP BY` 查询模式。

---

## Task 4: ContractDetail.jsx 更新

**File:** `renderer/pages/ContractDetail.jsx`

- [ ] **Step 1: 导入 marker 工具函数**

```js
import { MARKER, getItemMarkerInfo, getItemDisplayName } from '../utils/marker';
```

- [ ] **Step 2: 工具栏新增按钮**

在 `renderItemsTab()` 的 toolbar-left 区域（按钮 "新增清单项" 之后）添加：
- "新增合同外设备" 按钮 — `onClick={() => openNewItemModal(MARKER.OUTSIDE_CONTRACT)}`
- "批量更改标记" 按钮 — 仅当 `items.some(i => i.is_supplement === MARKER.OUTSIDE_CONTRACT)` 时可用

`openNewItemModal` 函数签名需要调整为接受 `isSupplement` 参数（当前无参数，默认 0）。

- [ ] **Step 3: 新增/编辑弹窗改为 dropdown**

- `renderItemModal()` 中原 checkbox（`isEdit` 时隐藏）改为始终显示的 `<select>`
- 选项：普通 / 合同外 / 增补，值为 0/1/2
- 编辑时若项已有发货或安装记录：onChange 时 `window.confirm()` 提示后方可更改

- [ ] **Step 4: 表格行三态渲染**

在 `renderItemsTab()` 的 `<tbody>` 中：
- 行背景：`style={{ background: getItemMarkerInfo(item.is_supplement).bgColor || undefined }}`
- 分类列前缀：`getItemMarkerInfo(item.is_supplement).prefix` 配合对应 textColor

- [ ] **Step 5: 新增批量更改标记弹窗**

新增 state：`showBatchMarkerModal`、`batchMarkerSelected`

`renderBatchMarkerModal()`:
- 查询所有 `is_supplement === MARKER.OUTSIDE_CONTRACT` 的项
- 表格列出（勾选框 + 名称/规格/数量）
- 确定 → `UPDATE contract_items SET is_supplement = MARKER.SUPPLEMENT WHERE id IN (...)`
- 完成后刷新清单

- [ ] **Step 6: Excel 导入三值映射**

`handleImportItems` 中的导入解析改为：

```js
const markerMap = {
  '普通': 0, 'regular': 0, 'normal': 0, '0': 0,
  '合同外': 1, '外': 1, 'outside': 1, '1': 1,
  '增补': 2, '补': 2, 'supplement': 2, '是': 2, 'yes': 2, 'true': 2, '2': 2,
};
item.isSupplement = markerMap[(String(row[10] || '').trim().toLowerCase())] ?? 0;
```

- [ ] **Step 7: Excel 导出三值输出**

`handleExportItems` 中增补列改为：
```js
({ 0: '普通', 1: '合同外', 2: '增补' })[item.is_supplement]
```

- [ ] **Step 8: sort_order 导入逻辑三组分组**

`handleImportItems` 中：
```js
// 旧：两组
const regularItems = items.filter(it => !it.is_supplement);
const suppItems = items.filter(it => it.is_supplement);
// 新：三组
const regularItems = items.filter(it => it.is_supplement === 0);
const outsideItems = items.filter(it => it.is_supplement === 1);
const suppItems = items.filter(it => it.is_supplement === 2);
let regularOrder = (regularItems.length > 0 ? Math.max(...regularItems.map(it => it.sort_order || 0)) : 0) + 1;
let outsideOrder = (outsideItems.length > 0 ? Math.max(...outsideItems.map(it => it.sort_order || 0)) : 0) + 1;
let supplementOrder = (suppItems.length > 0 ? Math.max(...suppItems.map(it => it.sort_order || 0)) : 0) + 1;
```

---

## Task 5: Dashboard.jsx 更新

**File:** `renderer/pages/Dashboard.jsx`

- [ ] **Step 1: 导入 marker 工具函数**

```js
import { getItemDisplayName } from '../utils/marker';
```

- [ ] **Step 2: Line 138 改为三态**

```js
// 旧：
item.is_supplement ? '补:' + (item.category || '') : (item.category || '')
// 新：
getItemDisplayName({ name: item.category, is_supplement: item.is_supplement })
```

或者直接用内联三态判断（保持文件小改）：
```js
(item.is_supplement === 1 ? '外:' : item.is_supplement === 2 ? '补:' : '') + (item.category || '')
```

---

## Task 6: ShipmentsTab.jsx 更新

**File:** `renderer/components/ShipmentsTab.jsx`

- [ ] **Step 1: 导入 marker 工具函数**

```js
import { MARKER, getItemMarkerInfo } from '../utils/marker';
```

- [ ] **Step 2: handleSave 阻塞校验**

在 `handleSave` 函数中，`INSERT/UPDATE` 之前加入 spec Section 5.1 的校验代码：
- 用 `GROUP BY item_id IN (...)` 一次性查询已发货量
- 编辑时排除当前记录
- 逐行检查 `alreadyShipped + line.quantity > contractQty`
- 超标则 `alert()` 并 `return` 阻止保存

- [ ] **Step 3: formLines 表格行三态渲染**

在 `renderModal()` 的 formLines `<tbody>` 中（行 ~643-662）：
- 行背景使用 `getItemMarkerInfo(line.is_supplement || 0).bgColor`
- 名称前添加 `getItemMarkerInfo(line.is_supplement || 0).prefix`

注意：formLines 中 `is_supplement` 字段需在 `openSelectItems` 和 `handleEdit` 中传递。

- [ ] **Step 4: 选择器三态渲染**

在 `renderItemSelector()` 的 `availableItems` 表格中（行 ~758-773）：
- 行背景和名称前缀使用 `getItemMarkerInfo()`
- `availableItems` 中已包含 `is_supplement` 字段（现有代码已有），确保传递

- [ ] **Step 5: 模板下载三态前缀**

`handleDownloadTemplate` 中模板名称拼接（~355行）：
```js
// 旧：item.is_supplement ? '补:' + item.name : item.name
// 新：
getItemMarkerInfo(item.is_supplement).prefix + item.name
```

- [ ] **Step 6: 批量导入校验改为阻塞**

`handleImportExcel` 中：
- 校验逻辑改为**跨 dateItems 累积**（`accumulatedMap` 跨日期累加，参考 spec Section 5.4）
- `ship_overflow` 警告改为阻塞
- `renderImportPreviewModal` 中："确认导入"按钮在超标时隐藏，警告横幅红色文案

- [ ] **Step 7: 导入预览名称匹配三态**

`handleImportExcel` 中名称匹配（~380行）：
```js
const expectedName = getItemMarkerInfo(item.is_supplement).prefix + item.name;
```

---

## Task 7: InstallationsTab.jsx 更新

**File:** `renderer/components/InstallationsTab.jsx`

- [ ] **Step 1: 导入 marker 工具函数**

```js
import { MARKER, getItemMarkerInfo } from '../utils/marker';
```

- [ ] **Step 2: handleSave 阻塞校验**

在 `handleSave` 中，INSERT/UPDATE 之前加入 spec Section 6.1 的校验：
- 用 `GROUP BY item_id IN (...)` 查询已发货量和已安装量
- 编辑时排除当前记录
- `alreadyInstalled + line.quantity > totalShipped` → alert 阻塞

- [ ] **Step 3: formLines 表格行三态渲染**

`renderModal()` 的 formLines `<tbody>`（行 ~802-835）：背景色和前缀。

- [ ] **Step 4: 选择器三态渲染**

`renderItemSelector()` 的 availableItems 表格（行 ~998-1014）：背景色和前缀。

- [ ] **Step 5: 模板下载三态前缀**

`handleDownloadTemplate` 中模板名称拼接（~313行）。

- [ ] **Step 6: 批量导入校验改为阻塞**

同 ShipmentsTab Step 6 — 跨 dateItems 累积已安装量校验 + 超标阻塞。

- [ ] **Step 7: 导入预览名称匹配三态**

`handleImportExcel` 中名称匹配（~380行）。

---

## Task 8: 测试

- [ ] **Step 1: 新建 migration v4 测试**

`src/__tests__/database.migration-v4.test.js` — 参考 `database.migration-v3.test.js` 模式：
1. 用 `initInMemory()` 创建内存 DB
2. 手动插入 v3 状态数据（`is_supplement=1` 的行 + `db_version` 最高为 3）
3. 运行 `runMigrations()`
4. 断言所有原 `is_supplement=1` 的行变为 `is_supplement=2`
5. 断言 `db_version` 包含 version 4

- [ ] **Step 2: 更新现有 21 个测试文件**

搜索替换：mock 数据中 `is_supplement: 1` → `is_supplement: 2`（测试中 `is_supplement: 0` 保持不变）。

逐个运行确认通过。

- [ ] **Step 3: 新增阻塞校验测试**

在 `scenario-batch-import.test.jsx` 或相关测试文件中新增：
- 发货超合同量被阻塞
- 安装超发货量被阻塞
- 跨日期累积超标被检测

- [ ] **Step 4: 运行全量测试** — `npm test` 全部通过

---

## Task 9: 文档更新

**File:** `CLAUDE.md`

- [ ] **Step 1: 更新数据模型说明**

`is_supplement` 从二值更新为三值：0=普通、1=合同外、2=增补。

---

## Ordering & Dependencies

```
Task 1 (migration) ──┐
Task 2 (marker.js) ──┤
                      ├─→ Task 4 (ContractDetail) ──┐
                      ├─→ Task 5 (Dashboard)        ├─→ Task 8 (tests) ──→ Task 9 (docs)
Task 3 (IPC) ────────┤                              │
                      ├─→ Task 6 (ShipmentsTab) ────┤
                      └─→ Task 7 (InstallationsTab)─┘
```

Tasks 1-3 可并行开发；Tasks 4-7 依赖 Task 2 的 `marker.js`；Task 8 依赖所有实现 Task。
