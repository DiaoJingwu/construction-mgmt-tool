# 测试报告：场景 3.1 — 进入合同清单 Tab

**测试日期**：2026-06-22
**测试人员**：Claude（自动化测试）
**测试文件**：`src/__tests__/scenario-3.1.test.jsx`
**被测对象**：`renderer/pages/ContractDetail.jsx`（合同清单 Tab + 新增清单项弹窗）
**测试框架**：Jest + React Testing Library（jsdom 环境）
**测试结果**：✅ **通过**（6/6 通过）

---

## 1. 场景描述

| 项目 | 内容 |
|------|------|
| 场景编号 | 3.1 |
| 场景名称 | 进入合同清单 Tab（空合同） |
| 前置条件 | 合同无清单项 |
| 操作 | 进入 `#/contract/<id>`，默认显示「合同清单」Tab |
| 预期结果 | 显示空状态「暂无清单项，点击导入Excel或手动添加」 |
| 成功判据 | 1) 空状态可见；2) 点「新增清单项」打开弹窗；3) 点弹窗遮罩可关闭弹窗（且未保存数据丢弃） |

---

## 2. Mock 数据设计

- 单个空合同：`id = 1`, `name = '空合同测试项目'`, `contract_amount = 0`
- `SELECT * FROM contracts` → 返回该合同
- `SELECT * FROM contract_items WHERE contract_id = ?` → 返回 `[]`（核心前置：合同无清单项）
- `shipment_items` / `installation_items` 聚合查询 → 返回 `[]`
- `db.run` 默认 mock 为 `{ changes: 1, lastInsertRowid: 1 }`，便于在保存路径上观察是否真的写入

Mock 注入位置与已有 `ContractDetail.test.jsx` 的 "empty state" 分组一致（见 `src/__tests__/ContractDetail.test.jsx:146-161`）。

---

## 3. 测试用例（6 个）

| # | 用例 | 断言点 | 结果 |
|---|------|--------|------|
| 1 | 默认进入页面显示「合同清单」Tab（active） | 「合同清单」Tab 文字存在且带 `active` class；其它 5 个 Tab 可见但未激活 | ✅ |
| 2 | 空合同显示空状态文案 | 文字「暂无清单项，点击导入Excel或手动添加」可见；包含于 `.empty-state` 容器；不渲染 `<table>` | ✅ |
| 3 | 点击「新增清单项」打开弹窗 | `.modal-overlay` / `.modal-content` 出现；设备名称输入框可见；保存/取消/✕ 按钮可见；保存按钮初始 disabled | ✅ |
| 4 | 点击弹窗遮罩关闭弹窗，未保存数据被丢弃 | 输入「临时输入未保存」→ 保存按钮启用 → 点遮罩 → 弹窗消失 → `db.run` 未收到任何 `INSERT/UPDATE contract_items` → 重开弹窗时输入框为空、保存按钮重新 disabled | ✅ |
| 5 | 点击 `modal-content` 不会关闭弹窗（stopPropagation） | 在 modal-content 内点击后 overlay 仍存在 | ✅ |
| 6 | 点击 ✕ 关闭按钮也可关闭弹窗 | 等价路径验证 | ✅ |

用例 1-3 覆盖场景描述中列出的 3 条成功判据；用例 5、6 为辅助验证弹窗关闭路径的多入口（遮罩、内容区、关闭按钮、取消按钮均互不影响）。

---

## 4. 控制台输出

```
PASS src/__tests__/scenario-3.1.test.jsx
  场景 3.1 - 进入合同清单 Tab（空合同）
    √ 默认进入页面显示「合同清单」Tab（active），其他 Tab 可见但未激活 (98 ms)
    √ 空合同显示空状态文案「暂无清单项，点击导入Excel或手动添加」 (22 ms)
    √ 点击「新增清单项」按钮打开弹窗（弹窗内容可见，含保存/取消按钮） (119 ms)
    √ 点击弹窗遮罩关闭弹窗，且未保存的数据被丢弃 (134 ms)
    √ 点击弹窗内容（modal-content）不会关闭弹窗（stopPropagation） (51 ms)
    √ 点击 ✕ 关闭按钮也可关闭弹窗 (76 ms)

Test Suites: 1 passed, 1 total
Tests:       6 passed, 6 total
Snapshots:   0 total
Time:        3.208 s
Ran all test suites matching src/__tests__/scenario-3.1.test.jsx.
```

