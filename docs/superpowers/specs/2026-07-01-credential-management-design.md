# 账号密码管理 Tab — 设计文档

**日期**: 2026-07-01
**状态**: 设计中
**关联**: 合同详情页新增 Tab

---

## 1. 需求概述

在合同详情页新增「账号密码」Tab，用于管理该合同关联的各平台账号密码信息。

### 核心功能

| 功能 | 说明 |
|------|------|
| 树形表格展示 | 平台行 → 账号行（两级结构），默认全部展开 |
| 增删改 | 平台+账号的 CRUD，删除平台级联删除其下账号 |
| 搜索过滤 | 实时按平台名/网址/账号名/备注过滤，不区分大小写 |
| 密码掩码+复制 | 默认显示为 `••••••••`，hover 账号行显示复制按钮 |
| 附件上传 | 平台级别附件（图片/PDF），复用现有 attachments 表 |
| Excel 导入 | 批量导入平台和账号数据 |
| Excel 导出 | 导出为分组格式的 Excel |

---

## 2. 数据模型

### 2.1 新表

```sql
-- 平台表
CREATE TABLE IF NOT EXISTS credential_platforms (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  contract_id INTEGER NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  url TEXT,
  remark TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- 账号表
CREATE TABLE IF NOT EXISTS credential_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  platform_id INTEGER NOT NULL REFERENCES credential_platforms(id) ON DELETE CASCADE,
  account TEXT NOT NULL,
  password TEXT NOT NULL DEFAULT '',
  remark TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);
```

### 2.2 附件（复用）

复用现有 `attachments` 表，`source_type = 'credential_platform'`，`source_id` 指向 `credential_platforms.id`。

### 2.3 密码存储策略

密码以**明文**存储在 SQLite 中。这是有意为之的设计选择，理由：
- 本应用是纯本地桌面工具，无网络通信，SQLite 文件仅存于本机
- 无多用户登录机制，依赖操作系统级别的文件保护
- 保持实现简单，与"本地小工具"定位一致

### 2.4 关系图

```
contracts (已有)
  │
  └── credential_platforms (contract_id FK, ON DELETE CASCADE)
        │
        ├── credential_accounts (platform_id FK, ON DELETE CASCADE)
        │
        └── attachments (source_type='credential_platform', source_id=platform.id)
```

---

## 3. 数据校验规则

| 规则 | 说明 |
|------|------|
| `platform.name` 必填 | 平台名称不能为空 |
| `account.account` 必填 | 账号不能为空 |
| `account.password` 可为空 | 允许空密码 |
| 平台名下账号去重 | 同一平台下 `account` 不可重复（UI 校验 + UNIQUE INDEX 兜底） |
| 平台名可重复 | 同一合同下允许同名平台（不做唯一约束），用户自行区分 |
| 平台可零账号 | 允许保存没有账号的平台（后续通过行内「➕」添加） |
| 附件仅平台级别 | 账号行无附件 |

---

## 4. 数据库迁移

在 `database.js` 的 `runMigrations()` 中新增 **Version 6**：

通过 `PRAGMA table_info` 检查 `credential_platforms` 表是否存在（与现有 migration 的 `columnExists` 模式一致，使用 `getTableInfo` 或直接 `SELECT name FROM sqlite_master WHERE type='table' AND name='credential_platforms'`）。

```js
if (currentVersion < 6) {
  const tableExists = query("SELECT name FROM sqlite_master WHERE type='table' AND name='credential_platforms'");
  if (tableExists.length === 0) {
    db.run(`CREATE TABLE IF NOT EXISTS credential_platforms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      contract_id INTEGER NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      url TEXT,
      remark TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    )`);
    db.run(`CREATE TABLE IF NOT EXISTS credential_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      platform_id INTEGER NOT NULL REFERENCES credential_platforms(id) ON DELETE CASCADE,
      account TEXT NOT NULL,
      password TEXT NOT NULL DEFAULT '',
      remark TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    )`);
    db.run('CREATE UNIQUE INDEX IF NOT EXISTS idx_credential_account_uniq ON credential_accounts(platform_id, account)');
  }
  db.run('INSERT INTO db_version (version) VALUES (6)');
}
```

同时在 `init.sql` 末尾追加上述 DDL，确保新数据库直接包含这两张表。

---

## 5. UI 设计

### 5.1 Tab 注册

在 `ContractDetail.jsx` 的 `TABS` 数组中插入：

```js
{ key: 'credentials', label: '账号密码' }
```

在 Tab 内容区添加：

```jsx
{activeTab === 'credentials' && (
  <CredentialsTab contractId={contractId} onDataChange={loadData} />
)}
```

### 5.2 组件结构

```
renderer/components/CredentialsTab.jsx    — 主组件（树形表格+工具栏+模态框）
```

不需要单独的 Card/DetailModal 子组件文件，全部内聚在一个组件内。

