# 发货/安装批量导入设计

## 概述

为发货记录和安装记录 Tab 各增加 Excel 矩阵报表式批量导入功能，解决项目进行到一半时历史数据录入繁琐的问题。

## 背景

- 项目已支持合同清单 Excel 导入（`ContractDetail.jsx`）和外协记录 Excel 导入（`OutsourceTab.jsx`）
- 发货记录和安装记录目前只能逐条手动录入
- 用户手头有类似发货报表/安装报表格式的 Excel 数据需要批量初始化

## 设计

### UI 布局

在 ShipmentsTab 和 InstallationsTab 的工具栏各增加两个按钮：

```
[记录发货]              [下载模板] [从Excel导入] [导出到货确认单]
[记录安装]              [下载模板] [从Excel导入] [导出项目验收单]
```

- **下载模板**：基于当前合同清单，通过已有的 `excel:generateWorkbook` 生成与报表格式一致的空白矩阵 Excel
- **从Excel导入**：选择填好的 Excel → 解析 → 预览弹窗确认 → 通过专用 IPC handler 批量写入

### 模板格式

与现有 ShipmentReport / InstallReport 的列结构一致：

```
  A     B       C     D    E    F     G       H           I           J
┌────┬──────┬─────┬────┬───┬────┬─────┬──────────┬──────────┬──────────┬───┐
│序号│设备名│规格 │单位│合同│单价│总价 │2025-__-__│2025-__-__│2025-__-__│...│
├────┼──────┼─────┼────┼───┼────┼─────┼──────────┼──────────┼──────────┼───┤
│ 1  │摄像头│DS-2│ 台 │10 │800 │8000 │          │          │          │   │
│ 2  │补:线 │CAT6│ 箱 │ 5 │200 │1000 │          │          │          │   │
└────┴──────┴─────┴────┴───┴────┴─────┴──────────┴──────────┴──────────┴───┘
```

规则：
- 前 7 列固定（序号/名称/规格/单位/合同量/单价/总价），与报表格式一致，只读参考，导入时忽略
- 第 8 列起识别日期列：表头匹配 `YYYY-MM-DD` 或 `YYYY/MM/DD` 格式的列作为日期
- 非日期格式的表头列（如末尾的"已发合计""已发产值""剩余"等汇总列）自动跳过
- 补充项（`is_supplement=1`）名称前自动加"补:"前缀以区别于常规项
- 模板日期占位符使用 `YYYY-__-__` 引导用户填写正确格式
- 数据行按 `sort_order` 排序（先常规项后补充项），第 1 行数据对应第 1 个合同物料

### 导入流程

1. 用户点击"从Excel导入"
2. 选择 Excel 文件 → `excel:parseWorkbook` 解析为 2D 数组
3. 解析表头行：遍历第 8 列起，正则匹配日期格式，收集日期列表
   - 若 0 个日期列：弹窗报错"未在表头中找到日期列，请确认模板格式"
4. 解析数据行：按行号匹配合同清单物料（第 1 行数据对应 sort_order 最小的物料）
   - 同时校验每行"名称+规格"是否与预期合同物料一致，不一致则弹窗警告（不阻塞导入，用户确认后可继续）
5. 处理数组行可能长度不一的情况（Excel 可能省略尾部空单元格），缺失单元格视为 0
6. 弹出预览弹窗：
   - 展示将创建的记录数、每条记录的物料数和总件数
   - 标注超量警告（发货超合同量 → 黄色、安装超已发量 → 红色），不阻塞保存
7. 用户确认后通过专用 IPC handler 批量写入（事务包裹）

### 数据库写入

新增两个 IPC handler，事务内批量写入。注意：`database.js` 的 `run()` 在每次调用时执行 `saveDb()`，会重置 sql.js 的 `last_insert_rowid`。`run()` 已在内部捕获这些值，handler 中应使用 `run()` 的返回值而非调用 sql.js 内部 API。

```
shipment:batchImport { contractId, imports: [{ date, items: [{ item_id, quantity }] }] }
  → { count: N }  // N = 创建的发货记录数

installation:batchImport { contractId, imports: [{ date, items: [{ item_id, quantity }] }] }
  → { count: N }  // N = 创建的安装记录数
```

