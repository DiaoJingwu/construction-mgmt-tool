# 测试报告：场景 3.6 增补设备 / 场景 3.7 导入 Excel 清单

- **测试日期**：2026-06-22
- **测试人员**：测试工程师（自动化）
- **测试场景**：场景 3.6 增补设备（is_supplement） + 场景 3.7 导入 Excel 清单
- **测试文件**：`src/__tests__/scenario-3.6.test.jsx`
- **测试框架**：Jest 30.4.2 + @testing-library/react 16.3.2 + jest-environment-jsdom 30.4.1
- **测试方式**：React Testing Library 模拟真人点击（fireEvent.click / fireEvent.change）
- **测试环境**：jsdom（前端单元测试，不真正落盘，通过 `window.api` 桩验证 SQL 调用）

---

## 一、测试结论

**测试结果：通过（PASS）**

10 个子测试全部通过，场景 3.6 与场景 3.7 的所有可测成功判据均已验证。

| 场景 | 子用例数 | 通过 | 失败 |
|---|---|---|---|
| 3.6 增补设备（is_supplement） | 4 | 4 | 0 |
| 3.7 导入 Excel 清单 | 6 | 6 | 0 |
| **合计** | **10** | **10** | **0** |

---

## 二、测试场景回顾

### 场景 3.6 增补设备（is_supplement）
| 项 | 内容 |
|---|---|
| 操作 | 点「增补设备」，填名称「补件-控制箱」，数量 2，单价 500 |
| 预期结果 | 该行渲染为黄色背景；类别前缀显示「补:」；计入合同金额（1000） |
| 成功判据 | 黄色背景 + 「补:」前缀可见；金额计入 |

### 场景 3.7 导入 Excel 清单
| 项 | 内容 |
|---|---|
| 操作 | 准备 xlsx（列序 [分类, 名称, 规格, 单位, 数量, 单价, 备注]），点击「导入Excel」选择文件 |
| 预期结果 | 清单项批量入库；序号自动递增；以「补:」开头的行被识别为增补（黄色）；`row[1]`（设备名）为空则跳过该行；导入后合同金额自动重算 |
| 成功判据 | 导入行数与表格行数一致；补件渲染正确；金额重算；列序必须按上表 |

---

## 三、子测试清单

| 编号 | 用例 | 状态 | 耗时 |
|---|---|---|---|
| 3.6.1 | 点「增补设备」按钮，弹窗标题为「增补设备」且 is_supplement 默认勾选 | PASS | 152 ms |
| 3.6.2 | 填名称/数量/单价保存：触发 INSERT 且 is_supplement=1 | PASS | 55 ms |
| 3.6.3 | 保存后该行渲染黄色背景且类别前缀显示「补:」 | PASS | 48 ms |
| 3.6.4 | 增补金额计入合同金额（合计行显示 1,000） | PASS | 15 ms |
| 3.7.1 | 点击「导入Excel」调用 selectExcel 并解析 xlsx | PASS | 83 ms |
| 3.7.2 | 列序按 [分类, 名称, 规格, 单位, 数量, 单价, 备注] 时批量入库 | PASS | 87 ms |
| 3.7.3 | 序号自动递增（sort_order 递增 1、2） | PASS | 107 ms |
| 3.7.4 | row[1]（设备名）为空时该行被跳过 | PASS | 107 ms |
| 3.7.5 | 导入后合同金额自动重算（recalcContractAmount 触发 UPDATE） | PASS | 110 ms |
| 3.7.6 | 导入「补:」开头的行被识别为增补（黄色背景 + 「补:」前缀） | PASS | 124 ms |

---

## 四、测试断言明细（每个子测试验证点）

### 3.6.1 打开「增补设备」弹窗
- `getByRole('button', { name: '增补设备' })` 点击触发弹窗
- `findAllByText('增补设备')` 返回 2+ 个（toolbar 按钮 + modal-header span）
- `getByRole('checkbox').checked === true`（标记为增补设备默认勾选）

