# Bug G 修复报告 — Dashboard.jsx handleCreateContract 缺 try/catch

**修复日期**: 2026-06-22
**修复工程师**: Claude (systematic-debugging 流程)
**Bug 严重程度**: 中（生产环境 unhandled rejection，用户无友好提示）
**关联测试报告**: `docs/test-reports/scenario-10.4-report.md`

---

## 1. Bug 描述

**场景 10.4**：`renderer/pages/Dashboard.jsx` 第 73-80 行 `handleCreateContract` 是 `async` 函数，对 `await window.api.db.run('INSERT INTO contracts (name) VALUES (?)', [newName.trim()])` **没有 try/catch 包裹**。

**生产表现**：
- 当 DB 文件被外部进程占用/删除、或磁盘满/约束违反导致 `db.run` reject 时，Promise 直接 reject，无人捕获。
- 在 Electron Renderer 中表现为 DevTools 控制台出现 unhandled rejection 警告，UI 没有任何反馈（不弹窗、不重置 modal、不刷数据）。
- 用户看到 modal 仍然打开但「确定」按钮无响应，体验上等同于"点了没反应"。

**测试表现**：
- React 19 + jsdom + `act()` 环境下，`fireEvent.click` 触发后，act() 会捕获 unhandled rejection 并同步 rethrow，导致 Jest 测试失败。
- 现有 `scenario-10.4.test.jsx` 中 10.4-B 测试为避免报告失败，仅断言 DOM 仍存活（不模拟点击流程），并把此缺陷记录为"偏差 1"。

---

## 2. 根因分析（systematic-debugging Phase 1）

### 2.1 数据流追踪

**修复前代码** (`renderer/pages/Dashboard.jsx:73-80`):

```js
const handleCreateContract = async () => {
  if (!newName.trim()) return;
  const result = await window.api.db.run('INSERT INTO contracts (name) VALUES (?)', [newName.trim()]);
  // ^^^^ 此处若 reject，向上抛出后无人 catch
  setShowNewModal(false);
  setNewName('');
  setSelectedId(result.lastInsertRowid);
  loadData();
};
```

**调用链**：
1. 用户在 modal 输入合同名 → 点击「确定」按钮
2. `onClick={handleCreateContract}` 触发
3. 函数 `await window.api.db.run(...)`
4. Main 进程的 `database.js` 在 `run()` 之后调用 `saveDb()`，把内存数据写回磁盘
5. 若磁盘文件被删除/占用 → `fs.writeFile` 失败 → Main 进程 IPC 抛错 → Renderer 端 `db.run` 返回 rejected promise
6. `handleCreateContract` 没有 try/catch → Promise 拒绝浮到 React 事件循环 → unhandled rejection

### 2.2 错误处理现状

文件内已有两种错误处理模式：

| 函数 | 错误处理方式 | 适用场景 |
|------|-------------|----------|
| `loadData` (L19-68) | `try/catch` + `setError(e.message)` + 渲染"数据库异常"卡片（含"重试"） | 全局数据加载失败，需用重置 UI 状态 |
| `handleExportReport` (L82-190) | `try/catch` + `alert('导出失败: ' + e.message)` | 用户主动触发的局部操作，alert 即可 |

`handleCreateContract` 是用户主动触发的局部操作（弹窗内点击"确定"），**与 `handleExportReport` 模式一致**，应采用 `alert` 通知。

---

## 3. 模式分析（systematic-debugging Phase 2）

**对照**：
- `loadData` 用 `setError` —— 适用于"整个 Dashboard 重新加载数据失败"，应进入错误状态卡
- `handleExportReport` 用 `alert` —— 适用于"用户点了一次按钮，局部操作失败"，不应整体清空 UI

`handleCreateContract` 属于后者：
- 失败的是单次 INSERT 操作
- 其他数据（已加载的合同列表、统计卡）仍有效
- 不应触发"数据库异常"全屏错误卡

**结论**：采用 `handleExportReport` 的 `try/catch + alert` 模式。

---

## 4. 假设与最小测试（systematic-debugging Phase 3）

**假设**：在 `handleCreateContract` 加 `try/catch` + `alert`，可同时：
1. 阻止 unhandled rejection
2. 给用户友好提示
3. 让 modal 状态保持（用户可关闭 modal 重试）

**最小测试**：在 `src/__tests__/scenario-10.4.test.jsx` 添加 `10.4-G` 测试用例：
- mock `db.run` 返回 rejected promise（ENOENT）
- 模拟用户点击「新建项目」→ 输入名称 → 点击「确定」
- 断言 `window.alert` 被调用，且信息含"新建项目失败"和原始错误
- 断言无 unhandled rejection
- 断言 DOM 仍存活

