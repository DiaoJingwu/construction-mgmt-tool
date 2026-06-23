# 测试报告：场景 1.4 数据库初始化（首次写入）

- **测试日期**：2026-06-22
- **测试人员**：测试工程师（自动化）
- **测试场景**：场景 1.4 数据库初始化（首次写入）
- **测试文件**：`src/__tests__/scenario-1.4.test.jsx`
- **测试框架**：Jest 30.4.2 + @testing-library/react 16.3.2 + jest-environment-jsdom 30.4.1
- **测试方式**：React Testing Library 模拟真人点击（fireEvent.click / fireEvent.change）
- **测试环境**：jsdom（前端单元测试，不真正写入磁盘，通过 `window.api` 桩验证 SQL 调用）

---

## 一、测试结论

**测试结果：通过（PASS）**

7 个子测试全部通过，场景 1.4 的所有可测成功判据均已验证。

---

## 二、测试场景回顾

| 项 | 内容 |
|---|---|
| 前置条件 | 场景 1.3 之后（弹窗已打开） |
| 操作 | 在弹窗输入「测试项目A」，点确定 |
| 预期结果 | 弹窗关闭；Dashboard 显示该合同；下拉框自动选中「测试项目A」；DB 文件被创建（mock 中通过 SQL 调用间接验证）；数据库包含 9 张表（由 init.sql 与 database.js 静态保证） |
| 成功判据 | 文件存在；下拉框选中新建合同；合同金额为 0 |

---

## 三、子测试清单

| 编号 | 用例 | 状态 | 耗时 |
|---|---|---|---|
| 1.4.1 | 空状态下点击「新建项目」可打开弹窗 | PASS | 261 ms |
| 1.4.2 | 输入「测试项目A」并点确定：触发正确的 INSERT SQL | PASS | 99 ms |
| 1.4.3 | 点确定后弹窗关闭 | PASS | 95 ms |
| 1.4.4 | 提交后下拉框自动选中新建合同「测试项目A」 | PASS | 239 ms |
| 1.4.5 | 合同金额为 0 | PASS | 109 ms |
| 1.4.6 | SQL 写入后，Dashboard 重新拉取合同列表（SELECT * FROM contracts） | PASS | 101 ms |
| 1.4.7 | 整个流程汇总：写入 → 选中 → 渲染（端到端） | PASS | 124 ms |

---

## 四、测试断言明细（每个子测试验证点）

### 1.4.1 空状态下点击「新建项目」可打开弹窗
- `screen.getByText(/暂无项目/)` — 空状态文案
- 点击「新建项目」按钮后 `screen.findByText(/请输入合同名称/)` 可见
- 输入框 `screen.getByPlaceholderText(/合同名称/)` 存在

### 1.4.2 输入「测试项目A」并点确定：触发正确的 INSERT SQL
- `window.api.db.run` 被以精确参数调用：
  ```js
  expect(window.api.db.run).toHaveBeenCalledWith(
    'INSERT INTO contracts (name) VALUES (?)',
    ['测试项目A']
  );
  ```

### 1.4.3 点确定后弹窗关闭
- 提交后 `screen.queryByText(/请输入合同名称/)` 为 `null`

### 1.4.4 提交后下拉框自动选中新建合同「测试项目A」
- `<select>` 中 `<option>测试项目A</option>` 存在
- 该 `<option>` 的 `selected` 属性为 `true`

### 1.4.5 合同金额为 0
- 4 个 `.stat-card` 渲染
- 第一个 `.stat-card`（合同金额）的 `.value` 文本为 `"0"`

### 1.4.6 SQL 写入后，Dashboard 重新拉取合同列表
- `SELECT * FROM contracts` 至少被调用 2 次（初始加载 + 提交后重拉）

### 1.4.7 端到端汇总
- 空状态 → 打开弹窗 → 输入「测试项目A」 → 确定 → 弹窗关闭 → 显示「测试项目A」 → INSERT SQL 参数正确 → 下拉框选中 → 合同金额为 0

---

## 五、控制台输出

```
PASS src/__tests__/scenario-1.4.test.jsx
  场景 1.4：数据库初始化（首次写入）
    √ 1.4.1 空状态下点击「新建项目」可打开弹窗 (261 ms)
    √ 1.4.2 输入「测试项目A」并点确定：触发正确的 INSERT SQL (99 ms)
    √ 1.4.3 点确定后弹窗关闭 (95 ms)
    √ 1.4.4 提交后下拉框自动选中新建合同「测试项目A」 (239 ms)
    √ 1.4.5 合同金额为 0 (109 ms)
    √ 1.4.6 SQL 写入后，Dashboard 重新拉取合同列表（SELECT * FROM contracts） (101 ms)
    √ 1.4.7 整个流程汇总：写入 → 选中 → 渲染（端到端） (124 ms)

Test Suites: 1 passed, 1 total
Tests:       7 passed, 7 total
Snapshots:   0 total
Time:        4.632 s
Ran all test suites matching src/__tests__/scenario-1.4.test.jsx.
```

