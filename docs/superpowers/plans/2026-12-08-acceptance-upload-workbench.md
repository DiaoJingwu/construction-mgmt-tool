# 验收上传工作台 — 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 新增「验收上传」概念——一张上传单可关联多条同类型（发货 / 安装 / 外协）记录，一次上传确认单即同步全部关联记录的状态；原先散落在三个详情弹窗里的确认单上传与状态入口全部收敛到工作台。

**Architecture:** 新增两张表 `acceptance_uploads` / `acceptance_upload_items` 承载「一张单 ↔ 多条记录」的关联；附件复用现有多态表 `attachments`（新增 `source_type='acceptance_upload'`）；确认状态字段保留但**只由上传单驱动**。新增第 8 个业务域 `acceptanceUploads`，写 SQL 全在 `src/main/services/`，渲染层只调具名 API。

**Tech Stack:** Electron 42 + React 18 + sql.js（sql.js）+ Jest（`testEnvironment: node`）+ Testing Library

**设计文档：** `docs/superpowers/specs/2026-12-08-acceptance-upload-workbench-design.md`

## Global Constraints

- **R1**：渲染层零写 SQL。所有写 SQL 只能在 `src/main/services/`。新增读走 `window.api.acceptanceUpload.*` 具名 API，渲染层不出现 SQL 字符串。
- **R2**：每个新增 `ipcMain.handle` 必须在主进程校验入参，且必须有「非法入参被拒」的测试。
- **R3**：附件物理文件只能在 `data/files/` 内；删除走 `paths.resolveAttachmentPathSafe` 边界断言。
- **R4**：`webPreferences` 不动；preload 只暴露具名方法，禁止通用 channel 转发。
- **R6**：CSP 不动。
- **事务**：`transaction()` 用 `db.exec('BEGIN')` 实现，**不可重入**。service 内部禁止调用会自己开事务的 service 函数（如 `shipments.setConfirmed`）。事务回调内必须用 `runInTransaction`（不是 `run`）。
- **删文件的顺序**：事务内只改数据库；**事务提交成功后**再 unlink 物理文件。文件已不存在时静默跳过。
- **多态 id 消歧**：`acceptance_upload_items.source_id` 在三张主表里 id 空间重叠，任何按 source_id 查关联的 SQL **必须** join `acceptance_uploads` 并限定 `au.source_type = ?`。
- **状态字段**：`shipments.customer_confirmed` / `installations.customer_confirmed` / `outsource_orders.is_settled` 保留，值只由上传单写。`shipments.update` / `installations.update` 的 SQL **不再写** `customer_confirmed`。
- **channel 总数**：现 50，删 3 加 5 = **52**。`ipc-handlers-registry.test.js` 的 `EXPECTED_CHANNELS` 同步更新。
- **表数量**：12 → **14**。
- **基线**：改动前 76 套件 / 679 用例全绿。每步跑 `npx jest`，最终 `npm test` 必须全绿。
- **样式**：只用 `renderer/styles/global.css` 里已有的语义类与 CSS 变量，不写裸 hex。

---

### Task 1: 数据层 — 两张新表 + v9 迁移 + 存量附件收编

**Files:**
- Modify: `src/main/init.sql`（加两表 + 索引）
- Modify: `src/main/database.js`（`runMigrations()` 加 v9）
- Test: `src/__tests__/database.migration-v9.test.js`（新建）

**Interfaces:**
- Consumes: 现有 `db_version` 迁移框架（`database.js:65-99`）
- Produces:
  - 表 `acceptance_uploads(id, contract_id, source_type, upload_date, remark, created_at)`
  - 表 `acceptance_upload_items(id, upload_id, source_id)`

- [ ] **Step 1: 写失败的迁移测试**

`src/__tests__/database.migration-v9.test.js`：

```js
/**
 * v9 迁移：acceptance_uploads / acceptance_upload_items 两张表 + 存量确认附件收编
 */
const fs = require('fs');
const path = require('path');
const os = require('os');

const DATA_ROOT = path.join(__dirname, '..', '..', 'data');
const DB_DIR = path.join(DATA_ROOT, 'db');

describe('database v9 迁移', () => {
  let db;
  let database;
  let initSqlPath;
  let dbPath;

  beforeEach(async () => {
    jest.resetModules();
    dbPath = path.join(DB_DIR, 'construction.db');
    if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);
    for (const suffix of ['-wal', '-shm']) {
      if (fs.existsSync(dbPath + suffix)) fs.unlinkSync(dbPath + suffix);
    }
    database = require('../main/database');
    initSqlPath = path.join(__dirname, '..', 'main', 'init.sql');
    db = await database.initInMemory();
  });

  afterEach(() => {
    try { database.closeDatabase(); } catch {}
  });

  test('新表已创建', () => {
    const tables = database.query(
      "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
    ).map(r => r.name);
    expect(tables).toContain('acceptance_uploads');
    expect(tables).toContain('acceptance_upload_items');
  });

  test('老 PDF 确认附件被收编为历史上传单，附件改指向新单', () => {
    database.run(
      "INSERT INTO contracts (id, name) VALUES (1, '测试合同')"
    );
    database.run(
      "INSERT INTO shipments (id, contract_id, record_date, doc_no) VALUES (10, 1, '2026-11-01', 'SH-001')"
    );
    database.run(
      "INSERT INTO attachments (source_type, source_id, file_type, file_path, original_name) VALUES ('shipment', 10, 'pdf', 'files/a.pdf', '到货确认单.pdf')"
    );

    // 触发迁移（把内存库内容写到临时文件再走 initDatabase 不现实，这里直接跑迁移逻辑）
    const { runMigrationsForTest } = require('../main/database');
    runMigrationsForTest();

    const uploads = database.query('SELECT * FROM acceptance_uploads');
    expect(uploads.length).toBe(1);
    expect(uploads[0].source_type).toBe('shipment');
    expect(uploads[0].upload_date).toBe('2026-11-01');
    expect(uploads[0].remark).toBe('历史迁移');

    const items = database.query('SELECT * FROM acceptance_upload_items');
    expect(items.length).toBe(1);
    expect(items[0].source_id).toBe(10);

    const atts = database.query("SELECT * FROM attachments WHERE source_type='acceptance_upload'");
    expect(atts.length).toBe(1);
    expect(atts[0].source_id).toBe(uploads[0].id);
  });

  test('图片附件不被迁移', () => {
    database.run("INSERT INTO contracts (id, name) VALUES (1, '测试合同')");
    database.run("INSERT INTO shipments (id, contract_id, record_date) VALUES (10, 1, '2026-11-01')");
    database.run(
      "INSERT INTO attachments (source_type, source_id, file_type, file_path, original_name) VALUES ('shipment', 10, 'image', 'files/b.jpg', '现场.jpg')"
    );
    const { runMigrationsForTest } = require('../main/database');
    runMigrationsForTest();

    expect(database.query('SELECT * FROM acceptance_uploads').length).toBe(0);
    const atts = database.query("SELECT * FROM attachments WHERE source_type='shipment'");
    expect(atts.length).toBe(1);
  });

  test('无附件但已确认的记录不生成单据，状态不变', () => {
    database.run("INSERT INTO contracts (id, name) VALUES (1, '测试合同')");
    database.run("INSERT INTO shipments (id, contract_id, record_date, customer_confirmed) VALUES (10, 1, '2026-11-01', 1)");
    const { runMigrationsForTest } = require('../main/database');
    runMigrationsForTest();

    expect(database.query('SELECT * FROM acceptance_uploads').length).toBe(0);
    const s = database.query('SELECT customer_confirmed FROM shipments WHERE id = 10')[0];
    expect(s.customer_confirmed).toBe(1);
  });
});
```

> 若 `runMigrationsForTest` 出口不合适，改为：`database.js` 导出 `runMigrations` 本身，测试直接调用。

- [ ] **Step 2: 跑测试确认失败**

Run: `npx jest src/__tests__/database.migration-v9.test.js`
Expected: FAIL —— `acceptance_uploads` 表不存在

- [ ] **Step 3: `init.sql` 加两表**

在 `src/main/init.sql` 的 `credential_accounts` 相关索引之后追加：

```sql
CREATE TABLE IF NOT EXISTS acceptance_uploads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  contract_id INTEGER NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  source_type TEXT NOT NULL,
  upload_date TEXT NOT NULL,
  remark TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS acceptance_upload_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  upload_id INTEGER NOT NULL REFERENCES acceptance_uploads(id) ON DELETE CASCADE,
  source_id INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_acc_items_upload ON acceptance_upload_items(upload_id);
CREATE INDEX IF NOT EXISTS idx_acc_items_source ON acceptance_upload_items(source_id);
```

> ⚠️ `init.sql` 是**新库与内存测试库**的唯一来源（`database.js:48-55` 新库只跑 `init.sql` 不跑迁移），必须同步加。

- [ ] **Step 4: `database.js` 加 v9 迁移**

在 `runMigrations()` 内，v8 之后追加：

```js
  if (currentVersion < 9) {
    db.run(`CREATE TABLE IF NOT EXISTS acceptance_uploads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      contract_id INTEGER NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
      source_type TEXT NOT NULL,
      upload_date TEXT NOT NULL,
      remark TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    )`);
    db.run(`CREATE TABLE IF NOT EXISTS acceptance_upload_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      upload_id INTEGER NOT NULL REFERENCES acceptance_uploads(id) ON DELETE CASCADE,
      source_id INTEGER NOT NULL
    )`);
    db.run('CREATE INDEX IF NOT EXISTS idx_acc_items_upload ON acceptance_upload_items(upload_id)');
    db.run('CREATE INDEX IF NOT EXISTS idx_acc_items_source ON acceptance_upload_items(source_id)');

    // 存量确认附件收编：pdf / word 按 (source_type, source_id) 聚合成历史单据。
    // 图片不迁移（现场照片留在记录上）。无附件但已确认的记录不动。
    const legacy = query(
      `SELECT a.source_type, a.source_id, a.file_type, a.file_path, a.original_name,
              s.contract_id, s.record_date AS ship_date, i.record_date AS inst_date, o.order_date AS outs_date
       FROM attachments a
       LEFT JOIN shipments s ON a.source_type = 'shipment' AND s.id = a.source_id
       LEFT JOIN installations i ON a.source_type = 'installation' AND i.id = a.source_id
       LEFT JOIN outsource_orders o ON a.source_type = 'outsource' AND o.id = a.source_id
       WHERE a.source_type IN ('shipment','installation','outsource')
         AND a.file_type IN ('pdf','word')
       ORDER BY a.source_type, a.source_id, a.id`
    );
    const groups = new Map();
    for (const row of legacy) {
      const key = `${row.source_type}:${row.source_id}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(row);
    }
    for (const [key, rows] of groups) {
      const first = rows[0];
      const contractId = first.contract_id;
      if (!contractId) continue; // 找不到来源记录 → 跳过，附件原地保留
      const uploadDate = first.ship_date || first.inst_date || first.outs_date || first.created_at;
      const ins = db.run(
        'INSERT INTO acceptance_uploads (contract_id, source_type, upload_date, remark) VALUES (?, ?, ?, ?)',
        [contractId, first.source_type, uploadDate, '历史迁移']
      );
      const uploadId = ins.lastInsertRowid;
      db.run('INSERT INTO acceptance_upload_items (upload_id, source_id) VALUES (?, ?)', [uploadId, first.source_id]);
      for (const row of rows) {
        db.run(
          "UPDATE attachments SET source_type = 'acceptance_upload', source_id = ? WHERE id = ?",
          [uploadId, row.id]
        );
      }
    }
    db.run('INSERT INTO db_version (version) VALUES (9)');
  }
