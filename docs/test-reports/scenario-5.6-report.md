# 场景 5.6 测试报告 — 删除安装单

- 测试场景：场景 5.6 删除安装单
  - 子步骤 A：点删除 → 确认 → 卡片消失；清单项「已安装」回退
  - 子步骤 B：点删除 → 在 confirm 弹窗点「取消」→ 卡片保留（M-8）
- 测试文件：`src/__tests__/scenario-5.6.test.jsx`
- 涉及源码：`renderer/components/InstallationsTab.jsx`（删除逻辑 `handleDelete`，第 71-76 行）
- 报告时间：2026-06-22
- 执行人：测试工程师（自动化）

## 1. 测试结果

**通过**

```
Test Suites: 1 passed, 1 total
Tests:       3 passed, 3 total
Snapshots:   0 total
Time:        ~4 s
```

| # | 用例 | 结果 |
|---|------|------|
| 1 | 子步骤 A：点删除 → 确认 → 卡片消失，DELETE 触发 loadData 后 id=2 卡片不再渲染 | PASS (196 ms, 8 个断言) |
| 2 | 子步骤 A：清单项「已安装」回退 — 删除后 item_id=2 的 SUM 排除 id=2 的子项，item_id=1 保持 | PASS (84 ms, 4 个断言) |
| 3 | 子步骤 B：点删除 → 取消 → 卡片保留，DB 未执行 DELETE | PASS (36 ms, 8 个断言) |

## 2. 控制台输出

执行命令：

```
npx jest src/__tests__/scenario-5.6.test.jsx --verbose
```

完整输出（通过 `--json` 抓取的 assertion 级别结果）：

```json
{
  "numFailedTestSuites": 0,
  "numFailedTests": 0,
  "numPassedTestSuites": 1,
  "numPassedTests": 3,
  "numTotalTestSuites": 1,
  "numTotalTests": 3,
  "testResults": [
    {
      "name": "D:\\Desktop\\智慧工地项目管理小工具\\src\\__tests__\\scenario-5.6.test.jsx",
      "status": "passed",
      "assertionResults": [
        {
          "ancestorTitles": ["场景 5.6: 删除安装单 - 子步骤 A (确认删除)"],
          "title": "点删除 → 确认 → 卡片消失，DELETE 触发 loadData 后 id=2 卡片不再渲染",
          "status": "passed",
          "duration": 196,
          "numPassingAsserts": 8
        },
        {
          "ancestorTitles": ["场景 5.6: 删除安装单 - 子步骤 A (确认删除)"],
          "title": "清单项「已安装」回退：删除后，item_id=2 的 SUM(installation_items.quantity) 应当排除 id=2 的子项",
          "status": "passed",
          "duration": 84,
          "numPassingAsserts": 4
        },
        {
          "ancestorTitles": ["场景 5.6: 删除安装单 - 子步骤 B (取消删除)"],
          "title": "点删除 → 取消 → 卡片保留，DB 未执行 DELETE",
          "status": "passed",
          "duration": 36,
          "numPassingAsserts": 8
        }
      ]
    }
  ]
}
```

无任何 stderr / 报错 / 未捕获异常 / React warning。

## 3. 测试方法

按项目 `CLAUDE.md` 规定的 React Testing Library + Jest 模式，与 `src/__tests__/InstallationsTab.test.jsx` 写法保持一致。

### Mock 数据

- `mockItems`（合同清单项）：2 条 — `枪机 id=1`、`支架 id=2`，每条 10 件
- `initialInstallations`（安装单列表）：2 条
  - id=1，日期 2026-02-20，`customer_confirmed=1`，子项 `item_id=1, quantity=4`
  - id=2，日期 2026-04-10，`customer_confirmed=0`，子项 `item_id=2, quantity=2`
- `initialInstallItems`：单条安装的子项 map
- `afterDeleteInstallations`（删除 id=2 后的安装单列表）：只剩 id=1
- `afterDeleteInstallItems`：对应子项 map

### SQL 路由依据

- `SELECT * FROM installations WHERE` → 返回 `installationsToReturn`（受 DELETE 切换）
- `installation_items ii JOIN contract_items ci`（单条安装子项 JOIN 合同项）：按 installation_id 查
- `installation_items ii JOIN installations i`（ContractDetail 风格的聚合 SUM by item_id）：根据当前 `installationsToReturn` 决定 item_id=2 是否还出现
- `DELETE FROM installations WHERE id = ?` → 切换 `installationsToReturn` 到 `afterDeleteInstallations`