### 5.3 工具栏

```
🔍 [搜索框]    共 N 个平台 · M 个账号    [📥 导入Excel] [📤 导出Excel] [➕ 新增平台]
```

- `搜索框`：输入时实时过滤 `name`/`url`/`account`/`remark`，不区分大小写
- `统计文字`：`共 3 个平台 · 5 个账号`
- `新增平台`：打开新增模态框
- **搜索无结果时**：显示 `没有匹配的平台或账号`（与空数据状态 `暂无账号密码记录` 区分）

### 5.4 树形表格列定义

| 列 | 平台行 | 账号行 |
|----|--------|--------|
| 平台/账号 | `▼/▶` + 平台名 + `[N个账号]` 标签 | 竖线缩进 + 账号名 |
| 网址 | 平台 URL 链接 | `—` |
| 账号 | `—` | 账号文本 |
| 密码 | `—` | `••••••••` + hover 显示 📋 复制按钮 |
| 备注 | 平台备注 | 账号备注 |
| 附件 | 附件数 badge（如 `📎2`） | `—` |
| 操作 | `✏️` `➕` `🗑️` | `✏️` `🗑️` |

**样式细节：**
- **平台行**：背景 `#fafbfc`，字体略粗，可点击折叠/展开
- **账号行**：左侧 24px 缩进，有竖线装饰
- **默认状态**：全部展开
- **空状态**：居中显示 `暂无账号密码记录` + 引导按钮

### 5.5 新增/编辑模态框

```
┌─────────────────────────────────────┐
│  新增平台 / 编辑平台                 │
├─────────────────────────────────────┤
│  平台名称: [                    ] *  │
│  网    址: [                    ]    │
│  平台备注: [                    ]    │
│  附    件: [上传图片/PDF] [文件列表]  │
│                                     │
│  ── 账号列表 ──────────── [➕ 添加]  │
│  ┌─────────────────────────────────┐│
│  │ 账号: [        ]  密码: [    ]  ││
│  │ 备注: [        ]           [✕] ││
│  ├─────────────────────────────────┤│
│  │ 账号: [        ]  密码: [    ]  ││
│  │ 备注: [        ]           [✕] ││
│  └─────────────────────────────────┘│
│                                     │
│           [取消]  [保存]             │
└─────────────────────────────────────┘
```

**行为说明：**

| 场景 | 行为 |
|------|------|
| 新增平台 | 空表单，可添加多行账号 |
| 编辑平台 | 预填平台信息+已有账号列表，用户可增删改账号行 |
| 行内「➕」 | 打开编辑模态框（预填当前平台数据），焦点滚动到账号列表末尾新行 |
| 保存 | 在事务中执行：先 UPSERT 平台 → DELETE 该平台所有旧账号 → INSERT 当前表单中的全部账号（replace 模式，使用 `run()` 连续调用，利用 SQLite 隐式事务） |
| 附件保存 | 仅处理本次操作中新增/删除的附件。未操作的已有附件保持不动 |
| 取消 | 不做任何操作，模态框关闭 |

**说明：** 账号保存采用 replace 模式（先删后插）而非逐条 diff，简化实现。账号行的 id 在每次保存后会变化，但这不影响功能——账号不关联其他表。

### 5.6 删除确认

删除平台时弹出确认框：`确定删除平台"XXX"及其下 N 个账号和相关附件吗？此操作不可恢复。`

确认后：
1. 查询该平台的所有附件 → 逐个删除物理文件 + DB 记录
2. DELETE platform → 账号通过 FK CASCADE 自动删除
3. 刷新列表

### 5.7 密码交互

- **掩码显示**：固定 `••••••••`（与实际密码长度无关，不暴露长度信息）
- **复制按钮**：hover 账号行时密码列出现 📋 按钮，点击调用 `navigator.clipboard.writeText()` 复制明文
- **不做明文切换**：初期只做掩码+复制，不实现点击切换明文/掩码

---

## 6. Excel 导入导出格式

### 6.1 导出格式

```
| 平台名称 | 网址         | 平台备注 | 账号       | 密码     | 账号备注     |
|----------|-------------|---------|------------|---------|-------------|
| 阿里云    | aliyun.com  | 云服务   | admin@...  | xxx123  | 主账号       |
|          |             |         | ops@...    | yyy456  | 运维账号     |
|          |             |         | dev@...    | zzz789  | 开发测试     |
| GitHub   | github.com  | 代码仓库 | bot@...    | abc111  |             |
```

- 同一平台的多行账号：第 2 行起平台名称/网址/平台备注留空（合并单元格效果）
- 导出时用 `excel.generateWorkbook()` 生成 xlsx

### 6.2 导入格式