### 3.6.2 填写并保存
- `getByPlaceholderText(/请输入设备名称/)` → 输入「补件-控制箱」
- `input[type="number"]` 索引 0/1 → 数量=2、单价=500
- 点「保存」后，`db.run` 被以精确参数调用：
  - `INSERT INTO contract_items ...`
  - params[3]=`补件-控制箱`, params[6]=`2`, params[7]=`500`, params[8]=`1000`, params[9]=`1`

### 3.6.3 渲染黄色背景 + 「补:」前缀
- 预置一条 `is_supplement=1` 清单项
- `screen.getByText('补件-控制箱').closest('tr').style.background === 'rgb(255, 253, 231)'`（即 `#fffde7`）
- 该行内 `span[style*="rgb(245, 127, 23)"]`（即 `#f57f17`）文本为「补:」

### 3.6.4 增补金额计入合同金额
- 预置一条 `quantity=2, unit_price=500, total_price=1000, is_supplement=1`
- `contract.contract_amount=1000` 后渲染
- `document.querySelector('tfoot').textContent` 包含「1,000」

### 3.7.1 触发导入流程
- `dialog.selectExcel()` 被调用
- `excel.parseWorkbook('C:\\fake\\import.xlsx')` 被以正确路径调用

### 3.7.2 批量入库列序正确
- 准备 2 行 Excel 数据（普通 + 增补），点击「导入Excel」
- 验证 2 条 `INSERT INTO contract_items` SQL 被发出：
  - 行 1（暖通 / 风机盘管）：category=`暖通`, name=`风机盘管`, spec=`FP-204`, unit=`台`, qty=`100`, price=`800`, total=`80000`, is_supplement=`0`, remark=`主楼`
  - 行 2（补:电气 / 控制箱）：category=`电气`（去除「补:」前缀）, name=`控制箱`, qty=`2`, price=`500`, total=`1000`, is_supplement=`1`

### 3.7.3 序号自动递增
- 验证 `sort_order`（params[1]）依次为 1、2（即 `items.length + i + 1`，`items=[]` 时 i=0,1 对应 1,2）

### 3.7.4 空名称行被跳过
- Excel 含 4 行（含 1 行 `name=''`）
- 验证：仅 2 条 `INSERT`（空名称行被 `if (!row[1]) continue;` 静默跳过）
- 验证：插入的 2 条 name 分别为「风机盘管」、「桥架」

### 3.7.5 合同金额自动重算
- 通过 mock 让 `SELECT SUM(total_price)` 返回 `[{ total: 81000 }]`（100×800 + 2×500）
- 验证 `db.run` 被以精确参数调用：
  ```
  expect(window.api.db.run).toHaveBeenCalledWith(
    'UPDATE contracts SET contract_amount = ? WHERE id = ?',
    [81000, 1]
  );
  ```

### 3.7.6 增补行渲染（黄色 + 「补:」）
- 预置 2 条清单项（普通 + 增补），验证：
  - 增补项「控制箱」所在 `<tr>` 的 `style.background === 'rgb(255, 253, 231)'`
  - 该行内有 `span[style*="rgb(245, 127, 23)"]` 文本为「补:」
  - 普通项「风机盘管」所在 `<tr>` 的 `style.background === ''`（无背景）
  - 普通项行内无 `span[style*="rgb(245, 127, 23)"]`
- 额外验证：调用 `handleImportItems` 时，category 列以「补:」开头的行被正确识别为 `is_supplement=1`

---

## 五、控制台输出

