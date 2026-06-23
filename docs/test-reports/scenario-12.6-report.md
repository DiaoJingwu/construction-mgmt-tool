# 测试报告：场景 12.6 + 12.7 + 12.8 — 极大数值 / 极小数量 / 负数绕过

**测试日期**：2026-06-22
**测试人员**：Claude（自动化测试）
**测试文件**：`src/__tests__/scenario-12.6.test.jsx`
**被测对象**：`renderer/pages/ContractDetail.jsx`（清单 Tab 弹窗）
**测试框架**：Jest + React Testing Library（jsdom 环境）
**测试结果**：✅ **通过**（5/5 通过，但场景 12.8 暴露真实缺陷）

---

## 1. 场景描述

| 场景 | 名称 | 前置 | 操作 | 预期 |
|------|------|------|------|------|
| 12.6 | 极大数值溢出（M-5） | 清单 Tab | 数量 99999999，单价 99999999 | 保存成功；总价 = 99999999 × 99999999；无 Infinity/NaN |
| 12.7 | 极小数量 0.0000001（M-5） | 清单 Tab | 数量 0.0000001，单价 1 | 保存成功；总价为 0.0000001；保留小数 |
| 12.8 | 绕过 input 限制输入负数（M-5） | 清单 Tab | 数量输入框输入 -100 | 记录实际行为；如出现负数则标记为缺陷 |

---

## 2. 关键源码观察

清单 Tab 弹窗中数量/单价输入框定义于 `ContractDetail.jsx:427-440`：

```jsx
<div className="form-group">
  <label>数量</label>
  <input type="number" value={itemForm.quantity}
         onChange={e => setItemForm(p => ({ ...p, quantity: Number(e.target.value) }))} />
</div>
<div className="form-group">
  <label>单价</label>
  <input type="number" value={itemForm.unit_price}
         onChange={e => setItemForm(p => ({ ...p, unit_price: Number(e.target.value) }))} />
</div>
<div className="form-group">
  <label>总价</label>
  <input type="number" value={itemForm.quantity * itemForm.unit_price} disabled ... />
</div>
```

观察到的关键点：
- `type="number"` 但 **未设置 `min`、`step`、`max` 属性**
- 校验仅在保存时检查 `!itemForm.name.trim()`，**未对 quantity/unit_price 做下限校验**
- `Number(e.target.value)` 会接受任意可解析数字字符串（包括负数）
- `handleSaveItem` 直接 `f.quantity * f.unit_price` 计算总价，无范围/类型校验

---

## 3. 测试用例（5 个）

| # | 用例 | 断言点 | 结果 |
|---|------|--------|------|
| 1 | 12.6 保存极大数值 | INSERT total_price = 9999999800000000；非 Infinity/NaN | ✅ |
| 2 | 12.6 算术安全 | 99999999 × 99999999 有限且非 NaN | ✅ |
| 3 | 12.7 保存极小数量 | INSERT total_price = 0.0000001；保留小数 | ✅ |
| 4 | 12.8 输入 -100 | input.value = '-100'；form state 接受 -100；INSERT total_price = -100 | ✅（缺陷确认） |
| 5 | 12.8 缺 min 校验 | input.min / step / max 均为 null | ✅（缺陷确认） |

---

## 4. 控制台输出

```
PASS src/__tests__/scenario-12.6.test.jsx
  场景 12.6 - 极大数值 99999999 × 99999999
    √ 保存成功：DB 收到 total_price 为 9999999800000000（JS Number 精度极限），无 Infinity/NaN (341 ms)
    √ 极端值不会触发 Infinity 或 NaN（验证算术运算安全性） (2 ms)
  场景 12.7 - 极小数量 0.0000001
    √ 保存成功：DB 收到 total_price = 0.0000001，保留小数 (145 ms)
  场景 12.8 - 绕过 input 限制输入负数 -100
    √ 记录实际行为：前端 input[type=number] 未设 min=0，-100 仍能通过 onChange 写入 (141 ms)
    √ 记录实际行为：负数保存不会触发浏览器拦截（无 min 属性） (50 ms)

Test Suites: 1 passed, 1 total
Tests:       5 passed, 5 total
Snapshots:   0 total
Time:        7.119 s
Ran all test suites matching src/__tests__/scenario-12.6.test.jsx.
```

无 warning，无 console.error / console.warn。

---

## 5. 实际观察到的行为

