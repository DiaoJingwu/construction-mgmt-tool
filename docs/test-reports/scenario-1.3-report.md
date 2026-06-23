# 测试报告 — 场景 1.3 新建项目引导

**测试日期**: 2026-06-22
**测试工程师**: Claude (测试自动化)
**测试目标**: 验证空状态卡片中点击「新建项目」按钮能弹出新建项目弹窗，且「合同名称」输入框自动获得焦点，并验证四种关闭方式（取消按钮 / 遮罩 / ✕ 按钮 / Esc 键）的行为。

---

## 1. 测试场景

来源：`docs/测试场景与成功标准.md` 第 46-55 行

- **场景 1.3 新建项目引导**
- **前置条件**：场景 1.1 之后（无任何合同）
- **操作**：点击空状态卡片中的「新建项目」按钮
- **预期结果**：弹出新建项目弹窗，焦点自动落在「合同名称」输入框
- **成功判据**：
  - 弹窗可见，输入框可输入
  - 点「取消」按钮可关闭弹窗
  - 点遮罩（弹窗外灰色区域）可关闭
  - 点弹窗右上角 ✕ 可关闭
  - **按 Esc 无效**（已知行为，未监听 keydown）

---

## 2. 实现思路

### 2.1 源码分析

`renderer/pages/Dashboard.jsx`（第 203-213 行）：当 `contracts.length === 0` 时，渲染空状态卡片：

```jsx
<div className="empty-state" style={{ marginTop: 60 }}>
  <p>暂无项目，点击新建</p>
  <button className="btn btn-primary" onClick={() => setShowNewModal(true)}>新建项目</button>
</div>
{renderNewModal()}
```

`renderNewModal()`（第 284-305 行）实现弹窗：

```jsx
<div className="modal-overlay" onClick={() => setShowNewModal(false)}>
  <div className="modal-content" onClick={e => e.stopPropagation()}>
    <div className="modal-header">
      <span>新建项目</span>
      <button className="btn btn-sm" onClick={() => setShowNewModal(false)}>✕</button>
    </div>
    <div className="form-group">
      <label>请输入合同名称</label>
      <input placeholder="合同名称" value={newName} onChange={...}
             onKeyDown={e => e.key === 'Enter' && handleCreateContract()} autoFocus />
    </div>
    <div className="flex gap-8" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
      <button className="btn" onClick={() => setShowNewModal(false)}>取消</button>
      <button className="btn btn-primary" onClick={handleCreateContract} disabled={!newName.trim()}>确定</button>
    </div>
  </div>
</div>
```

关键观察：

- **打开弹窗**：点击空状态中或非空状态头部的「新建项目」按钮调用 `setShowNewModal(true)`。
- **关闭方式 1（取消）**：底部「取消」按钮 `onClick={() => setShowNewModal(false)}`。
- **关闭方式 2（遮罩）**：`.modal-overlay` 上的 `onClick={() => setShowNewModal(false)}`，但 `.modal-content` 上的 `onClick={e => e.stopPropagation()}` 会阻止冒泡，所以点弹窗内部不会关闭。
- **关闭方式 3（✕）**：`.modal-header` 内的 `<button>✕</button>`，同样 `onClick={() => setShowNewModal(false)}`。
- **关闭方式 4（Esc）**：源码中**没有**任何 `onKeyDown` / `useEffect` 监听 `Escape`，所以按 Esc **不会**关闭弹窗。这是已知行为，场景 1.3 明确要求验证此点。
- **autoFocus**：input 上有 `autoFocus` 属性，弹窗挂载后该 input 自动获得焦点。

### 2.2 测试方法

- 使用 React Testing Library `fireEvent.click()` 模拟真人点击。
- 使用 `@testing-library/jsdom` 环境，`document.activeElement` 验证 autoFocus 效果。
- 使用 `document.querySelector('.modal-overlay')` 直接选遮罩元素并触发 click。
- `fireEvent.keyDown(document, { key: 'Escape' })` 模拟键盘 Esc，并断言弹窗**仍然可见**。

### 2.3 测试用例

| # | 测试点 | 预期 |
|---|--------|------|
| 1.3.1 | 空状态下渲染 Dashboard | 显示「暂无项目」与「新建项目」按钮 |
| 1.3.2 | 点击「新建项目」弹出弹窗 | 弹窗可见，含标题/标签/输入框 |
| 1.3.3 | 弹窗打开后输入框获得焦点 | `document.activeElement === input` |
| 1.3.4 | 输入框可输入 | `fireEvent.change` 后 value 更新 |
| 1.3.5 | 点「取消」关闭弹窗 | `请输入合同名称` 消失 |
| 1.3.6 | 点遮罩关闭弹窗 | 点击 `.modal-overlay` 后弹窗消失 |
| 1.3.7 | 点 modal-content 不关闭（stopPropagation） | 点击 `.modal-content` 后弹窗仍可见 |
| 1.3.8 | 点 ✕ 关闭弹窗 | 点击右上角 ✕ 后弹窗消失 |
| 1.3.9 | 按 Esc 不关闭（已知行为） | fireEvent.keyDown(Escape) 后弹窗仍可见 |
| 1.3.10 | 端到端 | 空状态 → 点击 → 弹窗 → 取消 → 回到空状态 |