handler 内部使用 `db.transaction()` 包裹所有 INSERT，确保全部成功或全部回滚。事务回调必须是同步的——不能包含 `await` 或异步 I/O。

关键决策：
- 整批一个事务：全部成功或全部回滚
- 发货的 `doc_no` 导入时为空，用户可事后编辑补充；安装记录表无此字段
- `customer_confirmed` 导入时为 0
- 不做重复导入保护，由用户在预览界面判断
- 只有 `quantity > 0` 的明细行才写入 `shipment_items` / `installation_items`

### Preload 桥接

```js
window.api.shipment.batchImport(opts)      // → { count: N }
window.api.installation.batchImport(opts)   // → { count: N }
```

### 数量校验

- 发货：当前累计已发 + 本次导入 > 合同量 → 黄色警告，不阻塞
- 安装：当前累计已装 + 本次导入 > 已发量 → 红色警告，不阻塞（与现有 B10 行为一致）
- 注意：报表"剩余"列用合同量做基线，安装校验用已发量做基线，两者口径不同（预存行为，保持一致）

### 涉及文件

| 文件 | 变更 |
|------|------|
| `renderer/components/ShipmentsTab.jsx` | 新增"下载模板""从Excel导入"按钮、解析函数、预览弹窗 |
| `renderer/components/InstallationsTab.jsx` | 同上 |
| `src/main/ipc-handlers.js` | 新增 `shipment:batchImport`、`installation:batchImport` handler |
| `src/main/preload.js` | 暴露 `window.api.shipment.batchImport`、`window.api.installation.batchImport` |
| `jest-setup.js` | 新增 `shipment.batchImport`、`installation.batchImport` mock（返回 `{ count: N }`） |
| `src/__tests__/` | 新增 `scenario-batch-import.test.jsx` 测试文件 |

## 测试

### 单元测试（Jest）

| 场景 | 输入 | 预期 |
|------|------|------|
| 正常导入发货 | 2 日期 × 3 物料矩阵 | 创建 2 条 shipment，各含对应 shipment_items |
| 正常导入安装 | 同上 | 创建 2 条 installation，各含对应 installation_items |
| 模板下载 | 合同有 3 常规 + 1 补充项 | 生成 4 行数据的 Excel，补充项名带"补:"前缀 |
| 空日期列 | 表头无日期格式列 | 弹窗报错"未在表头中找到日期列" |
| 部分日期为空列 | 1 个日期列 + 1 个非日期列 | 只识别 1 个日期列，跳过非日期列 |
| 物料名称不匹配 | Excel 第 2 行名称与预期不一致 | 弹窗警告行号对应的名称不匹配 |
| 发货超合同量 | 导入量 + 已发 > 合同量 | 预览黄色警告，确认后正常写入 |
| 安装超已发量 | 导入量 + 已装 > 已发量 | 预览红色警告，确认后正常写入 |
| 空数量跳过 | 某物料某日期数量为 0 或空 | 不写入该 shipment_item |
| 事务回滚 | 导入过程中某行数据非法 | 整批回滚，0 条记录创建 |
| 数组行长度不一 | Excel 省略尾部空列 | 缺失单元格视为 0，正常导入 |
| 下载模板后合同清单被修改 | 模板 5 行，合同现 6 行 | 行号对应校验时发现名称不匹配，警告 |

### 手动验证

1. `npm run dev` 启动应用
2. 打开任意合同 → 合同清单标签页，确认有物料数据
3. 切换到发货记录标签页，点击"下载模板"，确认生成文件并打开
4. 在模板中填入日期和数量，保存
5. 点击"从Excel导入"，选择文件，确认预览内容正确
6. 确认导入，检查发货记录列表和发货报表
7. 重复步骤 3-6 测试安装记录

## 未涉及

- 不涉及 OutsourceTab（已有 Excel 导入）
- 不涉及 ContractDetail 合同清单导入（已有）
- 不涉及报表导出按钮（B4/B5，仍为 stub）
- 不修改现有单条录入的 handleSave 事务问题（已知缺陷，独立修复）