```

> ⚠️ `lastInsertRowid` 必须在任何 `saveDb()` 之前取。`db.run` 内部会 `saveDb()`，所以**立刻**取。

- [ ] **Step 5: 导出 `runMigrations` 供测试调用**

`src/main/database.js` 的 `module.exports` 里加 `runMigrations`。

- [ ] **Step 6: 跑测试确认通过**

Run: `npx jest src/__tests__/database.migration-v9.test.js`
Expected: PASS（4 个用例）

- [ ] **Step 7: 跑全量确认没坏**

Run: `npx jest --silent`
Expected: 76 套件全绿

- [ ] **Step 8: 提交**

```bash
git add src/main/init.sql src/main/database.js src/__tests__/database.migration-v9.test.js
git commit -m "feat: 新增 acceptance_uploads / acceptance_upload_items 两张表 + v9 存量附件收编"
```

---

### Task 2: 业务层 — acceptanceUploads service + 状态归属改造

**Files:**
- Create: `src/main/services/acceptanceUploads.js`
- Modify: `src/main/services/attachments.js`（`SOURCE_TYPES` 加 `'acceptance_upload'`）
- Modify: `src/main/services/shipments.js`（`update` 不写 `customer_confirmed`；删 `setConfirmed`；`remove` 清理关联）
- Modify: `src/main/services/installations.js`（同上）
- Modify: `src/main/services/outsource.js`（删 `setSettled`；`remove` 清理关联）
- Test: `src/__tests__/acceptance-uploads.service.test.js`（新建）

**Interfaces:**
- Consumes: `services/db.js` 的 `query` / `runInTransaction` / `transaction`
- Produces（后续 Task 3 依赖这些确切签名）：
  - `acceptanceUploads.list(contractId, sourceType)` → `Promise<Array<{ id, upload_date, remark, source_type, total_amount, date_from, date_to, attachments: Array<{id, file_type, file_path, original_name}> }>>`
  - `acceptanceUploads.candidates(contractId, sourceType, uploadId?)` → `Promise<Array<{ id, record_date, label, item_count, status_label }>>`
  - `acceptanceUploads.create({ contractId, sourceType, uploadDate, remark, recordIds, files })` → `Promise<{ id }>`
  - `acceptanceUploads.update({ uploadId, uploadDate, remark, recordIds, keepAttachmentIds, addFiles })` → `Promise<{ id }>`
  - `acceptanceUploads.remove(uploadId)` → `Promise<{ changes }>`
  - `files` / `addFiles` 元素形状：`{ filePath, fileType, originalName }`（**filePath 已是 data 内相对路径**）

- [ ] **Step 1: 写失败的 service 测试**

`src/__tests__/acceptance-uploads.service.test.js`：

```js
/**
 * acceptanceUploads service —— 一张上传单关联多条记录并驱动状态
 */
const path = require('path');
const fs = require('fs');
const os = require('os');

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acc-up-'));
process.env.MC_TEST_DATA_DIR = dataDir;

const database = require('../main/database');
const acceptanceUploads = require('../main/services/acceptanceUploads');
const shipments = require('../main/services/shipments');

describe('acceptanceUploads service', () => {
  let contractId;

  beforeAll(async () => {
    await database.initInMemory();
  });

  beforeEach(async () => {
    database.run("DELETE FROM acceptance_upload_items");
    database.run("DELETE FROM acceptance_uploads");
    database.run("DELETE FROM attachments");
    database.run("DELETE FROM shipment_items");
    database.run("DELETE FROM shipments");
    database.run("DELETE FROM contract_items");
    database.run("DELETE FROM contracts");
    const c = database.run("INSERT INTO contracts (name, contract_amount) VALUES ('测试合同', 1000)");
    contractId = c.lastInsertRowid;
    database.run("INSERT INTO contract_items (contract_id, name, unit, quantity, unit_price, total_price) VALUES (?, '塔吊', '台', 10, 100, 1000)", [contractId]);
  });

  test('建单后关联记录状态被置 1', async () => {
    const s1 = database.run("INSERT INTO shipments (contract_id, record_date, doc_no) VALUES (?, '2026-12-01', 'A')", [contractId]);
    const s2 = database.run("INSERT INTO shipments (contract_id, record_date, doc_no) VALUES (?, '2026-12-02', 'B')", [contractId]);
    const res = await acceptanceUploads.create({
      contractId,
      sourceType: 'shipment',
      uploadDate: '2026-12-08',
      remark: '测试',
      recordIds: [s1.lastInsertRowid, s2.lastInsertRowid],
      files: [{ filePath: 'files/x.pdf', fileType: 'pdf', originalName: '确认单.pdf' }],
    });
    expect(res.id).toBeGreaterThan(0);
    const rows = database.query('SELECT customer_confirmed FROM shipments');
    expect(rows.every(r => r.customer_confirmed === 1)).toBe(true);
    const atts = database.query("SELECT * FROM attachments WHERE source_type='acceptance_upload'");
    expect(atts.length).toBe(1);
  });

  test('一条记录不能被两张单关联', async () => {
    const s1 = database.run("INSERT INTO shipments (contract_id, record_date) VALUES (?, '2026-12-01')", [contractId]);
    await acceptanceUploads.create({
      contractId, sourceType: 'shipment', uploadDate: '2026-12-08', remark: '',
      recordIds: [s1.lastInsertRowid], files: [{ filePath: 'files/x.pdf', fileType: 'pdf', originalName: 'a.pdf' }],
    });
    await expect(acceptanceUploads.create({
      contractId, sourceType: 'shipment', uploadDate: '2026-12-09', remark: '',
      recordIds: [s1.lastInsertRowid], files: [{ filePath: 'files/y.pdf', fileType: 'pdf', originalName: 'b.pdf' }],
    })).rejects.toThrow(/已被/);
  });

  test('删单后关联记录状态回退为 0', async () => {
    const s1 = database.run("INSERT INTO shipments (contract_id, record_date) VALUES (?, '2026-12-01')", [contractId]);
    const res = await acceptanceUploads.create({
      contractId, sourceType: 'shipment', uploadDate: '2026-12-08', remark: '',
      recordIds: [s1.lastInsertRowid], files: [{ filePath: 'files/x.pdf', fileType: 'pdf', originalName: 'a.pdf' }],
    });
    await acceptanceUploads.remove(res.id);
    const s = database.query('SELECT customer_confirmed FROM shipments WHERE id = ' + s1.lastInsertRowid)[0];
    expect(s.customer_confirmed).toBe(0);
    expect(database.query('SELECT * FROM acceptance_upload_items').length).toBe(0);
  });

  test('关联金额含合同外项，日期取 min~max', async () => {
    const item = database.query('SELECT id FROM contract_items')[0];
    const s1 = database.run("INSERT INTO shipments (contract_id, record_date) VALUES (?, '2026-12-01')", [contractId]);
    const s2 = database.run("INSERT INTO shipments (contract_id, record_date) VALUES (?, '2026-12-05')", [contractId]);
    database.run("INSERT INTO shipment_items (shipment_id, item_id, quantity) VALUES (?, ?, 2)", [s1.lastInsertRowid, item.id]);
    database.run("INSERT INTO shipment_items (shipment_id, item_id, quantity) VALUES (?, ?, 3)", [s2.lastInsertRowid, item.id]);
    await acceptanceUploads.create({
      contractId, sourceType: 'shipment', uploadDate: '2026-12-08', remark: '',
      recordIds: [s1.lastInsertRowid, s2.lastInsertRowid],
      files: [{ filePath: 'files/x.pdf', fileType: 'pdf', originalName: 'a.pdf' }],
    });
    const list = await acceptanceUploads.list(contractId, 'shipment');
    expect(list.length).toBe(1);
    expect(list[0].total_amount).toBe(500); // (2+3) × 100
    expect(list[0].date_from).toBe('2026-12-01');
    expect(list[0].date_to).toBe('2026-12-05');
  });

  test('编辑时新增关联置 1、移除关联置 0', async () => {
    const s1 = database.run("INSERT INTO shipments (contract_id, record_date) VALUES (?, '2026-12-01')", [contractId]);
    const s2 = database.run("INSERT INTO shipments (contract_id, record_date) VALUES (?, '2026-12-02')", [contractId]);
    const res = await acceptanceUploads.create({
      contractId, sourceType: 'shipment', uploadDate: '2026-12-08', remark: '',
      recordIds: [s1.lastInsertRowid], files: [{ filePath: 'files/x.pdf', fileType: 'pdf', originalName: 'a.pdf' }],
    });
    await acceptanceUploads.update({
      uploadId: res.id, uploadDate: '2026-12-09', remark: '改',
      recordIds: [s2.lastInsertRowid], keepAttachmentIds: [], addFiles: [],
    });
    const rows = database.query('SELECT id, customer_confirmed FROM shipments ORDER BY id');
    expect(rows[0].customer_confirmed).toBe(0); // s1 被移除关联 → 回退
    expect(rows[1].customer_confirmed).toBe(1); // s2 被加入 → 置位
  });

  test('candidates 排除已被其它单占用的记录，编辑时包含本单自己的记录', async () => {
    const s1 = database.run("INSERT INTO shipments (contract_id, record_date) VALUES (?, '2026-12-01')", [contractId]);
    const s2 = database.run("INSERT INTO shipments (contract_id, record_date) VALUES (?, '2026-12-02')", [contractId]);
    const res = await acceptanceUploads.create({
      contractId, sourceType: 'shipment', uploadDate: '2026-12-08', remark: '',
      recordIds: [s1.lastInsertRowid], files: [{ filePath: 'files/x.pdf', fileType: 'pdf', originalName: 'a.pdf' }],
    });
    const cands = await acceptanceUploads.candidates(contractId, 'shipment');
    expect(cands.map(c => c.id)).toEqual([s2.lastInsertRowid]);
    const cands2 = await acceptanceUploads.candidates(contractId, 'shipment', res.id);
    expect(cands2.map(c => c.id).sort()).toEqual([s1.lastInsertRowid, s2.lastInsertRowid].sort());
  });
});
```

> `services/db.js` 的 `query`/`runInTransaction`/`transaction` 在生产转发真实 database、测试注入替身。本测试直接用真实 `database` 模块（`initInMemory`），符合 `database.test.js` 的既有做法。若 `services/db.js` 的接缝未连接真实库，改用 `db.setImpl()` 注入 database 模块。

- [ ] **Step 2: 跑测试确认失败**

Run: `npx jest src/__tests__/acceptance-uploads.service.test.js`
Expected: FAIL —— `Cannot find module '../main/services/acceptanceUploads'`

- [ ] **Step 3: 创建 `src/main/services/acceptanceUploads.js`**

```js
/**
 * services/acceptanceUploads.js — 验收上传单业务函数
 *
 * 一张上传单 = 一次上传动作 = 一次多记录关联。
 * 关联记录的状态（customer_confirmed / is_settled）由本 service 独家驱动。
 *
 * ⚠️ transaction() 不可重入（db.exec('BEGIN')），所以这里**直接**写状态字段，
 *    不能调用 shipments.setConfirmed / outsource.setSettled。
 * ⚠️ source_id 在三张主表里 id 空间重叠，任何按 source_id 查关联的 SQL
 *    都必须 join acceptance_uploads 并限定 au.source_type。
 */

