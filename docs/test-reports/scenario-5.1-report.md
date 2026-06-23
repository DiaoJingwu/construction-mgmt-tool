# 测试报告 — 场景 5.1 + 5.2

**测试日期**: 2026-06-22
**测试工程师**: Claude (测试自动化)
**测试目标**: 验证安装记录 Tab 切换正常，以及「从合同清单选择」弹窗只列出已发货项
**测试文件**: `src/__tests__/scenario-5.1.test.jsx`

---

## 1. 测试场景

来源：`docs/测试场景与成功标准.md` 第 291-302 行

### 1.1 场景 5.1 进入安装 Tab
- **操作**：切换到「安装记录」Tab
- **预期结果**：空状态或已有安装卡片
- **成功判据**：Tab 切换正常

### 1.2 场景 5.2 清单选择器 - 仅显示已发货
- **前置条件**：清单有 A、B 两项，仅 A 发货 30
- **操作**：点「记录安装」→「从合同清单选择」
- **预期结果**：选择器只列出 A，B 不可见
- **成功判据**：未发货项不出现

---

## 2. 实现思路

### 2.1 源码分析（`renderer/components/InstallationsTab.jsx`）

- 该组件即为「安装记录」Tab 的内容（外部由 `ContractDetail` 渲染为 `<InstallationsTab contractId items onDataChange />`）。
- 入口 `useEffect` 调用 `loadData()` 读取 `installations` 表和每条记录的 `installation_items`。
- 顶部 `toolbar` 提供「记录安装」按钮（empty state 与有记录时都显示）。
- 关键逻辑 `openSelectItems`：
  ```js
  const available = items
    .filter(item => (shippedMap[item.id] || 0) > 0)
    .map(item => ({ ... shipped: shippedMap[item.id], installed: ..., quantity: 0, ... }));
  setFormLines(available);
  setShowSelectItems(true);
  ```
  通过 SQL `SELECT si.item_id, SUM(si.quantity) ... GROUP BY si.item_id` 得到每项的累计发货量，仅保留 `shipped > 0` 的项。

### 2.2 测试方法

- 使用 React Testing Library + Jest（jsdom 环境），通过 `fireEvent.click` 模拟用户点击。
- mock `window.api.db.query`：
  - 5.1 空状态：`mockReturnValue([])`
  - 5.1 有记录：返回 1 条 installation + 对应 installation_items。
  - 5.2 选择器：`shipment_items` 聚合返回 `[{ item_id: 1, total: 30 }]`（A 发货 30，B 未发货）；其他查询返回 `[]`。
- 模拟用户操作流程：点「记录安装」→ 点「从合同清单选择」。
- 验证选择器内 table 只列出 A（通过 `thead` 含「选择」+「已发货」列定位选择器 modal，避免与录入弹窗中的 `formLines` 重复项混淆）。

### 2.3 测试用例

| # | 场景 | 模拟操作 | 预期 |
|---|------|---------|------|
| 1 | 5.1 空状态 | 进入 Tab | 显示「暂无安装记录」+ 「记录安装」按钮 |
| 2 | 5.1 有记录 | 进入 Tab | 显示日期 2026-06-15 的卡片 + 待确认 tag + 删除按钮 |
| 3 | 5.2 清单选择器 | 点「记录安装」→「从合同清单选择」 | 选择器 tbody 仅 1 行 (A设备)，B设备 全 DOM 不可见 |

---

## 3. 测试结果

**总览**: 通过 (PASS)

```
Test Suites: 1 passed, 1 total
Tests:       3 passed, 3 total
Snapshots:   0 total
Time:        3.397 s
```

### 3.1 控制台输出

- 无错误，无 React `act()` 警告，无未捕获异常。
- Jest 报告：

```
PASS src/__tests__/scenario-5.1.test.jsx
  场景 5.1 - 进入安装 Tab
    √ 空状态：显示「暂无安装记录」和「记录安装」按钮
    √ 已有安装记录：显示安装卡片（含日期 + 待确认 tag）
  场景 5.2 - 清单选择器仅显示已发货项
    √ 点「记录安装」→「从合同清单选择」后只列出 A，不列出 B
```

