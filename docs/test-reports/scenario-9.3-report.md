# 测试报告：场景 9.3 + 9.4 — 安装超额边界 / 切换合同 - 数据不串

**测试日期**：2026-06-22
**测试人员**：Claude（自动化测试）
**测试文件**：`src/__tests__/scenario-9.3.test.jsx`
**被测对象**：`renderer/components/InstallationsTab.jsx`、`renderer/pages/Dashboard.jsx`
**测试框架**：Jest + React Testing Library（jsdom 环境）
**测试结果**：✅ **通过**（8/8 通过）

---

## 1. 场景描述

### 场景 9.3 — 安装超额边界

| 项目 | 内容 |
|------|------|
| 场景编号 | 9.3 |
| 场景名称 | 安装超额边界 |
| 前置条件 | 清单 100，发货 100 |
| 操作 | 安装 100（恰好等于） |
| 预期结果 | 无「超出!」提示；正常保存 |
| 成功判据 | 等于发货量不报警 |

### 场景 9.4 — 切换合同 - 数据不串

| 项目 | 内容 |
|------|------|
| 场景编号 | 9.4 |
| 场景名称 | 切换合同 - 数据不串 |
| 前置条件 | 2 个合同各有数据 |
| 操作 | Dashboard 下拉切换 |
| 预期结果 | 所有统计、进度、列表完全刷新为另一个合同的数据 |
| 成功判据 | 无数据串号 |

---

## 2. Mock 数据设计

### 9.3（安装超额边界）

- 单个清单项：`id=1, name='摄像头', quantity=100, unit_price=100, total_price=10000`
- 发货聚合（SQL `shipment_items si ... SUM`）：返回 `[{ item_id: 1, total: 100 }]`（已发货 100）
- 安装聚合（SQL `installation_items ii ... SUM`）：返回 `[]`（已安装 0）
- `db.run` 默认 mock 为 `{ changes: 1, lastInsertRowid: 999 }`，便于在保存路径上观察是否真的写入

测试中输入「本次安装」数量时通过选择器确定唯一一个 `input[type="number"]` 字段（即「本次安装」数量框），触发 React state 更新，重新渲染「超出!」判断。

### 9.4（切换合同 - 数据不串）

- 两个合同：
  - `id=1, name='海怡英济项目', contract_amount=100000`
  - `id=2, name='云数据中心项目', contract_amount=80000`
- 合同 1 统计：发货 45,000 / 安装 25,000 / 外协 15,000；活动含 SH-001（发货）+ 安装记录
- 合同 2 统计：发货 72,000 / 安装 60,000 / 外协 8,000；活动含外协A单位 + SH-200（发货）
- `db.query` mock 通过 SQL 关键字 + 参数 `cid` 分发返回数据
- 关键 mock 顺序：`UNION ALL` 必须先于 `outsource_orders` 匹配（UNION ALL SQL 中包含 `outsource_orders` 关键字，避免被聚合查询分支误吞）

---

## 3. 测试用例（8 个）

| # | 场景 | 用例 | 断言点 | 结果 |
|---|------|------|--------|------|
| 1 | 9.3 | 安装 100（恰好等于已发货 100） | 不出现「超出!」；保存按钮可点；`INSERT INTO installations` 被调用 | ✅ |
| 2 | 9.3 | 安装 99 < 已发货 100 | 不出现「超出!」；保存按钮可点 | ✅ |
| 3 | 9.3 | 安装 101 > 已发货 100 | 出现「超出!」（边界对照） | ✅ |
| 4 | 9.3 | 已安装 50 + 本次 51 = 101 > 已发货 100 | 出现「超出!」（叠加报警边界对照） | ✅ |
| 5 | 9.4 | Dashboard 初始加载 | 显示合同1的统计（100,000 / 45,000 / 25,000 / 15,000）和 SH-001；合同2数据不出现 | ✅ |
| 6 | 9.4 | 切换下拉到合同2 | 合同2统计完全刷新（80,000 / 72,000 / 60,000 / 8,000）；合同1统计全部消失；最近动态只含合同2的 SH-200 / 外协A单位 | ✅ |
| 7 | 9.4 | 切换后进度条 | 发货进度显示 `72,000 / 80,000`（90%）、安装进度显示 `60,000 / 80,000`（75%），宽度基于新合同金额 | ✅ |
| 8 | 9.4 | 切换后下拉框 | 选中合同2（value=2）；「云数据中心项目」可见 | ✅ |