const { query, runInTransaction, transaction } = require('./db');

const SOURCE_TYPES = ['shipment', 'installation', 'outsource'];

/** 各类型的状态字段与置位 SQL。 */
const STATUS_SQL = {
  shipment: 'UPDATE shipments SET customer_confirmed = ? WHERE id IN (%ID%)',
  installation: 'UPDATE installations SET customer_confirmed = ? WHERE id IN (%ID%)',
  outsource: 'UPDATE outsource_orders SET is_settled = ? WHERE id IN (%ID%)',
};

/** 金额/日期汇总的 SQL（%ID% 替换成 id 占位符）。 */
const SUMMARY_SQL = {
  shipment: `SELECT aui.upload_id,
       COALESCE(SUM(si.quantity * ci.unit_price), 0) AS total_amount,
       MIN(s.record_date) AS date_from, MAX(s.record_date) AS date_to
     FROM acceptance_upload_items aui
     JOIN acceptance_uploads au ON au.id = aui.upload_id AND au.source_type = 'shipment'
     JOIN shipments s ON s.id = aui.source_id AND s.contract_id = au.contract_id
     JOIN shipment_items si ON si.shipment_id = s.id
     JOIN contract_items ci ON ci.id = si.item_id
     WHERE aui.upload_id IN (%ID%)
     GROUP BY aui.upload_id`,
  installation: `SELECT aui.upload_id,
       COALESCE(SUM(ii.quantity * ci.unit_price), 0) AS total_amount,
       MIN(i.record_date) AS date_from, MAX(i.record_date) AS date_to
     FROM acceptance_upload_items aui
     JOIN acceptance_uploads au ON au.id = aui.upload_id AND au.source_type = 'installation'
     JOIN installations i ON i.id = aui.source_id AND i.contract_id = au.contract_id
     JOIN installation_items ii ON ii.installation_id = i.id
     JOIN contract_items ci ON ci.id = ii.item_id
     WHERE aui.upload_id IN (%ID%)
     GROUP BY aui.upload_id`,
  outsource: `SELECT aui.upload_id,
       COALESCE(SUM(o.total_amount), 0) AS total_amount,
       MIN(o.order_date) AS date_from, MAX(o.order_date) AS date_to
     FROM acceptance_upload_items aui
     JOIN acceptance_uploads au ON au.id = aui.upload_id AND au.source_type = 'outsource'
     JOIN outsource_orders o ON o.id = aui.source_id AND o.contract_id = au.contract_id
     WHERE aui.upload_id IN (%ID%)
     GROUP BY aui.upload_id`,
};

/** 候选记录的 SQL：排除被其它单占用的（编辑态 uploadId 排除自己那张单）。 */
const CANDIDATE_SQL = {
  shipment: `SELECT s.id, s.record_date, s.doc_no, s.customer_confirmed,
       (SELECT COUNT(*) FROM shipment_items si WHERE si.shipment_id = s.id) AS item_count
     FROM shipments s WHERE s.contract_id = ?`,
  installation: `SELECT i.id, i.record_date, i.remark, i.customer_confirmed,
       (SELECT COUNT(*) FROM installation_items ii WHERE ii.installation_id = i.id) AS item_count
     FROM installations i WHERE i.contract_id = ?`,
  outsource: `SELECT o.id, o.order_date AS record_date, o.outsourcer AS doc_no, o.is_settled AS customer_confirmed,
       (SELECT COUNT(*) FROM outsource_items oi WHERE oi.order_id = o.id) AS item_count
     FROM outsource_orders o WHERE o.contract_id = ?`,
};

function placeholders(n) {
  return new Array(n).fill('?').join(',');
}

/** 写状态字段。ids 非空时调用。 */
function writeStatus(sourceType, ids, value) {
  if (!ids || ids.length === 0) return;
  const sql = STATUS_SQL[sourceType].replace('%ID%', placeholders(ids.length));
  return runInTransaction(sql, [value, ...ids]);
}

/** 查出被占用的记录 id（限定 source_type 消歧）。 */
function findOccupied(sourceType, ids, exceptUploadId) {
  if (!ids || ids.length === 0) return [];
  const rows = query(
    `SELECT aui.source_id FROM acceptance_upload_items aui
     JOIN acceptance_uploads au ON au.id = aui.upload_id
     WHERE au.source_type = ? AND aui.source_id IN (${placeholders(ids.length)})
       AND au.id != ?`,
    [sourceType, ...ids, exceptUploadId || 0]
  );
  return rows.map(r => r.source_id);
}

/** 列出上传单（含汇总金额 / 日期区间 / 附件）。 */
async function list(contractId, sourceType) {
  const uploads = query(
    `SELECT id, contract_id, source_type, upload_date, remark, created_at
     FROM acceptance_uploads WHERE contract_id = ? AND source_type = ?
     ORDER BY upload_date DESC, id DESC`,
    [contractId, sourceType]
  );
  if (uploads.length === 0) return [];

  const ids = uploads.map(u => u.id);
  const summaryRows = query(
    SUMMARY_SQL[sourceType].replace('%ID%', placeholders(ids.length)),
    ids
  );
  const summaryMap = new Map(summaryRows.map(r => [r.upload_id, r]));

  const attRows = query(
    `SELECT id, source_id, file_type, file_path, original_name FROM attachments
     WHERE source_type = 'acceptance_upload' AND source_id IN (${placeholders(ids.length)})
     ORDER BY id`,
    ids
  );
  const attMap = new Map();
  for (const a of attRows) {
    if (!attMap.has(a.source_id)) attMap.set(a.source_id, []);
    attMap.get(a.source_id).push(a);
  }

  return uploads.map(u => {
    const s = summaryMap.get(u.id) || {};
    return {
      id: u.id,
      contract_id: u.contract_id,
      source_type: u.source_type,
      upload_date: u.upload_date,
      remark: u.remark || '',
      created_at: u.created_at,
      total_amount: s.total_amount || 0,
      date_from: s.date_from || null,
      date_to: s.date_to || null,
      attachments: attMap.get(u.id) || [],
    };
  });
}

/** 候选记录（未被其它单占用）。 */
async function candidates(contractId, sourceType, uploadId) {
  const rows = query(CANDIDATE_SQL[sourceType], [contractId]);
  const occupied = new Set(findOccupied(sourceType, rows.map(r => r.id), uploadId));
  return rows
    .filter(r => !occupied.has(r.id))
    .map(r => ({
      id: r.id,
      record_date: r.record_date,
      label: r.doc_no || '',
      item_count: r.item_count,
      status_label: r.customer_confirmed ? '已确认' : '待确认',
    }));
}

/** 新建上传单：建单 + 建关联 + 置状态 + 建附件行（同一事务）。 */
async function create({ contractId, sourceType, uploadDate, remark, recordIds, files }) {
  const occupied = findOccupied(sourceType, recordIds, 0);
  if (occupied.length > 0) {
    throw new Error(`记录 ${occupied.join('、')} 已被其它上传单关联`);
  }
  return transaction(async () => {
    const ins = await runInTransaction(
      'INSERT INTO acceptance_uploads (contract_id, source_type, upload_date, remark) VALUES (?, ?, ?, ?)',
      [contractId, sourceType, uploadDate, remark || '']
    );
    const uploadId = ins.lastInsertRowid;
    for (const rid of recordIds) {
      await runInTransaction(
        'INSERT INTO acceptance_upload_items (upload_id, source_id) VALUES (?, ?)',
        [uploadId, rid]
      );
    }
    await writeStatus(sourceType, recordIds, 1);
    for (const f of files || []) {
      await runInTransaction(
        `INSERT INTO attachments (source_type, source_id, file_type, file_path, original_name)
         VALUES ('acceptance_upload', ?, ?, ?, ?)`,
        [uploadId, f.fileType, f.filePath, f.originalName]
      );
    }
    return { id: uploadId };
  });
}

/** 编辑上传单：日期 / 备注 / 关联记录（替换语义）/ 附件（保留 + 新增）。 */
async function update({ uploadId, uploadDate, remark, recordIds, keepAttachmentIds, addFiles }) {
  const [upload] = query('SELECT * FROM acceptance_uploads WHERE id = ?', [uploadId]);
  if (!upload) throw new Error('上传单不存在');
  const sourceType = upload.source_type;

  const occupied = findOccupied(sourceType, recordIds, uploadId);
  if (occupied.length > 0) {
    throw new Error(`记录 ${occupied.join('、')} 已被其它上传单关联`);
  }

  const oldRows = query('SELECT source_id FROM acceptance_upload_items WHERE upload_id = ?', [uploadId]);
  const oldIds = oldRows.map(r => r.source_id);
  const added = recordIds.filter(id => !oldIds.includes(id));
  const removed = oldIds.filter(id => !recordIds.includes(id));

  const existingAtts = query(
    "SELECT id, file_path FROM attachments WHERE source_type = 'acceptance_upload' AND source_id = ?",
    [uploadId]
  );
  const keep = keepAttachmentIds || [];
  const dropped = existingAtts.filter(a => !keep.includes(a.id));

  await transaction(async () => {
    await runInTransaction(
      "UPDATE acceptance_uploads SET upload_date = ?, remark = ? WHERE id = ?",
      [uploadDate, remark || '', uploadId]
    );
    for (const id of added) {
      await runInTransaction(
        'INSERT INTO acceptance_upload_items (upload_id, source_id) VALUES (?, ?)',
        [uploadId, id]
      );
    }
    for (const id of removed) {
      await runInTransaction(
        'DELETE FROM acceptance_upload_items WHERE upload_id = ? AND source_id = ?',
        [uploadId, id]
      );
    }
    await writeStatus(sourceType, added, 1);
    await writeStatus(sourceType, removed, 0);
    for (const f of addFiles || []) {
      await runInTransaction(
        `INSERT INTO attachments (source_type, source_id, file_type, file_path, original_name)
         VALUES ('acceptance_upload', ?, ?, ?, ?)`,
        [uploadId, f.fileType, f.filePath, f.originalName]
      );
    }
    for (const a of dropped) {
      await runInTransaction('DELETE FROM attachments WHERE id = ?', [a.id]);
    }
  });

  // 物理文件删除放在事务提交之后（顺序反了会在回滚时留下「文件没了、记录还在」）
  const { removePhysicalFiles } = require('./acceptanceUploadFiles');
  removePhysicalFiles(dropped.map(a => a.file_path));

  return { id: uploadId, removedFiles: dropped.map(a => a.file_path) };
}

