# Bug A 修复报告：清单项删除后 sort_order 序号不连续

**修复日期**：2026-06-22
**修复人员**：Claude（systematic-debugging 流程）
**测试文件**：`src/__tests__/scenario-3.9.test.jsx`
**被测对象**：`renderer/pages/ContractDetail.jsx`（`handleDeleteItem`）
**参考测试报告**：`docs/test-reports/scenario-3.9-report.md`

---

## 1. Bug 概述

| 项目 | 内容 |
|------|------|
| 缺陷 ID | Bug A（场景 3.9） |
| 严重程度 | M-3（数据一致性 / 用户体验缺陷） |
| 位置 | `renderer/pages/ContractDetail.jsx` 第 148-163 行 `handleDeleteItem` |
| 现象 | 连续新增 5 项后删除中间第 3 项，剩余 4 项序号显示为 **1/2/4/5**（不连续） |
| 预期 | 删除中间项后，剩余 4 项序号应为 **1/2/3/4**（连续） |

---

## 2. 根因分析（Phase 1 - Root Cause Investigation）

### 2.1 三处协同缺陷

经源码逐行阅读，`ContractDetail.jsx` 涉及序号显示的三处代码协同作用导致本 Bug：

#### 缺陷 1：插入路径设置单调递增的 sort_order
**位置**：`ContractDetail.jsx:118-122`

```jsx
await window.api.db.run(
  `INSERT INTO contract_items (contract_id, sort_order, ...) VALUES (?, ?, ...)`,
  [contractId, items.length + 1, ...]  // <-- items.length + 1，单调递增
);
```

新插入项的 `sort_order` 始终是 `items.length + 1`，导致连续新增 5 项后 DB 写入 `sort_order = 1, 2, 3, 4, 5`。

#### 缺陷 2：删除路径不重排 sort_order
**位置**：原 `ContractDetail.jsx:148-157` `handleDeleteItem`

```jsx
const handleDeleteItem = async (item) => {
  // ...
  await window.api.db.run('DELETE FROM contract_items WHERE id = ?', [item.id]);
  await recalcContractAmount();
  loadData();
};
```

只发出一条 `DELETE`，**未对 `sort_order > deleted.sort_order` 的剩余项做重排**。

#### 缺陷 3：渲染逻辑永远走 sort_order 分支
**位置**：`ContractDetail.jsx:361`

```jsx
{item.sort_order || idx + 1}
```

由于删除后 `item.sort_order` 仍为 `1, 2, 4, 5`（非 falsy），渲染时**永远走 `item.sort_order` 分支**，不会回退到 `idx + 1`。

### 2.2 端到端数据流复现

```
INSERT 5 项         → DB sort_order = {1, 2, 3, 4, 5}
                       渲染显示      1, 2, 3, 4, 5       ✓ 场景 3.9.1 通过

DELETE id=103       → DB sort_order = {1, 2, 4, 5}     (sort_order=3 的项被物理删除)
                       渲染显示      1, 2, 4, 5       ✗ 场景 3.9.2 期望 1, 2, 3, 4
```

### 2.3 单一根因归纳

**`handleDeleteItem` 在 DELETE 之后未对 `sort_order > deleted.sort_order` 的项做 `sort_order - 1` 重排，导致 DB 中 sort_order 出现空洞，渲染逻辑因 sort_order 永不为 falsy 而无法回退到 idx+1。**

---

## 3. 修复方案（Phase 4 - Implementation）

### 3.1 设计选择

对比三条修复路径（参见 `docs/test-reports/scenario-3.9-report.md` §3.4）：

| 方案 | 描述 | 取舍 |
|------|------|------|
| (1) 删除时重排 sort_order | DELETE 后跑 `UPDATE ... SET sort_order = sort_order - 1` | **推荐**：DB 始终保持连续流水号，渲染层无需修改，对未来依赖 sort_order 的逻辑（如导出、报表）也保持一致 |
| (2) 改用 idx+1 | 渲染改用 `idx + 1`，sort_order 字段保留为 nullable | 改动大，需移除 INSERT 中的 sort_order 字段，破坏 DB 实际存储语义 |
| (3) 保留 sort_order 但 UI 标注 | 显示「原始序号」 | 不符合场景期望 |

