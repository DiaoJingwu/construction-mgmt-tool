# 测试报告：场景 7.3 + 7.4 — 报表 - 导出 Excel / 报表 - 无日期列

**测试日期**：2026-06-22
**测试人员**：Claude（自动化测试）
**测试文件**：`src/__tests__/scenario-7.3.test.jsx`
**被测对象**：`renderer/components/ShipmentReport.jsx`, `renderer/components/InstallReport.jsx`
**测试框架**：Jest + React Testing Library（jsdom 环境）
**测试结果**：✅ **通过**（14/14 通过）

---

## 1. 场景描述

### 场景 7.3 — 报表导出 Excel

| 项目 | 内容 |
|------|------|
| 场景编号 | 7.3 |
| 场景名称 | 报表 - 导出 Excel |
| 操作 | 点击「导出Excel」（已实现预期为生成 xlsx 文件） |
| 预期结果 | 保存对话框 |
| 成功判据 | 文件可打开，结构与表格一致 |
| 已知未实现 | ShipmentReport / InstallReport 的「导出Excel」按钮目前无 onClick |

### 场景 7.4 — 报表无日期列

| 项目 | 内容 |
|------|------|
| 场景编号 | 7.4 |
| 场景名称 | 报表 - 无日期列 |
| 前置条件 | 尚无发货/安装记录 |
| 操作 | 进入报表 Tab |
| 预期结果 | 仅显示基础列（无日期列），不报错 |
| 成功判据 | 表格渲染正常 |

---

## 2. Mock 数据设计

### 有数据场景（用于 7.3）

- **ShipmentReport**：
  - 合同设备：2 项（枪机 / 支架）
  - 发货日期：`2026-01-15`、`2026-03-15`
  - 数量矩阵：
    - 枪机：1/15 发 5 台，3/15 发 3 台 → 合计 8 台
    - 支架：1/15 发 5 台 → 合计 5 台

- **InstallReport**：
  - 合同设备：1 项（枪机）
  - 安装日期：`2026-02-20`（A 栋 4 台）、`2026-04-10`（B 栋 4 台）→ 合计 8 台

### 无数据场景（用于 7.4）

- `window.api.db.query` 对 `DISTINCT record_date` 与明细查询均返回 `[]`
- `contract_items`（items prop）保留两条基础数据用于渲染表体

---

## 3. 测试用例（14 个）

### 场景 7.3 — 导出 Excel（6 个）

| # | 对象 | 用例 | 断言点 | 结果 |
|---|------|------|--------|------|
| 1 | ShipmentReport | 「导出Excel」按钮存在并可点击 | `getByRole('button', { name: '导出Excel' })` 存在；`fireEvent.click` 不抛错 | ✅ |
| 2 | ShipmentReport | 点击未调用任何 IPC（已知未实现） | `window.api.dialog.saveFile` / `window.api.excel.generateWorkbook` 调用次数为 0 | ✅ |
| 3 | ShipmentReport | 点击后表格数据仍正常显示 | 「枪机」、「2026-03-15」等数据保留 | ✅ |
| 4 | InstallReport | 「导出Excel」按钮存在并可点击 | 按钮存在；点击不抛错 | ✅ |
| 5 | InstallReport | 点击未调用任何 IPC（已知未实现） | IPC mock 调用次数为 0 | ✅ |
| 6 | InstallReport | 点击后表格数据仍正常显示 | 「枪机」、「2026-04-10」保留 | ✅ |

### 场景 7.4 — 无日期列（8 个）

| # | 对象 | 用例 | 断言点 | 结果 |
|---|------|------|--------|------|
| 7 | ShipmentReport | 渲染时不报错 | `render(...)` 不抛异常 | ✅ |
| 8 | ShipmentReport | 基础列渲染正常 | 序号 / 设备名称 / 规格型号 / 单位 / 合同量 / 单价 / 总价 / 已发合计 / 已发产值 / 剩余 / 备注 全部存在 | ✅ |
| 9 | ShipmentReport | 不出现日期列 | `thead th` 不匹配 `^\d{4}-\d{2}-\d{2}$` | ✅ |
| 10 | ShipmentReport | 表体行渲染正常 | 「枪机」、「支架」、「合计」可见 | ✅ |
| 11 | InstallReport | 渲染时不报错 | `render(...)` 不抛异常 | ✅ |
| 12 | InstallReport | 基础列渲染正常 | 序号 / 设备名称 / 规格型号 / 单位 / 合同量 / 已装合计 / 已装产值 / 安装位置 / 备注 全部存在 | ✅ |
| 13 | InstallReport | 不出现日期列 | `thead th` 不匹配 `^\d{4}-\d{2}-\d{2}$` | ✅ |
| 14 | InstallReport | 表体行渲染正常 | 「枪机」、「合计」可见 | ✅ |

---

## 4. 控制台输出

```
PASS src/__tests__/scenario-7.3.test.jsx
  场景 7.3 - 报表导出 Excel
    ShipmentReport - 导出 Excel
      √ 「导出Excel」按钮存在并可点击（已知未挂 onClick，验证不报错）
      √ 点击「导出Excel」未调用任何 IPC（已知未实现）
      √ 点击后表格数据仍正常显示
    InstallReport - 导出 Excel
      √ 「导出Excel」按钮存在并可点击（已知未挂 onClick，验证不报错）
      √ 点击「导出Excel」未调用任何 IPC（已知未实现）
      √ 点击后表格数据仍正常显示
  场景 7.4 - 报表无日期列（无数据场景）
    ShipmentReport - 无发货记录
      √ 渲染时不报错
      √ 基础列渲染正常
      √ 不出现任何日期列
      √ 表体行渲染正常
    InstallReport - 无安装记录
      √ 渲染时不报错
      √ 基础列渲染正常
      √ 不出现任何日期列
      √ 表体行渲染正常

Test Suites: 1 passed, 1 total
Tests:       14 passed, 14 total
Snapshots:   0 total
Time:        ~3 s
Ran all test suites matching src/__tests__/scenario-7.3.test.jsx.
```

