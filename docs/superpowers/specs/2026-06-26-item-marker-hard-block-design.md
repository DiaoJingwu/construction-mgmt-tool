# 合同清单三态标记 & 硬阻塞设计

## 概述

将 `contract_items.is_supplement` 从二值（0=普通/1=增补）扩展为三值（0=普通/1=合同外/2=增补）。
同时将发货超合同量、安装超发货量的校验从"警告不阻塞"升级为"硬阻塞"。

### 三态标记含义

| 值 | 含义 | 业务场景 |
|----|------|---------|
| 0 | 普通 | 正常合同内设备 |
| 1 | 合同外 | 急用先发，尚未签增补合同的设备 |
| 2 | 增补 | 已签增补合同的设备 |

"合同外 → 增补"的流转由用户手动触发（批量更改标记），标记变更与发货/安装记录的生命周期无关。

---

## 一、数据库变更

### 迁移 v4

```sql
-- 现有 is_supplement=1 全部迁移为 2（增补）
UPDATE contract_items SET is_supplement = 2 WHERE is_supplement = 1;
INSERT INTO db_version (version) VALUES (4);
```

迁移函数放入 `database.js` 的 `runMigrations()`，用 `PRAGMA table_info` 守卫（已有模式）。

`is_supplement` 列名保留不变，代码中通过常量定义语义：

```js
// renderer 和 main 各自定义（跨进程共享不可行）
const MARKER = { REGULAR: 0, OUTSIDE_CONTRACT: 1, SUPPLEMENT: 2 };
```

### 排序语义

`ORDER BY is_supplement, sort_order, id` 自然产生：普通 → 合同外 → 增补 的分组顺序，无需修改 ORDER BY 子句。

---

## 二、视觉标识规范

| 标记 | 背景色 | 前缀 | 文字色 | CSS 样式 |
|------|--------|------|--------|---------|
| 普通(0) | 无 | 无 | 默认 | 无 |
| 合同外(1) | `#e3f2fd` | **外:** | `#1565c0` | 淡蓝底蓝色字 |
| 增补(2) | `#fffde7` | 补: | `#f57f17` | 黄底橙字（保持现有） |

所有表格行、模态框明细行、选择器行统一使用此规范。

### 共享渲染逻辑

### renderer 公共函数

在 renderer 中创建公共函数（放在 `renderer/utils/marker.js` 或组件共享路径）：

```js
const MARKER = { REGULAR: 0, OUTSIDE_CONTRACT: 1, SUPPLEMENT: 2 };

function getItemMarkerInfo(isSupplement) {
  if (isSupplement === 1) return { prefix: '外:', textColor: '#1565c0', bgColor: '#e3f2fd' };
  if (isSupplement === 2) return { prefix: '补:', textColor: '#f57f17', bgColor: '#fffde7' };
  return { prefix: '', textColor: '', bgColor: '' };
}
```

### main 进程公共函数

在 `ipc-handlers.js` 顶部定义（仅需名称拼接，无需颜色信息）：

```js
function getItemDisplayName(item) {
  if (item.is_supplement === 1) return '外:' + item.name;
  if (item.is_supplement === 2) return '补:' + item.name;
  return item.name;
}
```

---

## 三、硬阻塞规则

**所有标记类型统一规则，无例外。**

### 发货阻塞

`已发货合计 + 本次数量 > 合同量(contract_items.quantity)` → 阻塞保存

### 安装阻塞

`已安装合计 + 本次数量 > 已发货合计` → 阻塞保存

### 阻塞行为

- **手动保存**：弹窗提示，列出超出的设备和数量，用户必须修改数量后重试
- **Excel 批量导入**：超标记录拒绝导入，弹窗列出所有超标项及详情

### 阻塞时机

| 入口 | 阻塞点 |
|------|--------|
| 发货录入弹窗「保存」 | `handleSave` 内校验 |
| 安装录入弹窗「保存」 | `handleSave` 内校验 |
| 发货导入预览「确认导入」 | 点击确认时校验（前端预检 + 后端 handler 二次校验） |
| 安装导入预览「确认导入」 | 同上 |

由于"合同外"项的 `quantity` 由用户设定（可能是预估数量），不存在 quantity=0 导致永远无法发货的问题——用户可以在合同清单中自行调整数量。