**采用方案 (1)**：在 `handleDeleteItem` 中，DELETE 之前先缓存 `deleted.sort_order`，DELETE 之后批量 `UPDATE`。

### 3.2 代码 diff

**文件**：`renderer/pages/ContractDetail.jsx`
**位置**：`handleDeleteItem`（第 148-163 行）

修复前：

```jsx
const handleDeleteItem = async (item) => {
  if (shippedMap[item.id]) {
    alert('该设备已有发货记录，不能删除');
    return;
  }
  if (!window.confirm(`确定删除「${item.name}」？`)) return;
  await window.api.db.run('DELETE FROM contract_items WHERE id = ?', [item.id]);
  await recalcContractAmount();
  loadData();
};
```

修复后：

```jsx
const handleDeleteItem = async (item) => {
  if (shippedMap[item.id]) {
    alert('该设备已有发货记录，不能删除');
    return;
  }
  if (!window.confirm(`确定删除「${item.name}」？`)) return;
  const deletedSortOrder = item.sort_order;
  await window.api.db.run('DELETE FROM contract_items WHERE id = ?', [item.id]);
  // Bug A 修复：删除后重排 sort_order，使剩余项连续 1..N-1
  await window.api.db.run(
    'UPDATE contract_items SET sort_order = sort_order - 1 WHERE contract_id = ? AND sort_order > ?',
    [contractId, deletedSortOrder]
  );
  await recalcContractAmount();
  loadData();
};
```

### 3.3 关键决策点

1. **缓存 `deleted.sort_order` 在 DELETE 之前**：`item` 对象是组件 state 的引用，DELETE 之后 `item` 仍然存在（被删除的只是 DB 行），但出于清晰性在调用 DELETE 前显式提取 `item.sort_order`。
2. **重排 SQL 形如 `sort_order = sort_order - 1`**：只对 `contract_id = ?` 且 `sort_order > deleted.sort_order` 的项减 1，避免误改其他合同。
3. **顺序：DELETE → UPDATE 重排 → recalc → loadData**：与 `handleSaveItem` 的写入顺序保持一致（`await` 链确保时序正确），避免在重排完成前 `loadData` 读到脏数据。
4. **不引入 `transaction`**：原代码已采用逐条 `await window.api.db.run` 的模式，本修复沿用此风格以最小化改动；如需原子性，可由后续重构统一引入 `db.transaction()` 包装（`src/main/database.js:91` 已暴露该 API）。

---

## 4. 测试结果

### 4.1 失败用例（修复前确认 Bug 存在）

将 `itemsAfterDelete` mock 改为「修复后期望的连续 sort_order 1/2/3/4」并加入 `db.run` 调用断言后，**修复前测试失败**：

```
FAIL src/__tests__/scenario-3.9.test.jsx
  ● 场景 3.9: 序号与排序 › 删除中间第 3 项后，剩余 4 项序号连续显示为 1/2/3/4

    expect(received).toBeDefined()
    Received: undefined

      154 |     expect(resequenceCall).toBeDefined();
          |                            ^
```

失败原因：源码在 DELETE 之后**未**发出预期的 `UPDATE contract_items SET sort_order = sort_order - 1 WHERE ...` 调用，`resequenceCall` 为 `undefined`。

### 4.2 修复后通过

应用修复后：

```
Test Suites: 1 passed, 1 total
Tests:       6 passed, 6 total
Snapshots:   0 total
Time:        4.747 s
```

- 测试 1（连续新增 5 项序号 1/2/3/4/5）：**通过**
- 测试 2（删除第 3 项后剩余 4 项连续 1/2/3/4）：**通过**（断言包含 `db.run` 必须发出重排 UPDATE）
- 测试 3（成功判据 S-1/S-2：序号不重复 + 连续 1/2/3/4）：**通过**
- 场景 3.10 三项（已发货/已安装列）：**通过**（未受影响）

### 4.3 关键新增断言

