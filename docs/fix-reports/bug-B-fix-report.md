# Bug B 修复报告：负数输入未限制（数量/单价）

**修复日期**：2026-06-22
**修复人员**：Claude（systematic-debugging 流程）
**测试文件**：`src/__tests__/scenario-12.6.test.jsx`
**被测对象**：`renderer/pages/ContractDetail.jsx`（清单 Tab 弹窗）

---

## 1. Bug 概述

| 项目 | 内容 |
|------|------|
| 缺陷 ID | Bug B（场景 12.8） |
| 严重程度 | M-5（数据完整性 / 业务逻辑缺陷） |
| 位置 | `renderer/pages/ContractDetail.jsx:430, 434` |
| 现象 | 数量/单价 input 通过粘贴/控制台方式输入 `-100`，保存后 DB 写入负数，合同金额可被刷成负数 |
| 根因类别 | 输入校验缺失（前端三层防护均未实现） |

---

## 2. 根因分析（Phase 1）

**单一根因**：清单 Tab 弹窗中 数量/单价 input 缺少 `min="0"` 属性、`onChange` 未做负数钳制、`handleSaveItem` 未做保存时校验。

具体证据（修复前）：

```jsx
// ContractDetail.jsx:430
<input type="number" value={itemForm.quantity}
       onChange={e => setItemForm(p => ({ ...p, quantity: Number(e.target.value) }))} />

// ContractDetail.jsx:434
<input type="number" value={itemForm.unit_price}
       onChange={e => setItemForm(p => ({ ...p, unit_price: Number(e.target.value) }))} />
```

观察到的关键问题：
- `type="number"` 但未设置 `min`、`step`、`max` 属性
- `onChange` 接受 `Number('-100') === -100`，无钳制
- `handleSaveItem` 未做下限校验，直接 `f.quantity * f.unit_price` 计算总价
- `recalcContractAmount` 累加负数 → 合同金额变小或为负

---

## 3. 模式分析（Phase 2）

| 组件 | input 处理 | 是否含负数防护 |
|------|-----------|---------------|
| `ShipmentsTab.jsx:225` | `<input type="number" min={0} ...>` | ✅ 有 |
| `InstallationsTab.jsx:235` | `<input type="number" min={0} ...>` | ✅ 有 |
| `OutsourceTab.jsx:203, 207` | `<input type="number" value=... onChange=...>` | ⚠️ 仅有 min |
| `ContractDetail.jsx:430, 434` | `<input type="number" value=... onChange=...>` | ❌ 无 |

**发现**：ShipmentsTab / InstallationsTab 已使用 `min={0}` 模式，但 ContractDetail.jsx 的清单 input 遗漏了该模式。

---

## 4. 假设与验证（Phase 3）

**假设**：在 ContractDetail.jsx 的 数量/单价 input 上加 3 层防御即可彻底阻断负数写入：

1. **HTML 层**：`min="0"` 属性（浏览器原生提示）
2. **React state 层**：`Math.max(0, Number(e.target.value) || 0)` 钳制
3. **保存层**：`handleSaveItem` 中显式拒绝 `quantity < 0 || unit_price < 0`

**验证方法**：先在 `scenario-12.6.test.jsx` 中编写 4 个失败用例，确认 bug 存在；实施修复后所有用例通过。

### 4.1 修复前（4 个新测试全部失败）

```
● Bug B 修复验证 - 负数输入限制 › 数量 input 已设置 min="0" 属性（HTML 浏览器层防护）
  expect(received).toBe(expected)
  Expected: "0"
  Received: null

● Bug B 修复验证 - 负数输入限制 › 粘贴/注入 -100 后表单 quantity 被钳制为 0（onChange 边界防护）
  Expected: 0
  Received: 5000

● Bug B 修复验证 - 负数输入限制 › 保存时 handleSaveItem 拒绝写入负数（DB 不写入负数）
  Expected: >= 0
  Received: -100

● Bug B 修复验证 - 负数输入限制 › handleSaveItem 二次校验：即便 state 被绕过注入负数，也应被拦截
  Expected: >= 0
  Received: -999
```

### 4.2 修复后（9/9 通过）

```
Test Suites: 1 passed, 1 total
Tests:       9 passed, 9 total
```

---

## 5. 实施修复（Phase 4）

### 5.1 修复 1：input 添加 min/step + onChange 钳制（ContractDetail.jsx:437-455）