### 边缘情况：合同量被减少后
如果用户减少某个合同清单项的 `quantity`，已发货量可能超过新合同量。这不会影响已保存的发货记录，但新的发货将被阻塞直到合同量恢复或调高。这是设计意图，不是 bug。用户可通过编辑合同清单项提高 quantity 或将其标记为合同外/增补来解除阻塞。

---

## 四、合同清单 Tab 变更

**文件：`renderer/pages/ContractDetail.jsx`**

### 4.1 工具栏新增按钮

- **"新增合同外设备"** — 调用 `openNewItemModal(1)`，弹窗预填 `is_supplement=1`
- **"批量更改标记"** — 仅当存在 `is_supplement=1` 的项时可用

### 4.2 新增/编辑弹窗

- 标记字段从 checkbox 改为 `<select>`：普通 / 合同外 / 增补
- 编辑时：标记可更改。若该项已有发货或安装记录，使用 `window.confirm()` 提示"该设备已有发货/安装记录，更改标记可能影响报表分类，确定继续？"，用户确认后允许更改。若取消，标记保持原值不变。

### 4.3 表格行渲染

- 使用 `getItemMarkerInfo()` 设置行样式和前缀
- 合同外项行背景 `#e3f2fd`，分类列前缀 "外:"，蓝色字体

### 4.4 批量更改标记弹窗

```
┌─────────────────────────────────────┐
│ 批量更改标记 — 合同外 → 增补        │
├─────────────────────────────────────┤
│ ☑ 全选                              │
│ ☑ XXX摄像机 DS-2CD2T47 50台        │
│ ☐ YYY交换机 S5720 20台             │
│ ...                                  │
├─────────────────────────────────────┤
│ 将选中的 3 项标记从「合同外」改为   │
│ 「增补」                             │
│                      [取消] [确定]   │
└─────────────────────────────────────┘
```

- 仅列出 `is_supplement=1`（合同外）的项
- 确定后批量 `UPDATE contract_items SET is_supplement = 2 WHERE id IN (...)`
- 已发货/已安装的项仍可更改（仅改分类标签，不改变数据）
- 完成后刷新清单、重算 contract_amount

### 4.5 Excel 导入适配

当前导入解析：
```js
// 旧：二值正则
item.isSupplement = /^(是|yes|1|true)$/i.test(supplementRaw) ? 1 : 0;
```
改为三值映射：
```js
const markerMap = {
  '普通': 0, 'regular': 0, 'normal': 0, '0': 0,
  '合同外': 1, '外': 1, 'outside': 1, '1': 1,
  '增补': 2, '补': 2, 'supplement': 2, '是': 2, 'yes': 2, 'true': 2, '2': 2,
};
item.isSupplement = markerMap[supplementRaw.toLowerCase()] ?? 0;
```

**向后兼容注意**：旧版导出写 `是` → `true` 分支 → 映射为 2（增补），正确。手写 `1` 的旧含义是"增补"，新版 `1` 是"合同外"。如果用户手写了 `1` 表示增补，导入后会变成"合同外"。由于系统导出从未写 `1` 而是写 `是`，实际影响仅限于手写 Excel，在迁移说明中告知即可。

### 4.6 Excel 导出适配

当前导出：
```js
item.is_supplement ? '是' : ''
```
改为三值：
```js
({ 0: '普通', 1: '合同外', 2: '增补' })[item.is_supplement]
```

### 4.7 sort_order 导入逻辑

当前 `handleImportItems` 用 `!it.is_supplement` 和 `it.is_supplement` 分两组计算 sort_order。
改为三组：`it.is_supplement === 0`、`it.is_supplement === 1`、`it.is_supplement === 2`。

`handleSaveItem` 和 `handleDeleteItem` 的 sort_order 逻辑已使用精确相等比较 `it.is_supplement === f.is_supplement`，无需修改。

---

## 五、发货 Tab 变更

**文件：`renderer/components/ShipmentsTab.jsx`**

### 5.1 handleSave 阻塞校验

在 `handleSave` 函数中，`INSERT/UPDATE` 之前加入校验：

