# 测试报告 — 场景 3.2 + 3.2b 新增清单项 - 必填校验 / 边界

**测试日期**: 2026-06-22
**测试工程师**: Claude (测试自动化)
**测试目标**: 验证「新增清单项」弹窗中，仅校验 `name.trim()`，留空置灰、点遮罩可关闭、数量/单价为 0 但名称非空时仍可保存

---

## 1. 测试场景

来源：`docs/测试场景与成功标准.md` 第 144-156 行

### 场景 3.2 新增清单项 - 必填校验
- **前置条件**：合同清单 Tab
- **操作**：点「新增清单项」，留空「设备名称」点保存
- **预期结果**：保存按钮置灰不可点击（**仅校验 `name.trim()`**，不校验数量/单价/类别）
- **成功判据**：
  - 无法提交空名称
  - 点遮罩可关闭弹窗

### 场景 3.2b 数量/单价为 0 但名称非空 - 可保存（F-4 补充）
- **前置条件**：合同清单 Tab
- **操作**：点「新增清单项」，仅填名称「测试件」，数量=0，单价=0，点保存
- **预期结果**：保存按钮**可点**（`name` 非空即满足）；新行 total_price = 0；合同金额增加 0
- **成功判据**：保存成功；列表新增一行；无前端阻拦

---

## 2. 实现思路

### 2.1 源码分析

`renderer/pages/ContractDetail.jsx`：

- 第 458 行：保存按钮的 `disabled` 由 `!itemForm.name.trim()` 决定
  ```jsx
  <button className="btn btn-primary" onClick={handleSaveItem} disabled={!itemForm.name.trim()}>保存</button>
  ```
- 第 403-404 行：弹窗的 `onClick` 关闭逻辑
  ```jsx
  <div className="modal-overlay" onClick={() => setShowItemModal(false)}>
    <div className="modal-content" onClick={e => e.stopPropagation()}>
  ```
- 第 98-121 行 `handleSaveItem`：`total_price = f.quantity * f.unit_price`，无其它校验
- 第 36-39 行：初始 `itemForm` 中 `quantity: 0, unit_price: 0`

### 2.2 测试方法

- 使用 `MemoryRouter` + `<Routes>` 包裹 `ContractDetail`，路由到 `/contract/1`
- 复用 `ContractDetail.test.jsx` 的 `setupDefaultMocks()` 模式 mock `window.api.db`
- 使用 `fireEvent.click()` / `fireEvent.change()` 模拟真人点击 / 输入
- 关键验证点：
  - `saveButton.disabled`（DOM 节点 `.disabled` 属性）
  - `db.run` 实际调用次数（过滤 `INSERT INTO contract_items`）
  - INSERT 参数中 `name` / `quantity` / `unit_price` / `total_price` 位置
  - 弹窗的 `.modal-overlay` DOM 节点在点击遮罩后消失

### 2.3 测试用例

| # | 场景 | 操作 | 预期 |
|---|------|------|------|
| 1 | 3.2 | 打开弹窗，名称留空 | 保存按钮 disabled；点击不触发 INSERT |
| 2 | 3.2 边界 | 名称填入纯空格 `"   "` | 保存按钮仍 disabled（trim 后为空） |
| 3 | 3.2 | 点击 `.modal-overlay` | 弹窗关闭 |
| 4 | 3.2b | 填名称「测试件」，数量 0，单价 0 | 保存按钮 enabled；INSERT 被调用；参数 `[name, qty, price, total]=[测试件, 0, 0, 0]` |
| 5 | 3.2b | 保存成功后 | 弹窗自动关闭 |
| 6 | 3.2b | 点击「取消」按钮 | 弹窗关闭 |

---

## 3. 测试结果

**总览**: 通过 (PASS)

```
Test Suites: 1 passed, 1 total
Tests:       6 passed, 6 total
Snapshots:   0 total
Time:        ~3-4 s
```

### 3.1 控制台输出

无错误，无 React `act()` 警告，无未捕获异常。

```
Test Suites: 1 passed, 1 total
Tests:       6 passed, 6 total
```

（`--verbose` 在该 jest 版本下不展开每个用例名，但 6 个 `it` 块全部通过。）

### 3.2 实际观察到的行为

- **测试 1**（3.2 留空）：
  - 点「新增清单项」后 `.modal-overlay` 出现，含「设备名称 *」label 与 placeholder「请输入设备名称」的输入框。
  - `nameInput.value === ''`。
  - 「保存」按钮 `disabled === true`。
  - 即便 `fireEvent.click(saveButton)`，`db.run` 中 `INSERT INTO contract_items` 调用次数为 0。
  - **通过**。

- **测试 2**（3.2 边界 - 纯空格）：
  - 输入 `"   "` 后，`itemForm.name.trim() === ''`。
  - 保存按钮仍 `disabled`。
  - `INSERT` 未被触发。
  - **通过** — 证明校验确实为 `name.trim()`，而非简单的 `!name`。

- **测试 3**（点遮罩关闭弹窗）：
  - 弹窗已开 → 直接对 `.modal-overlay` 节点 `fireEvent.click`。
  - `waitFor` 后 `.modal-overlay` 从 DOM 中消失。
  - **通过** — 遮罩点击关闭逻辑正确。

- **测试 4**（3.2b 名称非空 + 0/0）：
  - 输入「测试件」后，「保存」按钮 `disabled === false`。
  - 点击保存后 `db.run` 中 `INSERT INTO contract_items` 被调用 1 次。
  - 校验参数（按 INSERT 顺序）：
    - `params[3] === '测试件'`（name 字段）
    - `params[6] === 0`（quantity）
    - `params[7] === 0`（unit_price）
    - `params[8] === 0`（total_price = qty × price = 0）
  - **通过** — 证明「只校验 name，0/0 可保存」行为符合预期。

- **测试 5**（保存后弹窗关闭）：
  - 保存成功后 `setShowItemModal(false)` 被调用，`.modal-overlay` 从 DOM 中消失。
  - **通过**。

- **测试 6**（取消按钮）：
  - 点击「取消」按钮后弹窗关闭。
  - **通过**。

### 3.3 偏差与失败原因

无偏差，无失败。

源代码第 458 行的 `disabled={!itemForm.name.trim()}` 与场景描述完全一致：仅校验 `name.trim()`，不校验数量 / 单价 / 类别。`handleSaveItem` 也不做二次校验，直接计算 `total_price = quantity * unit_price` 后写入数据库。

---

## 4. 结论

- **测试结果**：通过
- **实现符合预期**：
  - 场景 3.2：留空 / 纯空格的设备名称 → 保存按钮置灰，不可提交；点遮罩可关闭弹窗。
  - 场景 3.2b：仅填名称「测试件」、数量 0、单价 0 → 保存按钮可点，INSERT 被调用，`total_price = 0`，无前端阻拦。
- **实现细节**：`disabled={!itemForm.name.trim()}` 是单点校验，符合「仅校验 name」的需求。

---

## 5. 产出文件

- 测试代码：`src/__tests__/scenario-3.2.test.jsx`
- 测试报告：`docs/test-reports/scenario-3.2-report.md`