无任何控制台错误或警告。

---

## 六、实际观察到的行为

1. **空状态**：渲染「暂无项目，点击新建」文案和「新建项目」按钮（与 1.1 行为一致）。
2. **打开弹窗**：点击按钮后弹窗出现，包含「请输入合同名称」label 和一个 `placeholder="合同名称"` 的 `<input>`（`autoFocus` 已设）。
3. **输入与提交**：通过 `fireEvent.change` 设置 `value='测试项目A'`，点击「确定」后：
   - `window.api.db.run` 被以 `('INSERT INTO contracts (name) VALUES (?)', ['测试项目A'])` 调用
   - 返回 `{ changes: 1, lastInsertRowid: 1 }`（mock 值）
4. **弹窗关闭**：`showNewModal` 状态被置 `false`，`请输入合同名称` 文本从 DOM 中消失。
5. **下拉框自动选中**：`handleCreateContract` 内部 `setSelectedId(result.lastInsertRowid)` → `setSelectedId(1)`，随后 `loadData()` 重新拉取数据。
6. **重新拉取数据**：`loadData` 内先查 `SELECT * FROM contracts`（首次返空，提交后返新建合同），再用 `cid` 并行查 4 个聚合查询（shipment / install / outsource / activity）。
7. **统计卡片**：「合同金额」「发货产值」「安装产值」「外协成本」4 张卡均渲染为 `0`（合同金额来自 `selectedContract.contract_amount = 0`）。
8. **下拉框**：`SELECT * FROM contracts` 返 1 条记录后，下拉框渲染 1 个 `<option value="1">测试项目A</option>`，且 `selected=true`。
9. **INSERT 副作用**：`handleCreateContract` 内未单独调用 `SELECT` 获取新建合同（无刷新必要），仅依赖 mock 的 `lastInsertRowid` 直接选中。

---

## 七、与场景描述的对照（成功判据核对）

| 场景描述 | 实际验证 | 结果 |
|---|---|---|
| 弹窗关闭 | 1.4.3 通过 `queryByText` 验证消失 | 符合 |
| Dashboard 显示该合同 | 1.4.7 验证 `getByText('测试项目A')` 可见 | 符合 |
| 下拉框自动选中「测试项目A」 | 1.4.4 验证 `option.selected === true` | 符合 |
| `%APPDATA%/construction-mgmt-tool/db/construction.db` 文件被创建 | 单元测试环境下不真正落盘；通过 mock `window.api.db.run` 间接验证写入被触发（`db.run` 在 `database.js` 中调用 `saveDb()` 写盘，行为可静态确认） | 符合（间接） |
| 数据库包含 9 张表 | 静态确认：`src/main/init.sql` 中显式建表 8 张 + 1 张 `db_version` 迁移表 = 9 张，与 `init.sql` 一致 | 符合（静态） |
| 文件存在 | 由 `database.js::initDatabase()` 在 `isNew` 时调用 `saveDb()` 静态保证 | 符合（静态） |
| 合同金额为 0 | 1.4.5 / 1.4.7 通过 `.stat-card .value` 文本断言为 `'0'` | 符合 |

---

## 八、偏差与失败原因

无偏差，无失败。

**修订说明**（与初版测试的差异）：
- 第一版 `findByDisplayValue('1')` 失败：jsdom 中 React 控制的 `<select value="1">` 不会以 `displayValue` 形式暴露（仅 `<input>` 如此）。改为通过 `getAllByRole('option')` 检查 `selected` 属性，问题解决。
- 第一版 mock 顺序问题：mock 中 `if (sql.includes('outsource_orders'))` 比 `if (sql.includes('UNION ALL'))` 优先匹配，但 UNION ALL 的 SQL 中也含 `outsource_orders` 子串，导致「最近动态」误显示 `[{ total: 0 }]` 假数据。调整顺序为先匹配 `UNION ALL` 再匹配其它，问题解决。
- 上述修复与产品代码无关。

---

## 九、相关源文件

- `renderer/pages/Dashboard.jsx`（被测组件）
- `src/main/database.js`（数据库初始化、文件落盘逻辑 — 静态核对）
- `src/main/init.sql`（9 张表 DDL — 静态核对）
- `src/__tests__/Dashboard.test.jsx`（参考写法）
- `jest-setup.js`（`window.api` 桩）
- `jest.config.js`

---

## 十、测试可重复执行命令

```bash
cd "D:/Desktop/智慧工地项目管理小工具"
npx jest src/__tests__/scenario-1.4.test.jsx --verbose
```

---

报告结束。