```js
// 一次性查询所有 item 的已发货量（编辑时排除当前记录）
const uniqueItemIds = [...new Set(validLines.map(l => l.item_id))];
const placeholders = uniqueItemIds.map(() => '?').join(',');
const excludeClause = editingId ? 'AND s2.id != ?' : '';
const params = editingId
  ? [contractId, ...uniqueItemIds, editingId]
  : [contractId, ...uniqueItemIds];

const shippedMap = {};
if (uniqueItemIds.length > 0) {
  const rows = await window.api.db.query(
    `SELECT si2.item_id, COALESCE(SUM(si2.quantity), 0) as total
     FROM shipment_items si2
     JOIN shipments s2 ON si2.shipment_id = s2.id
     WHERE s2.contract_id = ? AND si2.item_id IN (${placeholders})
     ${excludeClause}
     GROUP BY si2.item_id`,
    params
  );
  rows.forEach(r => { shippedMap[r.item_id] = r.total; });
}

const overflowItems = [];
for (const line of validLines) {
  const alreadyShipped = shippedMap[line.item_id] || 0;
  const contractQty = items.find(it => it.id === line.item_id)?.quantity || 0;
  if (alreadyShipped + line.quantity > contractQty) {
    overflowItems.push({
      name: line.name,
      shipped: alreadyShipped,
      adding: line.quantity,
      contractQty,
      overflow: alreadyShipped + line.quantity - contractQty,
    });
  }
}

if (overflowItems.length > 0) {
  const msg = overflowItems.map(it =>
    `${it.name}：合同量 ${it.contractQty}，已发 ${it.shipped}，本次 ${it.adding}，超出 ${it.overflow}`
  ).join('\n');
  alert(`以下设备发货量超出合同量，请修改数量后重试：\n\n${msg}`);
  return; // 阻塞保存
}
```

### 5.2 选择器更新

- 选择器表格中合同外项显示淡蓝背景和 "外:" 前缀
- 增补项保持黄色背景和 "补:" 前缀

### 5.3 模板下载更新

模板中合同外项名称列显示 "外:" 前缀（当前代码已有 `item.is_supplement ? '补:' + item.name : item.name`，改为三态判断）。

### 5.4 批量导入阻塞

- **前端预检** `handleImportExcel`：校验逻辑需要**跨所有 dateItems 累积数量**（当前代码仅逐项独立检查，不跨 import 累积）：
  ```js
  // 关键：用一个跨日期累积的 map，而非逐 import 独立检查
  const accumulatedMap = { ...shippedMap }; // 从 DB 查询的已发货量
  for (const di of dateItems) {
    for (const diItem of di.items) {
      accumulatedMap[diItem.item_id] = (accumulatedMap[diItem.item_id] || 0) + diItem.quantity;
      if (accumulatedMap[diItem.item_id] > diItem.contract_qty) {
        warnings.push({ type: 'ship_overflow', ... });
      }
    }
  }
  ```
  若 `overflowWarnings` 非空：
  - 警告横幅从黄色(`#fff8e1`)改为红色(`#ffebee`)，文案从"⚠️ 超合同量警告（不阻塞导入）"改为"🔴 超合同量（以下记录将被拒绝导入）"
  - "确认导入"按钮隐藏（不渲染），预览弹窗仅保留"取消"按钮
  - 用户只能取消返回，修改 Excel 后重新导入
- **后端** `shipment:batchImport` handler：加入二次校验（见第九节，同样使用跨 imports 累积的 `shippedAcc` map），不通过抛 Error（前端 catch 后 alert 展示错误信息）

### 5.5 formLines 表格行（两处渲染位置）

发货录入/编辑弹窗中的 formLines 表格有两处渲染（都需要更新为三态样式）：
- `renderModal()` 中的 formLines 表格（保存/编辑弹窗内，行 ~643-662）
- `renderItemSelector()` 中的 availableItems 表格（选择器内，行 ~758-773）

合同外项：淡蓝背景 `#e3f2fd` + "外:" 前缀（蓝色 `#1565c0`）
增补项：保持黄色背景 `#fffde7` + "补:" 前缀（橙色 `#f57f17`）

---

## 六、安装 Tab 变更

**文件：`renderer/components/InstallationsTab.jsx`**

与发货 Tab 对称，校验逻辑为 `已安装合计 + 本次数量 > 已发货合计`。

