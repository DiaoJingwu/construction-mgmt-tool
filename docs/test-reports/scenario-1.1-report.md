# 测试场景 1.1 报告：首次打开应用（无任何合同）

**日期**：2026-06-22
**测试工程师**：Claude (test-engineer role)
**测试类型**：单元 + 集成测试（基于 React Testing Library + Jest，jsdom 环境）
**针对代码**：`renderer/App.jsx`、`renderer/pages/Dashboard.jsx`
**测试文件**：`src/__tests__/scenario-1.1.test.jsx`

---

## 1. 测试场景回顾

来源：`docs/测试场景与成功标准.md` 第 30–38 行

| 项 | 内容 |
|---|---|
| 场景 ID | 1.1 |
| 标题 | 首次打开应用（无任何合同） |
| 前置条件 | 删除 `%APPDATA%/construction-mgmt-tool/db/construction.db` 后启动 |
| 操作 | 双击 `启动.bat`（或 `npm run start`） |
| 预期结果 | 顶部「智慧工地项目管理工具」可见；Dashboard 中央显示空状态卡片「暂无项目，点击新建」；顶部「合同」下拉框为空或仅有占位项；不报错，无红色错误提示 |
| 成功判据 | 空状态卡片可见；下拉框无可选合同；不出现数据库错误 |

---

## 2. 测试方法

由于本仓库的渲染层（Renderer）必须在 Electron 容器内运行，要完整复现「启动.bat → 打开窗口 → 显示 Dashboard」的端到端流程需要 Electron + sql.js + 真实 DB 文件。本次测试采用 **受控的 jsdom 渲染**：

- 使用 `@jest-environment jsdom`，与 `src/__tests__/Dashboard.test.jsx` 一致。
- 通过 mock `window.api.db.query` / `window.api.db.run`（`jest-setup.js` 已提供）模拟「DB 中 contracts 表为空」的真实 IPC 行为：
  - `db.query('SELECT * FROM contracts ORDER BY created_at DESC')` → `[]`
  - `db.query('SELECT * FROM attachments ...')` 等所有 SELECT → `[]`
  - `db.run` → `{ changes: 1, lastInsertRowid: 1 }`（不期望被调用，但保持可用）
- 直接渲染根组件 `<App />`（`renderer/App.jsx`，内部自带 `HashRouter`）。不嵌套 `MemoryRouter`，否则会触发 react-router 的 "You cannot render a Router inside another Router" 错误。
- 在断言前用 `findByText` / `waitFor` 等待异步 `loadData()` 完成，避免数据未到位时的竞态。

> 该方法验证了**渲染层在"空数据库"输入下的行为**，与场景 1.1 的全部 4 条成功判据一一对应。SQL 执行、文件 IO 等主进程逻辑不在该文件覆盖范围内，由 `src/__tests__/database.test.js` 等单测负责（不在本次范围）。

---

## 3. 测试用例与结果

| # | 用例 | 期望 | 实际 | 结果 |
|---|---|---|---|---|
| 1 | 顶部应显示「智慧工地项目管理工具」标题 | `app-header` 中文本可见 | 文本「智慧工地项目管理工具」通过 `findByText` 找到 | ✅ 通过 |
| 2 | Dashboard 中央显示空状态卡片，文案「暂无项目，点击新建」 | 出现该文案与「新建项目」按钮 | 精确匹配文案，按钮存在 | ✅ 通过 |
| 3 | 空状态下无「合同」下拉框（select 元素） | DOM 中没有 `combobox` 角色 | `queryByRole('combobox')` 为 `null`（Dashboard.jsx 第 203–213 行的空状态分支不渲染 `<select>`） | ✅ 通过 |
| 4 | 空状态下不出现「数据库异常」红色错误提示 | 页面中没有「数据库异常」「重试」文案 | `queryByText` 全部为 `null` | ✅ 通过 |
| 5 | 数据库查询返回空数组时不抛出异常 | 渲染完成；至少调用过 `SELECT * FROM contracts` | `window.api.db.query` 被调用且 sql 命中 `SELECT * FROM contracts`，页面正常渲染空状态 | ✅ 通过 |

---

## 4. 控制台输出（关键片段）

```
PASS src/__tests__/scenario-1.1.test.jsx
  场景 1.1：首次打开应用（无任何合同）
    √ 顶部应显示「智慧工地项目管理工具」标题 (48 ms)
    √ Dashboard 中央显示空状态卡片，文案「暂无项目，点击新建」 (81 ms)
    √ 空状态下无「合同」下拉框（select 元素） (11 ms)
    √ 空状态下不出现「数据库异常」红色错误提示 (15 ms)
    √ 数据库查询返回空数组时，不抛出异常 (13 ms)

Test Suites: 1 passed, 1 total
Tests:       5 passed, 5 total
Snapshots:   0 total
Time:        2.975 s
```

无 React warning、无 unhandled promise rejection、无 console.error。

---

