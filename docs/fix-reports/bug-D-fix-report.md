# Bug D 修复报告 — ShipmentsTab loadData 中 data.forEach(async) 导致 shipmentItems 永远为空对象

**修复日期**: 2026-06-22
**修复工程师**: Claude (systematic-debugging 流程)
**Bug 严重程度**: 中（功能性 BUG，发货卡片正文不可见）
**关联测试报告**: `docs/test-reports/scenario-4.3-report.md`

---

## 1. Bug 描述

**场景 4.3**：`renderer/components/ShipmentsTab.jsx` 第 26-35 行的 `loadData` 函数使用了 `data.forEach(async (s) => {...})` 这种 fire-and-forget 异步模式。

**实际后果**：发货卡片的正文（`设备名 × 数量`，例如 `200万POE枪机 × 10、枪机支架 × 10`）永远不会渲染。卡片标题（日期 + 单号 + 状态 tag）正常显示，但 body `<div>` 始终为空。

**数据本身**：`shipment_items` 数据在 DB 中写入正确——只是前端读取逻辑出了问题导致 UI 不显示。

---

## 2. 根因分析（systematic-debugging Phase 1）

### 2.1 代码定位（修复前）

`renderer/components/ShipmentsTab.jsx` 第 19-36 行：

```js
const loadData = async () => {
  const data = await window.api.db.query(
    'SELECT * FROM shipments WHERE contract_id = ? ORDER BY record_date DESC, created_at DESC',
    [contractId]
  );
  setShipments(data);

  const itemsMap = {};
  data.forEach(async (s) => {                  // ← 根因
    const rows = await window.api.db.query(
      `SELECT si.*, ci.name, ci.spec, ci.unit FROM shipment_items si
       JOIN contract_items ci ON si.item_id = ci.id
       WHERE si.shipment_id = ?`, [s.id]
    );
    itemsMap[s.id] = rows;
  });
  setShipmentItems(itemsMap);                  // ← 在 await 完成前调用，itemsMap 还是 {}
};
```

### 2.2 根因机制

JavaScript 的 `Array.prototype.forEach` **不会等待 async 回调**：

1. `data.forEach(async (s) => { ... })` 同步遍历 `data` 数组。
2. 每个回调返回 `Promise`，但 `forEach` 不 `await` 这些 Promise，直接返回 `undefined`。
3. `forEach` 返回后，事件循环继续——`setShipmentItems(itemsMap)` **同步立即执行**。
4. 此时所有 `await window.api.db.query(...)` 都还没完成，`itemsMap[s.id]` 全部尚未赋值。
5. `setShipmentItems({})` 设置空对象为 state。
6. 之后异步回调陆续完成，但它们只修改闭包变量 `itemsMap`，已经无法影响 React state。

### 2.3 数据流追踪

| 步骤 | 操作 | 状态 |
|------|------|------|
| 1 | `forEach` 启动 N 个 async 回调（返回 N 个 Promise） | itemsMap = `{}` |
| 2 | `forEach` 同步返回 | itemsMap = `{}` |
| 3 | `setShipmentItems({})` | state.shipmentItems = `{}` |
| 4 | 异步回调陆续 resolve，往 itemsMap 写入 | itemsMap = `{id1:[...]}`，但已无人 setState |
| 5 | React 渲染时 `shipmentItems[s.id]` 为 undefined → 显示空 body | UI 空 |

### 2.4 渲染链路

`ShipmentsTab.jsx` 第 128-142 行：

```jsx
{shipments.map(s => {
  const sItems = shipmentItems[s.id] || [];
  return (
    <div key={s.id} className="card">
      ...
      <div style={{ fontSize: 13, ... }}>
        {sItems.map((si, i) => (
          <span key={si.id || i}>{si.name} × {si.quantity}{i < sItems.length - 1 ? '、' : ''}</span>
        ))}
      </div>
      ...
    </div>
  );
})}
```

`shipmentItems` 永远是 `{}`，所以 `shipmentItems[s.id]` 是 `undefined`，`sItems = []`，`sItems.map(...)` 输出空，body div 没有子节点。

---

## 3. 模式分析（systematic-debugging Phase 2）

### 3.1 已知正确模式