**预期结果（修复前）**：测试失败 — React 19 act() 把 unhandled rejection 同步抛出

**实际验证（修复前）**：
```
● 场景 10.4：数据库文件被占用/删除 › 10.4-G
  ENOENT: no such file or directory, open 'construction.db'
   at handleCreateContract (renderer/pages/Dashboard.jsx:75:40)
Test Suites: 1 failed, 1 total
Tests:       1 failed, 11 skipped, 12 total
```

✓ 根因和复现路径得到确认。

---

## 5. 实施修复（systematic-debugging Phase 4）

### 5.1 修复代码 (`renderer/pages/Dashboard.jsx:73-87`)

```js
const handleCreateContract = async () => {
  if (!newName.trim()) return;
  try {
    const result = await window.api.db.run('INSERT INTO contracts (name) VALUES (?)', [newName.trim()]);
    setShowNewModal(false);
    setNewName('');
    setSelectedId(result.lastInsertRowid);
    loadData();
  } catch (e) {
    alert('新建项目失败: ' + (e.message || e));
  }
};
```

**修改要点**：
- 包裹 try/catch
- catch 中调用 `alert('新建项目失败: ' + (e.message || e))`，与 `handleExportReport` 保持一致
- 不在 catch 中调用 `setShowNewModal(false)` —— 用户可手动关闭 modal 或修正后重试

### 5.2 新增测试用例 (`src/__tests__/scenario-10.4.test.jsx:178-227`)

新增 `10.4-G：handleCreateContract 在 db.run 抛错时显示友好提示且不产生 unhandled rejection`：
- spy on `window.alert` 捕获提示
- mock `db.run` 返回 `Promise.reject(new Error("ENOENT: ..."))`
- 完整模拟用户操作：打开 modal → 输入 → 点击"确定"
- 断言 alert 内容含"新建项目失败"和"ENOENT"
- 断言无 unhandled rejection
- 断言 DOM 仍存活

---

## 6. 验证结果

### 6.1 目标测试

```
PASS src/__tests__/scenario-10.4.test.jsx
  场景 10.4：数据库文件被占用/删除
    √ 10.4-A：当 db.query 抛错（模拟文件被占用/删除），UI 显示友好错误提示而非白屏
    √ 10.4-B：删除文件场景下，db.run 抛错时 page 不白屏（记录真实代码缺陷）
    √ 10.4-C：点击"重试"按钮可以重新发起查询
    √ 10.4-G：handleCreateContract 在 db.run 抛错时显示友好提示且不产生 unhandled rejection
    √ 10.4-D：ipc-handlers 是无状态桥接，不做文件锁自检（DB Browser 同时打开不冲突）
  场景 10.5：多合同渲染压力
    √ 10.5-A 至 10.5-G（7 个用例）

Test Suites: 1 passed, 1 total
Tests:       12 passed, 12 total
```

### 6.2 全量测试

- 所有 Dashboard 相关测试 47/47 通过
- 全部 49 个测试套件中 3 个 pre-existing 失败（`ShipmentsTab.test.jsx`、`scenario-5.1.test.jsx`、`scenario-6.4.test.jsx`），均与本次修改无关：
  - ShipmentsTab / scenario-5.1：明细行 `设备 × 数量` 渲染时序问题（Bug D，独立缺陷）
  - scenario-6.4：独立运行时通过，是测试间污染导致的 flake

### 6.3 影响面

- 改动文件：`renderer/pages/Dashboard.jsx`（1 个函数 8 行改动）
- 新增文件：无
- 修改测试：`src/__tests__/scenario-10.4.test.jsx`（新增 1 个测试用例）
- 无破坏性变更
- 行为差异：DB 写入失败时用户会看到 `alert("新建项目失败: ENOENT...")` 友好提示，而不再是 silent failure

---

## 7. 结论

Bug G 已修复：
- ✓ 根因：async 函数 await 缺 try/catch
- ✓ 修复：包裹 try/catch + alert 友好提示
- ✓ 测试：新增 10.4-G 失败 → 修复后通过；现有 11 个相关测试无回归
- ✓ 模式：与 `handleExportReport` 的错误处理方式保持一致

---

## 8. 产出文件

- 修改文件：`renderer/pages/Dashboard.jsx`
- 修改测试：`src/__tests__/scenario-10.4.test.jsx`
- 修复报告：`docs/fix-reports/bug-G-fix-report.md`