用例 1、2、5、6 直接对应场景描述中列出的 4 条成功判据；用例 3、4 为 9.3 的边界对照（确保「超出!」判断本身工作正常），用例 7、8 为 9.4 的辅助验证（进度条重算 + 下拉选中态）。

---

## 4. 控制台输出

```
PASS src/__tests__/scenario-9.3.test.jsx
  场景 9.3 - 安装超额边界（清单100已发货100，安装100恰好等于）
    √ 打开记录安装弹窗，选择合同清单项，输入数量=已发货=100，不显示「超出!」 (190 ms)
    √ 边界值：安装数量 99 < 已发货 100，也应不报警 (109 ms)
    √ 边界对照：安装数量 101 > 已发货 100，应显示「超出!」 (74 ms)
    √ 边界对照：已安装 50 + 本次 51 = 101 > 已发货 100，应显示「超出!」 (70 ms)
  场景 9.4 - Dashboard 下拉切换合同，所有数据完全刷新
    √ 初始显示合同1的统计数据 (89 ms)
    √ 切换下拉到合同2，统计数据完全刷新为合同2的 (46 ms)
    √ 切换合同后，进度条百分比基于新合同金额重算 (42 ms)
    √ 切换合同后，下拉框显示当前合同名 (44 ms)

Test Suites: 1 passed, 1 total
Tests:       8 passed, 8 total
Snapshots:   0 total
Time:        4.442 s
Ran all test suites matching src/__tests__/scenario-9.3.test.jsx.
```

无 warning，无 console.error / console.warn。

---

## 5. 实际观察到的行为

### 场景 9.3（安装超额边界）

1. **「超出!」判定逻辑**（`InstallationsTab.jsx:226`）：
   ```js
   const exceed = line.quantity + line.installed > line.shipped;
   ```
   - 输入「本次安装」= 100、已安装 = 0、已发货 = 100 → 100 + 0 = 100，`100 > 100` 为 false → 不渲染「超出!」span
   - 输入 99 → 99 + 0 = 99，`99 > 100` 为 false → 不渲染
   - 输入 101 → 101 + 0 = 101，`101 > 100` 为 true → 渲染「超出!」
   - 已安装 50 + 本次 51 = 101 → `101 > 100` 为 true → 渲染「超出!」
2. **保存按钮启用判定**（`InstallationsTab.jsx:264`）：
   ```js
   disabled={!formDate || formLines.filter(l => l.item_id && l.quantity > 0).length === 0}
   ```
   - 当 formLines 有 item_id 且 quantity > 0 时，保存按钮可点
   - 验证：边界值（quantity = 100）时，保存按钮非 disabled；点击后 `INSERT INTO installations` 被调用
3. **多模态弹窗叠加**：`记录安装` 打开主录入弹窗 → `从合同清单选择` 叠加打开选择器弹窗 → `确定` 关闭选择器回到主弹窗。主弹窗的「本次安装」`type="number"` 输入框被精确定位（DOM 中唯一的 number input）。
4. **保存路径无超额阻断**：源码中没有发现「超额则阻止保存」的逻辑（`handleSave` 仅校验 formDate 和 formLines 的 item_id + quantity > 0），与设计文档一致 — 「超出!」仅作前端 UI 提示。

### 场景 9.4（切换合同 - 数据不串）

