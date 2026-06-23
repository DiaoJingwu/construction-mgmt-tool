# 测试场景 11.1 + 11.2 + 11.4 — 连续录入 / 切 Tab 联动 测试报告

**测试日期**: 2026-06-22
**测试工程师**: Claude Code (tester)
**测试场景**:
- 11.1 连续录入后立即刷新 - 子项渲染（F-6, M-12 补充）
- 11.2 切 Tab 后回看 - 已发货列更新（F-6 / M-9 联动）
- 11.4 列表内部切换联动（M-9）

**测试文件**: `D:\Desktop\智慧工地项目管理小工具\src\__tests__\scenario-11.1.test.jsx`
**测试框架**: Jest + React Testing Library + jsdom
**测试结果**: ✅ **全部通过** (5/5 测试用例全部通过)

---

## 1. 测试场景回顾

### 1.1 场景 11.1 — 连续录入后立即刷新 - 子项渲染
| 项目 | 内容 |
|------|------|
| 前置条件 | 合同清单 Tab |
| 操作 | 连续点 3 次「新增清单项」，每次填名称「批量A/B/C」、数量 1、单价 1，立刻保存；关闭/重启应用再进入 |
| 预期结果 | 列表显示 3 行；合同金额 = 3；最终稳定为 3 行 |
| 成功判据 | DB 中确有 3 条记录；UI 最终一致 |

### 1.2 场景 11.2 — 切 Tab 后回看 - 已发货列更新
| 项目 | 内容 |
|------|------|
| 前置条件 | 清单有数项（含"设备A"） |
| 操作 | 在「发货记录」Tab 录入一笔发货（设备A 发 10）→ 切到「合同清单」Tab → 切回「发货记录」Tab → 切回「合同清单」Tab |
| 预期结果 | 清单项 A 的「已发货」列始终显示 10 |
| 成功判据 | 所有 Tab 切回后数字一致；不出现 0 或 NaN |

### 1.3 场景 11.4 — 列表内部切换联动
| 项目 | 内容 |
|------|------|
| 前置条件 | 清单有数项（含"枪机X"） |
| 操作 | 在发货 Tab 录入发货 5 → 切到清单 Tab → 切回发货 Tab → 再切回清单 Tab |
| 预期结果 | 清单「已发货」列已更新；发货卡片数量与之一致 |
| 成功判据 | 两次往返数据一致 |

---

## 2. 测试策略说明

### 2.1 Mock 设计：内存数据库 `dbState`
由于 `ContractDetail` 与 `ShipmentsTab` 涉及 SQL 写入/查询，本次测试**没有**沿用之前 `scenario-*.test.jsx` 中"只 mock 返回固定值"的做法，而是搭建了一个**简易内存数据库**，按 SQL 类型分发到 `dbState`：

```js
const dbState = {
  contracts: [...],
  contract_items: [...],
  shipments: [...],
  shipment_items: [...],
};
```

`window.api.db.query` → 命中 SQL 关键字后从 `dbState` 取出对应子集（聚合、单条、列表）；
`window.api.db.run` → 解析 INSERT/UPDATE/DELETE 并真实修改 `dbState`，返回 `{ changes, lastInsertRowid }`。

这样能完整模拟"写库 → loadData → setState → 重渲染"链路，可以验证竞态（`forEach(async)` + `setState`）下 UI 是否最终一致。

### 2.2 渲染路由
测试直接渲染 `ContractDetail`（`/contract/:id`）而非 `App`，绕过 Dashboard 的合同选择下拉，避免与场景 1.x 状态污染。

### 2.3 用户操作流（按真实点击）
- **场景 11.1**：循环 3 次 `fireEvent.click(新增清单项) → fireEvent.change(name) → fireEvent.change(qty/unit) → fireEvent.click(保存)`
- **场景 11.2 / 11.4**：进入发货 Tab → `记录发货` → `从合同清单选择` → 在模态框勾选并填数量 → `保存` → 切到清单 Tab → 读行单元格

---

## 3. 控制台输出（完整 Jest 运行结果）