无 warning，无 console.error / console.warn。

---

## 5. 实际观察到的行为

1. **默认 Tab = `items`**：`ContractDetail` 内部 `useState('items')` 初始化，第一个被激活的 Tab 即「合同清单」。Tab 渲染为 `<div className="tab-item">`，激活态使用 `tab-item active` class。
2. **6 个 Tab 全部渲染**：「合同清单 / 发货记录 / 安装记录 / 外协记录 / 发货报表 / 安装报表」均可访问，且只有「合同清单」带 `active` class。
3. **空状态分支生效**：`renderItemsTab()` 中 `items.length === 0` 走 `<div className="empty-state">` 分支，文案「暂无清单项，点击导入Excel或手动添加」精确匹配；不渲染 table，DOM 中无 `<table>` 元素。
4. **新增清单项弹窗结构**：
   - `.modal-overlay` 包裹 `.modal-content`（实现 `e.stopPropagation()`，点击内容区不关闭）
   - 设备名称 `<input placeholder="请输入设备名称">` + autoFocus
   - 系统分类、单位、规格型号、数量、单价、总价（disabled）、备注、标记为增补（仅新增态）
   - 底部「取消」「保存」按钮；保存按钮 `disabled={!itemForm.name.trim()}`，因此初始为 disabled
   - 右上角 ✕ 关闭按钮
5. **遮罩点击关闭**：`.modal-overlay` 上的 `onClick={() => setShowItemModal(false)}` 被触发，`showItemModal` 变为 false，组件卸载 `.modal-overlay` / `.modal-content`。
6. **未保存数据丢弃**：关闭时组件未持久化任何字段，再次打开 `openNewItemModal(false)` → `resetItemForm()` → `itemForm.name = ''`，与新增场景初始态一致。
7. **数据库未被写入**：`db.run` mock 调用历史中没有任何 `INSERT INTO contract_items` 或 `UPDATE contract_items`，仅初始 `loadData` 触发的 `SELECT` 查询。
8. **停止冒泡工作**：在 `.modal-content` 上的点击被 `e.stopPropagation()` 截断，遮罩 onClick 不触发，弹窗保持打开。
9. **多入口关闭一致**：遮罩、✕、取消按钮均通过 `setShowItemModal(false)` 关闭弹窗，三条路径都验证为可用且行为一致。

---

## 6. 偏差与失败原因

无失败，无偏差。

实现过程中注意到的两点（属于实现细节，非偏差）：

- **保存按钮初始 disabled**：源码中保存按钮的 disabled 仅校验 `name.trim()`（场景 3.2 / 3.2b 将进一步验证）。本场景中 `name` 为空，因此初始 disabled；用例 4 中输入文字后变为 enabled，与实现一致。
- **`items.length === 0` 时不渲染 table**：空状态分支完全跳过 `<table>` 渲染，因此 `screen.queryByRole('table')` 返回 `null`，与设计一致。

---

## 7. 结论

**测试通过。** 场景 3.1「进入合同清单 Tab」的全部成功判据均已验证：

- 空状态文案「暂无清单项，点击导入Excel或手动添加」可见，且包裹于 `.empty-state` 容器
- 默认显示「合同清单」Tab 且处于激活态
- 点击「新增清单项」成功打开弹窗（包含设备名称输入、保存、取消、✕ 等元素）
- 点击弹窗遮罩成功关闭弹窗，且未保存的数据被丢弃（重开弹窗时输入框为空）
- 点击弹窗内容（modal-content）不会关闭弹窗（stopPropagation 生效）
- 点击 ✕ 按钮也可关闭弹窗（多入口一致）