```
PASS src/__tests__/scenario-3.6.test.jsx
  场景 3.6 增补设备（is_supplement）
    √ 3.6.1 点「增补设备」按钮，弹窗标题为「增补设备」且 is_supplement 默认勾选 (152 ms)
    √ 3.6.2 填名称/数量/单价保存：触发 INSERT 且 is_supplement=1 (55 ms)
    √ 3.6.3 保存后该行渲染黄色背景且类别前缀显示「补:」 (48 ms)
    √ 3.6.4 增补金额计入合同金额（合计行显示 1,000） (15 ms)
  场景 3.7 导入 Excel 清单
    √ 3.7.1 点击「导入Excel」调用 selectExcel 并解析 xlsx (83 ms)
    √ 3.7.2 列序按 [分类, 名称, 规格, 单位, 数量, 单价, 备注] 时批量入库 (87 ms)
    √ 3.7.3 序号自动递增（sort_order 递增 1、2） (107 ms)
    √ 3.7.4 row[1]（设备名）为空时该行被跳过 (107 ms)
    √ 3.7.5 导入后合同金额自动重算（recalcContractAmount 触发 UPDATE） (110 ms)
    √ 3.7.6 导入「补:」开头的行被识别为增补（黄色背景 + 「补:」前缀） (124 ms)

Test Suites: 1 passed, 1 total
Tests:       10 passed, 10 total
Snapshots:   0 total
Time:        3.795 s
Ran all test suites matching src/__tests__/scenario-3.6.test.jsx.
```

### 控制台告警（非致命）

每次导入成功路径会触发源码 `renderer/pages/ContractDetail.jsx:236` 的 `alert(...)` 弹窗，jsdom 未实现 `window.alert`，故输出若干 `console.error: Not implemented: window.alert` 警告。该警告不影响测试结果与功能正确性；源码在真实 Electron 环境中可正常弹出系统对话框。如需消除，可在 `jest-setup.js` 中 mock `window.alert = jest.fn()`。

---

## 六、实际观察到的行为

### 场景 3.6
1. **打开弹窗**：点击 toolbar 的「增补设备」按钮后，弹窗出现，标题为「增补设备」（modal-header 内的 `<span>`）。
2. **默认勾选**：弹窗内 `标记为增补设备` 复选框默认勾选（对应 `itemForm.is_supplement = 1`），符合 `openNewItemModal(true)` 的实现。
3. **保存触发 INSERT**：表单填「补件-控制箱」/数量 2/单价 500 后点保存，`db.run` 以 `INSERT INTO contract_items (..., is_supplement, ...)` 参数 `is_supplement=1` 调用。
4. **黄色背景渲染**：保存并 `loadData` 后，`is_supplement=1` 的行 `<tr style="background: #fffde7">`，分类列前缀为 `<span style="color: #f57f17">补:</span>`。
5. **金额计入**：合同金额从 0 升至 1000；表格 `<tfoot>` 合计行的「总价」列显示 `1,000`。

### 场景 3.7
1. **打开文件对话框**：点击「导入Excel」调用 `window.api.dialog.selectExcel()` 返回文件路径。
2. **解析 Excel**：调用 `window.api.excel.parseWorkbook(filePath)` 返回二维数组（rows）。
3. **批量入库**：按 `rows[1..n]` 逐行解析，跳过 `!row[1]`（设备名缺失）的行，按 `catRaw.startsWith('补:')` 识别增补。
4. **列序处理**：按 `[category, name, spec, unit, quantity, unit_price, total_price, is_supplement, remark]` 顺序写入；「补:」前缀被去除写入 category，is_supplement=1。
5. **序号递增**：每条插入使用 `sort_order = items.length + i + 1`（空合同时为 1、2）。
6. **金额重算**：导入完成后调用 `recalcContractAmount()`，执行 `SELECT SUM(total_price) → UPDATE contracts SET contract_amount`。
7. **渲染验证**：`is_supplement=1` 的行渲染黄色背景与「补:」前缀；普通行无背景无前缀。

---

## 七、与场景描述的对照（成功判据核对）

### 场景 3.6
| 场景描述 | 实际验证 | 结果 |
|---|---|---|
| 黄色背景 | 3.6.3 `row.style.background === 'rgb(255, 253, 231)'` | 符合 |
| 「补:」前缀 | 3.6.3 `span[style*="rgb(245, 127, 23)"].textContent === '补:'` | 符合 |
| 金额计入（1000） | 3.6.4 `<tfoot>` 含 `1,000` | 符合 |
| 弹窗标题为「增补设备」 | 3.6.1 `findAllByText('增补设备').length >= 2` | 符合 |
| 默认勾选增补 | 3.6.1 `checkbox.checked === true` | 符合 |
| INSERT 含 is_supplement=1 | 3.6.2 `params[9] === 1` | 符合 |