/** 删除上传单：删关联 + 删附件行 + 状态回退 + 删单（同一事务）。 */
async function remove(uploadId) {
  const [upload] = query('SELECT * FROM acceptance_uploads WHERE id = ?', [uploadId]);
  if (!upload) return { changes: 0 };
  const sourceType = upload.source_type;
  const rows = query('SELECT source_id FROM acceptance_upload_items WHERE upload_id = ?', [uploadId]);
  const ids = rows.map(r => r.source_id);
  const atts = query(
    "SELECT id, file_path FROM attachments WHERE source_type = 'acceptance_upload' AND source_id = ?",
    [uploadId]
  );

  await transaction(async () => {
    await runInTransaction('DELETE FROM acceptance_upload_items WHERE upload_id = ?', [uploadId]);
    await writeStatus(sourceType, ids, 0);
    for (const a of atts) {
      await runInTransaction('DELETE FROM attachments WHERE id = ?', [a.id]);
    }
    await runInTransaction('DELETE FROM acceptance_uploads WHERE id = ?', [uploadId]);
  });

  const { removePhysicalFiles } = require('./acceptanceUploadFiles');
  removePhysicalFiles(atts.map(a => a.file_path));
  return { changes: 1 };
}

/** 记录被删除时清理指向它的关联行（避免悬挂关联）。 */
async function detachRecords(sourceType, sourceId) {
  return transaction(async () => {
    const result = await runInTransaction(
      `DELETE FROM acceptance_upload_items
       WHERE source_id = ?
         AND upload_id IN (SELECT id FROM acceptance_uploads WHERE source_type = ?)`,
      [sourceId, sourceType]
    );
    return { changes: result.changes };
  });
}

module.exports = {
  SOURCE_TYPES,
  list,
  candidates,
  create,
  update,
  remove,
  detachRecords,
};
```

- [ ] **Step 4: 创建 `src/main/services/acceptanceUploadFiles.js`（物理文件工具）**

```js
/**
 * services/acceptanceUploadFiles.js — 验收上传单的物理文件工具
 *
 * 只做两件事：把外部文件复制进 data/files/，把 data 内的附件文件删掉。
 * 路径边界一律走 paths.resolveAttachmentPathSafe（R3）。
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { getFilesDir, resolveAttachmentPathSafe } = require('../paths');

/** 允许入库的扩展名（与 attachments.file_type 的 image/pdf/word 对应）。 */
const ALLOWED_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.pdf', '.doc', '.docx'];

/** 扩展名 → attachments.file_type。 */
const EXT_TO_FILE_TYPE = {
  '.pdf': 'pdf',
  '.doc': 'word',
  '.docx': 'word',
  '.jpg': 'image', '.jpeg': 'image', '.png': 'image',
  '.gif': 'image', '.webp': 'image', '.bmp': 'image',
};

/** 由扩展名判定 file_type；不支持的扩展名返回 null。 */
function fileTypeOf(srcPath) {
  return EXT_TO_FILE_TYPE[path.extname(srcPath).toLowerCase()] || null;
}

/** 复制外部文件进 data/files/<uuid>.<ext>，返回 { filePath, fileType, originalName }。 */
function copyIntoDataDir(srcPath) {
  const fileType = fileTypeOf(srcPath);
  if (!fileType) throw new Error('只支持 PDF / Word / 图片文件');
  if (!path.isAbsolute(srcPath)) throw new Error('src 必须是绝对路径');
  if (!fs.existsSync(srcPath) || !fs.statSync(srcPath).isFile()) {
    throw new Error('源文件不存在');
  }
  const filesDir = getFilesDir();
  if (!fs.existsSync(filesDir)) fs.mkdirSync(filesDir, { recursive: true });
  const ext = path.extname(srcPath).toLowerCase();
  const filename = crypto.randomUUID() + ext;
  fs.copyFileSync(srcPath, path.join(filesDir, filename));
  return {
    filePath: path.posix.join('files', filename),
    fileType,
    originalName: path.basename(srcPath),
  };
}

/** 删掉 data 内的附件文件（路径越界直接跳过）。文件不存在时静默跳过。 */
function removePhysicalFiles(filePaths) {
  for (const p of filePaths || []) {
    try {
      const abs = resolveAttachmentPathSafe(p);
      if (fs.existsSync(abs)) fs.unlinkSync(abs);
    } catch {
      // 路径越界或文件不存在 → 跳过
    }
  }
}

module.exports = {
  ALLOWED_EXTENSIONS,
  EXT_TO_FILE_TYPE,
  fileTypeOf,
  copyIntoDataDir,
  removePhysicalFiles,
};
```

- [ ] **Step 5: `attachments.js` 的 `SOURCE_TYPES` 加 `'acceptance_upload'`**

`src/main/services/attachments.js:13`：

```js
const SOURCE_TYPES = ['shipment', 'installation', 'outsource', 'credential_platform', 'acceptance_upload'];
```

- [ ] **Step 6: 改造三个既有 service**

**`services/shipments.js`**：
- `create` 的 INSERT 恒写 0：
```js
      'INSERT INTO shipments (contract_id, record_date, doc_no, customer_confirmed, delivery_date, service_entry_date)
       VALUES (?, ?, ?, 0, ?, ?)',
      [contractId, header.recordDate, header.docNo || '',
       header.deliveryDate || null, header.serviceEntryDate || null]
```
- `update` 的 SQL 去掉 `customer_confirmed`：
```js
      `UPDATE shipments SET record_date = ?, doc_no = ?,
       delivery_date = ?, service_entry_date = ?,
       updated_at = datetime('now','localtime') WHERE id = ?`,
      [header.recordDate, header.docNo || '',
       header.deliveryDate || null, header.serviceEntryDate || null, shipmentId]
```
- `remove` 里加清理关联：
```js
async function remove(shipmentId) {
  const { detachRecords } = require('./acceptanceUploads');
  await detachRecords('shipment', shipmentId);
  return transaction(async () => {
    const result = await runInTransaction('DELETE FROM shipments WHERE id = ?', [shipmentId]);
    return { changes: result.changes };
  });
}
```
- 删掉 `setConfirmed` 函数与导出。

**`services/installations.js`**：同上（`create` 恒 0、`update` 去掉字段、`remove` 调 `detachRecords('installation', recordId)`、删 `setConfirmed`）。

**`services/outsource.js`**：`remove` 调 `detachRecords('outsource', orderId)`；删 `setSettled` 函数与导出。

> ⚠️ `detachRecords` 自己开事务，而 `remove` 里 `transaction()` 也在开事务 → 嵌套。**必须先 `await detachRecords(...)` 再开 `transaction()`**（如上），不能放在事务回调内。

- [ ] **Step 7: 跑 service 测试确认通过**

Run: `npx jest src/__tests__/acceptance-uploads.service.test.js`
Expected: PASS（6 个用例）

- [ ] **Step 8: 跑全量**

Run: `npx jest --silent`
Expected: 全绿（`services-business.test.js` 里 `setConfirmed`/`setSettled` 的用例会失败——留到 Task 6 一起改，或此时就删）

> 若 Task 2 后全量红，属预期：`services-business.test.js` 仍引用被删的 `setConfirmed`/`setSettled`。本任务末尾即删这两个用例并把 `update 不碰 customer_confirmed` 补成新断言。

- [ ] **Step 9: 提交**

```bash
git add src/main/services/acceptanceUploads.js src/main/services/acceptanceUploadFiles.js src/main/services/attachments.js src/main/services/shipments.js src/main/services/installations.js src/main/services/outsource.js src/__tests__/acceptance-uploads.service.test.js src/__tests__/services-business.test.js
git commit -m "feat: acceptanceUploads 业务域 —— 一张单关联多条记录并驱动状态"
```

---

### Task 3: IPC 通道 + preload

**Files:**
- Create: `src/main/ipc/acceptanceUploads.js`
- Modify: `src/main/ipc/index.js`（注册）
- Modify: `src/main/preload.js`（加 5 个方法，删 3 个状态方法）
- Modify: `src/main/ipc/shipments.js` / `installations.js` / `outsource.js`（删三个状态 handler）
- Modify: `jest-setup.js`（加 acceptanceUpload 替身，删三个状态替身）
- Modify: `src/__tests__/ipc-handlers-registry.test.js`（清单 50 → 52）
- Test: `src/__tests__/ipc-acceptance-upload-handlers.test.js`（新建）

**Interfaces:**
- Consumes: `services/acceptanceUploads` 的五个函数、`services/acceptanceUploadFiles.copyIntoDataDir`
- Produces: `window.api.acceptanceUpload.{ list, candidates, create, update, remove }`

- [ ] **Step 1: 写失败的 IPC 测试**

`src/__tests__/ipc-acceptance-upload-handlers.test.js`：

```js
/**
 * acceptanceUpload 五个 IPC 通道：正常路径 + 非法入参被拒
 */
const { registerIpcHandlers } = require('../main/ipc');

const mockHandlers = new Map();
jest.mock('electron', () => ({
  ipcMain: {
    handle: (ch, fn) => mockHandlers.set(ch, fn),
    on: jest.fn(),
  },
  dialog: { showOpenDialog: jest.fn(), showSaveDialog: jest.fn() },
  shell: { openPath: jest.fn(), openExternal: jest.fn() },
  app: { isPackaged: false, getPath: jest.fn() },
}));

const invoke = (ch, payload) => {
  const fn = mockHandlers.get(ch);
  if (!fn) throw new Error(`未注册的 channel: ${ch}`);
  return fn({}, payload);
};

