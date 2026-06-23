# 智慧工地项目管理工具 — 实施计划

## 概述

基于设计文档 `docs/superpowers/specs/2026-06-18-smart-construction-management-design.md`，将整个项目分解为可执行的实施阶段和任务。

**技术栈**：Electron + React + SQLite (better-sqlite3) + xlsx  
**项目根目录**：`D:\Desktop\智慧工地项目管理小工具\`  
**源代码目录**：`src/`（Electron main process）、`renderer/`（React 前端）

---

## 阶段 0：项目脚手架搭建

### 任务 0.1：初始化项目结构
- `npm init`，创建 `package.json`
- 安装依赖：electron, react, react-dom, react-router-dom, better-sqlite3, xlsx, electron-builder
- 安装 dev 依赖：webpack, webpack-cli, babel-loader, @babel/core, @babel/preset-react, css-loader, style-loader, html-webpack-plugin
- 创建目录结构：
```
src/
  main/
    main.js          — Electron 主进程
    preload.js       — contextBridge API
    database.js      — SQLite 初始化与查询封装
    ipc-handlers.js  — IPC 事件处理
    init.sql         — DDL 建表语句
renderer/
  index.html
  index.js           — React 入口
  App.jsx            — 路由配置
  pages/
    Dashboard.jsx    — 项目总览看板
    ContractDetail.jsx — 合同详情页（含6个Tab）
  components/
    ...              — 各Tab组件和弹窗
  styles/
    global.css
