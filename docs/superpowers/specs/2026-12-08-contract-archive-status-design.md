# 项目归档状态（进行中 / 归档）设计文档

- 日期：2026-12-08
- 分支：`feat/auto-20261208-7af4f443`
- 关联缺口：`docs/测试场景与成功标准.md` 中的 B7「合同状态切换（UI 完全缺失）」

---

## 1. 目标

在项目管理里新增一个「变更项目状态」的操作，项目有两种状态：**进行中** 与 **归档**。

- 归档后，该项目**在右上角切换栏选不到**（切换栏只列进行中的项目）。
- 归档后，项目内**无法进行增删改**，只能**查看**与**导出**数据。
- 项目管理列表里**整行点击进入项目**的跳转行为保留不变（归档项目仍可进入并只读查看）。
- 归档 → 进行中（恢复）随时可做，是归档项目唯一的写操作。

## 2. 现状（代码事实）

| 事实 | 位置 | 影响 |
|---|---|---|
| `contracts.status TEXT NOT NULL DEFAULT '进行中'` 已存在 | `src/main/init.sql` | **无需数据库迁移**，`db_version` 保持 9 |
| `status` 字段没有任何写入方（无 UI、无 IPC、无 service） | 全库 | 本次是「把已有字段接上」，不是加列 |
| 项目管理页已渲染状态列（`进行中` → `tag-green`，其它 → `tag-gray`） | `renderer/pages/ContractsPage.jsx` | 状态列视觉沿用，只需补 `归档` 的取值 |
| 切换栏与项目管理页读同一份合同列表 | `renderer/context/ContractContext.jsx` | 归档过滤必须在这一层统一收口 |
| 写 SQL 全部下沉在 `src/main/services/`（R1），8 个业务域 | `src/main/services/` | 只读守卫必须落在 service 层 |

## 3. 状态口径

| 项 | 决定 |
|---|---|
| 规范值 | `'进行中'` / `'归档'`（中文，与列表现有展示风格一致） |
| 归档判定 | **仅 `'归档'` 视为已归档**；其余取值（含历史遗留 `'已完成'`、空串、NULL）一律视为进行中 |
| 存量数据 | **零改动**。因判定规则宽松，无需 v10 迁移去归一化历史值 |
| 写入通道 | 新增 `contract:setStatus`，ipc 层用 `requireEnum(status, ['进行中','归档'])` 校验（R2） |
| 唯一例外 | `contract.setStatus` 双向允许（进行中 ↔ 归档），它是归档项目唯一的写操作 |

## 4. 架构：双层只读闸门

渲染层隐藏按钮只是体验；**主进程 service 层才是真正的闸门**。本项目有 8 个业务域、约 26 处写调用点，UI 漏一个入口就会往归档项目写脏数据。

```
渲染层（体验层）  →  readOnly 隐藏/禁用所有写入口，保留查看与导出
       ↓
ipc 层（R2 校验）  →  入参白名单校验 + 枚举校验
       ↓
service 层（闸门）  →  contractGuard：归档项目的一切写入被拒（唯一放行 setStatus）
       ↓
DB
```

### 4.1 新增 `src/main/services/contractGuard.js`

```js
// 归档判定：仅 '归档' 视为已归档
const ARCHIVED = '归档';
isArchived(status)                 // → boolean
assertContractWritable(contractId) // 查 contracts.status，归档则 throw
assertRecordWritable(table, id)    // 解析记录归属合同后判定
```

- `assertRecordWritable(table, id)` 的 `table` 来自**服务层固定白名单**（`shipments` / `installations` /
  `outsource_orders` / `credential_platforms` / `acceptance_uploads` / `contract_items`），
  **不是渲染层输入**，不违反 R2（键名/表名不拼进 SQL 的用户可控路径）。
- `update` / `remove` 这类只传记录 id、不传 contractId 的接口，靠它兜住。
- 记录不存在时**不抛错**（交由后续逻辑按「记录不存在」处理），避免改变既有错误语义。

### 4.2 附件（多态）的归属解析

`attachments.source_type` 是多态引用，需要一张固定映射：

| source_type | 归属表 |
|---|---|
| `shipment` | `shipments` |
| `installation` | `installations` |
| `outsource` | `outsource_orders` |
| `credential_platform` | `credential_platforms` |
| `acceptance_upload` | `acceptance_uploads` |

### 4.3 守卫接入点（全部写函数）

| 域 | 函数 |
|---|---|
| contractItems | `create` `update` `remove` `bulkDelete` `bulkMarkSupplement` `reorder` `bulkImport` |
| shipments | `create` `update` `remove` `batchImport` |
| installations | `create` `update` `remove` `batchImport` |
| outsource | `create` `update` `remove` |
| credentials | `createPlatform` `updatePlatform` `removePlatform` `removeAccount` `bulkImport` |
| acceptanceUploads | `create` `update` `remove` |
| attachments | `create` `remove` `removeByPath` |
| contracts | `updateMetadata` `remove` `recalcAmount` |