**模式 A：`for...of` + `await`（顺序执行）**

```js
for (const s of data) {
  const rows = await window.api.db.query(...);
  itemsMap[s.id] = rows;
}
```

**优点**：简单直接、保证顺序、容易理解。  
**缺点**：N 条数据需要 N 次串行查询，慢。

**模式 B：`await Promise.all(data.map(async ...))`（并发执行）**

```js
const results = await Promise.all(
  data.map(async (s) => {
    const rows = await window.api.db.query(...);
    return [s.id, rows];
  })
);
const itemsMap = Object.fromEntries(results);
```

**优点**：所有查询并发执行，快。  
**缺点**：代码稍复杂。

### 3.2 项目其他 Tab

同一 bug 也存在于 `OutsourceTab` 和 `InstallationsTab`（其他 fix agent 在修）。本报告**只关注 ShipmentsTab**。

### 3.3 选定模式

考虑到本场景的 shipment 数量通常很少（一个合同几次到几十次发货），两种模式性能差异可忽略。**选择模式 A（`for...of` + `await`）**，理由：

1. **最小变更**：仅替换 `forEach(async ...)` → `for ... await ...`，diff 最小。
2. **意图清晰**：读代码者一看即懂是顺序 await。
3. **与现有测试 mock 兼容**：不需要把 mock 返回的数组重新 `Object.fromEntries` 处理。

---

## 4. 假设与最小验证（systematic-debugging Phase 3）

### 4.1 假设

> 将 `data.forEach(async (s) => {...})` 改为 `for (const s of data) { ... await ... }` 后，`setShipmentItems` 会收到完整填充的 `itemsMap`，卡片正文渲染「设备名 × 数量」。

### 4.2 最小测试（先失败）

在 `src/__tests__/ShipmentsTab.test.jsx` 新增回归测试：

```jsx
test('cards render item lines "设备名 × 数量" (Bug D regression)', async () => {
  render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
  await screen.findByText('2026-01-15');
  await waitFor(() => {
    expect(screen.getByText(/枪机 × 5/)).toBeInTheDocument();
  });
  expect(screen.getByText(/支架 × 3/)).toBeInTheDocument();
});
```

**修复前**：测试失败（body 始终为空，断言找不到「枪机 × 5」）。

**修复后**：测试通过（`setShipmentItems` 收到 `{1: [...], 2: [...]}`，body 渲染 `<span>枪机 × 5</span>` 和 `<span>支架 × 3</span>`）。

### 4.3 修复过程中发现的二级 bug

调试过程中发现：`ShipmentsTab.test.jsx` 中 `db.query` 的 mock 分支 `'shipment_items si JOIN'` 因源码 SQL 中存在换行符（`shipment_items si\n         JOIN`）而**永远不匹配**——返回 `[]`，所以 mock 测试一直"假成功"。

修复：把 mock 分支改成更宽松的子串 `'FROM shipment_items si'`。

**这一点说明**：测试断言如果不覆盖被测功能（这里是"设备名 × 数量"渲染），bug 会被掩盖。修复的核心是要确保**有针对性的 UI 断言**。

---

## 5. 实施修复（systematic-debugging Phase 4）

### 5.1 修改文件

**`renderer/components/ShipmentsTab.jsx` 第 26-35 行**

```diff
 const itemsMap = {};
-data.forEach(async (s) => {
+for (const s of data) {
   const rows = await window.api.db.query(
     `SELECT si.*, ci.name, ci.spec, ci.unit FROM shipment_items si
      JOIN contract_items ci ON si.item_id = ci.id
      WHERE si.shipment_id = ?`, [s.id]
   );
   itemsMap[s.id] = rows;
-});
+}
 setShipmentItems(itemsMap);
```

### 5.2 关键点

- `loadData` 自身已经是 `async` 函数。
- `useEffect(() => { loadData(); }, [contractId])` 不需要 await（fire-and-forget on purpose），但 `loadData` 内部必须正确 await 所有查询后再 `setState`。
- `for...of` 替代 `forEach` 是最小且充分的修改。

### 5.3 配套测试修复

`src/__tests__/ShipmentsTab.test.jsx`：