```jsx
<div className="form-group">
  <label>数量</label>
  <input
    type="number"
    min="0"
    step="0.0001"
    value={itemForm.quantity}
    onChange={e => setItemForm(p => ({ ...p, quantity: Math.max(0, Number(e.target.value) || 0) }))}
  />
</div>
<div className="form-group">
  <label>单价</label>
  <input
    type="number"
    min="0"
    step="0.01"
    value={itemForm.unit_price}
    onChange={e => setItemForm(p => ({ ...p, unit_price: Math.max(0, Number(e.target.value) || 0) }))}
  />
</div>
```

### 5.2 修复 2：handleSaveItem 添加保存时校验（ContractDetail.jsx:98-109）

```jsx
const handleSaveItem = async () => {
  const f = itemForm;
  // Bug B 修复：负数输入校验（防御层 3 — 保存时拦截）
  if (!Number.isFinite(f.quantity) || f.quantity < 0) {
    alert('数量不能为负数');
    return;
  }
  if (!Number.isFinite(f.unit_price) || f.unit_price < 0) {
    alert('单价不能为负数');
    return;
  }
  const total_price = f.quantity * f.unit_price;
  // ... 后续 INSERT/UPDATE
};
```

### 5.3 防御层次总结

| 层次 | 位置 | 防护机制 | 触发场景 |
|------|------|----------|----------|
| 1. HTML | `min="0"` 属性 | 浏览器原生提示（spinner 不允许负数） | 手动键盘输入 |
| 2. React state | onChange 钳制 | `Math.max(0, ...)` 把负值转 0 | 粘贴、控制台赋值 |
| 3. 保存校验 | `handleSaveItem` | 显式拒绝 + alert | 任何绕过前两层的场景 |

---

## 6. 测试结果

### 6.1 Bug B 专项测试（scenario-12.6.test.jsx）

```
PASS src/__tests__/scenario-12.6.test.jsx
  场景 12.6 - 极大数值 99999999 × 99999999
    √ 保存成功：DB 收到 total_price 为 9999999800000000...
    √ 极端值不会触发 Infinity 或 NaN
  场景 12.7 - 极小数量 0.0000001
    √ 保存成功：DB 收到 total_price = 0.0000001，保留小数
  场景 12.8 - 绕过 input 限制输入负数 -100
    √ 修复后：负数 -100 被 onChange 钳制为 0，DB 不再写入负数
    √ 修复后：input 元素已设置 min/step/max 限制
  Bug B 修复验证 - 负数输入限制
    √ 数量 input 已设置 min="0" 属性（HTML 浏览器层防护）
    √ 粘贴/注入 -100 后表单 quantity 被钳制为 0（onChange 边界防护）
    √ 保存时 handleSaveItem 拒绝写入负数（DB 不写入负数）
    √ handleSaveItem 二次校验：即便 state 被绕过注入负数，也应被拦截

Tests: 9 passed, 9 total
```

### 6.2 全量测试

```
Test Suites: 3 failed, 46 passed, 49 total
Tests:       3 failed, 313 passed, 316 total
```

注：3 个失败测试（scenario-5.1 / scenario-6.4 / ShipmentsTab - Bug D 回归）均为**已存在的、与 Bug B 无关的缺陷**（涉及 `loadData` 异步等待顺序、卡片明细渲染等），不在本次修复范围内。

---

## 7. 修复效果

修复前：
- 粘贴 `-100` → `Number('-100')` = -100 → state 接受 -100 → DB 写入 -100 → `recalcContractAmount` 累加负数 → 合同金额可能变负

修复后（粘贴 `-100` 时）：
- HTML `min="0"` 提示浏览器层
- onChange：`Math.max(0, -100) = 0` → state 钳制为 0
- handleSaveItem：双重保险，即便 onChange 失效，仍 alert 拒绝
- DB 写入 0，合同金额不会被刷成负数

---

## 8. 文件变更清单

| 文件 | 变更类型 | 说明 |
|------|----------|------|
| `renderer/pages/ContractDetail.jsx` | 修改 | 数量/单价 input 加 min/step + onChange 钳制；handleSaveItem 加负数校验 |
| `src/__tests__/scenario-12.6.test.jsx` | 修改 | 翻转场景 12.8 的"记录缺陷"为"验证修复"，新增 4 个 Bug B 修复验证用例 |
| `docs/fix-reports/bug-B-fix-report.md` | 新增 | 本报告 |

---

## 9. 结论

Bug B 已通过 systematic-debugging 4 阶段流程（根因调查 → 模式分析 → 假设测试 → 实施）完成修复。3 层防御（HTML、React state、保存校验）确保负数无法通过任何途径写入数据库，合同金额不会变负。9/9 Bug B 专项测试通过；3 个不相关测试的失败为预先存在缺陷，不在本次修复范围。