---

## 3. 测试结果

**总览**: 通过 (PASS)

```
Test Suites: 1 passed, 1 total
Tests:       10 passed, 10 total
Snapshots:   0 total
Time:        2.802 s, estimated 3 s
```

### 3.1 控制台输出

```
PASS src/__tests__/scenario-1.3.test.jsx
  场景 1.3：新建项目引导
    √ 1.3.1 空状态下渲染 Dashboard：显示「暂无项目」与「新建项目」按钮 (91 ms)
    √ 1.3.2 点击「新建项目」按钮弹出新建项目弹窗 (53 ms)
    √ 1.3.3 弹窗打开后「合同名称」输入框获得焦点（autoFocus） (18 ms)
    √ 1.3.4 合同名称输入框可输入 (27 ms)
    √ 1.3.5 点「取消」按钮可关闭弹窗 (38 ms)
    √ 1.3.6 点遮罩（modal-overlay）可关闭弹窗 (25 ms)
    √ 1.3.7 点击 modal-content 内部不会关闭弹窗（事件 stopPropagation） (29 ms)
    √ 1.3.8 点弹窗右上角 ✕ 按钮可关闭弹窗 (28 ms)
    √ 1.3.9 按 Esc 不会关闭弹窗（已知行为：未监听 keydown） (33 ms)
    √ 1.3.10 端到端：空状态 → 点击 → 弹窗 → 取消 → 回到空状态 (38 ms)

Test Suites: 1 passed, 1 total
Tests:       10 passed, 10 total
Snapshots:   0 total
Time:        2.802 s, estimated 3 s
Ran all test suites matching src/__tests__/scenario-1.3.test.jsx.
```

无错误，无 React `act()` 警告，无未捕获异常。

### 3.2 实际观察到的行为

- **1.3.1 空状态渲染**：数据库 query 返回 `[]`，Dashboard 渲染空状态卡片，含「暂无项目，点击新建」文案与「新建项目」按钮。**通过**。
- **1.3.2 点击弹出弹窗**：点击「新建项目」按钮后，`showNewModal=true`，弹窗挂载：
  - `.modal-header` 内 `<span>新建项目</span>` 标题
  - `.modal-header` 内 `✕` 按钮
  - `<label>请输入合同名称</label>`
  - `<input placeholder="合同名称" autoFocus>`
  - 「取消」「确定」按钮（确定初始 disabled，因为 `newName.trim()` 为空）
  - **通过**。
- **1.3.3 autoFocus**：弹窗挂载后 `document.activeElement` 指向合同名称 input（jsdom 中 autoFocus 正常工作）。**通过**。
- **1.3.4 输入框可输入**：`fireEvent.change` 触发 `onChange`，`input.value === '测试项目A'`。**通过**。
- **1.3.5 取消按钮**：点击「取消」后 `showNewModal=false`，`请输入合同名称` 标签与 input 都从 DOM 移除。**通过**。
- **1.3.6 遮罩关闭**：直接选 `.modal-overlay` 元素并 `fireEvent.click(overlay)`，弹窗关闭。**通过**。
- **1.3.7 modal-content 内部不冒泡**：点击 `.modal-content` 时其 `onClick={e => e.stopPropagation()}` 阻止事件冒泡到 `.modal-overlay`，弹窗仍可见。**通过**。
- **1.3.8 ✕ 按钮**：`<button>✕</button>` 单独可被 `getByRole('button', { name: '✕' })` 选中，点击后弹窗关闭。**通过**。
- **1.3.9 Esc 不关闭**：`fireEvent.keyDown(document, { key: 'Escape' })` 后，弹窗仍可见（无 keydown 处理函数）。**通过**——证实场景文档所述的「已知行为：未监听 keydown」。
- **1.3.10 端到端**：空状态 → 点「新建项目」→ 弹窗（含聚焦输入框）→ 点「取消」→ 回到空状态（仍显示「暂无项目」+「新建项目」按钮）。**通过**。

### 3.3 偏差与失败原因

无偏差，无失败。

实现过程曾在 1.3.2 遇到一次小问题：`screen.findByText('新建项目')` 在弹窗打开后会同时匹配到空状态中的「新建项目」按钮和 `.modal-header` 中的标题 `<span>新建项目</span>`，抛 "Found multiple elements"。修改为通过 `document.querySelectorAll('.modal-header span')` 精确选取标题后，问题解决。后续 10 个用例全部一次通过。

---

## 4. 结论

- **测试结果**：通过
- **实现完全符合场景 1.3 的预期**：
  - 点击「新建项目」按钮能弹出新建项目弹窗，且焦点自动落在「合同名称」输入框。
  - 三种关闭方式（取消按钮、遮罩、✕）均按预期关闭弹窗。
  - 弹窗内部点击不会冒泡到遮罩导致误关。
  - Esc 键**确实无效**——证实源码未实现 `keydown` 监听，与场景文档描述一致。
- **覆盖度**：10 个用例覆盖了场景 1.3 所有成功判据。

## 5. 产出文件

- 测试代码：`src/__tests__/scenario-1.3.test.jsx`
- 测试报告：`docs/test-reports/scenario-1.3-report.md`