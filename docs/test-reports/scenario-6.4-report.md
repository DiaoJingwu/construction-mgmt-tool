# 场景 6.4 + 6.5 测试报告

## 测试信息

- **测试场景**: 6.4 类别下拉固定值 / 6.5 删除外协单
- **测试文件**: `D:\Desktop\智慧工地项目管理小工具\src\__tests__\scenario-6.4.test.jsx`
- **测试组件**: `D:\Desktop\智慧工地项目管理小工具\renderer\components\OutsourceTab.jsx`
- **测试环境**: Jest + jsdom + React Testing Library
- **执行命令**: `npx jest src/__tests__/scenario-6.4.test.jsx`
- **测试日期**: 2026-06-22

---

## 测试结果

| 场景 | 子步骤 | 状态 |
|------|--------|------|
| 6.4 类别下拉固定值 | 验证下拉仅有 2 个固定选项 | PASS |
| 6.4 类别下拉固定值 | 多行明细时下拉仍只有 2 个固定选项 | PASS |
| 6.5 删除外协单 | A - 确认删除, 卡片消失, 总成本回退 | PASS |
| 6.5 删除外协单 | B - 取消删除, 卡片保留 | PASS |

**总体结果**: 4/4 通过 (PASS)

```
Test Suites: 1 passed, 1 total
Tests:       4 passed, 4 total
Snapshots:   0 total
Time:        2.661 s
```

---

## 测试详情

### 场景 6.4 - 类别下拉固定值

**操作**: 点击「记录外协」按钮, 打开外协录入弹窗, 查找明细表中每个类别列的 `<select>` 元素, 验证其 `<option>` 列表。

**预期**: 仅包含「设备安装费」「安装耗材费」两个选项。

**实际观察**:
- 第 1 个测试用例: 默认 1 行明细, 找到 1 个 `<select>` 元素, 2 个 `<option>`, 文本顺序为 `['设备安装费', '安装耗材费']`, 与 `OutsourceTab.jsx:7` 的 `CATEGORIES = ['设备安装费', '安装耗材费']` 常量一致。
- 第 2 个测试用例: 点击「+ 添加一行」2 次, 共有 3 行明细, 找到 3 个 `<select>`, 全部都是同样的 2 个选项, 没有额外选项, 满足「下拉无其他选项」的判据。

**成功判据达成**: 下拉无其他选项。

---

### 场景 6.5 A - 确认删除外协单

**前置条件**: 模拟返回 2 条外协单 (华润安装 8500 + 宏达施工 3000), 总成本 11500。

**操作序列**:
1. 等待两张卡片加载完成
2. 验证初始总成本 = 11,500
3. 找到华润安装卡片的「删除」按钮
4. mock `window.confirm` 返回 `true` (用户点「确定」)
5. 点击「删除」按钮
6. 等待 `DELETE FROM outsource_orders WHERE id = ?` SQL 被执行
7. 验证 `orderId = 1` (华润安装) 被传入
8. 等待 UI 重新渲染
9. 验证华润安装卡片消失
10. 验证宏达施工卡片保留
11. 验证总成本 = 3,000
12. 验证 `onDataChange` 回调被调用 (联动)

**实际观察**:
- `window.confirm` 被调用, 入参为 `'确定删除此外协记录？'` (与 `OutsourceTab.jsx:77` 一致)
- `window.api.db.run` 被调用, SQL 为 `DELETE FROM outsource_orders WHERE id = ?`, 参数 `[1]`
- 卡片列表更新, 华润安装消失, 宏达施工保留
- 顶部「外协总成本」从 11,500 回退到 3,000
- `onDataChange` 被调用 (父组件可重新拉取 Dashboard)

**成功判据达成**: A 级联删除生效, 卡片消失且总成本回退。

---

### 场景 6.5 B - 取消删除外协单

**前置条件**: 同 6.5 A, 模拟返回 2 条外协单。

**操作序列**:
1. 等待两张卡片加载完成
2. 验证初始总成本 = 11,500
3. mock `window.confirm` 返回 `false` (用户点「取消」)
4. 点击宏达施工的「删除」按钮
5. 等待 50ms 防止遗漏
6. 验证 `DELETE FROM outsource_orders` 未被调用
7. 验证两张卡片都还在
8. 验证总成本 = 11,500 (保持不变)

**实际观察**:
- `window.confirm` 被调用一次, 入参同 A
- `window.api.db.run` 的调用记录中没有 `DELETE FROM outsource_orders` 语句
- 华润安装与宏达施工两张卡片都保留
- 顶部「外协总成本」保持 11,500 不变

**成功判据达成**: B 取消生效, 数据保留。

---

## 控制台输出 (节选)

测试运行过程中, React 抛出 4 条 `act()` 警告, 来自 `OutsourceTab.jsx:28` 和 `OutsourceTab.jsx:37` 的 `setOrders`/`setOrderItems` 状态更新未被 `act()` 包裹:

```
console.error
  An update to OutsourceTab inside a test was not wrapped in act(...).

  ...
> 28 |     setOrders(data);
> 37 |     setOrderItems(itemsMap);

  at loadData (renderer/components/OutsourceTab.jsx:28:5)
  at loadData (renderer/components/OutsourceTab.jsx:37:5)
```

**说明**:
- 这些是 React 18/19 的开发环境警告, 不是测试失败。
- 根因: `OutsourceTab.jsx` 的 `loadData` 函数使用 `data.forEach(async (o) => { ... })` 异步遍历, 但没有 `await`, 内部 `setOrderItems(itemsMap)` 立刻以空 map 状态更新了一次, 后续异步查询又触发一次 setState (由于 `setState` 在已经 unmounted 的组件中, React 触发更新警告)。
- 这些警告不影响功能正确性, 但建议在 `loadData` 内部用 `await Promise.all` 改造。

---

## 偏差与备注

- **未发现功能偏差**: 4 个测试场景全部符合预期结果。
- **M-8 备注**: `handleDelete` (OutsourceTab.jsx:77) 使用浏览器原生 `window.confirm` 弹窗, 测试中通过 `window.confirm = jest.fn()` 模拟用户点击, 验证了「确定」「取消」两条分支。
- **联动验证**: 测试中通过 mock `onDataChange` 回调函数验证父组件联动, 确认删除后会通知父组件重新拉取数据。
- **async 警告 (已知问题)**: `loadData` 内部使用 `forEach(async)` 模式而非 `for...of`/`Promise.all`, 触发 React act() 警告。这是一个独立的代码质量改进点, 不在本次测试范围。

---

## 结论

**测试结果: 通过 (PASS)**

场景 6.4 与 6.5 的全部 4 个子测试均通过, 实现了预期的「成功判据」:
- 6.4: 子表类别下拉固定为「设备安装费」「安装耗材费」2 个选项, 无其他选项
- 6.5 A: 确认删除后卡片消失, 总成本从 11,500 回退到 3,000
- 6.5 B: 取消删除后卡片保留, 总成本保持 11,500 不变