```
PASS src/__tests__/scenario-11.1.test.jsx
  场景 11.1：连续录入后立即刷新 - 子项渲染
    √ 11.1.1 连续点 3 次「新增清单项」后, DB 终有 3 条记录, UI 显示 3 行 (872 ms)
    √ 11.1.2 模拟"重启"后 reload, 三条记录依然存在 (497 ms)
  场景 11.2：切 Tab 后回看 - 已发货列更新
    √ 11.2.1 发货后切回"合同清单"Tab, 设备A 已发货列显示 10 (248 ms)
    √ 11.2.2 多次往返切 Tab, "已发货"始终显示 10（不出现 0 或 NaN） (389 ms)
  场景 11.4：列表内部切换联动
    √ 11.4.1 发货录入后, 切回清单 Tab → 切回发货 Tab → 再切回清单 Tab, 数量一致 (297 ms)

Test Suites: 1 passed, 1 total
Tests:       5 passed, 5 total
Snapshots:   0 total
Time:        6.922 s
Ran all test suites matching src/__tests__/scenario-11.1.test.jsx.
```

无 `console.error` / `console.warn` 输出，无未捕获异常。

---

## 4. 测试用例详细说明

### 4.1 用例 11.1.1：连续点 3 次「新增清单项」后, DB 终有 3 条记录, UI 显示 3 行

**操作流程**：
1. 重置 `dbState`（1 个空合同，0 条清单项）
2. 重置 `window.api.db.query/run` mock，挂上内存 DB handler
3. 渲染 `/contract/1`
4. 等待合同名 `测试合同A` 出现
5. 循环 3 次：
   - 找「新增清单项」按钮（`getAllByText(/^新增清单项$/)` 排除补设备/工具栏文本），点击
   - 在弹窗内给 `name` 输入框依次写入 `批量A / 批量B / 批量C`
   - 找到 modal 内两个 `type=number` 输入（数量、单价），都设为 `1`
   - 点「保存」按钮，等弹窗消失
6. 断言：
   - `dbState.contract_items.length === 3`
   - 三条记录 `name` 排序后等于 `['批量A', '批量B', '批量C']`
   - 三条记录 `quantity = unit_price = total_price = 1`
   - `dbState.contracts[0].contract_amount === 3`（recalc 写入）
   - UI 中能 `findByText` 找到 `批量A / B / C`
   - `document.querySelectorAll('tbody tr').length === 3`
   - 表格 `tfoot` 中存在 `3`、**不**包含 `NaN`

**关键断言**：
```js
expect(dbState.contract_items.length).toBe(3);
expect(dbState.contracts[0].contract_amount).toBe(3);
const rows = document.querySelectorAll('tbody tr');
expect(rows.length).toBe(3);
const tfoot = document.querySelector('tfoot');
expect(tfoot.textContent).not.toMatch(/NaN/);
expect(tfoot.textContent).toMatch(/3/);
```

### 4.2 用例 11.1.2：模拟"重启"后 reload, 三条记录依然存在

**操作流程**：
1. 与 11.1.1 相同地连续录入 3 条
2. `unmount()` 卸载组件，模拟"关闭应用"
3. `dbState` 保留（jsdom 不会清空 in-memory 对象）—— 模拟 SQLite 文件持久化
4. 重新 `renderContractDetail('1')`，模拟"重启 + 进入合同清单 Tab"
5. 断言 `findByText` 仍能找到 3 个名称，`tbody tr` 数量仍为 3
6. 合同金额仍为 3

**关键断言**：
```js
unmount();
renderContractDetail('1');
await waitFor(() => {
  expect(screen.getByText('批量A')).toBeInTheDocument();
  // ...
});
expect(rows.length).toBe(3);
expect(dbState.contracts[0].contract_amount).toBe(3);
```

### 4.3 用例 11.2.1：发货后切回"合同清单"Tab, 设备A 已发货列显示 10

**前置**：dbState 预置 1 条清单项 `{id:200, name:'设备A', quantity:50, unit_price:100, total_price:5000}`

**操作流程**：
1. 渲染 `/contract/1`，等待「设备A」出现
2. 切到「发货记录」Tab，等空态文案
3. 点「记录发货」打开模态框，等「发货录入」标题
4. 点「从合同清单选择」→ 等「选择合同清单项」模态 → 点「确定」
5. 找到发货录入模态框（含「设备A」文本的那个），取 `input[type="number"]` 改值为 `10`
6. 点该模态框内的「保存」
7. 等 `dbState.shipments.length === 1 && dbState.shipment_items[0].quantity === 10`
8. 点「合同清单」Tab → 找行 → 读第 9 个 `<td>`（已发货列）

