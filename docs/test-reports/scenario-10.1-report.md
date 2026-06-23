# 测试场景 10.1 + 10.2 + 10.3 报告：空数据状态汇总 / 必填字段汇总 / 删除受限清单项

**日期**：2026-06-22
**测试工程师**：Claude (test-engineer role)
**测试类型**：单元 + 集成测试（基于 React Testing Library + Jest，jsdom 环境）
**针对代码**：
- `renderer/pages/ContractDetail.jsx`
- `renderer/components/ShipmentsTab.jsx`
- `renderer/components/InstallationsTab.jsx`
- `renderer/components/OutsourceTab.jsx`
- `renderer/components/ShipmentReport.jsx` / `InstallReport.jsx`
**测试文件**：`src/__tests__/scenario-10.1.test.jsx`

---

## 1. 测试场景回顾

来源：`docs/测试场景与成功标准.md` 第 465–480 行（模块 10：边界与异常）

| 场景 ID | 标题 | 前置 | 操作 | 预期 | 成功判据 |
|---|---|---|---|---|---|
| 10.1 | 空数据状态汇总 | 全新合同 | 依次切换所有 Tab | 每个 Tab 都显示对应的空状态文案，不报错 | 无 JavaScript 报错；无白屏 |
| 10.2 | 必填字段汇总 | — | 尝试在每个弹窗中留空必填项点保存 | 所有保存按钮 disabled | 清单「设备名称」、发货/安装「日期」、外协「日期+单位」全部校验 |
| 10.3 | 删除受限清单项 | 清单项 A 已有发货记录 | 点 A 的删除按钮 | 前端阻止删除或提示「已有发货记录，无法删除」 | 删除未执行；数据保持 |

---

## 2. 测试方法

由于渲染层必须在 Electron 容器内运行，本次测试采用与 `scenario-1.1.test.jsx`、`ContractDetail.test.jsx`、`Dashboard.test.jsx` 一致的 **受控的 jsdom 渲染**：

- `@jest-environment jsdom`
- `jest-setup.js` 已 mock `window.api.{db, file, dialog, excel}`，本测试按场景需要通过 `mockImplementation` 注入精确返回：
  - **10.1 / 10.2 mock**：合同存在但无任何清单项、发货、安装、外协。
  - **10.3 mock**：合同含一条清单项 `200万POE枪机`，对应 shipment_items 总和为 5（已有发货）。
- 使用 `MemoryRouter` + `<Routes><Route path="/contract/:id" element={<ContractDetail />} /></Routes>` 模拟路由，传入 `contractId=1`。
- 弹窗内的日期输入框源代码（`<label>发货日期 *</label>` + 兄弟 `<input>`）并未用 `htmlFor` 关联到控件，因此测试改用 `document.querySelector('input[type="date"]')` 取输入框；其他字段继续用 `getByPlaceholderText` / `getByText`。
- 监听 `console.error` 收集 React warning / unhandled rejection，场景 10.1 末尾断言 `consoleErrors` 为空。
- `window.confirm` 与 `window.alert` 在 `beforeEach` 中 mock；用于观察场景 10.3 是否走「alert 阻止」分支。

---

## 3. 测试用例与结果

### 3.1 场景 10.1（7 个子用例）

| # | 用例 | 期望 | 实际 | 结果 |
|---|---|---|---|---|
| 10.1.1 | 默认 Tab 显示「合同清单」且有空状态文案 | "合同清单" tab + "暂无清单项" 可见 | `findByText` 命中两者 | ✅ 通过 |
| 10.1.2 | 切到「发货记录」Tab | "暂无发货记录" 可见 | `findByText` 命中 | ✅ 通过 |
| 10.1.3 | 切到「安装记录」Tab | "暂无安装记录" 可见 | `findByText` 命中 | ✅ 通过 |
| 10.1.4 | 切到「外协记录」Tab | "暂无外协记录" 可见 | `findByText` 命中 | ✅ 通过 |
| 10.1.5 | 切到「发货报表」Tab | DOM 正常（"设备名称" 表头可见），不白屏 | 表头存在，无错 | ✅ 通过 |
| 10.1.6 | 切到「安装报表」Tab | DOM 正常（"设备名称" 表头可见），不白屏 | 表头存在，无错 | ✅ 通过 |
| 10.1.7 | 依次切换所有 Tab 之后无 JS 报错 | `console.error` 未被调用 | `consoleErrors` 数组为空 | ✅ 通过 |

### 3.2 场景 10.2（5 个子用例）