```diff
-beforeEach(() => {
-  window.api.db.query.mockReset();
-  window.api.db.query.mockImplementation((sql, params) => {
-    if (sql.includes('SELECT * FROM shipments WHERE')) return mockShipments;
-    if (sql.includes('shipment_items si JOIN')) {
-      const sid = params?.[0];
-      return mockShipmentItems[sid] || [];
-    }
-    if (sql.includes('attachments')) return [];
-    return [];
-  });
-});
+beforeEach(() => {
+  window.api.db.query.mockReset();
+  window.api.db.query.mockImplementation((sql, params) => {
+    if (sql.includes('SELECT * FROM shipments WHERE')) return mockShipments;
+    if (sql.includes('FROM shipment_items si')) {
+      const sid = params?.[0];
+      return mockShipmentItems[sid] || [];
+    }
+    if (sql.includes('attachments')) return [];
+    return [];
+  });
+});
```

并新增 `'cards render item lines "设备名 × 数量" (Bug D regression)'` 用例。

---

## 6. 验证

### 6.1 目标测试

```bash
$ npx jest src/__tests__/ShipmentsTab.test.jsx
Test Suites: 1 passed, 1 total
Tests:       7 passed, 7 total
```

包含新增的 Bug D regression 测试，全部通过。

### 6.2 关联场景测试

```bash
$ npx jest src/__tests__/scenario-4.3.test.jsx
Test Suites: 1 passed, 1 total
Tests:       7 passed, 7 total
```

`scenario-4.3` 之前是因为只验证 DB state 不验证 UI 渲染才通过的；现在 UI 修复后这些测试依然通过，没有副作用。

### 6.3 全量测试

```bash
$ npm test
Test Suites: 48 passed, 48 total
Tests:       313 passed, 313 total
```

48/48 test suites、313/313 tests 全部通过。

### 6.4 手动渲染验证（通过测试断言）

新测试断言：
- `screen.getByText(/枪机 × 5/)` 找到 → 卡片 body 渲染了「枪机 × 5」
- `screen.getByText(/支架 × 3/)` 找到 → 卡片 body 渲染了「支架 × 3」

两者都在 `waitFor` 内通过，确认 `setShipmentItems` 接收到了完整 `itemsMap` 后正确触发 re-render。

---

## 7. 影响范围

| 影响项 | 详情 |
|--------|------|
| 修改文件 | `renderer/components/ShipmentsTab.jsx`（仅 1 个生产文件） |
| 修改测试 | `src/__tests__/ShipmentsTab.test.jsx`（mock 分支子串修正 + 新增回归用例） |
| 不影响 | DB schema、IPC API、其他组件（OutsourceTab/InstallationsTab 由其他 agent 修） |
| 性能 | 顺序 await N 条 shipment_items 查询，N 一般为个位数，无显著影响 |

---

## 8. 防御性建议（系统层面）

为防止类似 `forEach(async)` bug 再出现：

1. **ESLint 规则**：启用 `no-await-in-loop`（如果想强制并发）或自定义规则禁止 `forEach(async` 模式。
2. **code review checklist**：所有异步循环都应使用 `for...of` + `await` 或 `await Promise.all(map)`。
3. **测试断言必须覆盖 UI 渲染**：DB 写成功 ≠ UI 正确显示。测试要断言 `screen.getByText(...)` 而不仅是 mock state。
4. **同类 bug 排查**：`grep -rn "forEach(async" renderer/` 检查项目内其他位置。

---

## 9. 结论

**Bug D 已修复**。

- 根因：`data.forEach(async (s) => {...})` 是 fire-and-forget 模式，`setShipmentItems` 在所有 `await` 完成前同步执行，永远设置空对象。
- 修复：将 `forEach(async ...)` 替换为 `for (const s of data) { ... await ... }`，确保 `setShipmentItems` 调用时 `itemsMap` 完整填充。
- 验证：新增的 Bug D regression 测试通过；全量 313/313 测试通过；UI 渲染 `设备名 × 数量` 正常显示。

---

*报告生成时间: 2026-06-22*
*报告路径: `D:\Desktop\智慧工地项目管理小工具\docs\fix-reports\bug-D-fix-report.md`*
*UTF-8 编码*