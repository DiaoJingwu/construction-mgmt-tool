# 发货记录导出功能设计

## 概述

在 ShipmentsTab 中，每个发货记录卡片上增加两个导出按钮：
1. **导出请购单** — Excel (.xlsx)，基于参考模板替换清单数据
2. **导出到货确认单** — Word (.docx)，基于参考模板替换清单数据

同时扩展合同数据模型，存储导出所需的元数据字段。

## 模板文件

| 文件 | 路径 | 用途 |
|------|------|------|
| 请购单模板 | `src/templates/请购单模板.xlsx` | 保留全部格式，替换数据行 |
| 到货确认单模板 | `src/templates/到货确认单模板.docx` | 保留全部格式，替换收货清单表格 |

模板由用户提供标准文件，放入 `src/templates/` 目录，打包时随应用发布。

## 数据库变更 (v3 Migration)

在 `contracts` 表新增字段：

```sql
ALTER TABLE contracts ADD COLUMN contract_no TEXT;
ALTER TABLE contracts ADD COLUMN client_name TEXT;
ALTER TABLE contracts ADD COLUMN signing_org TEXT;
ALTER TABLE contracts ADD COLUMN delivery_address TEXT;
ALTER TABLE contracts ADD COLUMN contact_person TEXT;
ALTER TABLE contracts ADD COLUMN our_rep TEXT;
ALTER TABLE contracts ADD COLUMN project_overview TEXT;
```

## 技术方案

### Excel 请购单 — 模板拷贝 + 数据替换

1. 用 `xlsx` 库读取模板文件（保留合并单元格、列宽等格式）
2. 将模板 sheet 转为 aoa（二维数组）
3. 找到数据起始行（表头行之后），删除旧数据行
4. 插入当前发货记录的实际数据行
5. 更新填表人、填表日期
6. 另存为新文件

### Word 到货确认单 — XML 直接替换

1. 用 `adm-zip` 打开模板 docx（docx 本质是 ZIP）
2. 读取 `word/document.xml`
3. 定位收货清单表格（`<w:tbl>` 中的第二个表格）
4. 替换表格中的数据行（保留表头行和合计行结构）
5. 重新打包为 docx
6. 另存为新文件

**无需新增 npm 依赖**，`adm-zip` 已在项目中可用。

## 合同编辑 UI

在 ContractDetail 页增加"编辑合同信息"按钮，弹出 Modal 编辑：
- 合同编号 (contract_no)
- 甲方单位名称 (client_name)
- 签约单位 (signing_org)
- 配送地址 (delivery_address)
- 收货联系人 (contact_person)
- 乙方负责人 (our_rep)
- 项目概况 (project_overview)

## ShipmentCard 按钮

每个卡片底部增加两个小按钮：
- 📋 请购单 — 读合同元数据 + 发货明细 → 生成 Excel → 保存对话框 → 打开文件
- 📋 到货确认单 — 读合同元数据 + 发货明细 → 生成 Word → 保存对话框 → 打开文件

导出数据流程：
1. 查询合同元数据（新增字段）
2. 查询该发货记录的 shipment_items（JOIN contract_items 获取 name, spec, unit, unit_price, total_price）
3. 调用 IPC 生成文件
4. 弹出保存对话框，用户选择路径
5. 自动打开生成的文件

## 涉及文件

| 文件 | 变更类型 |
|------|----------|
| `src/main/init.sql` | 新增字段 DDL |
| `src/main/database.js` | v3 migration |
| `src/main/ipc-handlers.js` | 新增 `contract:update`、`excel:generateRequisition`、`docx:generateConfirmation` |
| `src/main/preload.js` | 暴露新 API |
| `renderer/components/ShipmentCard.jsx` | 增加导出按钮 |
| `renderer/pages/ContractDetail.jsx` | 合同元数据编辑 |
| `src/templates/` | 新增目录，存放模板文件 |

## 测试要点

- 模板文件存在性验证
- Excel 导出：合并单元格保留、数据行正确替换
- Word 导出：表格结构保留、XML 正确重组
- 合同元数据 CRUD
- 空数据（无合同元数据时）的默认处理
- 补项（is_supplement）在导出中的标记