### 6.1 handleSave 阻塞校验

```js
// 一次性查询所有 item 的已发货量和已安装量
const uniqueItemIds = [...new Set(validLines.map(l => l.item_id))];
const placeholders = uniqueItemIds.map(() => '?').join(',');
const excludeClause = editingId ? 'AND i2.id != ?' : '';
const params = editingId
  ? [contractId, ...uniqueItemIds, editingId]
  : [contractId, ...uniqueItemIds];

const shippedMap = {};
const installedMap = {};
if (uniqueItemIds.length > 0) {
  const shipRows = await window.api.db.query(
    `SELECT si.item_id, COALESCE(SUM(si.quantity), 0) as total
     FROM shipment_items si
     JOIN shipments s ON si.shipment_id = s.id
     WHERE s.contract_id = ? AND si.item_id IN (${placeholders})
     GROUP BY si.item_id`,
    [contractId, ...uniqueItemIds]
  );
  shipRows.forEach(r => { shippedMap[r.item_id] = r.total; });

  const instRows = await window.api.db.query(
    `SELECT ii2.item_id, COALESCE(SUM(ii2.quantity), 0) as total
     FROM installation_items ii2
     JOIN installations i2 ON ii2.installation_id = i2.id
     WHERE i2.contract_id = ? AND ii2.item_id IN (${placeholders})
     ${excludeClause}
     GROUP BY ii2.item_id`,
    params
  );
  instRows.forEach(r => { installedMap[r.item_id] = r.total; });
}

const overflowItems = [];
for (const line of validLines) {
  const totalShipped = shippedMap[line.item_id] || 0;
  const alreadyInstalled = installedMap[line.item_id] || 0;
  if (alreadyInstalled + line.quantity > totalShipped) {
    overflowItems.push({ name: line.name, shipped: totalShipped, installed: alreadyInstalled,
      adding: line.quantity, overflow: alreadyInstalled + line.quantity - totalShipped });
  }
}

if (overflowItems.length > 0) {
  const msg = overflowItems.map(it =>
    `${it.name}：已发货 ${it.shipped}，已安装 ${it.installed}，本次 ${it.adding}，超出 ${it.overflow}`
  ).join('\n');
  alert(`以下设备安装量超出已发货量，请修改数量后重试：\n\n${msg}`);
  return;
}
```

### 6.2 选择器和 formLines 表格行（三处渲染位置）

- `renderModal()` 中的 formLines 表格（行 ~802-835）：合同外项淡蓝背景 + "外:" 前缀
- `renderItemSelector()` 中的 availableItems 表格（行 ~998-1014）：同上
- `renderShipmentSelector()` 无需改动（仅显示 shipment 摘要，不显示 item 级标记）

所有位置统一使用 `getItemMarkerInfo()` 函数获取样式。

### 6.3 批量导入阻塞

同发货 Tab 规则（5.4），前端预检同样需要跨所有 dateItems 累积已安装量：
```js
// 使用跨日期累积的 map
const accumulatedInstalledMap = { ...installedMap }; // DB 已安装量
for (const di of dateItems) {
  for (const diItem of di.items) {
    accumulatedInstalledMap[diItem.item_id] = (accumulatedInstalledMap[diItem.item_id] || 0) + diItem.quantity;
    if (accumulatedInstalledMap[diItem.item_id] > (shippedMap[diItem.item_id] || 0)) {
      warnings.push({ type: 'install_overflow', ... });
    }
  }
}
```
- 警告横幅改为红色，"确认导入"按钮隐藏
- 后端 `installation:batchImport` handler 加入二次校验（跨 imports 累积安装量，同样模式）

---

## 七、Word/Excel 导出

**文件：`src/main/ipc-handlers.js`**

三处 handler 的名称拼接逻辑更新为三态：

| Handler | 行号 | 变更 |
|---------|------|------|
| `excel:generateRequisition` | ~267 | `is_supplement ? '补:...'` → 三态判断 |
| `word:generateConfirmation` | ~449 | 同上 |
| `word:generateAcceptance` | ~666 | 同上 |

### main 进程公共函数

在 ipc-handlers.js 顶部定义：

```js
function getItemDisplayName(item) {
  if (item.is_supplement === 1) return '外:' + item.name;
  if (item.is_supplement === 2) return '补:' + item.name;
  return item.name;
}
```

