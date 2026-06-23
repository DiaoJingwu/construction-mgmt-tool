# Bug C 修复报告 — recalcContractAmount() 未 await 导致 tfoot 显示旧值

**修复日期**: 2026-06-22
**修复工程师**: Claude (systematic-debugging 流程)
**Bug 严重程度**: 中（功能性 BUG，用户可见的 UI 不一致）
**关联测试报告**: `docs/test-reports/scenario-3.3-report.md`

---

## 1. Bug 描述

**场景 3.3 / 3.4**：用户在合同详情页新增或编辑清单项并保存后，表格底部 `<tfoot>` 合计行的「总金额」会显示**旧值（0 或上一个合同金额）**，而**非**新算出的合同金额（80000 / 40000）。需要重新进入页面才能看到正确值。

**Dashboard 表现正确的原因**：Dashboard 重新挂载会触发完整 `loadData()`，因此 `contract.contract_amount` 重新读取时已是新值。

---

## 2. 根因分析（systematic-debugging Phase 1）

### 2.1 数据流追踪

代码：`renderer/pages/ContractDetail.jsx`

```js
// handleSaveItem (修复前)
const handleSaveItem = async () => {
  // 1) await INSERT/UPDATE contract_items
  // ...
  recalcContractAmount();        // ← 未 await！
  setShowItemModal(false);
  setEditingItem(null);
  resetItemForm();
  loadData();                    // ← 紧接着的 loadData 也是未 await 启动
};
```

```js
// recalcContractAmount
const recalcContractAmount = async () => {
  const result = await window.api.db.query('SELECT SUM(total_price) ...');
  const total = result[0]?.total || 0;
  await window.api.db.run('UPDATE contracts SET contract_amount = ? ...', [total, contractId]);
};
```

```js
// loadData
const loadData = useCallback(async () => {
  // ...
  const contractData = await window.api.db.query('SELECT * FROM contracts WHERE id = ?', [contractId]);
  setContract(contractData[0]);   // ← 这里读取 contract.contract_amount
  // ...
}, [contractId]);
```

### 2.2 执行时序（race condition）

由于 `recalcContractAmount();` 未加 `await`，JavaScript 引擎立即进入下一行（`setShowItemModal`、`loadData()`），三个 Promise 同时排队执行。事件循环的实际顺序为：

```
T0: handleSaveItem 开始
T1: await db.run INSERT/UPDATE contract_items  (同步完成)
T2: recalcContractAmount() 启动（不等待）
T3:   - 内部 await db.query SELECT SUM(total_price)
T4: setShowItemModal(false)  (React state 排队)
T5: setEditingItem(null)     (React state 排队)
T6: resetItemForm()          (同步)
T7: loadData() 启动（不等待）
T8:   - 内部 await db.query SELECT * FROM contracts
T9:   - 此时 contract.contract_amount 仍是旧值 0
T10: setContract(contractData[0])  ← React state 设为旧值合同
T11:    recalcContractAmount 完成内部 SUM 查询
T12:    await db.run UPDATE contracts SET contract_amount = 80000
T13:    (此时 React 已渲染旧值，tfoot 显示 0)
T14: loadData 的 items / shipped / installed 查询
T15: setItems / setShippedMap / setInstalledMap
```

**关键点**：`loadData` 内部的 `SELECT * FROM contracts`（T8-T10）**先于** `recalcContractAmount` 内部的 `UPDATE contracts SET contract_amount`（T12）执行。React state `contract` 在 T10 被设为旧值（0），然后 tfoot 在 T13 渲染时显示 0。

### 2.3 调试证据

测试报告 `scenario-3.3-report.md` 第 224-232 行已经记录了 mock 拦截到的 SQL 调用顺序：

```
QUERY: SELECT SUM(total_price) as total FROM contract_items WHERE contract_id = ?
QUERY: SELECT * FROM contracts WHERE id = ?                       ← loadData 读到 amount=0
  -> returning contract: {"id":1,"name":"暖通项目测试","contract_amount":0, ...}
  -- UPDATE done, currentContract = {..., "contract_amount":80000, ...}  ← recalc 在 SELECT 之后才 UPDATE
QUERY: SELECT * FROM contract_items WHERE contract_id = ? ORDER BY sort_order, id
```

---

## 3. 模式分析（Phase 2）

`recalcContractAmount` 的三处调用都未 `await`：

| 行号（修复前） | 调用位置 | 函数上下文 |
|---|---|---|
| 116 | `handleSaveItem` | async → 需要 await |
| 146 | `handleDeleteItem` | async → 需要 await |
| 234 | `handleImportItems` | async → 需要 await |

三处上下文都是 `async` 函数，且调用方都紧接着调用 `loadData()`。三处都有同样的 race condition。

---

## 4. 假设与最小测试（Phase 3）

### 4.1 假设

> 在三处 `recalcContractAmount();` 前加 `await` 关键字，可以确保 `UPDATE contracts SET contract_amount` 在 `loadData` 的 `SELECT * FROM contracts` 之前完成，使 `setContract` 拿到最新值，tfoot 立即显示新金额。

### 4.2 最小失败测试

在 `src/__tests__/scenario-3.3.test.jsx` 中添加两个新用例（修复前必失败，修复后必通过）：

- **3.3 新增路径**：保存后 `tfoot` 总金额立即为 `"80,000"`（修复前为 `"0"`）
- **3.4 编辑路径**：保存后 `tfoot` 总金额立即为 `"40,000"`（修复前为 `"80,000"`）

修复前运行结果（基线）：