与导出格式一致。解析规则：
- 逐行读取
- 如果「平台名称」非空 → 新建平台，同行「账号」非空则创建第一条账号
- 如果「平台名称」为空 → 将账号追加到上一个平台
- 导入使用 `window.api.db.run()` 逐平台写入（每平台 INSERT + 其账号批量 INSERT）
- 导入前清空当前合同下已有的账号密码数据（全量替换导入）

### 6.3 导入流程与错误处理

**导入顺序（关键）：** 先解析 Excel → 校验基本格式 → 确认无误后再清空旧数据 → 逐平台写入。解析失败不破坏已有数据。

**解析规则：**
- 平台名称为空且没有前一个平台 → 跳过该行
- 账号为空的行 → 只创建平台，不创建账号
- 同一平台下账号重复 → 后者覆盖前者

**错误处理：**
- 格式严重错误的文件（如完全无法解析）→ 弹出错误提示，不执行任何导入
- 部分行格式异常 → 跳过异常行，导入其余数据，完成后提示跳过的行数

---

## 7. IPC 和 Preload

**不需要新增 IPC channel。** 所有操作通过已有的 `window.api` 完成：

| 操作 | 使用的 API |
|------|-----------|
| 查询 | `window.api.db.query()` |
| 增删改 | `window.api.db.run()` |
| 文件操作 | `window.api.file.{selectFiles,saveFile,readFile,deleteFile}` |
| Excel 导入 | `window.api.excel.parseWorkbook()` → 渲染进程逐条 `db.run()` |
| Excel 导出 | `window.api.excel.generateWorkbook()` |
| 打开文件 | `window.api.shell.openPath()` |
| 剪贴板 | `navigator.clipboard.writeText()` |

导入量级较小（通常几十条），渲染进程直接调用 `db.run()` 即可，不需要主进程事务包装。

---

## 8. 数据流

```
CredentialsTab
  ├── useState: platforms[], accountsMap{}, attachmentsMap{}, expandedSet, searchText, showModal, editingPlatform
  ├── loadData():
  │     SELECT * FROM credential_platforms WHERE contract_id=?
  │     for each platform:
  │       SELECT * FROM credential_accounts WHERE platform_id=?
  │       SELECT * FROM attachments WHERE source_type='credential_platform' AND source_id=?
  ├── handleSave():
  │     新增: INSERT platform → INSERT each account form row
  │     编辑: UPDATE platform → DELETE platform 下所有旧账号 → INSERT each account form row
  │     附件: 仅对本次新增/删除的附件做 INSERT/DELETE，已有附件不动
  ├── handleDelete(platformId):
  │     SELECT attachments WHERE source_type='credential_platform' AND source_id=?
  │     → 逐个 deleteFile + DELETE attachment
  │     → DELETE platform (accounts CASCADE)
  ├── handleSearch():
  │     前端过滤：platform.name + platform.url + platform.remark + accounts[].account + accounts[].remark 匹配 searchText
  ├── handleCopy(text):
  │     navigator.clipboard.writeText(text)
  ├── handleExport():
  │     构建二维数组（按导出格式）→ excel.generateWorkbook({ sheets, defaultName })
  └── handleImport():
        excel.parseWorkbook(filePath) → 渲染进程逐行解析
        → DELETE 当前合同所有 credential_platforms (级联删除 accounts)
        → 逐平台 INSERT platform + accounts
```

---

## 9. 测试要点

1. **数据层**：新增 migration 在已有 DB 上正确执行，新 DB init.sql 包含新表
2. **CRUD**：新增/编辑/删除平台，级联删除账号和附件
3. **校验**：平台名必填、账号必填、同平台下账号去重
4. **搜索**：按平台名、网址、账号名过滤，不区分大小写
5. **折叠/展开**：平台行点击切换，默认全部展开
6. **密码复制**：hover 出现按钮，点击复制明文到剪贴板
7. **附件**：上传/删除图片和 PDF，删除平台时附件一并清理；编辑平台时未操作的附件保持
8. **空状态**：无数据时显示引导提示
9. **导入导出**：导出→导入往返一致（导出文件再导入，数据不变）
10. **导入异常**：格式错误文件有错误提示，不破坏已有数据

---

## 10. 文件变更清单

| 文件 | 变更类型 | 说明 |
|------|----------|------|
| `src/main/init.sql` | 修改 | 新增 credential_platforms + credential_accounts 表 |
| `src/main/database.js` | 修改 | 新增 v6 migration |
| `renderer/pages/ContractDetail.jsx` | 修改 | 注册 credentials Tab |
| `renderer/components/CredentialsTab.jsx` | 新增 | 主组件（约 500-600 行） |
| `renderer/styles/global.css` | 修改 | 新增凭据管理相关样式类 |
| `src/__tests__/database.test.js` | 修改 | 新增表 + migration 测试 |
| `src/__tests__/CredentialsTab.test.jsx` | 新增 | 组件测试 |