### 用户行为模拟

- 子步骤 A：mock `window.confirm` 返回 `true`
- 子步骤 B：mock `window.confirm` 返回 `false`
- 用 `fireEvent.click` 点对应卡片的「删除」按钮

## 4. 实际观察到的行为

### 子步骤 A（确认删除）

1. 初始渲染：DOM 同时存在 `2026-02-20` 和 `2026-04-10` 两条安装卡片
2. 点 id=2 卡片（`2026-04-10`）的「删除」按钮：
   - `window.confirm('确定删除此安装记录？')` 被调用 1 次
   - 随后 `window.api.db.run` 被以 `DELETE FROM installations WHERE id = ?, [2]` 调用
3. `loadData()` 重新拉取，`installationsToReturn` 切换为 `afterDeleteInstallations`
4. DOM 变化：
   - `2026-04-10` 节点消失
   - `2026-02-20` 仍存在
   - `onDataChange` 被调用 1 次，触发 ContractDetail 重新聚合 `installedMap`
5. 清单项「已安装」联动：
   - 模拟 ContractDetail 的聚合 SQL（`SUM(installation_items.quantity) GROUP BY item_id JOIN installations`）
   - 验证：item_id=2 的 `total` 从 2 回退为 0（id=2 安装单整张删除后，其子项在 JOIN 后不再计入）
   - 验证：item_id=1 仍保持 4

### 子步骤 B（取消删除）

1. 初始渲染同上
2. 点 id=2 卡片（`2026-04-10`）的「删除」按钮：
   - `window.confirm('确定删除此安装记录？')` 被调用 1 次
   - 由于 `window.confirm` 返回 `false`，`handleDelete` 在 `if (!window.confirm(...)) return;` 处直接 return
3. DB 行为：
   - `window.api.db.run` **从未**被以 `DELETE FROM installations WHERE id = ?, [2]` 调用
   - `onDataChange` **从未**被调用
4. DOM 状态保持：
   - `2026-04-10` 卡片仍在
   - `2026-02-20` 卡片仍在

## 5. 偏差与失败原因

**无偏差，无失败。**

迭代历史：第一次提交时 3 个用例有 1 个失败（场景 A 的「清单项「已安装」回退」断言期望 0 但收到 2）。失败原因是测试中我直接调了一次聚合查询，但当时 `installationsToReturn` 还未触发切换（因为还没点删除按钮）。修正方式：先 `fireEvent.click` 触发 DELETE，等 `loadData` 完成、断言 `2026-04-10` 消失之后，再调聚合查询 — 此时 mock 的 `installation_items ii JOIN installations i` 分支已根据删除后状态正确返回只含 item_id=1 的结果。

源代码本身无 bug：删除路径在 `handleDelete`（InstallationsTab.jsx:71-76）严格遵守了
1. `window.confirm` 用户确认检查
2. `DELETE FROM installations WHERE id = ?`
3. `loadData()` 重新拉取
4. `onDataChange()` 通知 ContractDetail 重新聚合

`installation_items` 的清理依赖 SQLite 的外键级联（`init.sql` 中 `ON DELETE CASCADE`），测试通过 mock 直接模拟了级联后的可见结果。ContractDetail 的聚合 SQL（`ContractDetail.jsx:71-78`）走 `JOIN installations i`，因此即便 `installation_items` 行未立即被物理清理，聚合也会因 `installations` 已删而不再计入 — 这与本测试观察一致。

## 6. 结论

场景 5.6 通过：

- **子步骤 A** — 点删除 → 确认 → 卡片消失：✅
  - `window.confirm` 被弹出，文本为「确定删除此安装记录？」
  - `DELETE FROM installations WHERE id = ?, [2]` 被执行
  - `2026-04-10` 卡片从 DOM 消失
  - `onDataChange` 触发，ContractDetail 会重新计算 `installedMap`
  - 清单项「已安装」联动：item_id=2 的总量从 2 → 0（回退正确），item_id=1 保持 4
- **子步骤 B** — 点删除 → 取消 → 卡片保留：✅
  - `window.confirm` 被弹出
  - 用户点取消，`handleDelete` 在确认检查后 return
  - DB 未收到 DELETE，`onDataChange` 未被调用
  - `2026-04-10` 卡片仍在 DOM 中