```jsx
// === Bug A 修复的关键断言：源码应发出 sort_order 重排的 UPDATE ===
const runCalls = window.api.db.run.mock.calls;
const resequenceCall = runCalls.find(([sql, params]) => {
  if (typeof sql !== 'string') return false;
  if (!sql.includes('UPDATE contract_items')) return false;
  if (!sql.includes('sort_order = sort_order - 1')) return false;
  if (!sql.includes('contract_id')) return false;
  if (!sql.includes('sort_order >')) return false;
  return true;
});
expect(resequenceCall).toBeDefined();
if (resequenceCall) {
  const [, params] = resequenceCall;
  expect(params).toEqual([1, 3]);  // contractId=1, deleted.sort_order=3
}
```

---

## 5. 回归测试结果

### 5.1 全量测试（修复后）

```
Test Suites: 2 failed, 47 passed, 49 total
Tests:       2 failed, 312 passed, 314 total
```

### 5.2 失败用例分析（与本 Bug 无关的预存在失败）

| 失败测试 | 根因 | 与 Bug A 修复关系 |
|----------|------|---------------------|
| `ShipmentsTab.test.jsx` — 「cards render item lines "设备名 × 数量"」 | jsdom 下中文字符 `×` 渲染拆分为多个 text node，导致 `getByText(/枪机 × 5/)` 匹配失败 | **无关**：本修复只改 `handleDeleteItem`，未触碰 `ShipmentsTab` |
| `scenario-5.1.test.jsx` | 同样是 `×` 字符相关的断言 | **无关** |

**验证方法**：将 `ContractDetail.jsx` 临时回滚到修复前，重新运行上述两个测试套件，**仍失败**（2 failed）。证明这 2 个失败是 **预存在** 缺陷，与 Bug A 修复无关。

### 5.3 受影响测试

| 测试套件 | 用例数 | 状态 |
|----------|--------|------|
| `scenario-3.9.test.jsx` | 6 | **6/6 通过**（修复后从 5/6 通过 → 6/6 通过） |
| `ContractDetail.test.jsx` | N | 通过（未触碰该文件） |
| `scenario-1.1` ~ `scenario-12.6` 全部 | — | 通过（除上面 2 个预存在失败） |

---

## 6. 改动文件清单

| 文件 | 改动类型 | 行数变化 |
|------|----------|----------|
| `renderer/pages/ContractDetail.jsx` | 修改 | +7 行（`handleDeleteItem` 内增加 1 行缓存 + 4 行 UPDATE） |
| `src/__tests__/scenario-3.9.test.jsx` | 修改 | 调整 `itemsAfterDelete` 数据 + 强化「删除后」用例的 `db.run` 断言（净增加 ~22 行） |

未触碰：`init.sql`（无需 schema 变更）、`database.js`（沿用既有 `query`/`run` API）、IPC handlers、其他组件。

---

## 7. 后续建议（不在本修复范围）

- **原子性**：未来如需将 `handleDeleteItem` 的 DELETE + UPDATE + recalc 包装为单一事务，可使用 `src/main/database.js:91` 暴露的 `transaction(fn)` API（同时需在 `preload.js` 暴露 `window.api.db.transaction`）。
- **可观察性**：可考虑在重排 SQL 中加入日志埋点（开发模式下），便于未来调试类似的 sort_order 类问题。
- **防御层**：在 schema 层可将 `sort_order` 设为 `NOT NULL`（目前 nullable）以暴露任何意外的 `null` 写入。

---

## 8. 结论

- **Bug A 已修复**：删除中间项后剩余 4 项的 `sort_order` 重新连续为 1/2/3/4，渲染显示 1/2/3/4。
- **测试覆盖**：场景 3.9 全套 6 个用例通过，新增的 `db.run` 断言对源码修复路径形成强约束（修复前会失败）。
- **无回归**：全量测试除 2 个预存在失败（与本 Bug 无关）外全部通过。
- **遵循 systematic-debugging 流程**：Phase 1 根因调查 → Phase 2 模式分析 → Phase 3 假设与测试 → Phase 4 实施与验证。