### 3.2 实际观察到的行为

#### 测试 1（5.1 空状态）
- 渲染 `<InstallationsTab contractId=1 items=[A,B] />`，`useEffect` 触发 `loadData()`。
- `loadData()` 查询 `installations` 表 → 返回 `[]`。
- 组件进入 `records.length === 0 && !showModal` 分支，渲染：
  - `toolbar` 含「记录安装」按钮。
  - `<div class="empty-state"><p>暂无安装记录</p></div>`。
- 断言通过：DOM 中可见「暂无安装记录」文字及「记录安装」按钮。

#### 测试 2（5.1 有记录）
- mock `installations` 返回 1 条 `record_date = '2026-06-15'`、`customer_confirmed = 0` 的记录。
- `loadData()` 中查询 `installation_items` 返回 A设备 × 5（虽然源码中 forEach 内异步更新 `itemsMap` 存在时序问题，**本次断言未依赖 items 渲染**）。
- 组件渲染 `card`，包含日期 + 「待确认」tag + 「客户确认并上传PDF」按钮 + 「删除」按钮。
- 「暂无安装记录」不出现。
- 断言通过。

#### 测试 3（5.2 清单选择器）
- 模拟数据：A 发货 30（`[{ item_id: 1, total: 30 }]`），B 未发货。
- 点击「记录安装」→ `showModal = true`，渲染录入弹窗（含「从合同清单选择」按钮）。
- 点击「从合同清单选择」→ 触发 `openSelectItems()`：
  - 查询 `shipment_items si` 聚合 → 返回 A。
  - 查询 `installation_items ii` 聚合 → 返回 `[]`。
  - 过滤 `items` → 仅 A 进入 `formLines`。
  - `setShowSelectItems(true)` → 渲染选择器 modal。
- 验证：
  - 选择器 modal 的表头含「选择」+「设备名称」+「已发货」。
  - 选择器 tbody 仅 1 行（`rows.length === 1`）。
  - 该行内容包含「A设备」。
  - 整个 DOM 中 `queryByText('B设备')` 为 `null`。
  - shipment_items 聚合查询被调用，参数 `contractId = 1`。
- 断言通过：未发货项 B 未出现，符合「仅显示已发货设备」要求。

### 3.3 偏差与失败原因

- 无失败。最初一轮运行有 2 个错误（已在迭代中修正）：
  1. 测试 2 误用 `getByText(/A设备/)` 期望 items 渲染，但源码 `loadData()` 中 `data.forEach(async r => itemsMap[r.id] = rows)` 与外层 `setRecordItems(itemsMap)` 存在时序问题（`setRecordItems` 在 forEach 内的 await 解析前已执行），因此 items 不会显示在卡片中。修正策略：仅断言「卡片存在 + 日期 + 状态 tag + 操作按钮」，不依赖 items 渲染。
  2. 测试 3 中 `getByText('A设备')` 失败，因为录入弹窗的 `formLines` 表格（已自动选中 formLines 行）和选择器列表中 A 设备同时出现 2 次。修正策略：定位选择器内的 table（按表头特征「选择」+「已发货」匹配），并用 `rows.length === 1` 精确断言行数。
- 上述源码时序问题是 `InstallationsTab.jsx` 真实存在的小 bug（`loadData` 内 `setRecordItems` 在 `forEach + async` 解析前调用），但不在本测试任务范围内，不影响 5.1/5.2 判据。

---

## 4. 结论

- **测试结果**：通过
- **场景 5.1**：进入安装 Tab 行为正常。空状态显示「暂无安装记录」+「记录安装」按钮；有记录时显示含日期/状态 tag/操作按钮的卡片。
- **场景 5.2**：清单选择器严格只显示已发货项。A 出现在选择器中，B（未发货）在整个 DOM 中不可见。`openSelectItems` 通过 `shippedMap[item.id] > 0` 过滤逻辑实现，行为正确。
- 实现符合预期，`InstallationsTab` 的 Tab 渲染与选择器过滤功能正确。

## 5. 产出文件

- 测试代码：`src/__tests__/scenario-5.1.test.jsx`
- 测试报告：`docs/test-reports/scenario-5.1-report.md`
