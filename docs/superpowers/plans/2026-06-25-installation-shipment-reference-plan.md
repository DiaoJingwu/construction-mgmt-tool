# 安装记录引用发货 — Implementation Plan

> **Spec:** `docs/superpowers/specs/2026-06-25-installation-shipment-reference-design.md`

**Goal:** 在安装录入表单中新增"引用发货记录"按钮，用户多选发货记录后自动汇总填入安装明细，默认安装数量 = 发货量总和，用户可手动修改。

**Architecture:** 纯前端 Renderer 改动，仅修改 `InstallationsTab.jsx`，无数据库变更、无 IPC 变更。

**Tech Stack:** React 18, sql.js, Jest + @testing-library/react

---

## File Structure

| File | Action | Responsibility |
|------|--------|----------------|
| `renderer/components/InstallationsTab.jsx` | Modify | 新增发货选择器 Modal、引用逻辑、按钮；修复现有 is_supplement 在 form table 中的渲染 |
| `src/__tests__/InstallationsTab.test.jsx` | Modify | 新增 test cases |
| `jest-setup.js` | Verify | 确认现有 mock 足够（无需改动） |

---

## Task 1: 修复现有 formLines table 的 supplement 渲染

**File:** `renderer/components/InstallationsTab.jsx`

当前 `renderModal()` 中的 formLines 表格和 `renderItemSelector().handleConfirm` 没有携带 `is_supplement` 字段，也没有渲染黄色背景和"补:"前缀。修复后引用发货和手动选择都能正确显示。

- [ ] **Step 1: renderItemSelector.handleConfirm 中携带 is_supplement**

在 `handleConfirm` 函数（第 493-516 行）的 `newLines` 映射中添加 `is_supplement: a.is_supplement`。

- [ ] **Step 2: formLines 表格渲染中显示 supplement 样式**

在 `renderModal()` 的 formLines 表格 `tbody`（第 440-470 行），给 `<tr>` 添加 `style={line.is_supplement ? { background: '#fffde7' } : undefined}`，并在 `<td>{line.name}</td>` 前添加 `{line.is_supplement ? <span style={{ color: '#f57f17' }}>补:</span> : null}`。

- [ ] **Step 3: npm test 验证现有测试通过**

---

## Task 2: 新增发货记录选择器 Modal

**File:** `renderer/components/InstallationsTab.jsx`

- [ ] **Step 1: 新增状态变量**

在组件顶部 useState 区域添加：
```js
const [showShipmentSelector, setShowShipmentSelector] = useState(false);
const [availableShipments, setAvailableShipments] = useState([]);
const [selectedShipmentIds, setSelectedShipmentIds] = useState({});
```

- [ ] **Step 2: 实现 openShipmentSelector()**

查询合同下全部发货记录及每条的 shipment_items 数量：
```sql
SELECT s.*, (SELECT COUNT(*) FROM shipment_items si WHERE si.shipment_id = s.id) as item_count
FROM shipments s WHERE s.contract_id = ? ORDER BY s.record_date DESC, s.created_at DESC
```
设置 `availableShipments`，清空 `selectedShipmentIds`，打开 Modal。

- [ ] **Step 3: 实现 handleConfirmShipmentSelect()**

1. 获取选中的 shipment IDs
2. 查询 shipment_items（带 contract_items 的 name/spec/unit/is_supplement）：
```sql
SELECT si.item_id, SUM(si.quantity) as total_shipped,
       ci.name, ci.spec, ci.unit, ci.is_supplement
FROM shipment_items si
JOIN contract_items ci ON si.item_id = ci.id
WHERE si.shipment_id IN (${placeholders})
GROUP BY si.item_id
```
3. 查询已安装量（沿用 openSelectItems 中的 SUM + GROUP BY，无 exclusion clause）和已发货总量
4. 构建 formLines 数组（替换现有），每条包含：item_id, name, spec, unit, shipped, installed, quantity (默认=total_shipped), position='', is_supplement
5. 关闭选择器，清空选中状态

- [ ] **Step 4: 实现 renderShipmentSelector() 组件**

沿用 `renderItemSelector` 的 Modal 结构：
- 表格列：checkbox | 发货日期 | 单号 | 货物项数
- 支持全选/取消全选（复用 `handleToggleAll` 模式）
- "确定"按钮在零选中时 disabled
- 取消时关闭 Modal + 清空选中，不修改 formLines

- [ ] **Step 5: 添加测试**

在 `src/__tests__/InstallationsTab.test.jsx` 添加：
- 新建安装时显示"引用发货记录"按钮
- 编辑安装时不显示该按钮
- 选择器列出了发货记录
- 选中发货后 formLines 被正确填充

---

## Task 3: 修改 renderModal 添加按钮

**File:** `renderer/components/InstallationsTab.jsx`

- [ ] **Step 1: 添加"引用发货记录"按钮**

在 `renderModal()` 中，在现有"从合同清单选择"按钮旁边添加：
```jsx
{!editingId && (
  <button className="btn btn-sm" onClick={openShipmentSelector}
    style={{ marginRight: 8 }}>引用发货记录</button>
)}
```

- [ ] **Step 2: 渲染发货选择器 Modal**

在 `showModal` 和 `showSelectItems` 的渲染之后添加：
```jsx
{showShipmentSelector && renderShipmentSelector()}
```

- [ ] **Step 3: npm test 全部通过**