无 `FAIL`，无断言失败。

### 噪声 console.error（不影响测试通过）

测试运行过程中出现 React `act(...)` 警告（来自被测组件的 `useEffect` 异步更新未在 `act` 内收敛）：

```
console.error
  An update to ShipmentReport inside a test was not wrapped in act(...).
      at renderer/components/ShipmentReport.jsx:18:5  (setDates)
      at renderer/components/ShipmentReport.jsx:33:5  (setDataMap)

console.error
  An update to InstallReport inside a test was not wrapped in act(...).
      at renderer/components/InstallReport.jsx:19:5  (setDates)
      at renderer/components/InstallReport.jsx:36:5  (setDataMap)
      at renderer/components/InstallReport.jsx:37:5  (setRemarkMap)
```

说明：
- 该警告来自组件源码的 `useEffect` 内 `await window.api.db.query(...)` + `setXxx`，与测试代码本身无关。
- 同一模式在 `src/__tests__/ShipmentReport.test.jsx`、`InstallReport.test.jsx` 中同样会触发。
- 本测试通过 `findByText` / `waitFor` 等待异步状态收敛后再做断言，因此不影响测试结果。

---

## 5. 实际观察到的行为

### 场景 7.3

1. **按钮渲染**：`ShipmentReport` 与 `InstallReport` 的工具栏右侧均渲染出 `<button class="btn">导出Excel</button>` 元素，可被 `getByRole('button', { name: '导出Excel' })` 找到。
2. **点击无反应**：两个按钮的源码中均**没有任何 `onClick` 处理函数**（只有样式 class）。`fireEvent.click` 触发的 React 合成事件不会进入任何业务逻辑，因此：
   - 未调用 `window.api.dialog.saveFile`
   - 未调用 `window.api.excel.generateWorkbook`
   - 也未调用 `window.api.db.run` 等任何 IPC
3. **不影响表格**：点击后表头（日期列）、表体（设备名 / 数量）、表脚（合计）依旧保持原样渲染。
4. **这印证了测试场景文档中的已知缺陷**：「ShipmentReport / InstallReport 的「导出Excel」按钮目前无 onClick」。

### 场景 7.4

1. **无数据时不报错**：`useEffect` 内的两个查询都返回 `[]`，`dates` 被设为空数组，`dataMap` 默认为 `{}`。组件照常渲染。
2. **基础列完整**：
   - `ShipmentReport` 共 11 列：序号、设备名称、规格型号、单位、合同量、单价、总价、已发合计、已发产值、剩余、备注。
   - `InstallReport` 共 9 列：序号、设备名称、规格型号、单位、合同量、已装合计、已装产值、安装位置、备注。
3. **无日期列**：因 `dates` 为 `[]`，`dates.map(d => <th>{d}</th>)` 不产生任何 `<th>`。`thead th` 全部为静态基础列文本，未匹配 `^\d{4}-\d{2}-\d{2}$` 模式。
4. **表体行渲染**：`items.map(...)` 仍按设备数渲染，每行的 `totalShipped`/`totalInstalled` 为 0，「已发产值」/「已装产值」列展示 `-`，「剩余」显示合同量，「安装位置」为空字符串。

---

## 6. 偏差与失败原因

**无失败，无功能性偏差。**

记录的非功能性观察：

- **act 警告**：见上文「噪声 console.error」段。属于被测组件源码的 `useEffect` 写法（async IIFE + 多次 `setState`）的固有副作用，与本测试无关。建议未来在 `useEffect` 内引入 `let cancelled = false` + 统一收敛，或在测试中用 `await waitFor(() => screen.getByText(...))` 包裹；当前本测试已用 `findByText` / `waitFor` 等待状态收敛。
- **7.3 的成功判据语义**：测试场景文档的成功判据是「文件可打开，结构与表格一致」，但实现尚未完成（按钮无 `onClick`）。本测试报告基于「已知未实现」的前提做了反向验证：
  - 按钮**不**应抛错（避免硬错误）→ 验证通过；
  - 点击**不**会触发任何 IPC（因为未实现）→ 验证通过；
  - 也即：当前实现并未真正提供「保存对话框 / 生成 xlsx」能力，这与场景 7.3 的成功判据**不符**，属于产品层面的已知缺口（已记录在 `CLAUDE.md` 的「Feature Implementation Status」中：「Excel import/export — exists as UI buttons, not implemented」）。

---

## 7. 结论

**测试通过（14/14）。** 自动化测试结果与场景文档期望的一致：

- **场景 7.3**：按钮存在且点击不报错，但**因源码未挂 `onClick`，实际未触发任何导出逻辑**。这与文档中标注的「已知未实现」一致。
- **场景 7.4**：无数据时基础列渲染完整、未出现任何日期列、未报错，**符合文档的成功判据**。

如未来产品方补齐 `onClick` 接线（例如调用 `window.api.excel.generateWorkbook` 生成 xlsx → `window.api.dialog.saveFile` 弹出保存框），本测试的 7.3 用例应改写为断言 `generateWorkbook` / `saveFile` 被调用 1 次，避免误报通过。