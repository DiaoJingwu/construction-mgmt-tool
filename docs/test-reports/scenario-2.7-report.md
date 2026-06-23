# 场景 2.7 + 2.7b 测试报告 — 进度条

## 基本信息

| 项目 | 内容 |
|------|------|
| 测试文件 | `src/__tests__/scenario-2.7.test.jsx` |
| 测试场景 | 2.7（进度条 - 正常值） + 2.7b（进度条 - 合同金额为 0 边界） |
| 测试框架 | Jest 30 + React Testing Library 16 + jsdom |
| 受测组件 | `renderer/pages/Dashboard.jsx` |
| 关键源码片段 | 行 250-264（进度概览卡片渲染） |
| 测试日期 | 2026/06/22 |
| 编码 | UTF-8 |

## 测试结果总览

| 场景 | 通过 / 总数 | 状态 |
|------|------------|------|
| 场景 2.7 进度条（正常值） | 4 / 4 | 全部通过 |
| 场景 2.7b 进度条（合同金额为 0 边界） | 3 / 3 | 全部通过 |
| **合计** | **7 / 7** | **全部通过** |

## 控制台输出

```
PASS src/__tests__/scenario-2.7.test.jsx
  场景 2.7 - 进度条（正常值）
    √ 进度概览显示两条进度条且文字标签正确（500/2000 与 250/2000） (113 ms)
    √ 发货进度条宽度 = 25% 且颜色为绿色 #2e7d32 (37 ms)
    √ 安装进度条宽度 = 12.5% 且颜色为橙色 #e65100 (30 ms)
    √ 进度条百分比与公式一致（数值精确） (16 ms)
  场景 2.7b - 进度条（合同金额为 0 边界）
    √ 合同金额为 0 时渲染不报错，进度条文字标签可见 (33 ms)
    √ 合同金额为 0 时，两条进度条宽度均为 0%（|| 1 fallback 生效） (27 ms)
    √ 合同金额为 0 时，渲染过程未产生 JS 错误 (31 ms)

Test Suites: 1 passed, 1 total
Tests:       7 passed, 7 total
Snapshots:   0 total
Time:        3.009 s
```

## 测试用例细节

### 场景 2.7 — 进度条（正常值）

**前置条件**：合同金额 2000，发货产值 500，安装产值 250
**Mock 数据**：
- `contracts`：1 条合同，金额 2000
- `shipment_items` 聚合：`total = 500`
- `installation_items` 聚合：`total = 250`
- `outsource_orders` 聚合：`total = 0`

| 用例 | 验证点 | 结果 |
|------|--------|------|
| 进度概览显示两条进度条且文字标签正确（500/2000 与 250/2000） | 渲染后能找到文字 `发货进度: 500 / 2,000` 与 `安装进度: 250 / 2,000` | 通过 |
| 发货进度条宽度 = 25% 且颜色为绿色 #2e7d32 | 内层 div `style.width = 25%`、`style.background = #2e7d32` | 通过 |
| 安装进度条宽度 = 12.5% 且颜色为橙色 #e65100 | 内层 div `style.width = 12.5%`、`style.background = #e65100` | 通过 |
| 进度条百分比与公式一致（数值精确） | 收集所有 width 取值，必须包含 `25%` 和 `12.5%` | 通过 |

### 场景 2.7b — 进度条（合同金额为 0 边界）

**前置条件**：合同无清单项，`contract_amount = 0`
**Mock 数据**：
- `contracts`：1 条合同，金额 0
- `shipment_items` 聚合：`total = 0`
- `installation_items` 聚合：`total = 0`

| 用例 | 验证点 | 结果 |
|------|--------|------|
| 合同金额为 0 时渲染不报错，进度条文字标签可见 | 文字 `发货进度: 0 / 0`、`安装进度: 0 / 0` 正常显示，DOM 中无 NaN / Infinity | 通过 |
| 合同金额为 0 时，两条进度条宽度均为 0%（`\|\| 1` fallback 生效） | 两根进度条 width 都是 `0%`，颜色仍为绿 / 橙 | 通过 |
| 合同金额为 0 时，渲染过程未产生 JS 错误 | spy `console.error`，未发现任何 NaN/Infinity 报错 | 通过 |