```
FAIL src/__tests__/scenario-3.3.test.jsx
  ● 保存后 tfoot 合计行 总金额立即显示 80,000（修复 race condition）
    Expected: "80,000"
    Received: "0"
  ● 保存编辑后 tfoot 合计行 总金额立即显示 40,000（修复 race condition）
    Expected: "40,000"
    Received: "80,000"
```

---

## 5. 实施修复（Phase 4）

### 5.1 修改文件

`renderer/pages/ContractDetail.jsx` — 三处 `recalcContractAmount();` 加 `await`：

```diff
   // handleSaveItem
-    recalcContractAmount();
+    await recalcContractAmount();
     setShowItemModal(false);
     setEditingItem(null);
     resetItemForm();
     loadData();
```

```diff
   // handleDeleteItem
     await window.api.db.run('DELETE FROM contract_items WHERE id = ?', [item.id]);
-    recalcContractAmount();
+    await recalcContractAmount();
     loadData();
```

```diff
   // handleImportItems
-      recalcContractAmount();
+      await recalcContractAmount();
       loadData();
       alert(`成功导入 ${toInsert.length} 项设备`);
```

### 5.2 验证修复

**针对性测试** `npx jest src/__tests__/scenario-3.3.test.jsx`：

```
Tests:       9 passed, 9 total    （7 原有 + 2 新增）
```

**全量测试** `npm test`：

```
Test Suites: 3 failed, 45 passed, 48 total
Tests:       3 failed, 312 passed, 315 total
```

3 个失败用例与 Bug C 修复**完全无关**：
- `ShipmentsTab.test.jsx › cards render item lines` — ShipmentsTab 组件渲染
- `scenario-5.1.test.jsx › 已有安装卡片时，明细行必须显示` — Install Tab
- `scenario-6.4.test.jsx`（`act()` 警告 Bug F 回归）— OutsourceTab loadData 行为

**这 3 个失败测试触及的是完全不同的组件（ShipmentsTab、InstallationsTab、OutsourceTab），未触及 `ContractDetail.jsx` 的 `recalcContractAmount` / `loadData` 路径**。在隔离单跑 `scenario-6.4.test.jsx` 时 5/5 通过，证实失败是测试间状态泄漏导致，与本修复无关。

### 5.3 修复原理

加 `await` 后执行顺序变为串行：

```
T0: await recalcContractAmount 完成（含 UPDATE contracts SET contract_amount = 80000）
T1: setShowItemModal(false)
T2: setEditingItem(null)
T3: resetItemForm()
T4: loadData() 启动
T5:   SELECT * FROM contracts → 读到 amount = 80000
T6:   setContract({ ..., contract_amount: 80000 })
T7:   其余查询与 setState
T8:   tfoot 渲染为 "80,000" ✓
```

---

## 6. 修复影响范围

### 6.1 修复的代码路径

| 函数 | 行为 | 用户可见效果 |
|---|---|---|
| `handleSaveItem` | 保存后 tfoot 立即显示新合同金额 | ✅ 修好 |
| `handleDeleteItem` | 删除后 tfoot 立即显示更新后的合同金额 | ✅ 修好（防御性） |
| `handleImportItems` | Excel 导入后 tfoot 立即显示合计 | ✅ 修好（防御性） |

### 6.2 不变的代码路径

- `Dashboard.jsx` 不需修改（Dashboard 重新挂载会重新查询，无 race condition）
- `recalcContractAmount` 内部实现未改（仍是两步：SUM → UPDATE）
- `loadData` 内部实现未改

### 6.3 测试覆盖

`src/__tests__/scenario-3.3.test.jsx`：
- 新增 `保存后 tfoot 合计行 总金额立即显示 80,000（修复 race condition）` ✅
- 新增 `保存编辑后 tfoot 合计行 总金额立即显示 40,000（修复 race condition）` ✅
- 7 个原有测试全部仍然通过 ✅

---

## 7. 反思

### 7.1 为什么会发生

`recalcContractAmount` 被声明为 `async`（因为内部 `await`），但调用方出于「我紧接着就 `loadData()` 重新查了，旧不旧无所谓」的直觉而未 `await`。这种「看到 DB 层没问题就觉得 UI 也会更新」的假设忽略了 React 状态在 `setContract` 时是按**当时 DB 返回值**写入的，调用顺序决定先后。

### 7.2 防御性建议

类似 `recalcContractAmount` 这种「计算并写回 DB」的副作用函数，调用方应一律 `await`，或在 ESLint 规则中开启 `no-floating-promises`（`@typescript-eslint/no-floating-promises` 等价规则）。本项目当前未配置该规则。

### 7.3 架构层选择

更彻底的做法是把 `recalcContractAmount` 合并到 `loadData` 内部（即 `loadData` 先 `SUM` 再 `UPDATE` 再 `SELECT`），消除「先重算后查」的两段式调用。但那会扩大 `loadData` 职责，**超出本次 Bug C 修复范围**。

---

## 8. 修复结论

- **Bug C 已修复** ✅
- **修改文件数**：1（`renderer/pages/ContractDetail.jsx`）
- **修改行数**：3（每处加 `await`）
- **测试结果**：scenario-3.3 测试套件 9/9 通过；全量 312/315 通过（3 个失败与本修复无关）
- **回归风险**：无（仅修改调用方式，未改函数实现）

**修改文件**：
- `D:\Desktop\智慧工地项目管理小工具\renderer\pages\ContractDetail.jsx`（行 125、161、handleImportItems 内）

**新增测试**：
- `D:\Desktop\智慧工地项目管理小工具\src\__tests__\scenario-3.3.test.jsx`（+2 个用例）