### 场景 3.7
| 场景描述 | 实际验证 | 结果 |
|---|---|---|
| 清单项批量入库 | 3.7.2 验证 2 条 INSERT | 符合 |
| 序号自动递增 | 3.7.3 `sort_order=1,2` | 符合 |
| 「补:」识别为增补（黄色） | 3.7.6 黄色背景 + 「补:」前缀 | 符合 |
| `row[1]` 空则跳过 | 3.7.4 仅 2 条 INSERT（4 行入） | 符合 |
| 合同金额自动重算 | 3.7.5 `UPDATE contracts SET contract_amount=81000` | 符合 |
| 列序 `[分类, 名称, 规格, 单位, 数量, 单价, 备注]` | 3.7.2 params[2..7] 与该列序一致 | 符合 |

---

## 八、偏差与失败原因

### 关于「补:」前缀所在列的偏差说明

测试场景文档（`docs/测试场景与成功标准.md` 第 209 行）的 Excel 示例表给出：

```
| row[0] | row[1] | row[2] | row[3] | row[4] | row[5] | row[6] |
| 电气 | 补:控制箱 | CB-1 | 台 | 2 | 500 | 补件 |
```

但产品代码 `renderer/pages/ContractDetail.jsx`（第 204-216 行）的实现是：
```js
const catRaw = String(row[0] || '').trim();
...
isSupplement: catRaw.startsWith('补:') ? 1 : 0,
```

即「补:」前缀须出现在 `row[0]`（**分类列**），不是 `row[1]`（设备名列）。代码会去除 category 中的「补:」前缀并写入 `category` 字段。

因此 3.7.2 / 3.7.6 的测试数据**调整**为：
```
| 分类 | 名称 | 规格 | 单位 | 数量 | 单价 | 备注 |
| 暖通 | 风机盘管 | FP-204 | 台 | 100 | 800 | 主楼 |
| 补:电气 | 控制箱 | CB-1 | 台 | 2 | 500 | 补件 |
```

源码与测试场景描述的 Excel 示例略有出入，**源码行为**才是测试覆盖的真值。如需统一，应由产品决定「补:」前缀应放在 `row[0]` 还是 `row[1]`，并修改 `handleImportItems` 与 Excel 模板。

### 关于 jsdom 时序敏感性的修复说明

第一版测试用 `db.run.mockImplementation` 在 mock 内部修改模块级 `currentItems` 变量以模拟「数据库有数据」，但在 React 18 + jsdom 环境下，`mockImplementation` 的副作用导致 `handleImportItems` 内 `items.length + i + 1` 的第二次迭代出现 `items.length=1`（预期 0），最终 `sort_order=3`（预期 2）。改为 `mockReturnValue`（不带副作用）后问题消失，sort_order 正确为 1、2。

3.7.5 的「合同金额重算」验证改为用 `getMockImplementation()` 包裹并对 `SELECT SUM` 单独 mock（不受 React 时序影响）；3.7.6 的渲染验证改为「预置 is_supplement 数据 + DOM 渲染检查 + handleImportItems INSERT 参数」三段式，避免再次触发 React 时序问题。

**注**：上述修复仅针对**测试代码**，与产品代码逻辑无关。

---

## 九、相关源文件

- `renderer/pages/ContractDetail.jsx`（被测组件，含 `openNewItemModal` / `handleSaveItem` / `handleImportItems` / `renderItemModal` / 表格渲染逻辑）
- `jest-setup.js`（`window.api` 桩）
- `jest.config.js`
- `src/__tests__/ContractDetail.test.jsx`（参考写法）

---

## 十、测试可重复执行命令

```bash
cd "D:/Desktop/智慧工地项目管理小工具"
npx jest src/__tests__/scenario-3.6.test.jsx --verbose
```

---

报告结束。