1. **初始加载**：Dashboard 首次渲染时 `loadData()` 一次性查询 contracts + 4 个统计/活动查询并 `Promise.all` 并发执行；`selectedId` 通过 `useEffect(() => { if (selectedId) loadData(); }, [selectedId])` 在 selectedId 变化时重新加载。
2. **下拉切换路径**：`<select onChange={e => setSelectedId(Number(e.target.value))}>` 触发 selectedId 状态更新 → `useEffect` 监听到变化 → `loadData()` 重新查询并将 stats / recentActivity 替换为合同2的数据 → React 重渲染所有相关卡片。
3. **数据完全刷新验证**：
   - 合同1 统计（100,000 / 45,000 / 25,000 / 15,000）全部消失
   - 合同2 统计（80,000 / 72,000 / 60,000 / 8,000）全部出现
   - 合同1 活动（SH-001 / 2026-02-10）从最近动态消失
   - 合同2 活动（SH-200 / 外协A单位 / 2026-03-05）出现在最近动态
4. **进度条重算**（`Dashboard.jsx:255, 261`）：
   - 合同2 发货产值 72,000 / 合同金额 80,000 = 90% → 绿色进度条宽度 90%
   - 合同2 安装产值 60,000 / 合同金额 80,000 = 75% → 橙色进度条宽度 75%
   - 进度文本完整：「发货进度: 72,000 / 80,000」、「安装进度: 60,000 / 80,000」
5. **下拉选中态**：切换后 `<select>.value === '2'`，合同2 显示为当前选中项；合同1 / 合同2 两个 option 都存在于 DOM。
6. **mock 关键点**：`UNION ALL` mock 必须放在 `outsource_orders` 聚合查询 mock 之前，否则 `outsource_orders` 关键字会先匹配到聚合查询分支，导致最近动态查询被误返回为单条 `{ total: ... }` 对象而非活动数组。

---

## 6. 偏差与失败原因

无失败，无偏差。

实现过程中发现的两点（属于实现细节，非偏差）：

- **mock 顺序敏感性**：Dashboard 的活动查询 SQL 是
  ```
  SELECT 'shipment' as type, ... FROM shipments WHERE contract_id = ?
  UNION ALL SELECT 'installation' as type, ... FROM installations WHERE contract_id = ?
  UNION ALL SELECT 'outsource' as type, ... FROM outsource_orders WHERE contract_id = ?
  ```
  其中包含 `outsource_orders` 关键字。在 mock 中，`outsource_orders` 既匹配聚合查询 `SUM(total_amount)` 又匹配 UNION ALL 中的活动查询。必须把 UNION ALL 分支放在前面，否则活动查询会被聚合分支吞掉（活动变成 `[{ total: 8000 }]` 而非活动数组）。这是测试 mock 编写注意事项，不影响实际代码。

- **`getByText(/正则/)` 与跨元素文本匹配**：最近动态列表的「单据号」和「日期」文本嵌套在 `<span>` 内部的多层结构中，`getByText` 不会匹配跨元素文本。本测试改用 `cardElement.textContent.includes('SH-200')` 的方式验证文本内容，更稳健。

---

## 7. 结论

**测试通过。** 场景 9.3「安装超额边界」与场景 9.4「切换合同 - 数据不串」的全部成功判据均已验证：

- **9.3**：
  - 安装数量恰好等于已发货（100 = 100）时，无「超出!」提示
  - 安装数量小于已发货（99 < 100）时，无「超出!」提示
  - 安装数量大于已发货（101 > 100）时，正确显示「超出!」
  - 叠加场景下（50 + 51 = 101 > 100），正确显示「超出!」
  - 等于发货量时保存按钮可点，保存成功（`INSERT INTO installations` 被调用）

- **9.4**：
  - Dashboard 下拉切换后，所有统计（合同金额 / 发货产值 / 安装产值 / 外协成本）完全刷新
  - 进度条百分比基于新合同金额重算（90% / 75%）
  - 最近动态列表完全刷新为另一个合同的数据
  - 旧合同的数据从界面完全消失（无串号）
  - 下拉选中态正确同步到当前合同