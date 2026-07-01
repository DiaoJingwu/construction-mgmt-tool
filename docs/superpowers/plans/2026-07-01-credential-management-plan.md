# 账号密码管理 Tab — 实施计划

**日期**: 2026-07-01
**关联设计**: docs/superpowers/specs/2026-07-01-credential-management-design.md

---

## 实施步骤

### 步骤 1：数据库层

**文件**: `src/main/init.sql`, `src/main/database.js`

1. **init.sql** — 在文件末尾追加两段 DDL：
   ```sql
   CREATE TABLE IF NOT EXISTS credential_platforms (...);
   CREATE TABLE IF NOT EXISTS credential_accounts (...);
   CREATE UNIQUE INDEX IF NOT EXISTS idx_credential_account_uniq ON credential_accounts(platform_id, account);
   ```

2. **database.js runMigrations()** — 在 v5 migration 之后新增 v6：
   ```js
   if (currentVersion < 6) {
     // 用 sqlite_master 检查表是否存在（与现有 migration 风格一致的 guard 模式）
     const tableCheck = query("SELECT name FROM sqlite_master WHERE type='table' AND name='credential_platforms'");
     if (tableCheck.length === 0) {
       db.run(`CREATE TABLE IF NOT EXISTS credential_platforms (...)`);
       db.run(`CREATE TABLE IF NOT EXISTS credential_accounts (...)`);
       db.run(`CREATE UNIQUE INDEX IF NOT EXISTS idx_credential_account_uniq ON credential_accounts(platform_id, account)`);
     }
     db.run('INSERT INTO db_version (version) VALUES (6)');
   }
   ```
   注意：reference 现有 `query()` 和 `db.run()` 函数，保持风格一致。

**验证**: `npm test` 中 database 相关测试通过。

---

### 步骤 2：数据库测试

**文件**: `src/__tests__/database.test.js`

新增测试：
- 新数据库初始化后 `credential_platforms` 和 `credential_accounts` 表存在
- v6 migration 在已有 DB 上正确执行
- FK 约束：删除 contract 级联删除 platform 和 account
- UNIQUE INDEX 阻止同平台下重复账号
- 附件 `source_type='credential_platform'` 可正常存取

---

### 步骤 3：CredentialsTab 组件

**文件**: `renderer/components/CredentialsTab.jsx`（约 500-600 行）

组件结构：
```
CredentialsTab({ contractId, onDataChange })
  ├── useState: platforms, accountsMap, attachmentsMap, expandedSet, searchText, showModal, editingPlatform
  ├── useEffect → loadData()
  ├── 工具栏: 搜索框 + 统计 + 导入/导出/新增按钮
  ├── 树形表格: <table> 渲染平台行+账号行
  ├── 模态框: 新增/编辑平台及账号
  └── 删除确认
```

#### 3a. 数据加载 `loadData()`

```js
const data = await window.api.db.query(
  'SELECT * FROM credential_platforms WHERE contract_id = ? ORDER BY id', [contractId]
);
// 遍历每平台查询 accounts + attachments
```

#### 3b. 树形表格渲染

- 遍历 `platforms`，每平台渲染平台行 + 其下账号行
- `expandedSet` 管理折叠状态（`Set`，包含所有 platform.id → 默认全部展开）
- 平台行点击 → toggle `expandedSet`
- 账号行仅当 `expandedSet.has(platform.id)` 时渲染
- 搜索：前端过滤，匹配 name/url/account/remark，不区分大小写
- 空状态：`暂无账号密码记录`
- 搜索无结果：`没有匹配的平台或账号`

#### 3c. 密码列

```jsx
<span className="pwd-mask">••••••••</span>
<button className="copy-btn" onClick={(e) => { e.stopPropagation(); navigator.clipboard.writeText(account.password); }}>
  📋
</button>
```
- 复制按钮默认 `opacity: 0`，hover 账号行显示
- 使用 `navigator.clipboard.writeText()`

#### 3d. 模态框（新增/编辑）

- 通过 `editingPlatform` 是否为 null 区分新增/编辑
- 编辑模式：预填平台信息 + 已有账号列表
- 账号列表：map 渲染 `<input>` 行，可增删
- 保存逻辑在事务中：
  1. INSERT/UPDATE credential_platforms
  2. 如果是编辑 → `DELETE FROM credential_accounts WHERE platform_id = ?`
  3. for each 账号行 → `INSERT INTO credential_accounts (...)`
  4. 处理附件新增/删除