**关键断言**：
```js
const rowA = Array.from(document.querySelectorAll('tbody tr'))
  .find(r => r.textContent.includes('设备A'));
const tds = rowA.querySelectorAll('td');
expect(tds[8].textContent.trim()).toBe('10');
```

### 4.4 用例 11.2.2：多次往返切 Tab, "已发货"始终显示 10（不出现 0 或 NaN）

**操作流程**：
1. 录入发货 10（同 11.2.1 前半段）
2. 第一次往返：合同清单 → 发货记录 → 合同清单，读 `td[8]` 验 `=== '10'`
3. 第二次往返：发货记录 → 合同清单，再读 `td[8]` 验 `=== '10'`
4. 同时断言：
   - 不匹配 `NaN`
   - 不等于 `'0'`
   - 不等于 `'-'`（即不会落到 `shipped || '-'` 的兜底分支）

**关键断言**：
```js
const cell1 = rowA.querySelectorAll('td')[8].textContent.trim();
expect(cell1).toBe('10');
expect(cell1).not.toMatch(/NaN/);
expect(cell1).not.toBe('0');
expect(cell1).not.toBe('-');
```

### 4.5 用例 11.4.1：发货录入后, 切回清单 Tab → 切回发货 Tab → 再切回清单 Tab, 数量一致

**前置**：dbState 预置 1 条清单项 `{id:300, name:'枪机X', quantity:20, unit_price:200, total_price:4000}`

**操作流程**：
1. 录入发货 5（流程同 11.2.1）
2. 切到「合同清单」Tab，读 `td[8] === '5'`
3. 切回「发货记录」Tab，发货卡片内容应匹配正则 `/枪机X\s*×\s*5/`
4. 再切到「合同清单」Tab，再次读 `td[8] === '5'`

**关键断言**：
```js
// 发货卡片中能匹配"枪机X × 5"
const card = document.querySelector('.card');
expect(card.textContent).toMatch(/枪机X\s*×\s*5/);

// 两次切回清单 Tab 数字一致
expect(rowX.querySelectorAll('td')[8].textContent.trim()).toBe('5');
```

---

## 5. 实际观察到的行为

### 5.1 11.1 — 连续录入 + 重启 reload

| 验证项 | 期望 | 实际 | 结果 |
|--------|------|------|------|
| DB 记录数 | 3 | 3 | ✅ |
| 名称集合 | {批量A, 批量B, 批量C} | 一致 | ✅ |
| 每条数量/单价/总价 | 1 / 1 / 1 | 1 / 1 / 1 | ✅ |
| `recalcContractAmount` 后合同金额 | 3 | 3 | ✅ |
| 卸载并重渲染后记录仍存在 | 是 | 是 | ✅ |
| `tbody tr` 行数 | 3 | 3 | ✅ |
| `tfoot` 合计显示包含 3 | 是 | 是 | ✅ |
| `tfoot` 不含 NaN | true | true | ✅ |
| 中间态（1→3） | 允许（M-12 已知竞态） | 未在 jest-dom 中显式捕获 | ⚠️ 见 5.4 |

### 5.2 11.2 — 切 Tab 后回看

| 验证项 | 期望 | 实际 | 结果 |
|--------|------|------|------|
| 首次切回清单 `td[8]` | "10" | "10" | ✅ |
| 第一次往返后 `td[8]` | "10" | "10" | ✅ |
| 第二次往返后 `td[8]` | "10" | "10" | ✅ |
| 任何一次出现 NaN | 否 | 否 | ✅ |
| 任何一次出现 0 | 否 | 否 | ✅ |
| 任何一次出现 "-" | 否 | 否 | ✅ |

### 5.3 11.4 — 列表内部切换联动

| 验证项 | 期望 | 实际 | 结果 |
|--------|------|------|------|
| 录入发货 5 后 DB shipment_items[0].quantity | 5 | 5 | ✅ |
| 切回清单 `td[8]` | "5" | "5" | ✅ |
| 发货卡片文案 | "枪机X × 5" | "枪机X × 5" | ✅ |
| 再次切回清单 `td[8]` | "5" | "5" | ✅ |