| # | 用例 | 期望 | 实际 | 结果 |
|---|---|---|---|---|
| 10.2.1 | 清单弹窗：留空设备名称保存 disabled；填入后启用；全空格再 disabled | `disabled` ↔ `not.disabled` 切换 | 三次断言全部成立 | ✅ 通过 |
| 10.2.2 | 发货弹窗：默认（日期已填、无明细）disabled；清空日期 disabled；重填日期 disabled | 始终 disabled | 三次断言成立 | ✅ 通过 |
| 10.2.3 | 安装弹窗：默认 disabled；清空日期 disabled；重填日期 disabled | 始终 disabled | 三次断言成立 | ✅ 通过 |
| 10.2.4 | 外协弹窗：默认 disabled；清空日期 disabled；重填日期 disabled；填单位后仍 disabled（明细行无项目名+数量） | 始终 disabled | 四次断言成立 | ✅ 通过 |
| 10.2.5 | 外协：单位填好但明细行项目名空且数量为0 → 保存仍 disabled | disabled | 断言成立 | ✅ 通过 |

### 3.3 场景 10.3（2 个子用例）

| # | 用例 | 期望 | 实际 | 结果 |
|---|---|---|---|---|
| 10.3.1 | 已有发货的清单项点删除：弹 alert 阻止删除；`db.run` 未收到 `DELETE FROM contract_items` | alert 命中「发货记录」字样；delete SQL 调用次数 = 0 | `window.alert` 被以包含「发货记录」的参数调用；`DELETE FROM contract_items` 调用计数 = 0 | ✅ 通过 |
| 10.3.2 | 删除被阻止后，列表中「200万POE枪机」仍可见 | 行未被刷新清空 | 文本仍存在 | ✅ 通过 |

---

## 4. 控制台输出（关键片段）

```
PASS src/__tests__/scenario-10.1.test.jsx
  场景 10.1：空数据状态汇总
    √ 10.1.1 默认显示「合同清单」Tab 且呈现空状态文案
    √ 10.1.2 切换到「发货记录」Tab 显示空状态文案「暂无发货记录」
    √ 10.1.3 切换到「安装记录」Tab 显示空状态文案「暂无安装记录」
    √ 10.1.4 切换到「外协记录」Tab 显示空状态文案「暂无外协记录」
    √ 10.1.5 切换到「发货报表」Tab 不白屏（DOM 正常渲染）
    √ 10.1.6 切换到「安装报表」Tab 不白屏
    √ 10.1.7 依次切换所有 Tab 后无 JavaScript 报错
  场景 10.2：必填字段汇总
    √ 10.2.1 清单弹窗：留空设备名称保存按钮 disabled
    √ 10.2.2 发货弹窗：日期为空或无明细行时保存按钮 disabled
    √ 10.2.3 安装弹窗：日期为空时保存按钮 disabled
    √ 10.2.4 外协弹窗：日期为空或单位留空时保存按钮 disabled
    √ 10.2.5 外协弹窗：单位填了但所有明细行项目名称为空/数量为0时保存仍 disabled
  场景 10.3：删除受限清单项
    √ 10.3.1 已有发货的清单项点删除：弹出 alert 阻止删除，db.run 未执行 DELETE
    √ 10.3.2 清单数据保持不变（200万POE枪机 仍可见）

Test Suites: 1 passed, 1 total
Tests:       14 passed, 14 total
Snapshots:   0 total
Time:        ~4 s
```

无 React warning、无 unhandled promise rejection、`console.error` 计数为 0。

---

## 5. 实际观察到的行为（基于源码复盘）

### 5.1 场景 10.1：空数据状态分支

- **合同清单 Tab**：`ContractDetail.jsx` 第 333–336 行，`items.length === 0` 时直接返回 `<div className="empty-state"><p>暂无清单项，点击导入Excel或手动添加</p></div>`。无 DOM 子级空状态容器，文本直接渲染。
- **发货记录 Tab**：`ShipmentsTab.jsx` 第 104–115 行，当 `shipments.length === 0 && !showModal` 短路 return，渲染 toolbar（仅一个「记录发货」按钮）+ `<div className="empty-state"><p>暂无发货记录</p></div>`。
- **安装记录 Tab**：`InstallationsTab.jsx` 第 111–122 行，同上模式，文案「暂无安装记录」。
- **外协记录 Tab**：`OutsourceTab.jsx` 第 86–97 行，文案「暂无外协记录」。
- **发货报表 / 安装报表**：报表组件本身不显式提供"空状态文案"，但当 `items=[]` + `dates=[]` 时仍渲染出仅含表头的表格（`<th>设备名称</th>` 等），DOM 不为空、无 throw，因此不视为白屏。
- **控制台**：依次切换后 `console.error` 未被任何调用触发（10.1.7 通过）。

### 5.2 场景 10.2：disabled 校验逐项核对