## 实际观察到的行为

### 场景 2.7（正常值）
- 渲染后立即能在 DOM 中找到两条进度条文字标签，数值与公式严格一致（`500 / 2000 = 25%`、`250 / 2000 = 12.5%`）。
- 内层进度条的 `style` 同时携带 `background` 与 `width`：
  - 发货：`background: #2e7d32; width: 25%`
  - 安装：`background: #e65100; width: 12.5%`
- `Math.min(100, …)` 上限保护没有触发（25% 与 12.5% 都 < 100），公式 `value / contract_amount * 100` 在两种情况下都给出与成功标准完全一致的数值。

### 场景 2.7b（合同金额为 0）
- 公式 `(value / (contract_amount || 1)) * 100` 中 `(0 || 1)` 正确退化为 1，`(0 / 1) * 100 = 0`，因此两根进度条的 width 都是 `0%`。
- DOM 中没有出现 `NaN` 或 `Infinity` 字样，文字标签正常显示 `0 / 0`。
- `console.error` spy 整个生命周期都未触发，证明 fallback 在所有派生计算路径上都生效，没有抛出 JS 异常。

## 关键源码（已验证的实现）

`renderer/pages/Dashboard.jsx` 行 252-263：

```jsx
<div style={{ fontSize: 12, color: '#666', marginBottom: 4 }}>
  发货进度: {formatCurrency(stats.shipmentValue)} / {formatCurrency(selectedContract?.contract_amount || 0)}
</div>
<div style={{ background: '#e0e0e0', borderRadius: 4, height: 8, overflow: 'hidden' }}>
  <div style={{ background: '#2e7d32', height: '100%', borderRadius: 4,
    width: `${Math.min(100, (stats.shipmentValue / (selectedContract?.contract_amount || 1)) * 100)}%` }} />
</div>

<div style={{ fontSize: 12, color: '#666', marginBottom: 4 }}>
  安装进度: {formatCurrency(stats.installValue)} / {formatCurrency(selectedContract?.contract_amount || 0)}
</div>
<div style={{ background: '#e0e0e0', borderRadius: 4, height: 8, overflow: 'hidden' }}>
  <div style={{ background: '#e65100', height: '100%', borderRadius: 4,
    width: `${Math.min(100, (stats.installValue / (selectedContract?.contract_amount || 1)) * 100)}%` }} />
</div>
```

确认了设计文档中 F-3 修复点：`|| 1` fallback 防止除以 0；`Math.min(100, …)` 防止超过 100%。

## 偏差与失败原因

测试过程中曾出现 **3 个失败用例**，均发生在 **颜色断言** 上，原因与产品逻辑无关：

| 失败用例 | 实际返回 | 期望值 | 根因 |
|----------|----------|--------|------|
| 发货进度条颜色断言 | `rgb(46, 125, 50)` | `#2e7d32` | JSDOM 在解析内联 `style` 时把 hex 颜色归一化为 rgb |
| 安装进度条颜色断言 | `rgb(230, 81, 0)` | `#e65100` | 同上 |
| 场景 2.7b 发货进度条颜色断言 | `rgb(46, 125, 50)` | `#2e7d32` | 同上 |

**修复方案**：在测试用例里新增 `normalizeColor()` 辅助函数，把 `rgb(r, g, b)` 反向转换回 hex 后再断言。这只影响测试代码，不修改任何产品代码。修复后 7 / 7 全绿。

## 结论

- **场景 2.7 全部通过**（4/4）：发货进度条 25% 绿色、安装进度条 12.5% 橙色，颜色与百分比均与公式一致。
- **场景 2.7b 全部通过**（3/3）：`contract_amount = 0` 时进度条不报错，宽度为 0%，颜色仍正确，无 NaN / Infinity / JS 错误。
- 产品代码中 F-3 修复（`|| 1` fallback）已被本测试套件锁定，未来若有人移除该 fallback，本测试会立即捕获到回归。

测试通过，可以提交。