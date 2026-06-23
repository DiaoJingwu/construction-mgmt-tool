# 测试报告：场景 2.3 「导出项目报表」按钮

## 测试结果：通过

## 测试概述

| 项目 | 内容 |
|------|------|
| 测试场景 | 场景 2.3 「导出项目报表」按钮 |
| 测试文件 | `src/__tests__/scenario-2.3.test.jsx` |
| 测试日期 | 2026-06-22 |
| 执行命令 | `npx jest src/__tests__/scenario-2.3.test.jsx` |
| 测试框架 | Jest + React Testing Library (jsdom 环境) |
| 结论 | **通过 (1/1)** |

## 控制台输出

```
PASS src/__tests__/scenario-2.3.test.jsx
  场景 2.3 导出项目报表
    √ 点击「导出项目报表」应生成包含 5 个 sheet 的 xlsx 文件，文件名 `测试项目A_项目报表.xlsx` (179 ms)

Test Suites: 1 passed, 1 total
Tests:       1 passed, 1 total
Snapshots:   0 total
Time:        2.052 s
Ran all test suites matching src/__tests__/scenario-2.3.test.jsx.
```

## 测试场景

**前置条件**：合同 `测试项目A` 含 2 条清单项（风机盘管、控制箱）、2 条发货记录、1 条安装记录、1 条外协记录。

**操作**：在 Dashboard 中点击「导出项目报表」按钮。

**预期结果**：
1. 弹出系统保存对话框，文件名为 `测试项目A_项目报表.xlsx`
2. 生成的 xlsx 文件包含 5 个 sheet：项目概览、合同清单、发货记录、安装记录、外协记录

## 测试实现要点

### 1. Mock 数据
- `mockContract`: id=1, name="测试项目A", contract_amount=5000
- `mockItems`: 风机盘管（100×10）、控制箱（50×20）
- `mockShipments`: SH-001 风机盘管 60 台、SH-002 控制箱 20 台
- `mockInstalls`: 风机盘管 30 台，位置 "A区1楼"
- `mockOutsources`: XX公司 辅材 10 套 × 80

### 2. 关键 mock 策略
- 使用 `mockImplementation` 根据 SQL 内容返回对应数据
- 覆盖 `window.api.excel.generateWorkbook` 模拟 IPC 主进程真实行为：使用 `xlsx` 库生成 5 个 sheet，调用 `XLSX.write` 写为 buffer，写入临时目录下的 `${defaultName}` 文件，返回目标路径

### 3. 验证点（9 项断言）
1. `generateWorkbook` 被调用 1 次
2. 调用参数 `defaultName === "测试项目A_项目报表.xlsx"`
3. 调用参数 `sheets.length === 5`
4. 临时文件实际存在于磁盘上
5. `path.basename` 等于 `测试项目A_项目报表.xlsx`
6. 通过 `XLSX.read` 反向解析写盘文件
7. `wb.SheetNames.length === 5`
8. `wb.SheetNames` 顺序为：`['项目概览', '合同清单', '发货记录', '安装记录', '外协记录']`
9. 成功 alert 含 `报表已导出` 字样

## 实际观察到的行为

- Dashboard 成功渲染，显示合同名称 `测试项目A`、统计卡片
- 点击「导出项目报表」按钮后，`handleExportReport` 异步逻辑完整执行：
  - Promise.all 拉取 5 个数据集（合同、清单、发货、安装、外协）
  - 构造 5 个 sheet 的数据行（含表头）
  - 调用 `window.api.excel.generateWorkbook` 传入正确 `defaultName`
- 模拟实现成功生成 xlsx 文件，文件可被 `XLSX.read` 正确解析
- 5 个 sheet 名称与规范完全一致
- 成功 alert 弹出

## 偏差与失败原因

无。所有 9 项断言全部通过，无失败、无偏差。

## 相关文件

- 测试文件：`D:\Desktop\智慧工地项目管理小工具\src\__tests__\scenario-2.3.test.jsx`
- 被测组件：`D:\Desktop\智慧工地项目管理小工具\renderer\pages\Dashboard.jsx`（`handleExportReport` 函数，82-190 行）
- IPC 处理：`D:\Desktop\智慧工地项目管理小工具\src\main\ipc-handlers.js`（`excel:generateWorkbook`，78-94 行）
- 测试桥接 mock：`D:\Desktop\智慧工地项目管理小工具\jest-setup.js`
- 场景文档：`D:\Desktop\智慧工地项目管理小工具\docs\测试场景与成功标准.md`（83-87 行）

## 结论

场景 2.3 的「导出项目报表」功能在前端层（按钮触发 → 数据准备 → IPC 调用）与模拟的 IPC 主进程层（xlsx 生成 → 文件落盘）均按设计文档工作正常。文件命名规则、5 个 sheet 数量与名称均符合成功判据。测试通过。