**放行清单**（归档项目仍可执行）：
- `contract.list` / `contract.setStatus` / `contract.create`（新建项目恒为进行中）
- 全部只读查询与**全部导出**（Excel / Word / 请购单 / 到货确认单 / 项目验收单 / 外协明细表）

> 用户口径「编辑和删除禁用」→ `contract.updateMetadata` 与 `contract.remove` 同样进守卫。
> 归档项目若要删除，需先「恢复为进行中」。

## 5. 渲染层行为

| 位置 | 行为 |
|---|---|
| **顶栏切换栏** `ContractSwitcher` | 只列进行中项目；若当前选中的是归档项目，额外插一行灰色「XXX（已归档）」`disabled` option（不可选中，但看得到在翻哪个）；全部项目都归档时文案由「暂无项目」改为「暂无进行中项目」 |
| **合同上下文** `ContractContext` | 派生 `activeContracts`（非归档）供切换器与「默认选中」使用；`contracts`（全部）供项目管理页使用 |
| **默认选中规则** | 无选中时优先落到**第一个进行中**项目；一个进行中的都没有时才落到第一个归档项目（保证只有归档项目时应用仍可用）。**已显式选中**的归档项目不自动跳走，由切换器用灰字项承接 |
| **项目管理页** `ContractsPage` | 一张表全显示 + 顶部状态筛选（全部 / 进行中 / 归档）；进行中行 → 编辑 · 删除 · **归档**；归档行 → 仅 **恢复**；归档行整行置灰；归档 / 恢复走确认弹窗（弹窗只有 ✕ 关闭入口） |
| **合同详情页** `ContractDetail` | 读到 `contract.status` → `readOnly = status === '归档'`；顶部一条「该项目已归档，仅可查看与导出数据」提示条；`readOnly` 向下传给 5 个 Tab + 3 个验收工作台 |
| **Dashboard** | 默认选中第一个进行中项目（无进行中项目时才选第一个归档项目）；URL 显式指向归档项目时仍可只读查看 |
| **项目详情页入口** | 整行点击跳转保留不变 |

### 5.1 各模块禁用清单

| 模块 | 归档时禁用 | 归档时保留 |
|---|---|---|
| 合同清单 | 新增清单项 / 编辑 / 删除 / 批量更改标记 / 批量删除 / 导入Excel / 行内复选框 | 导出Excel、查看 |
| 发货记录 | 新建 / 编辑 / 删除 / 批量导入 / 详情弹窗内图片上传 | 请购单 / 到货确认单 / 项目验收单导出、图片查看 |
| 安装记录 | 同上 | 同上 |
| 外协记录 | 新建 / 编辑 / 删除 / 导入 / 图片上传 | 外协明细表导出、查看 |
| 项目账号管理 | 新增平台 / 编辑 / 删除 / 导入 / 账号删除 | 查看 |
| 验收上传（3 个工作台） | 新建上传单 / 编辑 / 删除上传单 / 上传确认单 | 查看已有上传单与附件 |

## 6. IPC 与 preload

新增一个 channel（50 → 51）：

```
contract:setStatus   { id: int, status: '进行中' | '归档' }  →  { changes: number }
```

- `src/main/ipc/contracts.js`：注册 handler，`requireInt(id)` + `requireEnum(status, ['进行中','归档'])`
- `src/main/services/contracts.js`：新增 `setStatus(id, status)`，走 `transaction()`
- `src/main/preload.js`：`contract.setStatus(opts)`

## 7. 错误处理

- service 层归档写入失败 → 抛 `Error('项目已归档，不可修改')` → ipc invoke reject → 渲染层 `alert` 提示
- 归档状态下的写按钮**根本不渲染**，正常路径不会触发该错误；错误分支是绕过 UI 时的兜底
- `setStatus` 传非法值 → ipc 层直接 reject（不落库）

## 8. 测试

| 层 | 用例 |
|---|---|
| service | 6 个业务域各 ≥1 条「归档项目写入被拒」；「进行中项目写入正常」；`setStatus` 双向切换生效 |
| ipc | `contract:setStatus` 正常路径 + 非法 status 被拒（R9） |
| 渲染层 | 切换栏不含归档项目、灰字归档项 `disabled`、归档行只剩「恢复」、归档详情页无写按钮且有只读提示、进行中行按钮齐全 |
| 回归 | 既有 733 用例全绿（注意 `contracts-page.test.jsx` 对状态列文本的断言） |

## 9. 文档同步

- `docs/api-reference.md`：channel 表 50 → 51，补 `contract:setStatus`
- `CLAUDE.md`：业务不变量新增「归档项目只读」条目；把 B7「合同状态切换」从「未实现的空白项」移除
- `docs/architecture.md`：补归档只读约束与 guard 模块说明

## 10. 发版与合并

- 提交到工作树分支 `feat/auto-20261208-7af4f443`
- 该分支领先 `main` 14 个提交且 `main` 完全被包含 → **可快进合并**
- 主线仓库 `D:\Desktop\智慧工地项目管理小工具` 合并前切到 `main`，`git merge --ff-only`，再切回原分支
- **默认不推送远端**