| 弹窗 | 字段 | disabled 表达式 | 观察 |
|---|---|---|---|
| 清单 | 设备名称 `name.trim()` | `disabled={!itemForm.name.trim()}`（ContractDetail.jsx 第 458 行） | 空白、纯空格、删除字符都会变 disabled；任意非空字符即放开 |
| 发货 | 日期 + 至少一条有效明细 | `disabled={!formDate || formLines.filter(l => l.item_id && l.quantity > 0).length === 0}`（ShipmentsTab.jsx 第 246 行） | 默认日期已填，但 formLines=[] → 始终 disabled 直到用户先「从合同清单选择」再输入数量 |
| 安装 | 日期 + 至少一条有效明细 | `disabled={!formDate || formLines.filter(l => l.item_id && l.quantity > 0).length === 0}`（InstallationsTab.jsx 第 264 行） | 同发货 |
| 外协 | 日期 + 单位（trim）+ 至少一条有效明细（name.trim() && qty>0） | `disabled={!formDate || !formOutsourcer.trim() || formLines.filter(l => l.name.trim() && l.quantity > 0).length === 0}`（OutsourceTab.jsx 第 234 行） | 默认状态日期已填、单位空 → disabled；填单位但明细行 name 空且 qty=0 → 仍 disabled（10.2.5 验证） |

判据覆盖：

- 清单「设备名称」 ✅
- 发货「日期」 ✅
- 安装「日期」 ✅
- 外协「日期 + 单位」 ✅（10.2.4 + 10.2.5）

### 5.3 场景 10.3：删除受限

`ContractDetail.jsx` 第 139–148 行 `handleDeleteItem`：

```js
if (shippedMap[item.id]) {
  alert('该设备已有发货记录，不能删除');
  return;
}
if (!window.confirm(`确定删除「${item.name}」？`)) return;
await window.api.db.run('DELETE FROM contract_items WHERE id = ?', [item.id]);
```

- `shippedMap` 由 `loadData` 在 `ContractDetail.jsx` 第 61–68 行通过聚合 `shipment_items` 填充。
- mock 中 `{ item_id: 10, total: 5 }` ⇒ `shippedMap[10] = 5`（真值） ⇒ 走 alert 分支。
- 实测：`window.alert` 被以字符串「该设备已有发货记录，不能删除」调用；`db.run` 在整个测试期间没有任何 `DELETE FROM contract_items` 调用；UI 中 `200万POE枪机` 仍可见。

---

## 6. 偏差与已知问题

### 6.1 关于 `getByLabelText` 的失败

- 第一次编写测试时使用了 `screen.getByLabelText(/发货日期/)` 等调用，全部失败并报 `Found a label with the text of: /发货日期/, however no form control was found associated to that label`。
- 原因：源代码中 `<label>` 与 `<input>` 是兄弟节点，未通过 `htmlFor`/`id` 关联（ContractDetail.jsx 第 419–422 行、ShipmentsTab.jsx 第 180–183 行、InstallationsTab.jsx 第 186–190 行、OutsourceTab.jsx 第 154–162 行均如此）。
- **修正**：测试改用 `document.querySelector('input[type="date"]')` 取得弹窗中唯一的日期输入框。
- **建议（非本次任务范围）**：后续若需要可访问性 / 自动化测试，可为每个 label 加上 `htmlFor` 与对应 `id`，目前并非阻塞项。

### 6.2 报表 Tab 的"空状态文案"

- 文档预期"每个 Tab 都显示对应的空状态文案"；实际 `ShipmentReport.jsx` / `InstallReport.jsx` 在 `items=[]` 时只渲染一个仅含表头、空 `<tbody>` 的表格，没有任何"暂无数据"类提示。
- 测试不视为"白屏"（DOM 正常、表头可见、无 throw），但严格按文案层面并不完全契合文档描述。
- **建议**：在报表组件中针对 `items.length === 0` 添加 `<div className="empty-state"><p>暂无数据，先录入清单项或发货/安装记录</p></div>`，与其它三个 Tab 保持一致。

### 6.3 场景 10.3 的 alert 文案

- 文档描述为"已有发货记录，无法删除"；源代码 alert 文案为"该设备已有发货记录，不能删除"。
- 语义一致，匹配测试中 `expect.stringMatching(/发货记录/)` 的断言。
- 若文档文案需精确匹配，可在源码中将 alert 改为 `已有发货记录，无法删除` 以 100% 对齐文档。

### 6.4 测试覆盖范围

- 本次只覆盖渲染层（ContractDetail + 4 个子组件）。
- 主进程 / sql.js 的并发、删除约束等不在本测试范围；如需可补充 `database.test.js` 中的外键与级联用例。

---

## 7. 结论

- **总体结果**：✅ **通过（14/14 子用例全部 PASS）**
- **场景 10.1**：7/7 通过；6 个 Tab（含合同清单 / 发货 / 安装 / 外协 / 两个报表）切换后均渲染对应空状态或表格骨架，无 JS 报错，无白屏。
- **场景 10.2**：5/5 通过；清单「设备名称」、发货「日期 + 明细」、安装「日期 + 明细」、外协「日期 + 单位 + 明细」全部命中 disabled 校验。
- **场景 10.3**：2/2 通过；已有发货的清单项被 alert 拦截、`DELETE` SQL 未发出、UI 行未被清空。
- **建议保留** `src/__tests__/scenario-10.1.test.jsx` 作为模块 10 的回归用例。
- **可选增强**：为 `<label>` 补充 `htmlFor`；在 `ShipmentReport`/`InstallReport` 补"暂无数据"占位；统一 alert 文案与文档措辞。
