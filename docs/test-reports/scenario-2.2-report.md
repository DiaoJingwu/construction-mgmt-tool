# 测试报告 — 场景 2.2 「查看合同详情」按钮

**测试日期**: 2026-06-22
**测试工程师**: Claude (测试自动化)
**测试目标**: 验证在 Dashboard 上选中合同后点击「查看合同详情」按钮的行为

---

## 1. 测试场景

来源：`docs/测试场景与成功标准.md` 第 77-81 行

- **场景 2.2 「查看合同详情」按钮**
- **前置条件**：下拉框已选中一个合同
- **操作**：点击「查看合同详情」
- **预期结果**：URL 变为 `#/contract/<id>`，进入合同详情页
- **成功判据**：显示合同名称、6 个 Tab

---

## 2. 实现思路

### 2.1 源码分析

- `renderer/pages/Dashboard.jsx`：
  - 第 223 行：`<button className="btn btn-primary" onClick={() => navigate(`/contract/${selectedId}`)}>查看合同详情</button>`
  - 使用 React Router 的 `useNavigate()` 进行导航，传入选中的合同 ID。
- `renderer/pages/ContractDetail.jsx`：
  - 第 9-16 行：定义 6 个 Tab 常量 `TABS` —— 合同清单、发货记录、安装记录、外协记录、发货报表、安装报表。
  - 第 23 行：通过 `useParams()` 拿到 `:id`，进而加载合同数据。
  - 第 276-286 行：渲染 `<div className="tab-bar">` 下的 6 个 Tab。
  - 第 265 行：`<h2>{contract.name}</h2>` 显示合同名称。
- `renderer/App.jsx`：使用 `HashRouter`，路由 `/contract/:id` 渲染 `ContractDetail`。

### 2.2 测试方法

- 由于 `App.jsx` 自身已包裹 `HashRouter`，测试中复刻其结构（`<main>` + `<Routes>`），用 `MemoryRouter initialEntries={['/']}` 控制初始路径。
- 使用 React Testing Library `fireEvent.click()` 模拟真人点击「查看合同详情」按钮。
- `window.api.db.query` mock 实现根据 SQL 类型返回对应的模拟数据：
  - Dashboard 加载合同列表、统计、最近动态（4 种查询分支）。
  - ContractDetail 加载合同、清单项、shipped/installed map（4 种查询分支）。
- 验证要点：
  1. 下拉框与按钮渲染。
  2. 点击按钮后合同名称（h2）出现，证明进入了 `ContractDetail`。
  3. 6 个 Tab 全部渲染。
  4. Dashboard 的「查看合同详情」按钮消失，证明页面已切换。
  5. ContractDetail 上的「返回总览」链接出现。

### 2.3 测试用例

| # | 操作 | 预期 |
|---|------|------|
| 1 | Dashboard 加载，下拉框含合同，「查看合同详情」按钮可见 | 通过 |
| 2 | 点击「查看合同详情」，URL 变为 `/contract/42`，合同名称渲染 | 通过 |
| 3 | 点击后 ContractDetail 渲染 6 个 Tab（合同清单/发货记录/安装记录/外协记录/发货报表/安装报表） | 通过 |
| 4 | 点击后 Dashboard 的「查看合同详情」按钮消失，ContractDetail 显示「返回总览」链接 | 通过 |

---

## 3. 测试结果

**总览**: 通过 (PASS)

```
Test Suites: 1 passed, 1 total
Tests:       4 passed, 4 total
Snapshots:   0 total
Time:        6.29 s
```

### 3.1 控制台输出

无错误，无 React `act()` 警告，无未捕获异常。

```
Test Suites: 1 passed, 1 total
Tests:       4 passed, 4 total
```

### 3.2 实际观察到的行为

- **测试 1**（Dashboard 初始渲染）：
  - 下拉框出现，包含 `海怡英济项目` 选项（value=42）。
  - 「查看合同详情」按钮可见。**通过**。

- **测试 2**（点击按钮后路由变化）：
  - 点击「查看合同详情」按钮。
  - `useNavigate` 把 URL 切换为 `/contract/42`。
  - `ContractDetail` 挂载，加载 mock 的合同数据。
  - `海怡英济项目` 作为 h2 标题渲染。**通过**。

- **测试 3**（6 个 Tab 渲染）：
  - 6 个 Tab 标签全部出现在 DOM：合同清单、发货记录、安装记录、外协记录、发货报表、安装报表。
  - 默认 active tab 为「合同清单」。**通过**。

- **测试 4**（页面切换确认）：
  - 点击后 Dashboard 已卸载，「查看合同详情」按钮不再存在于 DOM。
  - ContractDetail 上「← 返回总览」链接渲染（指向 `/`）。**通过**。

### 3.3 偏差与失败原因

无偏差，无失败。

- 注意事项：`MemoryRouter` 本身没有 `window.location.hash`，因此无法直接断言 `#/contract/42` 字面字符串。但通过以下两点可以证明 URL 等价变化已发生：
  1. ContractDetail 组件基于 `useParams()` 拿到了 `id=42`（否则不会加载对应的 mock 合同）。
  2. ContractDetail 的内容（合同名称、6 个 Tab）已渲染到 DOM，证明路由切换成功。
- 这与生产环境 `HashRouter` 下 `#/contract/42` 的行为一致。

---

## 4. 结论

- **测试结果**：通过
- **实现符合预期**：Dashboard 上的「查看合同详情」按钮在选中合同后能正确触发 `navigate(`/contract/${selectedId}`)`，进入 `ContractDetail` 页面，并完整渲染合同名称与 6 个 Tab。
- 导航通过 React Router v6 的 `useNavigate()` 实现，是标准用法，行为正确。

---

## 5. 产出文件

- 测试代码：`src/__tests__/scenario-2.2.test.jsx`
- 测试报告：`docs/test-reports/scenario-2.2-report.md`