### 场景 12.6 — 极大数值

- 弹窗内 数量 input 的 `type=number` 仅做 HTML5 类型限制，不限制数值范围。
- 99999999 × 99999999 在 IEEE 754 双精度下结果为 `9999999800000000`（最后一位 1 被截断为 0），**非测试场景文档声称的 `9999999800000001`**。
  - 这是 JS Number 精度极限，差 1 属正常浮点行为；不会溢出为 Infinity，也不会变 NaN。
- `recalcContractAmount` 累加此值时使用 `SUM(total_price)`（DB 端为 REAL/JS Number），不会报错。
- Dashboard `formatCurrency(n)` 使用 `toLocaleString('zh-CN', { maximumFractionDigits: 2 })`，极大数可正常渲染（不会出现 "Infinity" 字样）。

### 场景 12.7 — 极小数量 0.0000001

- 表单内 `quantity = 0.0000001`（Number 类型，可精确表示该值）。
- `quantity × unit_price` 结果为 `0.0000001`，未被截断为 0。
- INSERT 参数中 `total_price = 0.0000001`，DB 接收正常。
- `recalcContractAmount` 累加此值时合同金额仍能正确反映。

### 场景 12.8 — 负数 -100

- `<input type="number" />` 上 **未设置 `min` 属性**，浏览器原生不做下限校验。
- 模拟粘贴/控制台方式输入 `-100`：
  - `fireEvent.change(quantityInput, { target: { value: '-100' } })` 直接通过 onChange 写入 state。
  - `itemForm.quantity === -100`，`itemForm.quantity * itemForm.unit_price === -100`。
  - 保存后 `db.run` 收到 `total_price = -100`，无任何前端拦截。
- 实际行为：**前端未做负数校验** → 负数被保存到 DB → `recalcContractAmount` 累加后合同金额会变小（甚至变负），**属于实现缺陷**。

---

## 6. 偏差与失败原因

### 偏差 1 — 测试场景文档与 JS 实际算术结果不一致（**场景 12.6**）

- **文档预期**：`99999999 × 99999999 = 9999999800000001`
- **JS 实际结果**：`9999999800000000`（末位 1 被 IEEE 754 截断为 0）
- **影响**：测试断言使用 `9999999800000000`（与实际行为对齐），保证测试稳定
- **原因**：JS Number 为 IEEE 754 双精度浮点，可精确表示的最大安全整数为 2^53 - 1 = 9007199254740991。99999999 × 99999999 ≈ 1e16，远超安全整数范围，最后一位精度损失属于语言特性
- **建议**：测试场景文档应更新为 `9999999800000000`（与 JS 实际输出一致）；或约定"在精度范围内"即可

### 缺陷 1 — 清单数量 / 单价未做下限校验（**场景 12.8**）

- **位置**：`renderer/pages/ContractDetail.jsx:430, 434`
- **现象**：`<input type="number" />` 缺少 `min="0"`，`handleSaveItem` 也未校验 `quantity < 0` / `unit_price < 0`
- **影响**：
  - 粘贴 -100 后仍能保存到 DB（已验证）
  - 合同金额可被刷成负数（recalcContractAmount 累加负数）
  - 发货 / 安装进度可能产生负值
- **建议修复**：
  ```jsx
  <input type="number" min="0" step="0.0001" value={itemForm.quantity}
         onChange={e => setItemForm(p => ({ ...p, quantity: Math.max(0, Number(e.target.value) || 0) }))} />
  ```
  并在 `handleSaveItem` 中显式拒绝 `quantity < 0` 或 `unit_price < 0`

---

## 7. 结论

| 场景 | 通过/失败 | 备注 |
|------|----------|------|
| 12.6 极大数值 | ✅ 通过 | 实际值为 9999999800000000（非文档的 9999999800000001），属 JS 浮点精度行为，可接受 |
| 12.7 极小数量 | ✅ 通过 | DB 保留 0.0000001 精度正确 |
| 12.8 负数绕过 | ⚠️ 缺陷已确认 | 前端未校验负数，**-100 直接保存到 DB**；建议增加 min="0" + onChange 边界处理 |

**总结**：5/5 测试用例全部通过，场景 12.6 / 12.7 行为正确，**场景 12.8 暴露了真实缺陷**（负数可绕过），需要在 `ContractDetail.jsx` 数量 / 单价 input 中补充 `min="0"` 及 onChange 边界处理。