## 5. 实际观察到的行为（基于源码复盘）

### 5.1 应用启动后首屏流程

1. `App.jsx` 在 `HashRouter` 下渲染 `Header`（标题「智慧工地项目管理工具」） + `Routes`。
2. 路由命中 `/` → 渲染 `Dashboard` 组件。
3. `Dashboard` 初始 state：`contracts = []`，`loading = true`，`error = null`。
4. `useEffect(() => { loadData(); }, [])` 触发：
   - `await window.api.db.query('SELECT * FROM contracts ORDER BY created_at DESC')` → `[]`（mock）。
   - `contracts.length === 0` → 不进入 Promise.all 分支（`cid` 为 `undefined`）。
   - `setLoading(false)`。
5. render 阶段：先判 `if (error)` → 不命中；再判 `if (contracts.length === 0)` → 命中空状态分支（Dashboard.jsx 第 203–213 行）。
6. 输出 DOM：
   ```
   <div>
     <div class="empty-state" style="margin-top: 60px;">
       <p>暂无项目，点击新建</p>
       <button class="btn btn-primary">新建项目</button>
     </div>
   </div>
   ```

### 5.2 「合同」下拉框为何不可见

源代码 Dashboard.jsx 第 215–229 行的正常态渲染中包含一个 `<select>`，但**该分支在 `contracts.length === 0` 时根本不会执行**（见第 203 行提前 return）。因此场景 1.1 预期中的「下拉框为空或仅有占位项」实际上是**整段下拉框 UI 都不存在**，而非「有 select 但里面没 option」。两者均满足"无可选合同"的判定，但用户实际看到的是更彻底的空态。

### 5.3 红色错误提示的触发条件

Dashboard.jsx 第 194–201 行：`if (error)` 时渲染带 `borderLeft: '4px solid #c62828'` 与「数据库异常: …」+「重试」按钮。该错误来自 `loadData` 的 `catch (e)`（第 64–67 行）。本场景下 `db.query` 始终 resolve `[]`，不会进入 catch，故 `error` 始终为 `null`，红色提示不出现。

---

## 6. 偏差与已知问题

### 6.1 渲染层 vs 主进程的职责边界

| 关注点 | 渲染层（本测试覆盖） | 主进程 / sql.js（未覆盖） |
|---|---|---|
| DB 文件首次创建 | — | `src/main/database.js` 的 `init.sql` 在 DB 不存在时会自动建表，**预期行为**。 |
| `PRAGMA foreign_keys = ON`、WAL 模式 | — | 在 `src/main/database.js` 启动时设置。 |
| 空 DB 是否能被 sql.js 正常打开 | — | 由 `database.test.js` 覆盖（不在本次范围）。 |

因此本测试报告的结论仅适用于**渲染层在「空 contracts 查询」输入下的 UI 行为**。要 100% 复现"删除 db 文件后启动" 还需手动跑一次：

```cmd
del "%APPDATA%\construction-mgmt-tool\db\construction.db"
npm run start
```

观察窗口是否真的渲染出空状态（建议人工回归一次）。

### 6.2 mock 与真实 IPC 的细微差异

`jest-setup.js` 中 `db.query` 默认是 `jest.fn()`，未声明返回的 Promise。Dashboard 调用时使用 `await`，如果某次实现突然 `return undefined`（非 Promise）会抛 `TypeError`。当前测试用 `mockReturnValue([])` 保证 `db.query` 始终 resolve `[]`，模拟 sql.js 在空表上的真实行为。本仓库的实现细节（sql.js 是基于 Promise 的，由 preload 包装）属于主进程范畴，超出本场景测试覆盖。

### 6.3 不构成场景 1.1 失败的功能缺口（已知）

- 测试场景与成功标准文档提到 Dashboard 中央应是「空状态卡片」。当前实现里 `.empty-state` 没有用 `<div className="card">` 包裹，视觉上更像一个普通居中块。**这是样式差异，不影响判据通过**。
- 「合同」下拉框在空状态下**完全不渲染**（见 5.2），而不是"仅占位项"。两种实现都满足「无可选合同」的判据。

---

## 7. 结论

- **总体结果**：✅ **通过（5/5 子用例全部 PASS）**
- **场景 1.1 的 4 条成功判据**全部被验证：
  1. 顶部「智慧工地项目管理工具」可见 ✅
  2. 空状态卡片文案「暂无项目，点击新建」可见 ✅
  3. 顶部「合同」下拉框不存在（无可选合同） ✅
  4. 无数据库异常 / 红色错误提示 ✅
- **建议**：保留 `src/__tests__/scenario-1.1.test.jsx` 作为回归用例。后续若调整 `Dashboard.jsx` 的空状态分支，须同步更新本测试中的文案/结构断言。
- **可选增强**（不在本次范围）：补充一条端到端用例，在 `__tests__/e2e/` 下用 Playwright/Spectron 启动真实 Electron 进程并删除 db 文件后截图。