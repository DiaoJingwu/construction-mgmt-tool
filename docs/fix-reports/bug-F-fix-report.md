# Bug F 修复报告

## 修复信息

- **Bug 编号**: Bug F
- **Bug 标题**: `OutsourceTab.jsx` `loadData` 函数使用 `data.forEach(async)` 模式导致 setOrderItems 触发空 map
- **修复文件**: `D:\Desktop\智慧工地项目管理小工具\renderer\components\OutsourceTab.jsx`
- **回归测试**: `D:\Desktop\智慧工地项目管理小工具\src\__tests__\scenario-6.4.test.jsx`
- **修复日期**: 2026-06-22
- **修复方式**: systematical-debugging 四阶段流程

---

## Phase 1 - 根因调查

### 1.1 现象

测试运行期间, React 抛出 `act()` 警告, 来源指向 `OutsourceTab.jsx` 第 28 行 (`setOrders(data)`) 和第 37 行 (`setOrderItems(itemsMap)`)。警告由 scenario-6.4 测试 (Bug F 关联) 与 scenario-5.1 / ShipmentsTab 测试场景在并发执行时复现。

### 1.2 原始代码

`renderer/components/OutsourceTab.jsx:23-38` (修复前):

```js
const loadData = async () => {
  const data = await window.api.db.query(
    'SELECT * FROM outsource_orders WHERE contract_id = ? ORDER BY order_date DESC, created_at DESC',
    [contractId]
  );
  setOrders(data);

  const itemsMap = {};
  data.forEach(async (o) => {
    const rows = await window.api.db.query(
      'SELECT * FROM outsource_items WHERE order_id = ?', [o.id]
    );
    itemsMap[o.id] = rows;
  });
  setOrderItems(itemsMap);
};
```

### 1.3 根因

`Array.prototype.forEach` 不会等待 `async` 回调函数。`data.forEach(async (o) => {...})` 启动 N 个 Promise, 但 `loadData` 同步立即执行下一行 `setOrderItems(itemsMap)`。此时:

- `itemsMap` 仍是空对象 `{}` (子项查询尚未 resolve)
- `setOrderItems({})` 立即把空 map 推入 React state
- 子项查询随后 resolve, 把 `rows` 写入 `itemsMap`, 但这是普通对象属性赋值, 不会触发 setState
- 因此 `orderItems[o.id]` 永远是 `undefined`, 卡片明细行 (`oItems.map(...)`) 永远渲染空数组
- 同时, 多个异步 `setState` 链在 React 19 严格 act 检查下触发警告

**结论**: `forEach(async)` 是 fire-and-forget 模式, 吞掉了所有子项查询结果, 并产生空 map 状态泄漏。功能上是**明细不显示**, 而不仅仅是警告。

---

## Phase 2 - 模式分析

### 2.1 同类文件对比

| 文件 | 修复前模式 | 修复后模式 |
|------|------------|------------|
| `ShipmentsTab.jsx` | `data.forEach(async (s) => {...})` | `for (const s of data) { await ... }` (已由其他 agent 修复) |
| `InstallationsTab.jsx` | `data.forEach(async (r) => {...})` | (尚未修复, 范围外) |
| `OutsourceTab.jsx` | `data.forEach(async (o) => {...})` | (本次修复) |

### 2.2 推荐模式

`Promise.all(data.map(async (o) => {...}))`:

- `Array.prototype.map` 返回的 Promise 数组可以被 `Promise.all` 聚合
- `await Promise.all(...)` 会一直等待所有子项查询 resolve 后再继续
- `itemsMap[o.id] = rows` 全部完成后, `setOrderItems(itemsMap)` 才会推入完整 map
- 所有 setState 都在同一个 microtask 链中, 不产生 race condition

---

## Phase 3 - 假设与最小测试

### 3.1 假设

将 `data.forEach(async ...)` 替换为 `await Promise.all(data.map(async ...))` 后:

1. `setOrderItems(itemsMap)` 会在所有子项查询 resolve 之后才执行 (传入完整 map)
2. 卡片明细行 (例如「枪机安装调试 × 10」) 会在初次渲染就出现
3. 不会出现 setState-after-unmount 警告

### 3.2 失败用例 (TDD)

在 `src/__tests__/scenario-6.4.test.jsx` 中新增 `Bug F 回归` describe 块, 包含一个端到端测试 `F.1 loadData 必须等待所有子项查询完成, 卡片明细应正常显示`。

测试用 `asyncDelay(value)` 包装所有 mock 返回值, 强制走真实 microtask 队列, 暴露 `forEach(async)` 的 race condition。

### 3.3 测试失败确认 (修复前)

```
FAIL src/__tests__/scenario-6.4.test.jsx
  ● Bug F 回归 - loadData 必须等待所有子项查询完成 › F.1 loadData 必须等待所有子项查询完成, 卡片明细应正常显示
    Unable to find an element with the text: /枪机安装调试/
    DOM: <div style="font-size: 13px; color: rgb(85, 85, 85);" />
    (卡片明细 div 为空, 证实 itemsMap 为空)
```

测试如预期失败, 且 DOM dump 清楚显示卡片明细 div 是空 `<div ...></div>`, 这是根因最直接的证据。

---

## Phase 4 - 实施修复

### 4.1 代码变更

`renderer/components/OutsourceTab.jsx` 第 30-37 行 (修复后):

```js
const itemsMap = {};
await Promise.all(data.map(async (o) => {
  const rows = await window.api.db.query(
    'SELECT * FROM outsource_items WHERE order_id = ?', [o.id]
  );
  itemsMap[o.id] = rows;
}));
setOrderItems(itemsMap);
```

**变更摘要**:
- `data.forEach(async (o) => {...})` → `await Promise.all(data.map(async (o) => {...}))`
- 闭包体不变 (`itemsMap[o.id] = rows`)
- `setOrderItems(itemsMap)` 仍保留在 await 之后, 行为与原意一致 (但现在传入的是完整 map)

### 4.2 修复验证

#### Bug F 回归测试

```
PASS src/__tests__/scenario-6.4.test.jsx
Tests: 5 passed, 5 total  (含新增的 F.1)
```

#### 完整测试套件

```
Test Suites: 49 passed, 49 total
Tests:       314 passed, 314 total
Snapshots:   0 total
Time:        14.337 s
```

包括:
- 原有的 4 个 scenario-6.4 / 6.5 测试 (类别下拉、A/B 删除) 全部通过
- 完整 `npm test` 套件 (49 个测试文件, 314 个用例) 全部通过
- ShipmentsTab / InstallationsTab 等其他组件的测试未受影响 (本次仅修改 OutsourceTab.jsx)

---

## 变更范围声明

- **修改文件**: 1 个 — `renderer/components/OutsourceTab.jsx`
- **修改行数**: 2 行 (1 行 `forEach` → `Promise.all`, 1 行添加 `await`)
- **新增测试**: 1 个 describe 块 + 1 个 test case (F.1)
- **未涉及**: `handleSave` 中相同的 `forEach(async)` 模式 (lines 55-61), 不在本次修复范围
- **未涉及**: `ShipmentsTab.jsx` / `InstallationsTab.jsx` 中同类 bug (范围限定为 OutsourceTab)

---

## 结论

Bug F 根因为 `Array.prototype.forEach` 不 await 内部 async 回调, 导致 `setOrderItems` 以空 map 推入 state, 子项查询结果被普通对象赋值吞掉, 卡片明细永远为空。

修复方案: 将 `data.forEach(async ...)` 改为 `await Promise.all(data.map(async ...))`, 确保所有子项查询完成后再调用 setState。

修复后 5/5 场景 6.4 测试通过, 314/314 全量测试通过, Bug F 闭环。
