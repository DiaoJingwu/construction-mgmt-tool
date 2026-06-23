# Bug E 修复报告 — InstallationsTab loadData 中 data.forEach(async) 导致明细行不显示

**修复日期**: 2026-06-22
**修复工程师**: Claude (systematic-debugging 流程)
**Bug 严重程度**: 中（功能性 BUG，安装卡片正文不可见）
**关联测试报告**: `docs/test-reports/scenario-5.1-report.md`

---

## 1. Bug 描述

**场景 5.1**：`renderer/components/InstallationsTab.jsx` 第 21-30 行的 `loadData` 函数使用了 `data.forEach(async (r) => {...})` 这种 fire-and-forget 异步模式。

**实际后果**：安装卡片的正文（`设备名 × 数量 (位置)`，例如 `A设备 × 5 (1号楼)`）不会渲染。卡片标题（日期 + 状态 tag + 操作按钮）正常显示，但 body `<div>` 始终为空。

**数据本身**：`installation_items` 数据在 DB 中写入正确——只是前端读取逻辑出了问题导致 UI 不显示。

---

## 2. 根因分析（systematic-debugging Phase 1）

### 2.1 代码定位（修复前）

`renderer/components/InstallationsTab.jsx` 第 14-31 行：

```js
const loadData = async () => {
  const data = await window.api.db.query(
    'SELECT * FROM installations WHERE contract_id = ? ORDER BY record_date DESC, created_at DESC',
    [contractId]
  );
  setRecords(data);

  const itemsMap = {};
  data.forEach(async (r) => {
    const rows = await window.api.db.query(
      `SELECT ii.*, ci.name, ci.spec, ci.unit FROM installation_items ii
       JOIN contract_items ci ON ii.item_id = ci.id
       WHERE ii.installation_id = ?`, [r.id]
    );
    itemsMap[r.id] = rows;
  });
  setRecordItems(itemsMap);   // ← 时序问题根因
};
```

### 2.2 根因（WHAT / WHY）

**WHAT**：`setRecordItems(itemsMap)` 在所有 `installation_items` 子查询解析完成**之前**就被调用，此时 `itemsMap` 仍是空对象 `{}`。

**WHY**：
1. `Array.prototype.forEach` 不会等待其回调函数返回的 Promise——它仅触发异步任务后立即返回。
2. 每个 `async (r) => { ... }` 的 `await window.api.db.query(...)` 调度到微任务队列后才执行 `itemsMap[r.id] = rows`。
3. `forEach` 同步返回后，紧随其后的 `setRecordItems(itemsMap)` 立刻以**初始空对象**调用 React state setter。
4. React 用空 `recordItems` 渲染卡片 → `const rItems = recordItems[r.id] || []` 取到 `[]` → `<span>` 列表为空。

注意：此 bug 在 `Promise.resolve()` 同步 mock 下不易复现，因为闭包中的 `itemsMap` 对象随后被 microtask 改 mutate，恰好 React re-render 时读取到的是 mutated 后的对象。但在真实异步 DB 查询（≥一个 microtask tick 延迟）下，必现地不显示明细行。

### 2.3 与 Bug D 的关系

`ShipmentsTab.jsx` 存在完全相同的 `data.forEach(async ...)` 反模式（Bug D，已修复）。`InstallationsTab.jsx` 是同一类问题在另一组件的镜像。

---

## 3. 模式分析与参考实现（systematic-debugging Phase 2）

### 3.1 正确模式

将 fire-and-forget 异步 forEach 改为 `await Promise.all(...)`，保证所有子查询完成后再调用 `setRecordItems`：

```js
const itemsMap = {};
await Promise.all(data.map(async (r) => {
  const rows = await window.api.db.query(...);
  itemsMap[r.id] = rows;
}));
setRecordItems(itemsMap);
```

`Promise.all` 内部逐个 await 所有 Promise，串行/并行执行均可控——只要最后一个 Promise 解析，才继续往下走 `setRecordItems`。

### 3.2 已工作的参考（Bug D 修复后）

`ShipmentsTab.jsx` 应用同一模式后，已通过 `scenario-4.3` 测试。

---

## 4. 假设与最小可复现测试（systematic-debugging Phase 3）

### 4.1 假设

> 将 `data.forEach(async (r) => { ... })` 改为 `await Promise.all(data.map(async (r) => { ... }))` 后，`setRecordItems` 仅在所有 `installation_items` 查询返回后才调用，从而 `recordItems[r.id]` 必为已填充数组，卡片明细行正常渲染。

### 4.2 最小失败测试（TDD red）

新增 `scenario-5.1.test.jsx` 用例「已有安装卡片时，明细行（A设备 × 5）必须显示」：

- mock `installation_items` 查询延迟 50ms 返回（含 name="A设备"、quantity=5 的 1 条记录），放大竞态问题；
- 渲染组件后，断言 `screen.getByText(/A设备\s*×\s*5/)` 在 DOM 中存在。

**修复前运行结果**（红色）：
```
FAIL src/__tests__/scenario-5.1.test.jsx
Tests: 1 failed, 3 passed, 4 total
```
DOM 显示 `<div style="font-size: 13px; ..."></div>` 为空。

**修复后运行结果**（绿色）：
```
PASS src/__tests__/scenario-5.1.test.jsx
Tests: 4 passed, 4 total
```

---

## 5. 实施（systematic-debugging Phase 4）

### 5.1 修改文件

`renderer/components/InstallationsTab.jsx`（仅修改 `loadData` 中循环部分）：

```diff
     const itemsMap = {};
-    data.forEach(async (r) => {
+    await Promise.all(data.map(async (r) => {
       const rows = await window.api.db.query(
         `SELECT ii.*, ci.name, ci.spec, ci.unit FROM installation_items ii
          JOIN contract_items ci ON ii.item_id = ci.id
          WHERE ii.installation_id = ?`, [r.id]
       );
       itemsMap[r.id] = rows;
-    });
+    }));
     setRecordItems(itemsMap);
```

### 5.2 测试结果

#### 5.2.1 针对性测试

```
npx jest src/__tests__/scenario-5.1.test.jsx
Tests: 4 passed, 4 total
```

#### 5.2.2 全量回归测试

```
npx jest
Test Suites: 48 passed, 48 total
Tests:       313 passed, 313 total
```

无回归。Bug D（`ShipmentsTab` 同一模式修复）与本修复相互独立，互不影响。

---

## 6. 修复后行为

- 进入「安装记录」Tab，已有安装记录时，卡片 body 显示明细行：
  ```
  2026-06-15
  A设备 × 5 (1号楼)
  [待确认]  [📋 客户确认并上传PDF]  [删除]
  ```
- 多条记录的并发查询通过 `Promise.all` 并行发起，整体加载时间与原 `forEach` 相当或略优。
- 不影响「记录安装」流程（`handleSave` 中的 forEach 是 INSERT，与本 loadData 路径独立）。

---

## 7. 教训与防范

- `forEach(async ...)` 是 JavaScript 异步编程中常见的陷阱。code review 时应明确禁止该模式。
- 推荐改用 `await Promise.all(arr.map(async ...))`（并发）或 `for ... of` + `await`（串行）。
- 本次修复范围仅 `InstallationsTab.jsx`（按用户要求只修一个文件）。`ShipmentsTab.jsx` 的同类问题由 Bug D 修复承担。

---

## 8. 产出文件

- 修复：`renderer/components/InstallationsTab.jsx`（loadData 函数）
- 新增测试：`src/__tests__/scenario-5.1.test.jsx`（Bug E 验证用例）
- 报告：`docs/fix-reports/bug-E-fix-report.md`（本文件）