---

## 八、Dashboard 导出

**文件：`renderer/pages/Dashboard.jsx`**

Line 138：`item.is_supplement ? '补:' + (item.category || '') : (item.category || '')` 改为三态判断。

---

## 九、IPC Handler 阻塞校验

**文件：`src/main/ipc-handlers.js`**

### `shipment:batchImport`

校验放在 `transaction()` 回调内部，使用已有的 `query()` 函数（在 sql.js 事务中可正常工作）：

```js
// 校验阻塞 — 在 transaction 内部、INSERT 之前执行
// 先收集所有错误再一次性抛出（避免只报告第一条）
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
      errors.push(
        `${itemNameMap[item.item_id]}：累计 ${shippedAcc[item.item_id]} > 合同量 ${contractQtyMap[item.item_id]}`
      );
    }
  }
}
if (errors.length > 0) {
  throw new Error('以下设备发货量超出合同量：\n' + errors.join('\n'));
}
```

### `installation:batchImport`

同理，跨 imports 累积已安装量，收集全部超标项后一次性抛出：`已安装累计 + 本次 > 已发货总量`。




---

## 十、受影响的完整文件清单

### 需要修改的源文件（8 个）

| 文件 | 变更类型 |
|------|---------|
| `src/main/init.sql` | 无需改（is_supplement 列已存在） |
| `src/main/database.js` | 新增 migration v4 |
| `src/main/ipc-handlers.js` | 三态前缀 + 阻塞校验 + 公共函数 |
| `renderer/pages/ContractDetail.jsx` | 五处变更（见第四节） |
| `renderer/pages/Dashboard.jsx` | Line 138 前缀改为三态 |
| `renderer/components/ShipmentsTab.jsx` | 阻塞校验 + 三态渲染 |
| `renderer/components/InstallationsTab.jsx` | 阻塞校验 + 三态渲染 |
| `renderer/utils/marker.js` | **新增** — `getItemMarkerInfo()` 公共函数 |

### 需要更新的测试文件（22 个）

**新增测试文件：**
- `src/__tests__/database.migration-v4.test.js` — 迁移 v4 测试（参考 `database.migration-v3.test.js` 模式：模拟 v3 状态 → 运行迁移 → 验证 is_supplement=1 → 2）

**需检查更新的现有测试文件（21 个）** — mock 数据中 `is_supplement: 0` 无需改动，`is_supplement: 1` 需改为 `is_supplement: 2`：

```
src/__tests__/ContractDetail.test.jsx
src/__tests__/ShipmentsTab-export.test.jsx
src/__tests__/scenario-2.2.test.jsx
src/__tests__/scenario-2.3.test.jsx
src/__tests__/scenario-2.4.test.jsx
src/__tests__/scenario-3.2.test.jsx
src/__tests__/scenario-3.3.test.jsx
src/__tests__/scenario-3.5.test.jsx
src/__tests__/scenario-3.6.test.jsx
src/__tests__/scenario-3.8.test.jsx
src/__tests__/scenario-3.9.test.jsx
src/__tests__/scenario-4.1.test.jsx
src/__tests__/scenario-4.3.test.jsx
src/__tests__/scenario-4.5.test.jsx
src/__tests__/scenario-8.1.test.jsx
src/__tests__/scenario-9.1.test.jsx
src/__tests__/scenario-10.1.test.jsx
src/__tests__/scenario-11.1.test.jsx
src/__tests__/scenario-12.3.test.jsx
src/__tests__/scenario-12.6.test.jsx
src/__tests__/scenario-batch-import.test.jsx
```

### 需要更新的文档

- `CLAUDE.md` — 更新数据模型说明

### 不需要修改的文件

- `renderer/components/ShipmentReport.jsx` — 不引用 is_supplement（stub）
- `renderer/components/InstallReport.jsx` — 不引用 is_supplement（stub）
- 历史 spec/plan 文档 — 归档文档不改

---

## 十一、不影响的核心不变项

- contract_amount 计算逻辑不变（仍为 Σ total_price）
- Cascade delete 不变
- is_supplement 列名不变
- ORDER BY 子句不变
- sort_order 分组计算逻辑不变（已使用精确相等）