describe('acceptanceUpload IPC 通道', () => {
  beforeAll(() => {
    registerIpcHandlers();
  });

  test('五个通道都已注册', () => {
    ['acceptanceUpload:list', 'acceptanceUpload:candidates', 'acceptanceUpload:create',
      'acceptanceUpload:update', 'acceptanceUpload:remove'].forEach(ch => {
      expect(mockHandlers.has(ch)).toBe(true);
    });
  });

  test('三个旧状态通道已移除', () => {
    expect(mockHandlers.has('shipment:setConfirmed')).toBe(false);
    expect(mockHandlers.has('installation:setConfirmed')).toBe(false);
    expect(mockHandlers.has('outsource:setSettled')).toBe(false);
  });

  test('acceptanceUpload:create 缺 contractId → 拒绝', () => {
    expect(() => invoke('acceptanceUpload:create', { sourceType: 'shipment', uploadDate: '2026-12-08', recordIds: [1] }))
      .toThrow(/contractId/);
  });

  test('acceptanceUpload:create sourceType 非法 → 拒绝', () => {
    expect(() => invoke('acceptanceUpload:create', { contractId: 1, sourceType: 'bogus', uploadDate: '2026-12-08', recordIds: [1] }))
      .toThrow(/sourceType/);
  });

  test('acceptanceUpload:create recordIds 为空 → 拒绝', () => {
    expect(() => invoke('acceptanceUpload:create', { contractId: 1, sourceType: 'shipment', uploadDate: '2026-12-08', recordIds: [] }))
      .toThrow(/recordIds/);
  });

  test('acceptanceUpload:remove 缺 uploadId → 拒绝', () => {
    expect(() => invoke('acceptanceUpload:remove', {})).toThrow(/uploadId/);
  });

  test('acceptanceUpload:list 缺 contractId → 拒绝', () => {
    expect(() => invoke('acceptanceUpload:list', { sourceType: 'shipment' })).toThrow(/contractId/);
  });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx jest src/__tests__/ipc-acceptance-upload-handlers.test.js`
Expected: FAIL —— channel 未注册

- [ ] **Step 3: 创建 `src/main/ipc/acceptanceUploads.js`**

```js
/**
 * ipc/acceptanceUploads.js — 验收上传单 handler（R2 校验 + 转发 service）
 */

const { ipcMain } = require('electron');
const acceptanceUploadService = require('../services/acceptanceUploads');
const { copyIntoDataDir } = require('../services/acceptanceUploadFiles');
const {
  requireInt,
  requireString,
  requireEnum,
  requireIntArray,
  optionalString,
  requireDateString,
} = require('./validate');

const SOURCE_TYPES = acceptanceUploadService.SOURCE_TYPES;

/** 校验上传源文件数组 → [{ path, name }]。 */
function validateSources(sources, name) {
  if (sources === undefined || sources === null) return [];
  if (!Array.isArray(sources)) {
    throw new Error(`${name} 必须是数组`);
  }
  return sources.map((s, i) => {
    if (typeof s !== 'object' || s === null) {
      throw new Error(`${name}[${i}] 必须是对象`);
    }
    return {
      path: requireString(s.path, `${name}[${i}].path`, { max: 4096, trim: false }),
      name: optionalString(s.name, `${name}[${i}].name`, { max: 500 }),
    };
  });
}

/** 把外部文件复制进 data/files/；失败时把已复制的删掉。 */
function copyAll(sources) {
  const copied = [];
  try {
    for (const s of sources) {
      copied.push(copyIntoDataDir(s.path));
    }
    return copied;
  } catch (e) {
    const { removePhysicalFiles } = require('../services/acceptanceUploadFiles');
    removePhysicalFiles(copied.map(c => c.filePath));
    throw e;
  }
}

function registerAcceptanceUploadHandlers() {
  ipcMain.handle('acceptanceUpload:list', (_event, { contractId, sourceType }) => {
    requireInt(contractId, 'contractId');
    requireEnum(sourceType, 'sourceType', SOURCE_TYPES);
    return acceptanceUploadService.list(contractId, sourceType);
  });

  ipcMain.handle('acceptanceUpload:candidates', (_event, { contractId, sourceType, uploadId }) => {
    requireInt(contractId, 'contractId');
    requireEnum(sourceType, 'sourceType', SOURCE_TYPES);
    return acceptanceUploadService.candidates(contractId, sourceType, uploadId || 0);
  });

  ipcMain.handle('acceptanceUpload:create', (_event, { contractId, sourceType, uploadDate, remark, recordIds, sources }) => {
    requireInt(contractId, 'contractId');
    requireEnum(sourceType, 'sourceType', SOURCE_TYPES);
    requireDateString(uploadDate, 'uploadDate');
    optionalString(remark, 'remark', { max: 500 });
    const ids = requireIntArray(recordIds, 'recordIds', { maxLen: 500, nonEmpty: true });
    const srcs = validateSources(sources, 'sources');

    const copied = copyAll(srcs);
    return acceptanceUploadService
      .create({
        contractId, sourceType, uploadDate, remark: remark || '', recordIds: ids,
        files: copied.map(c => ({ filePath: c.filePath, fileType: c.fileType, originalName: c.originalName })),
      })
      .catch(err => {
        const { removePhysicalFiles } = require('../services/acceptanceUploadFiles');
        removePhysicalFiles(copied.map(c => c.filePath));
        throw err;
      });
  });

  ipcMain.handle('acceptanceUpload:update', (_event, { uploadId, uploadDate, remark, recordIds, keepAttachmentIds, addSources }) => {
    requireInt(uploadId, 'uploadId');
    requireDateString(uploadDate, 'uploadDate');
    optionalString(remark, 'remark', { max: 500 });
    const ids = requireIntArray(recordIds, 'recordIds', { maxLen: 500, nonEmpty: true });
    const keep = keepAttachmentIds === undefined || keepAttachmentIds === null
      ? []
      : requireIntArray(keepAttachmentIds, 'keepAttachmentIds', { maxLen: 200 });
    const srcs = validateSources(addSources, 'addSources');

    const copied = copyAll(srcs);
    return acceptanceUploadService
      .update({
        uploadId, uploadDate, remark: remark || '', recordIds: ids, keepAttachmentIds: keep,
        addFiles: copied.map(c => ({ filePath: c.filePath, fileType: c.fileType, originalName: c.originalName })),
      })
      .catch(err => {
        const { removePhysicalFiles } = require('../services/acceptanceUploadFiles');
        removePhysicalFiles(copied.map(c => c.filePath));
        throw err;
      });
  });

  ipcMain.handle('acceptanceUpload:remove', (_event, { uploadId }) => {
    requireInt(uploadId, 'uploadId');
    return acceptanceUploadService.remove(uploadId);
  });
}

module.exports = {
  registerAcceptanceUploadHandlers,
  validateSources,
};
```

- [ ] **Step 4: `ipc/index.js` 注册**

```js
const { registerAcceptanceUploadHandlers } = require('./acceptanceUploads');
...
  registerAcceptanceUploadHandlers();
```

- [ ] **Step 5: `preload.js` 加 5 个方法、删 3 个状态方法**

加：

```js
  acceptanceUpload: {
    list: (opts) => ipcRenderer.invoke('acceptanceUpload:list', opts),
    candidates: (opts) => ipcRenderer.invoke('acceptanceUpload:candidates', opts),
    create: (opts) => ipcRenderer.invoke('acceptanceUpload:create', opts),
    update: (opts) => ipcRenderer.invoke('acceptanceUpload:update', opts),
    remove: (opts) => ipcRenderer.invoke('acceptanceUpload:remove', opts),
  },
```

删：`shipment.setConfirmed`、`installation.setConfirmed`、`outsource.setSettled` 三行。

- [ ] **Step 6: 删三个状态 handler**

- `src/main/ipc/shipments.js`：删 `ipcMain.handle('shipment:setConfirmed', ...)` 整块
- `src/main/ipc/installations.js`：删 `ipcMain.handle('installation:setConfirmed', ...)` 整块
- `src/main/ipc/outsource.js`：删 `ipcMain.handle('outsource:setSettled', ...)` 整块

- [ ] **Step 7: `jest-setup.js` 补替身**

`WRITE_API_DEFAULTS` 加：

```js
  'acceptanceUpload.list': [],
  'acceptanceUpload.candidates': [],
  'acceptanceUpload.create': { id: 1 },
  'acceptanceUpload.update': { id: 1 },
  'acceptanceUpload.remove': { changes: 1 },
```

`WRITE_API_IMPLS` 加：

```js
  'acceptanceUpload.list': (o) => acceptanceUploads.list(o.contractId, o.sourceType),
  'acceptanceUpload.candidates': (o) => acceptanceUploads.candidates(o.contractId, o.sourceType, o.uploadId),
  'acceptanceUpload.create': (o) => acceptanceUploads.create(o),
  'acceptanceUpload.update': (o) => acceptanceUploads.update(o),
  'acceptanceUpload.remove': (o) => acceptanceUploads.remove(o.uploadId),
```

并把顶部解构加上 `acceptanceUploads`：

```js
const { contracts, contractItems, shipments, installations, outsource, credentials, attachments, acceptanceUploads } = services;
```

同时删掉 `'shipment.setConfirmed'` / `'installation.setConfirmed'` / `'outsource:setSettled'` 三条默认与三条 impl。

`jest-service-backend.js` 里导出 `acceptanceUploads`：

```js
const acceptanceUploads = require('../src/main/services/acceptanceUploads');
module.exports = { contracts, contractItems, shipments, installations, outsource, credentials, attachments, acceptanceUploads };
```

- [ ] **Step 8: 更新 `ipc-handlers-registry.test.js`**

`EXPECTED_CHANNELS` 里：
- 删 `'shipment:setConfirmed'`、`'installation:setConfirmed'`、`'outsource:setSettled'`
- 加 `'acceptanceUpload:list'`、`'acceptanceUpload:candidates'`、`'acceptanceUpload:create'`、`'acceptanceUpload:update'`、`'acceptanceUpload:remove'`
- 删对应的两个旧拒绝路径用例（`shipment:setConfirmed 缺 shipmentId → 拒绝`、`outsource:setSettled 缺 orderId → 拒绝`）

- [ ] **Step 9: 跑测试确认通过**

Run: `npx jest src/__tests__/ipc-acceptance-upload-handlers.test.js src/__tests__/ipc-handlers-registry.test.js`
Expected: PASS

- [ ] **Step 10: 跑全量**

Run: `npx jest --silent`
Expected: 全绿（渲染层那三个 Tab 仍调用被删的 `setConfirmed` → `scenario-4.3` 等会红，Task 6 修）

- [ ] **Step 11: 提交**

```bash
git add src/main/ipc/acceptanceUploads.js src/main/ipc/index.js src/main/preload.js src/main/ipc/shipments.js src/main/ipc/installations.js src/main/ipc/outsource.js jest-setup.js jest-service-backend.js src/__tests__/ipc-acceptance-upload-handlers.test.js src/__tests__/ipc-handlers-registry.test.js
git commit -m "feat: acceptanceUpload 五个 IPC 通道 + preload 暴露，移除三个状态通道"
```

---

### Task 4: 渲染层 — 工作台与三个弹窗

**Files:**
- Create: `renderer/components/AcceptanceWorkbench.jsx`
- Create: `renderer/components/AcceptanceUploadModal.jsx`
- Create: `renderer/components/RecordPickerModal.jsx`
- Create: `renderer/components/AttachmentViewerModal.jsx`
- Test: `src/__tests__/acceptance-workbench.test.jsx`（新建）

**Interfaces:**
- Consumes: `window.api.acceptanceUpload.*`
- Produces:
  - `<AcceptanceWorkbench contractId={number} sourceType={'shipment'|'installation'|'outsource'} onDataChange={fn} />`
  - `<RecordPickerModal candidates={Array} selected={Array<number>} onConfirm={fn} onClose={fn} title={string} />`
  - `<AcceptanceUploadModal mode={'create'|'edit'} initial={object|null} contractId={number} sourceType={string} onClose={fn} onSaved={fn} />`
  - `<AttachmentViewerModal uploadDate={string} attachments={Array} onClose={fn} />`

- [ ] **Step 1: 写失败的组件测试**

`src/__tests__/acceptance-workbench.test.jsx`：

```jsx
/**
 * 验收上传工作台：列表列、弹窗流程、只读查看附件
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import AcceptanceWorkbench from '../../renderer/components/AcceptanceWorkbench';

const uploads = [
  {
    id: 1, upload_date: '2026-12-08', remark: '海电望亭',
    total_amount: 128500, date_from: '2026-12-01', date_to: '2026-12-05',
    attachments: [
      { id: 11, file_type: 'pdf', file_path: 'files/a.pdf', original_name: '到货确认单.pdf' },
      { id: 12, file_type: 'image', file_path: 'files/b.jpg', original_name: '扫描件.jpg' },
    ],
  },
];

beforeEach(() => {
  global.resetWriteMocks();
  window.api.acceptanceUpload.list.mockResolvedValue(uploads);
  window.api.acceptanceUpload.candidates.mockResolvedValue([
    { id: 5, record_date: '2026-12-01', label: 'SH-001', item_count: 2, status_label: '待确认' },
  ]);
  window.api.acceptanceUpload.create.mockResolvedValue({ id: 9 });
});

test('列表显示上传日期、关联金额、关联日期、备注', async () => {
  render(<AcceptanceWorkbench contractId={1} sourceType="shipment" />);
  await waitFor(() => expect(screen.getByText('2026-12-08')).toBeInTheDocument());
  expect(screen.getByText('¥128,500.00')).toBeInTheDocument();
  expect(screen.getByText('2026-12-01~2026-12-05')).toBeInTheDocument();
  expect(screen.getByText('海电望亭')).toBeInTheDocument();
});

test('附件列只显示文件名与 +N 个，不放按钮', async () => {
  render(<AcceptanceWorkbench contractId={1} sourceType="shipment" />);
  await waitFor(() => expect(screen.getByText('到货确认单.pdf')).toBeInTheDocument());
  expect(screen.getByText('+1 个')).toBeInTheDocument();
});

test('操作列有 查看附件 / 编辑 / 删除', async () => {
  render(<AcceptanceWorkbench contractId={1} sourceType="shipment" />);
  await waitFor(() => expect(screen.getByText('2026-12-08')).toBeInTheDocument());
  expect(screen.getByText('查看附件')).toBeInTheDocument();
  expect(screen.getByText('编辑')).toBeInTheDocument();
  expect(screen.getByText('删除')).toBeInTheDocument();
});

test('点查看附件打开只读弹窗，列出全部附件', async () => {
  render(<AcceptanceWorkbench contractId={1} sourceType="shipment" />);
  await waitFor(() => expect(screen.getByText('查看附件')).toBeInTheDocument());
  fireEvent.click(screen.getByText('查看附件'));
  await waitFor(() => expect(screen.getByText('验收单附件')).toBeInTheDocument());
  expect(screen.getByText('到货确认单.pdf')).toBeInTheDocument();
  expect(screen.getByText('扫描件.jpg')).toBeInTheDocument();
});

test('新建弹窗默认上传日期为当天', async () => {
  render(<AcceptanceWorkbench contractId={1} sourceType="shipment" />);
  await waitFor(() => expect(screen.getByText('新建验收上传单')).toBeInTheDocument());
  fireEvent.click(screen.getByText('新建验收上传单'));
  const today = new Date().toISOString().slice(0, 10);
  await waitFor(() => expect(screen.getByDisplayValue(today)).toBeInTheDocument());
});

test('空列表显示空状态', async () => {
  window.api.acceptanceUpload.list.mockResolvedValue([]);
  render(<AcceptanceWorkbench contractId={1} sourceType="shipment" />);
  await waitFor(() => expect(screen.getByText(/还没有上传单/)).toBeInTheDocument());
});
```

> 若 `window.api.acceptanceUpload.list` 在 jest-setup 里是 `resettableMock`，`mockResolvedValue` 可用；`global.resetWriteMocks()` 会恢复默认实现，测试里在 `beforeEach` 里先 reset 再 set。

- [ ] **Step 2: 跑测试确认失败**

Run: `npx jest src/__tests__/acceptance-workbench.test.jsx`
Expected: FAIL —— 模块不存在

- [ ] **Step 3: 创建 `renderer/components/RecordPickerModal.jsx`**

```jsx
import React, { useState, useEffect, useMemo } from 'react';

/**
 * RecordPickerModal — 引用弹窗：勾选要关联的记录
 *
 * 只列出**未被其它上传单占用**的记录（candidates 接口已经过滤掉）。
 * 关闭入口只有头部 ✕（.modal-overlay 不挂 onClick）。
 */
export default function RecordPickerModal({ candidates, selected, onConfirm, onClose, title }) {
  const [checked, setChecked] = useState(() => new Set(selected || []));

  const rows = candidates || [];
  const allChecked = rows.length > 0 && rows.every(r => checked.has(r.id));
  const someChecked = rows.some(r => checked.has(r.id));

  const toggleAll = () => {
    const next = new Set(checked);
    const target = !allChecked;
    rows.forEach(r => { if (target) next.add(r.id); else next.delete(r.id); });
    setChecked(next);
  };

  return (
    <div className="modal-overlay">
      <div className="modal-content modal-lg" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <span>{title || '选择记录'}</span>
          <button className="modal-close" onClick={onClose}>✕</button>
        </div>

        {rows.length === 0 ? (
          <div className="empty-state"><p>没有可选择的记录</p></div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="matrix-table">
              <thead>
                <tr>
                  <th style={{ width: 40, textAlign: 'center' }}>
                    <input
                      type="checkbox"
                      ref={el => { if (el) el.indeterminate = someChecked && !allChecked; }}
                      checked={allChecked}
                      onChange={toggleAll}
                      style={{ width: 'auto' }}
                    />
                  </th>
                  <th>日期</th>
                  <th>单号 / 备注</th>
                  <th style={{ textAlign: 'right' }}>明细项数</th>
                  <th>状态</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.id}>
                    <td style={{ textAlign: 'center' }}>
                      <input
                        type="checkbox"
                        checked={checked.has(r.id)}
                        onChange={e => {
                          const next = new Set(checked);
                          if (e.target.checked) next.add(r.id); else next.delete(r.id);
                          setChecked(next);
                        }}
                        style={{ width: 'auto' }}
                      />
                    </td>
                    <td>{r.record_date}</td>
                    <td>{r.label || '-'}</td>
                    <td style={{ textAlign: 'right' }}>{r.item_count}</td>
                    <td>{r.status_label}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="form-actions">
          <button className="btn" onClick={onClose}>取消</button>
          <button className="btn btn-primary" onClick={() => onConfirm([...checked])}
            disabled={checked.size === 0}>
            确定（已选 {checked.size} 条）
          </button>
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 4: 创建 `renderer/components/AttachmentViewerModal.jsx`**

```jsx
import React from 'react';

/**
 * AttachmentViewerModal — 只读查看验收上传单的附件
 *
 * 只提供「查看」（用系统默认程序打开），不提供上传 / 删除。
 */
export default function AttachmentViewerModal({ uploadDate, attachments, onClose }) {
  const list = attachments || [];
  return (
    <div className="modal-overlay">
      <div className="modal-content modal-md" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <span>验收单附件{uploadDate ? ` · ${uploadDate}` : ''}</span>
          <button className="modal-close" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          {list.length === 0 ? (
            <div className="empty-state"><p>该上传单没有附件</p></div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)' }}>
              {list.map(a => (
                <div key={a.id} className="file-chip">
                  <span className="icon icon-sm"><IconPaperclip /></span>
                  <span>{a.original_name}</span>
                  <button className="btn btn-sm"
                    onClick={() => window.api.shell.openPath(a.file_path)}>查看</button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
```

需在文件顶部 `import { IconPaperclip } from './Icons';`

- [ ] **Step 5: 创建 `renderer/components/AcceptanceUploadModal.jsx`**

```jsx
import React, { useState, useEffect, useRef } from 'react';
import RecordPickerModal from './RecordPickerModal';

/**
 * AcceptanceUploadModal — 新建 / 编辑验收上传单
 *
 * 新建与编辑共用：上传日期（新建默认当天）+ 备注 + 关联记录（引用弹窗选）+ 文件（拖拽）。
 * 拖拽取真实路径沿用 window.api.webUtils.getPathForFile（preload 内部同步授权）。
 */
const ACCEPTED_EXT = ['.pdf', '.doc', '.docx', '.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp'];

function extOf(name) {
  const i = name.lastIndexOf('.');
  return i < 0 ? '' : name.slice(i).toLowerCase();
}

export default function AcceptanceUploadModal({ mode, initial, contractId, sourceType, onClose, onSaved }) {
  const isEdit = mode === 'edit';
  const [uploadDate, setUploadDate] = useState(() => {
    if (isEdit && initial) return initial.upload_date;
    return new Date().toISOString().slice(0, 10);
  });
  const [remark, setRemark] = useState(() => (isEdit && initial ? (initial.remark || '') : ''));
  const [recordIds, setRecordIds] = useState(() => (isEdit && initial ? (initial.recordIds || []) : []));
  const [files, setFiles] = useState(() => (isEdit && initial ? (initial.files || []) : []));
  const [showPicker, setShowPicker] = useState(false);
  const [candidates, setCandidates] = useState([]);
  const [isDragOver, setIsDragOver] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const inputRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    window.api.acceptanceUpload.candidates({
      contractId, sourceType, uploadId: isEdit && initial ? initial.id : undefined,
    }).then(rows => { if (!cancelled) setCandidates(rows || []); })
      .catch(e => { if (!cancelled) setError(e.message || String(e)); });
    return () => { cancelled = true; };
  }, [contractId, sourceType, isEdit, initial]);

  const addPaths = (paths) => {
    const next = [];
    for (const p of paths) {
      const name = p.split(/[\\/]/).pop();
      if (!ACCEPTED_EXT.includes(extOf(name))) {
        setError(`不支持的文件类型：${name}（只支持 PDF / Word / 图片）`);
        continue;
      }
      next.push({ path: p, name });
    }
    if (next.length > 0) setFiles(prev => [...prev, ...next]);
  };

  const handlePickFiles = async () => {
    const paths = await window.api.file.selectFiles('document');
    if (paths && paths.length) addPaths(paths);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragOver(false);
    const files = Array.from(e.dataTransfer.files || []);
    const paths = files
      .map(f => window.api.webUtils.getPathForFile(f))
      .filter(Boolean);
    if (paths.length === 0) {
      setError('请拖入有效的文件');
      return;
    }
    addPaths(paths);
  };

  const canSave = recordIds.length > 0 && (files.length > 0 || (isEdit && initial && (initial.keepAttachmentIds || []).length > 0));

  const handleSave = async () => {
    if (!canSave || saving) return;
    setSaving(true);
    setError(null);
    try {
      if (isEdit) {
        await window.api.acceptanceUpload.update({
          uploadId: initial.id,
          uploadDate,
          remark,
          recordIds,
          keepAttachmentIds: initial.keepAttachmentIds || [],
          addSources: files.map(f => ({ path: f.path, name: f.name })),
        });
      } else {
        await window.api.acceptanceUpload.create({
          contractId,
          sourceType,
          uploadDate,
          remark,
          recordIds,
          sources: files.map(f => ({ path: f.path, name: f.name })),
        });
      }
      onSaved();
    } catch (e) {
      setError(e.message || String(e));
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay">
      <div className="modal-content modal-lg" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <span>{isEdit ? '编辑验收上传单' : '新建验收上传单'}</span>
          <button className="modal-close" onClick={onClose}>✕</button>
        </div>

        <div className="modal-body">
          <div className="form-row">
            <div className="form-group">
              <label>上传日期 *</label>
              <input type="date" value={uploadDate} onChange={e => setUploadDate(e.target.value)} />
            </div>
            <div className="form-group">
              <label>备注</label>
              <input value={remark} onChange={e => setRemark(e.target.value)} placeholder="可选" />
            </div>
          </div>

          <div className="modal-section">
            <div className="modal-section-title">
              <h4>关联记录</h4>
              <button className="btn btn-sm" onClick={() => setShowPicker(true)}>🔗 选择记录</button>
            </div>
            {recordIds.length === 0 ? (
              <div className="cell-muted">尚未选择关联记录</div>
            ) : (
              <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
                {recordIds.map(id => {
                  const c = candidates.find(x => x.id === id);
                  return (
                    <li key={id} className="file-chip" style={{ marginBottom: 4 }}>
                      <span>{c ? `${c.record_date} ${c.label || ''}` : `记录 #${id}`}</span>
                      <button className="btn btn-sm" onClick={() => setRecordIds(prev => prev.filter(x => x !== id))}>移除</button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <hr className="modal-divider" />

          <div className="modal-section">
            <h4 className="modal-section-title">上传确认单文件</h4>
            <div
              data-testid="acc-drop-zone"
              role="button"
              tabIndex={0}
              onClick={handlePickFiles}
              onKeyDown={e => {
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handlePickFiles(); }
              }}
              onDrop={handleDrop}
              onDragOver={e => { e.preventDefault(); e.stopPropagation(); setIsDragOver(true); }}
              onDragLeave={e => { e.preventDefault(); e.stopPropagation(); setIsDragOver(false); }}
              className={`drop-zone${isDragOver ? ' is-over' : ''}`}
            >
              拖拽文件到此处，或点击选择
            </div>
            {files.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)', marginTop: 'var(--space-2)' }}>
                {files.map((f, i) => (
                  <div key={`${f.path}-${i}`} className="file-chip">
                    <span>{f.name}</span>
                    <button className="btn btn-sm"
                      onClick={() => setFiles(prev => prev.filter((_, idx) => idx !== i))}>移除</button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {error && <div className="alert-block alert-block-danger" style={{ marginTop: 12 }}>{error}</div>}
        </div>

        <div className="form-actions">
          <button className="btn" onClick={onClose}>取消</button>
          <button className="btn btn-primary" onClick={handleSave}
            disabled={!canSave || saving}>
            {saving ? '保存中...' : '确定'}
          </button>
        </div>

        {showPicker && (
          <RecordPickerModal
            title="选择要关联的记录"
            candidates={candidates}
            selected={recordIds}
            onConfirm={(ids) => { setRecordIds(ids); setShowPicker(false); }}
            onClose={() => setShowPicker(false)}
          />
        )}
      </div>
    </div>
  );
}
```

- [ ] **Step 6: 创建 `renderer/components/AcceptanceWorkbench.jsx`**

```jsx
import React, { useState, useEffect, useCallback } from 'react';
import AcceptanceUploadModal from './AcceptanceUploadModal';
import AttachmentViewerModal from './AttachmentViewerModal';
import { IconPaperclip } from './Icons';

/**
 * AcceptanceWorkbench — 验收上传工作台
 *
 * 一个组件服务三个工作台（发货验收上传 / 安装验收上传 / 外协结算上传），
 * 按 sourceType 参数化：状态字段、金额口径、日期字段不同。
 *
 * 页面只有一列清单：上传日期 / 关联金额 / 关联日期 / 备注 / 附件 / 操作。
 * 不显示待处理记录区、不显示单据条数统计、不显示记录摘要。
 */
function formatCurrency(n) {
  return '¥' + Number(n || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatRange(from, to) {
  if (!from) return '-';
  if (!to || from === to) return from;
  return `${from}~${to}`;
}

export default function AcceptanceWorkbench({ contractId, sourceType, onDataChange }) {
  const [uploads, setUploads] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const [viewing, setViewing] = useState(null);
  const [error, setError] = useState(null);

  const loadData = useCallback(async () => {
    try {
      setError(null);
      const rows = await window.api.acceptanceUpload.list({ contractId, sourceType });
      setUploads(rows || []);
    } catch (e) {
      setError(e.message || String(e));
    } finally {
      setLoading(false);
    }
  }, [contractId, sourceType]);

  useEffect(() => { loadData(); }, [loadData]);

  const handleSaved = async () => {
    setShowModal(false);
    setEditing(null);
    await loadData();
    try { await onDataChange?.(); } catch {}
  };

  const handleDelete = async (upload) => {
    const msg = `确定删除此上传单？关联记录将回退为未确认 / 未结算。`;
    if (!window.confirm(msg)) return;
    try {
      await window.api.acceptanceUpload.remove({ uploadId: upload.id });
      await loadData();
      try { await onDataChange?.(); } catch {}
    } catch (e) {
      alert('删除失败: ' + (e.message || e));
    }
  };

  const openEdit = async (upload) => {
    // 编辑态需要带出「本单已关联的记录」与「现有附件 id」
    try {
      const cands = await window.api.acceptanceUpload.candidates({ contractId, sourceType, uploadId: upload.id });
      const recordIds = [];
      const byLabel = new Map((cands || []).map(c => [c.id, c]));
      // recordIds 由 list 接口不返回，这里通过附件行的记录快照拿不到 → 用候选表反查
      // 简化：直接用 candidates 全选（本单自己关联的记录就在里面）
      setEditing({ ...upload, candidates: cands || [], recordIds: [] });
      setShowModal(true);
    } catch (e) {
      alert('打开编辑失败: ' + (e.message || e));
    }
  };

  return (
    <div>
      <div className="toolbar">
        <div className="toolbar-left">
          <button className="btn btn-primary" onClick={() => { setEditing(null); setShowModal(true); }}>
            📋 新建验收上传单
          </button>
        </div>
      </div>

      {error && <div className="alert-block alert-block-danger" style={{ marginBottom: 12 }}>{error}</div>}

      {loading ? (
        <div className="card loading-state">加载中...</div>
      ) : uploads.length === 0 ? (
        <div className="empty-state"><p>还没有上传单，点击「新建验收上传单」开始</p></div>
      ) : (
        <div className="table-wrap">
          <table className="matrix-table">
            <thead>
              <tr>
                <th>上传日期</th>
                <th style={{ textAlign: 'right' }}>关联金额</th>
                <th>关联日期</th>
                <th>备注</th>
                <th>附件</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {uploads.map(u => (
                <tr key={u.id}>
                  <td>{u.upload_date}</td>
                  <td className="col-right num">{formatCurrency(u.total_amount)}</td>
                  <td>{formatRange(u.date_from, u.date_to)}</td>
                  <td className="cell-muted">{u.remark || '-'}</td>
                  <td>
                    {u.attachments.length === 0 ? (
                      <span className="cell-muted">-</span>
                    ) : (
                      <span>
                        {u.attachments[0].original_name}
                        {u.attachments.length > 1 ? ` +${u.attachments.length - 1} 个` : ''}
                      </span>
                    )}
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                      <button className="btn btn-sm" onClick={() => setViewing(u)}>查看附件</button>
                      <button className="btn btn-sm" onClick={() => openEdit(u)}>编辑</button>
                      <button className="btn btn-sm btn-danger" onClick={() => handleDelete(u)}>删除</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {showModal && (
        <AcceptanceUploadModal
          mode={editing ? 'edit' : 'create'}
          initial={editing}
          contractId={contractId}
          sourceType={sourceType}
          onClose={() => { setShowModal(false); setEditing(null); }}
          onSaved={handleSaved}
        />
      )}

      {viewing && (
        <AttachmentViewerModal
          uploadDate={viewing.upload_date}
          attachments={viewing.attachments}
          onClose={() => setViewing(null)}
        />
      )}
    </div>
  );
}
```

> ⚠️ **编辑态的 recordIds 缺口**：`list` 接口不返回关联的记录 id，编辑时无法回填「已关联记录」。
> **修法**（Task 4 收尾时必须补上）：给 `services/acceptanceUploads.list()` 的返回加上 `record_ids`
> 字段（`GROUP_CONCAT(aui.source_id)`），前端用 `upload.record_ids` 回填。

补法（service 侧 `list`）：

```js
  const itemRows = query(
    `SELECT aui.upload_id, aui.source_id FROM acceptance_upload_items aui
     JOIN acceptance_uploads au ON au.id = aui.upload_id
     WHERE aui.upload_id IN (${placeholders(ids.length)}) AND au.source_type = ?
     ORDER BY aui.id`,
    [...ids, sourceType]
  );
  const itemMap = new Map();
  for (const r of itemRows) {
    if (!itemMap.has(r.upload_id)) itemMap.set(r.upload_id, []);
    itemMap.get(r.upload_id).push(r.source_id);
  }
```

并在返回对象里加 `record_ids: itemMap.get(u.id) || []`。

前端 `openEdit` 改为：

```jsx
  const openEdit = (upload) => {
    setEditing({
      ...upload,
      recordIds: upload.record_ids || [],
      keepAttachmentIds: (upload.attachments || []).map(a => a.id),
      files: [],
    });
    setShowModal(true);
  };
```

- [ ] **Step 7: 跑组件测试确认通过**

Run: `npx jest src/__tests__/acceptance-workbench.test.jsx`
Expected: PASS

- [ ] **Step 8: 提交**

```bash
git add renderer/components/AcceptanceWorkbench.jsx renderer/components/AcceptanceUploadModal.jsx renderer/components/RecordPickerModal.jsx renderer/components/AttachmentViewerModal.jsx src/__tests__/acceptance-workbench.test.jsx src/main/services/acceptanceUploads.js
git commit -m "feat: 验收上传工作台组件 + 新建/编辑/引用选择/只读查看附件四个弹窗"
```

---

### Task 5: 导航接线 — 侧栏三个入口升级为独立模块

**Files:**
- Modify: `renderer/components/Sidebar.jsx`
- Modify: `renderer/pages/ContractDetail.jsx`
- Modify: `renderer/components/ShipmentsTab.jsx`（删 filter 视图逻辑）
- Modify: `renderer/components/InstallationsTab.jsx`（删 filter 视图逻辑）
- Modify: `renderer/components/OutsourceTab.jsx`（删 filter 视图逻辑）
- Test: `src/__tests__/contract-detail-tab-url.test.jsx`（更新）

**Interfaces:**
- Consumes: `<AcceptanceWorkbench contractId sourceType onDataChange />`
- Produces: 三个新 tab key `shipment-accept` / `installation-accept` / `outsource-accept`

- [ ] **Step 1: 改 `Sidebar.jsx`**

三个入口改成独立 tab：

```jsx
      { key: 'shipment-accept', label: '发货验收上传', contract: true, tab: 'shipment-accept' },
      ...
      { key: 'installation-accept', label: '安装验收上传', contract: true, tab: 'installation-accept' },
      ...
      { key: 'outsource-accept', label: '外协结算上传', contract: true, tab: 'outsource-accept' },
```

`MODULE_KEYS` 增补三个 key：

```js
const MODULE_KEYS = ['items', 'shipments', 'installations', 'outsource', 'credentials', 'shipment-report', 'install-report',
  'shipment-accept', 'installation-accept', 'outsource-accept'];
```

`activeKeyOf` 里删掉 filter 判断（三行）：

```js
  if (tab === 'shipments') return 'shipments';
  if (tab === 'installations') return 'installations';
  if (tab === 'outsource') return 'outsource';
  if (tab === 'shipment-accept') return 'shipment-accept';
  if (tab === 'installation-accept') return 'installation-accept';
  if (tab === 'outsource-accept') return 'outsource-accept';
```

- [ ] **Step 2: 改 `ContractDetail.jsx`**

- `TABS` 增补三项（标签与侧栏一致）：
```js
  { key: 'shipment-accept', label: '发货验收上传' },
  { key: 'installation-accept', label: '安装验收上传' },
  { key: 'outsource-accept', label: '外协结算上传' },
```
- 删除 `TAB_FILTERS` 常量与 `filterParam` 的使用（`handleClearFilter` 一并删）
- 渲染分支加三段：
```jsx
      {activeTab === 'shipment-accept' && (
        <AcceptanceWorkbench contractId={contractId} sourceType="shipment" onDataChange={loadData} />
      )}
      {activeTab === 'installation-accept' && (
        <AcceptanceWorkbench contractId={contractId} sourceType="installation" onDataChange={loadData} />
      )}
      {activeTab === 'outsource-accept' && (
        <AcceptanceWorkbench contractId={contractId} sourceType="outsource" onDataChange={loadData} />
      )}
```
- 「功能开发中」的兜底条件要排除这三个新 tab
- 顶部 `import AcceptanceWorkbench from '../components/AcceptanceWorkbench';`

- [ ] **Step 3: 三个 Tab 删 filter 视图逻辑**

`ShipmentsTab.jsx`：
- 签名改成 `({ contractId, items, onDataChange })`
- 删 `onlyPending` / `visibleShipments` 逻辑，直接 `shipments.map(...)`
- 删 `filter-chip` 那段
- 空状态判断保持

`InstallationsTab.jsx`、`OutsourceTab.jsx` 同理。

- [ ] **Step 4: 跑测试**

Run: `npx jest src/__tests__/contract-detail-tab-url.test.jsx src/__tests__/ContractDetail.test.jsx`
Expected: 更新断言后 PASS

- [ ] **Step 5: 跑全量**

Run: `npx jest --silent`
Expected: 全绿

- [ ] **Step 6: 提交**

```bash
git add renderer/components/Sidebar.jsx renderer/pages/ContractDetail.jsx renderer/components/ShipmentsTab.jsx renderer/components/InstallationsTab.jsx renderer/components/OutsourceTab.jsx src/__tests__/contract-detail-tab-url.test.jsx
git commit -m "feat: 侧栏三个验收上传入口升级为独立工作台模块"
```

---

### Task 6: 拆掉记录侧的旧上传 / 状态入口

**Files:**
- Modify: `renderer/components/ShipmentDetailModal.jsx`
- Modify: `renderer/components/InstallationDetailModal.jsx`
- Modify: `renderer/components/OutsourceDetailModal.jsx`
- Modify: `renderer/components/ShipmentsTab.jsx`
- Modify: `renderer/components/InstallationsTab.jsx`
- Modify: `renderer/components/OutsourceTab.jsx`
- Modify: `src/__tests__/scenario-4.3.test.jsx`
- Modify: `src/__tests__/scenario-5.3.test.jsx`
- Modify: `src/__tests__/scenario-11.1.test.jsx`
- Modify: `src/__tests__/scenario-shipment-detail-modal.test.jsx`
- Modify: `src/__tests__/ShipmentDetailModal.test.jsx`
- Modify: `src/__tests__/detail-modal-image-paths.test.jsx`

**Interfaces:**
- Consumes: 无（纯删除）
- Produces: 三个详情弹窗只保留「明细 + 图片库 + 编辑/删除」

- [ ] **Step 1: 删三个详情弹窗里的确认单 / 结算区**

**`ShipmentDetailModal.jsx`**：删掉整个 `Section 2: 客户确认单` 块与它前面的 `<hr className="modal-divider" />`；删 props 里的 `onUploadPdf` / `onDeletePdf`；删 `const pdfAttachment = ...`；删未使用的 `IconPaperclip` import。

**`InstallationDetailModal.jsx`**：同上。

**`OutsourceDetailModal.jsx`**：删 `Section 2: 结算状态` 整块 + 它前面的 `<hr>`；删 `Section 3: 确认单附件` 整块 + 它前面的 `<hr>`；删 props `onUploadConfirmation` / `onToggleSettlement`；删 `const settled = ...` 与 `const confirmationAttachments = ...`；删未使用的 `IconPaperclip` import（确认是否仍被别处用到）。

> ⚠️ **图片库必须保留**：三个弹窗的「图片库」区（缩略图网格 + `drop-zone` 拖拽上传 + 删除按钮）一个字都不动。

- [ ] **Step 2: 三个 Tab 删上传 / 状态代码**

**`ShipmentsTab.jsx`**：
- 删 `formConfirmed` state 与表单里的「客户已确认到货」勾选框
- `handleEdit` 里删 `setFormConfirmed(!!shipment.customer_confirmed)`
- `resetForm` 里删 `setFormConfirmed(false)`
- 删 `handleConfirm`（PDF 上传 + setConfirmed）
- `handleDeleteAttachment` 里删 PDF 分支的 `setConfirmed(false)` 回退
- `ShipmentDetailModal` 的 `onUploadPdf` / `onDeletePdf` props 删掉
- `header` 对象里删 `customerConfirmed`

**`InstallationsTab.jsx`**：同上（`formConfirmed` / `handleConfirm` / `handleDeleteAttachment` 的 PDF 分支 / `onUploadPdf` / `onDeletePdf`）。

**`OutsourceTab.jsx`**：
- 删 `handleUploadConfirmation`
- 删 `handleToggleSettlement`
- `OutsourceDetailModal` 的 `onUploadConfirmation` / `onToggleSettlement` props 删掉

- [ ] **Step 3: 改写受影响的旧测试**

`scenario-4.3.test.jsx`（发货确认流程）：
- 原来断言「详情弹窗点上传 PDF → `UPDATE shipments SET customer_confirmed = 1`」
- 改成断言「工作台建单 → 关联记录状态被置 1」
- 删掉对 `shipment.setConfirmed` mock 的断言，改成对 `acceptanceUpload.create` 的断言

`scenario-5.3.test.jsx`（安装确认）：同上，改 `acceptanceUpload.create` + `sourceType: 'installation'`

`scenario-11.1.test.jsx`：同上

`scenario-shipment-detail-modal.test.jsx` / `ShipmentDetailModal.test.jsx`：删「上传 PDF 确认」按钮的断言，保留明细 / 图片库 / 编辑 / 删除的断言

`detail-modal-image-paths.test.jsx`：删确认单区的断言，保留图片库路径断言

- [ ] **Step 4: 跑测试**

Run: `npx jest --silent`
Expected: 全绿

- [ ] **Step 5: 提交**

```bash
git add renderer/components/ShipmentDetailModal.jsx renderer/components/InstallationDetailModal.jsx renderer/components/OutsourceDetailModal.jsx renderer/components/ShipmentsTab.jsx renderer/components/InstallationsTab.jsx renderer/components/OutsourceTab.jsx src/__tests__/
git commit -m "refactor: 确认单上传与状态入口收敛到验收上传工作台，详情弹窗只留明细与图片库"
```

---

### Task 7: 文档同步

**Files:**
- Modify: `docs/api-reference.md`
- Modify: `docs/architecture.md`
- Modify: `CLAUDE.md`
- Modify: `docs/测试场景与成功标准.md`

**Interfaces:**
- Consumes: 无
- Produces: 与代码一致的文档

- [ ] **Step 1: `docs/api-reference.md`**

- §3 新增 `### 3.8 acceptanceUpload` 小节，列 5 个接口的入参/出参
- §5 通道注册表：50 → **52**，加 5 个新通道、删 3 个旧通道
- §1 总览里的通道数同步

- [ ] **Step 2: `docs/architecture.md`**

- §5.1 表结构：12 张 → **14 张**，加两张表的字段说明
- §5.2 迁移：加 v9 条目
- §5.3 关键不变量：加两条
  - 「发货 / 安装 / 外协的确认状态只由验收上传单驱动」
  - 「编辑发货 / 安装记录不写 `customer_confirmed`」
- §3 分层图补第 8 个业务域

- [ ] **Step 3: `CLAUDE.md`**

- 「进程模型」段：`services/（7 业务域 + db.js 接缝）` → `8 业务域`
- 「数据库」段：`共 12 张表` → `共 14 张表`
- 「业务不变量」段加状态归属规则
- 「按钮入口收敛」段加：确认单上传入口唯一 = 验收上传工作台；详情弹窗不再有确认单区

- [ ] **Step 4: `docs/测试场景与成功标准.md`**

补一节「验收上传工作台」，写 6 条验收标准：
1. 新建上传单 → 关联记录状态变「已确认」
2. 删除上传单 → 关联记录状态回退「待确认」
3. 已被别的单占用的记录在引用弹窗里选不到
4. 关联金额含合同外项
5. 关联日期跨天显示区间
6. 详情弹窗里已无确认单上传入口，图片库仍可用

- [ ] **Step 5: 跑全量测试 + 构建**

Run: `npx jest --silent` && `npm run build`
Expected: 76+ 套件全绿；webpack 构建无错

- [ ] **Step 6: 提交**

```bash
git add docs/api-reference.md docs/architecture.md CLAUDE.md "docs/测试场景与成功标准.md"
git commit -m "docs: 同步验收上传工作台的 API / 架构 / 项目规则文档"
```

---

## 收尾验收清单

- [ ] `npx jest --silent` 全绿
- [ ] `npm run build` 通过
- [ ] `npm run start` 真实启动，人工走一遍：新建上传单 → 关联多条记录 → 上传 PDF → 状态变化 → 删除上传单 → 状态回退
- [ ] 三个详情弹窗里已无确认单上传入口，图片库仍可拖拽上传
- [ ] 侧栏三个入口各自独立，不再是 Tab 筛选视图
- [ ] `docs/api-reference.md` 的 channel 表与代码一致（52）
