# 测试报告：场景 3.8 「导出 Excel 清单」

## 测试结果：通过

## 测试概述

| 项目 | 内容 |
|------|------|
| 测试场景 | 场景 3.8 「导出 Excel 清单」（合同清单 Tab） |
| 测试文件 | `src/__tests__/scenario-3.8.test.jsx` |
| 测试日期 | 2026-06-22 |
| 执行命令 | `npx jest src/__tests__/scenario-3.8.test.jsx` |
| 测试框架 | Jest + React Testing Library (jsdom 环境) |
| 结论 | **通过 (1/1)** |

## 控制台输出

```
PASS src/__tests__/scenario-3.8.test.jsx
  场景 3.8 导出 Excel 清单
    √ 清单有数行 → 点击「导出Excel」→ 弹出保存对话框、文件名含合同名、xlsx 行数与表格一致 (162 ms)

Test Suites: 1 passed, 1 total
Tests:       1 passed, 1 total
Snapshots:   0 total
Time:        3.502 s
Ran all test suites matching src/__tests__/scenario-3.8.test.jsx.
```

## 测试场景

**前置条件**：合同 `海怡英济项目` 下含 3 条清单项（200万POE枪机、枪机支架、电源线2*1.5）。

**操作**：在 ContractDetail 页面（合同清单 Tab）点击工具栏中的「导出Excel」按钮。

**预期结果**：
1. 弹出系统保存对话框（通过 IPC `excel:generateWorkbook` 触发）
2. 文件名包含合同名，并以 `.xlsx` 结尾
3. 生成的 xlsx 文件可被解析，行数与清单表格一致

## 测试实现要点

### 1. Mock 数据
- `mockContract`: id=1, name="海怡英济项目", contract_amount=6500
- `mockItems`: 3 条清单项
  - 200万POE枪机（10 × 325 = 3250）
  - 枪机支架（10 × 35 = 350）
  - 电源线2*1.5（1000 × 2.9 = 2900）
- `mockShipped`: 项1 已发货 10
- `mockInstalled`: 项1 已安装 8

### 2. 关键 mock 策略
- 用 `mockImplementation` 根据 SQL 关键字分发返回不同 mock 数据
- **真实模拟 IPC 主进程 `excel:generateWorkbook`**：使用 `xlsx` 库构造 workbook、调用 `XLSX.write` 写为 buffer、按 `defaultName` 写入 `os.tmpdir()` 下的临时目录；测试结束自动清理
- 这样前端层（按钮触发 → IPC 调用）和模拟的 IPC 主进程层（xlsx 生成 → 文件落盘）都被覆盖验证

### 3. 验证点（9 项断言）
1. `window.api.excel.generateWorkbook` 被调用 1 次（保存对话框被触发）
2. `defaultName === "海怡英济项目_合同清单.xlsx"`，且包含合同名、以 `.xlsx` 结尾
3. `sheets.length === 1`，sheet 名 = 「合同清单」
4. `rows.length === 3 + 1`（表头 1 行 + 3 条清单项）
5. 表头列序：`['序号', '系统分类', '设备名称', '规格型号', '单位', '合同数量', '单价', '总价', '已发货', '已安装', '备注']`
6. 数据行第 1 行设备名 = 「200万POE枪机」、规格 = 「DS-2CD2T47」、单位 = 「台」、合同数量 = 10
7. 文件真实写到磁盘，`fs.existsSync === true`，`path.basename === "海怡英济项目_合同清单.xlsx"`
8. 反向 `XLSX.read` 解析文件：Sheet 名 = `['合同清单']`，`sheet_to_json` 返回 4 行（第 1 行表头、第 2-4 行分别是 3 条设备）
9. 成功后 `window.alert('已导出: ' + ...)` 被调用

## 实际观察到的行为

- ContractDetail 页面成功渲染，合同名「海怡英济项目」显示，3 条清单项均出现在表格中
- 点击「导出Excel」按钮后，`handleExportItems` 异步逻辑完整执行：
  - 构造表头 + 3 条数据行（11 列）
  - 调用 `window.api.excel.generateWorkbook` 传入 `defaultName: "海怡英济项目_合同清单.xlsx"`
- 模拟的 IPC 主进程用真实的 `xlsx` 库生成 buffer、写盘到 `os.tmpdir()` 临时目录，返回完整路径
- 文件可被 `XLSX.read` 反向解析，sheet 名「合同清单」、总行数 4 行（与构造的 rows 数量完全一致）
- `alert('已导出: ...')` 被成功触发

## 偏差与失败原因

无。所有 9 项断言全部通过，无失败、无偏差。

实现细节确认：
- 文件命名规则：`${contract.name}_合同清单.xlsx`，与设计文档一致
- 列序与场景 3.7 导入规范匹配：`[序号, 系统分类, 设备名称, 规格型号, 单位, 合同数量, 单价, 总价, 已发货, 已安装, 备注]`
- 单 sheet 输出，与 2.3 项目报表的 5 sheet 不同（场景 3.8 只导出合同清单）

## 相关文件

- 测试文件：`D:\Desktop\智慧工地项目管理小工具\src\__tests__\scenario-3.8.test.jsx`
- 被测组件：`D:\Desktop\智慧工地项目管理小工具\renderer\pages\ContractDetail.jsx`（`handleExportItems` 函数，164-186 行；工具栏「导出Excel」按钮，324 行）
- IPC 处理：`D:\Desktop\智慧工地项目管理小工具\src\main\ipc-handlers.js`（`excel:generateWorkbook`，78-94 行）
- 测试桥接 mock：`D:\Desktop\智慧工地项目管理小工具\jest-setup.js`
- 场景文档：`D:\Desktop\智慧工地项目管理小工具\docs\测试场景与成功标准.md`（217-220 行）

## 结论

场景 3.8 的「导出 Excel 清单」功能在前端层（按钮触发 → 数据准备 → IPC 调用）与模拟的 IPC 主进程层（xlsx 生成 → 文件落盘）均按设计文档工作正常。文件名包含合同名、`.xlsx` 格式、行数（含表头 = 清单项数 + 1）与表格一致、文件可被反向解析。测试通过。