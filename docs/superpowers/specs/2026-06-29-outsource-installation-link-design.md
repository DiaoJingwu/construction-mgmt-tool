# 外协记录关联安装记录 — 设计规格

## 概述

在外协记录（`outsource_orders`）与安装记录（`installations`）之间建立可选的一对一关联：一条外协记录可以选择关联一条安装记录，一条安装记录最多只能被一条外协记录关联。

## 需求动机

当前外协记录和安装记录是完全独立的。实际业务中，外协施工往往对应某次安装——用户希望在录入外协费用时能关联到具体的安装记录，并在卡片和详情中看到关联信息。

## 数据库改动

### 新字段

`outsource_orders` 表新增 `installation_id` 字段：

```sql
ALTER TABLE outsource_orders ADD COLUMN installation_id INTEGER REFERENCES installations(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_outsource_orders_installation ON outsource_orders(installation_id);
```

- `installation_id` 可为 NULL（NULL 表示未关联）
- UNIQUE INDEX 保证一条安装记录最多关联一条外协记录（数据库层面兜底）
- `ON DELETE SET NULL`：删除安装记录时，关联的外协记录不会删除，只是 `installation_id` 自动清空

### 迁移

新增 v5 迁移，在 `database.js` 的 `runMigrations()` 中实现：

```
if (currentVersion < 5) {
  if (!columnExists('outsource_orders', 'installation_id')) {
    db.run('ALTER TABLE outsource_orders ADD COLUMN installation_id INTEGER REFERENCES installations(id) ON DELETE SET NULL');
  }
  db.run('CREATE UNIQUE INDEX IF NOT EXISTS idx_outsource_orders_installation ON outsource_orders(installation_id)');
  db.run('INSERT INTO db_version (version) VALUES (5)');
}
```

同时更新 `init.sql` 中 `outsource_orders` 建表语句，加入 `installation_id` 字段。

## 功能行为

### 新增外协：选择安装记录

在外协录入弹窗中：
- 表单区域新增一行，显示「关联安装：**未选择**」+「选择安装记录」按钮
- 点击按钮弹出安装记录选择器（Modal）
- 选择器中列出当前合同下**未被其他外协关联的安装记录**，显示：日期、设备摘要（如 `摄像头×4、交换机×2`）、确认状态
- 选中一条后弹窗关闭，外面显示「关联安装：**2026-06-20**」
- 旁边有 ✕ 按钮可清空选择
- 不选也完全正常，保存后 `installation_id` 为 NULL

### 编辑外协：修改或清空关联

编辑外协时：
- 如果已有关联，显示当前关联的安装日期
- 可以点击「选择安装记录」换绑（当前已关联的那条安装也会出现在列表中，因为编辑场景下这条安装仍属当前外协）
- 可以点 ✕ 清空关联
- 保存时更新 `installation_id`

### 安装记录选择器

- 查询范围：当前合同下所有安装记录
- 过滤条件：`installation_id IS NULL`（未被关联）的安装记录。但如果正在编辑一条已有关联的外协，当前关联的那条安装记录也要显示（避免自己占着不让改）
- 排序：按日期倒序
- 列表显示：日期 | 设备摘要 | 确认状态
- 单选（不是多选），选中后直接关闭弹窗

### 外协卡片

如果 `outsource_order.installation_id` 不为 NULL，在卡片上多显示一行：

```
🔧 关联安装：2026-06-20
```

没有关联则不显示此行。

### 外协详情弹窗

如果有关联安装记录，在备注下方、费用明细上方新增一个区域：

```
关联安装记录
日期：2026-06-20
设备明细：摄像头 ×4、交换机 ×2、录像机 ×1
```

设备明细数据从 `installation_items` + `contract_items` 联合查询获取。

没有关联则不显示此区域。

## UI 改动

### OutsourceTab.jsx

新增状态：
- `showInstallSelector` (bool) — 控制安装选择器 Modal
- `availableInstallations` (array) — 可选的安装记录列表
- `selectedInstallationId` (number|null) — 当前选中的安装 ID
- `selectedInstallationInfo` (object|null) — 选中安装的基本信息（日期等），用于表单显示

新增函数：
- `openInstallSelector()` — 查询可选安装列表，打开选择器
- `handleConfirmInstallSelect()` — 确认选择，更新 `selectedInstallationId` 和 `selectedInstallationInfo`

改动 `handleSave()`：
- INSERT/UPDATE 时写入 `installation_id`

改动 `handleEdit()`：
- 回填 `selectedInstallationId` 和 `selectedInstallationInfo`

改动 `resetForm()`：
- 清空 `selectedInstallationId` 和 `selectedInstallationInfo`

改动 `renderModal()`：
- 表单区域加入「关联安装」选择行

新增 Modal（`renderInstallSelector`）：
- 沿用现有 `renderShipmentSelector` 的样式
- 表格列：单选 | 日期 | 设备摘要 | 确认状态

### OutsourceCard.jsx

接收新 prop：
- `linkedInstallation` (object|null) — `{ record_date }` 或 null

渲染：
- 有关联时显示 `🔧 关联安装：{record_date}`

### OutsourceDetailModal.jsx

接收新 prop：
- `linkedInstallation` (object|null) — `{ record_date, items: [{ name, quantity }] }` 或 null

渲染：
- 有关联时在备注下方显示关联安装信息区域

### database.js

- `runMigrations()` 新增 v5 分支

### init.sql

- `outsource_orders` 建表语句加入 `installation_id` 字段

## 文件改动清单

| 文件 | 改动类型 |
|------|----------|
| `src/main/init.sql` | 修改 `outsource_orders` 建表语句 |
| `src/main/database.js` | `runMigrations()` 新增 v5 |
| `renderer/components/OutsourceTab.jsx` | 新增状态、函数、Modal；改动 save/edit/reset/modal |
| `renderer/components/OutsourceCard.jsx` | 新 prop + 关联信息行 |
| `renderer/components/OutsourceDetailModal.jsx` | 新 prop + 关联安装区域 |

无其他文件改动。

## 不在范围内

- 不在安装记录侧显示"被哪条外协关联了"
- 不级联删除（删除安装记录只清空关联，不删除外协）
- 不支持一条外协关联多条安装
- 不修改安装记录的 UI

## 测试要点

1. 新增外协 → 选择安装 → 保存 → 卡片显示关联日期
2. 新增外协 → 不选安装 → 保存 → 卡片不显示关联行
3. 编辑外协 → 更换安装 → 保存 → 验证换绑成功
4. 编辑外协 → 清空关联 → 保存 → 验证清空成功
5. 安装选择器 → 验证已被关联的安装不出现
6. 删除安装记录 → 关联的外协 `installation_id` 自动清空
7. 尝试将同一条安装关联给两条外协 → 数据库报错
8. 详情弹窗 → 验证显示安装日期和设备明细