#### 3e. 删除平台

```js
const handleDelete = async (platformId) => {
  // 1. 查附件
  const atts = await window.api.db.query(
    "SELECT * FROM attachments WHERE source_type='credential_platform' AND source_id=?", [platformId]
  );
  // 2. 删文件 + DB
  for (const att of atts) {
    await window.api.file.deleteFile(att.file_path);
    await window.api.db.run('DELETE FROM attachments WHERE id=?', [att.id]);
  }
  // 3. 删平台（accounts CASCADE）
  await window.api.db.run('DELETE FROM credential_platforms WHERE id=?', [platformId]);
  // 4. 刷新
  await loadData();
  onDataChange?.();
};
```

#### 3f. Excel 导出

```js
// 构建二维数组
const rows = [['平台名称', '网址', '平台备注', '账号', '密码', '账号备注']];
for (const p of platforms) {
  const accs = accountsMap[p.id] || [];
  if (accs.length === 0) {
    rows.push([p.name, p.url || '', p.remark || '', '', '', '']);
  } else {
    accs.forEach((a, i) => {
      rows.push([
        i === 0 ? p.name : '',
        i === 0 ? (p.url || '') : '',
        i === 0 ? (p.remark || '') : '',
        a.account, a.password, a.remark || ''
      ]);
    });
  }
}
await window.api.excel.generateWorkbook({ sheets: [{ name: '账号密码', data: rows }], defaultName: '账号密码' });
```

#### 3g. Excel 导入

1. `dialog.selectExcel()` → 选文件
2. `excel.parseWorkbook()` → 解析
3. 校验格式 → 失败则弹错误提示
4. `db.run('DELETE FROM credential_platforms WHERE contract_id=?', [contractId])` — 级联删除
5. 逐行解析 → 逐平台 INSERT + 账号批量 INSERT
6. 刷新列表

---

### 步骤 4：Tab 注册

**文件**: `renderer/pages/ContractDetail.jsx`

1. 顶部 import CredentialsTab
2. TABS 数组插入：`{ key: 'credentials', label: '账号密码' }`（放在 `outsource` 和 `shipment-report` 之间）
3. 渲染区添加：
   ```jsx
   {activeTab === 'credentials' && (
     <CredentialsTab contractId={contractId} onDataChange={loadData} />
   )}
   ```
4. 删除确认弹窗的列表中加入：`<li>所有账号密码记录及附件</li>`

---

### 步骤 5：样式

**文件**: `renderer/styles/global.css`

新增样式（约 60-80 行）：
```css
/* 凭据管理 - 树形表格 */
.credential-toolbar { display: flex; align-items: center; gap: 10px; padding: 14px 20px; border-bottom: 1px solid #f0f0f0; }
.credential-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.credential-table thead th { ... }
.platform-row { background: #fafbfc; cursor: pointer; }
.platform-row:hover { background: #e6f7ff; }
.account-row td { padding-left: 36px; }
.account-row .indent-line { /* 竖线装饰 */ }
.pwd-mask { color: #999; letter-spacing: 2px; }
.copy-btn { opacity: 0; ... }
.account-row:hover .copy-btn { opacity: 1; }
```

---

### 步骤 6：组件测试

**文件**: `src/__tests__/CredentialsTab.test.jsx`

覆盖：
- 空状态渲染
- 平台行+账号行渲染
- 折叠/展开切换
- 搜索过滤
- 新增/编辑/删除操作
- 密码复制
- 导入导出流程

遵循现有 `OutsourceTab.test.jsx` 的 mock 风格。

---

## 文件变更汇总

| 文件 | 操作 | 预估行数 |
|------|------|----------|
| `src/main/init.sql` | 追加 | +25 |
| `src/main/database.js` | 追加 migration | +25 |
| `renderer/components/CredentialsTab.jsx` | 新建 | +550 |
| `renderer/pages/ContractDetail.jsx` | 修改 | +5 |
| `renderer/styles/global.css` | 追加 | +70 |
| `src/__tests__/database.test.js` | 追加 | +40 |
| `src/__tests__/CredentialsTab.test.jsx` | 新建 | +200 |

---

## 执行顺序

```
步骤1 (数据库) → 步骤2 (数据库测试) → 步骤3 (组件) → 步骤4 (注册Tab) → 步骤5 (样式) → 步骤6 (组件测试)
```

步骤 1-2 可以一起做（数据层），步骤 3-5 可以一起做（UI 层），步骤 6 最后验证。