```
- 配 webpack.config.js（两套配置：main + renderer）
- 配 electron-builder.yml

### 任务 0.2：Electron 主进程骨架
- `main.js`：创建 BrowserWindow，加载 renderer 输出
- `preload.js`：暴露 `window.api.db.query/run`、`window.api.file.*`、`window.api.dialog.*`
- `database.js`：初始化 better-sqlite3，建表，提供 query/run 封装
- `ipc-handlers.js`：注册所有 ipcMain.handle

### 任务 0.3：React 骨架
- `index.html` + `index.js` 入口
- `App.jsx`：HashRouter 路由（`/` → Dashboard, `/contract/:id` → ContractDetail）
- `global.css`：基础样式变量

---

## 阶段 1：数据库层

### 任务 1.1：编写 init.sql
- 全部 DDL：contracts, contract_items, shipments, shipment_items, installations, installation_items, outsource_orders, outsource_items, attachments
- db_version 表

### 任务 1.2：数据库初始化与迁移骨架
- `database.js`：检测 `{userData}/db/` 目录，读取 init.sql 执行
- 迁移回滚逻辑

### 任务 1.3：IPC 处理器
- `ipc-handlers.js`：注册所有 db 操作通道
- `db:query`、`db:run`、`db:transaction`
- `file:selectFiles`、`file:saveFile`、`file:readFile`、`file:deleteFile`
- `dialog:selectExcel`

---

## 阶段 2：项目总览看板（Dashboard）

### 任务 2.1：Dashboard 组件
- **空状态**：无合同 → "暂无项目，点击新建"引导
- **错误状态**：数据库异常 → 红色提示条 + 重试
- **正常状态**：
  - 顶部：项目下拉选择器 + "查看合同详情"按钮
  - 右上：导出项目报表 + 新建项目按钮
  - 统计卡片：合同金额、发货产值、安装产值、外协成本
  - 进度条：发货进度、安装进度
  - 最近动态列表（UNION 查询最近10条）

### 任务 2.2：新建合同弹窗
- Modal 组件：输入合同名称
- 选项：导入 Excel 初始化清单 / 先建空合同
- 确定后跳转到合同详情页

### 任务 2.3：删除合同
- 合同详情页内的删除按钮
- 二次确认弹窗
- 级联删除所有关联数据（SQL 事务）

---

## 阶段 3：合同清单 Tab

### 任务 3.1：合同清单表格
- 表格列：序号 | 系统分类 | 设备名称 | 规格型号 | 单位 | 合同数量 | 单价 | 总价 | 已发货 | 已安装 | 操作
- 增补项黄色底色，分类前加"补:"
- 底部合计行（合同总额、已发产值、已装产值）
- 空状态提示

### 任务 3.2：新增清单项 / 增补设备
- Modal 表单：分类、名称、规格、单位、数量、单价、备注
- 增补设备 = 相同表单 + is_supplement=1 标记
- 保存后刷新表格、重算总额

### 任务 3.3：编辑 / 删除清单项
- 编辑：预填表单 → 修改 → 保存（不影响已有发货/安装记录）
- 删除：有发货/安装记录则禁止删除并提示；否则二次确认后删除

### 任务 3.4：Excel 导入合同清单
- 选择 .xlsx 文件 → 自动匹配中文列名 → 预览 → 导入
- 列映射：序号→sort_order、设备名称→name、规格型号→spec、单位→unit、数量→quantity、单价→unit_price、总价→total_price、备注→remark
- 必填列缺失提示，异常行跳过提示

### 任务 3.5：Excel 导出合同清单
- 导出当前合同清单 + 已发货/已安装汇总

---

## 阶段 4：发货模块

### 任务 4.1：发货记录 Tab（卡片列表）
- 日期范围筛选 + 导出Excel
- 卡片：日期、单号、设备明细、照片数、PDF链接、确认状态
- 已确认：绿色标签 + "📄 查看确认单"按钮
- 待确认：橙色 "📋 客户确认并上传PDF" 按钮
- 点击确认 → 选择PDF → 更新状态
- 查看详情弹窗、删除（二次确认）

### 任务 4.2：发货录入弹窗
- Modal：日期（必填）、单号（可选）、勾选"客户已确认到货"
- 点击「从合同清单选择」→ 弹出清单勾选框 → 勾选后填入表格
- 表格：设备名称 | 规格 | 单位 | 合同量 | 已发货 | 本次数量（输入）
- 动态增删行
- 照片上传（多张）
- 保存：写 shipments + shipment_items + 更新产值
- 校验：至少一项、数量>0、日期必填

### 任务 4.3：客户确认（事后）
- 从发货记录卡片点击「📋 客户确认并上传PDF」
- 文件选择框 → 选PDF → 保存附件 → 更新 customer_confirmed=1

---

## 阶段 5：安装模块

### 任务 5.1：安装记录 Tab（卡片列表）
- 日期范围筛选 + 导出Excel
- 卡片：日期、设备明细+安装位置、照片数、PDF链接、确认状态
- 已确认/待确认按钮逻辑同发货

### 任务 5.2：安装录入弹窗
- Modal：日期（必填）、备注、勾选"客户已确认安装"
- 点击「从合同清单选择」→ 弹出清单勾选框（只显示已发货>0的设备）
- 表格：设备名称 | 规格 | 单位 | 已发货 | 已安装 | 本次安装（输入）| 安装位置（输入）
- 动态增删行
- **校验**：本次+已安装 ≤ 已发货 → 自动显示绿色 ✓；超出 → 红色警告"是否继续？" → 用户确认后可继续
- 照片上传（多张）
- 保存：写 installations + installation_items + 更新产值

---

## 阶段 6：外协模块

### 任务 6.1：外协记录 Tab（卡片列表）
- 按外协单位筛选 + 导出汇总 + 外协总成本显示
- 卡片：单位、类别标签、总金额、日期、备注、照片数、明细摘要
- 查看详情、删除

### 任务 6.2：外协录入弹窗
- Modal：日期、单位、备注
- 费用明细表格：
  - 类别（下拉：设备安装费/安装耗材费）
  - 项目名称、规格型号（可选）、单位、数量、单价 → 自动算总价
  - 动态增删行
  - 导入/导出 Excel 快速复用费用明细
- 底部汇总总金额
- 照片上传（多张）
- 保存：写 outsource_orders + outsource_items

---

## 阶段 7：报表模块

### 任务 7.1：发货报表（交叉表）
- 合同详情页内 Tab 5
- 查询所有发货记录，动态生成列（发货日期）
- 行 = 合同清单项，交叉点 = 该日发货数量
- 汇总列：已发合计、已发产值、剩余
- 日期范围筛选
- 导出Excel

### 任务 7.2：安装报表（交叉表）
- 合同详情页内 Tab 6
- 查询所有安装记录，动态生成列（安装日期）
- 行 = 合同清单项，交叉点 = 该日安装数量
- 汇总列：已装合计、已装产值、安装位置
- 日期范围筛选
- 导出Excel

---

## 阶段 8：全局功能与收尾

### 任务 8.1：导出项目报表
- 从 Dashboard "导出项目报表" 按钮
- 汇总当前合同清单 + 发货/安装产值 + 外协费用到一张 Excel

### 任务 8.2：附件管理
- 图片：缩略图预览 + 点击放大查看
- PDF：链接打开
- 删除记录时清理附件文件
- 按 source_type + source_id 分组

### 任务 8.3：数据一致性校验
- 有记录的清单项不可删除
- 编辑不影响已有记录
- 删除记录自动扣减数量
- 删除发货可能造成安装数>发货数 → 标记警告

### 任务 8.4：打包分发
- electron-builder 配置
- 打包为 Windows 安装包

---

## 执行顺序

```
阶段 0 (脚手架)
  └─→ 阶段 1 (数据库)
       └─→ 阶段 2 (Dashboard)
            └─→ 阶段 3 (合同清单)
                 ├─→ 阶段 4 (发货) ──┐
                 ├─→ 阶段 5 (安装) ──┤
                 └─→ 阶段 6 (外协) ──┤
                                      └─→ 阶段 7 (报表)
                                           └─→ 阶段 8 (收尾)
```

阶段 4/5/6 可并行开发，但受阶段 3 的合同清单数据依赖。