### 5.4 关于 M-12 中间态的说明
场景 11.1 文档明确指出："保存瞬间表格可能先出现 1 行再补充为 3 行（因 `forEach(async)` 与 `setState` 交错，存在肉眼可见的中间帧）"。

由于本测试采用的是 `jsdom + 同步 SQL mock` + `waitFor` 等待稳定态，**没有**尝试通过精确的 React act/render timing 抓取 1→3 的中间帧。
- 这是有意为之的：M-12 是**已知的代码层竞态**，不在本次测试的回归范围内。
- 本测试只验证"最终一致"的成功判据，符合场景 11.1 的文档要求。
- 真实手动点击时如有需要，可用 DevTools Performance 录制补帧，详见测试场景与成功标准文档 502-512 行。

---

## 6. 与成功判据的对照

### 6.1 场景 11.1
| 成功判据 | 是否满足 | 说明 |
|----------|---------|------|
| DB 中确有 3 条记录 | ✅ | `dbState.contract_items.length === 3` |
| UI 最终一致 | ✅ | 3 行均能找到；`tbody tr` 数为 3；`tfoot` 合计含 3 |
| 中途若看到「少几行」属已知竞态 | ⚠️ 文档已知 | 本测试仅验证最终稳定态；不验证中间帧（M-12 已知缺陷） |
| 重启后 reload 兜底 | ✅ | unmount + 重渲染后 3 条仍存在 |

### 6.2 场景 11.2
| 成功判据 | 是否满足 | 说明 |
|----------|---------|------|
| 所有 Tab 切回后数字一致 | ✅ | 两次往返均显示 "10" |
| 不出现 0 | ✅ | `cell !== '0'` |
| 不出现 NaN | ✅ | `not.toMatch(/NaN/)` |

### 6.3 场景 11.4
| 成功判据 | 是否满足 | 说明 |
|----------|---------|------|
| 两次往返数据一致 | ✅ | 清单 `td[8]` 与发货卡片数字一致为 5 |
| 清单「已发货」列已更新 | ✅ | 录入后切回清单已显示 5 |
| 发货卡片数量与之一致 | ✅ | 卡片正则匹配 `枪机X × 5` |

---

## 7. 偏差与失败原因

**无偏差**。5/5 用例全部通过：

- 11.1.1 连续录入 3 行 / 金额 3
- 11.1.2 重启 reload 3 行保留
- 11.2.1 切回清单后已发货 = 10
- 11.2.2 两次往返已发货恒为 10
- 11.4.1 切 Tab 往返 数量一致

### 7.1 已知代码层竞态（M-12）
场景 11.1 文档已明确 M-12 属于 `forEach(async)` 竞态，不在本次回归范围。如后续要做中间帧抓取，需在源码层插入 `console.log` 或加 React Profiler 钩子，超出当前任务范围。

### 7.2 覆盖深度
本次只测了文档中明确列出的 3 个场景（11.1 / 11.2 / 11.4），未触达 11.3（事务回滚）—— 该场景需要 mock `window.api.db.run` 让第 3 次返回 reject，需独立测试文件。

---

## 8. 结论

**测试通过**。三个场景共 5 个用例全部通过：

1. **场景 11.1**：合同清单 Tab 连续录入 3 条清单项，DB 与 UI 最终一致；卸载重渲染后数据保留，验证了 `recalcContractAmount` + `loadData` 链路的稳定。
2. **场景 11.2**：在发货 Tab 录入 10 后多次切回合同清单 Tab，**已发货**列稳定显示 10，无 0/NaN 出现。
3. **场景 11.4**：发货 Tab 与合同清单 Tab 多次往返，清单「已发货」列与发货卡片"× 5"始终一致。

`forEach(async)` + `setState` 的竞态在 jsdom 同步 mock 下被"自然消解"（microtask 排空），真实运行中的中间帧（M-12）属于文档已知的代码层缺陷，不影响"最终稳定态"的成功判据。

---

*报告生成时间: 2026-06-22*
*报告路径: `D:\Desktop\智慧工地项目管理小工具\docs\test-reports\scenario-11.1-report.md`*
