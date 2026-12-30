const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');
const { getDbPath, isDataDirWritable } = require('./paths');
const { createEnsureExpressSchema } = require('./database/express-schema');

let db = null;
let inMemory = false;
let initSqlPath = path.join(__dirname, 'init.sql');

function setInitSqlPath(p) { initSqlPath = p; }

async function initInMemory() {
  inMemory = true;
  const SQL = await initSqlJs();
  db = new SQL.Database();
  db.run('PRAGMA foreign_keys = ON');
  const initSql = fs.readFileSync(initSqlPath, 'utf-8');
  db.run(initSql);
  return db;
}

async function initDatabase() {
  inMemory = false;
  const dbPath = getDbPath();
  const dir = path.dirname(dbPath);

  if (!isDataDirWritable()) {
    throw new Error(
      `数据目录不可写: ${require('./paths').getDataDir()}\n` +
      `请检查安装目录权限,或重新安装到非系统目录(推荐 D:\\智慧工地项目管理工具\\)。`
    );
  }

  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const SQL = await initSqlJs();

  const isNew = !fs.existsSync(dbPath);
  const buffer = isNew ? null : fs.readFileSync(dbPath);

  db = new SQL.Database(buffer);

  db.run('PRAGMA foreign_keys = ON');
  db.run('PRAGMA journal_mode = WAL');

  if (isNew) {
    const initSql = fs.readFileSync(path.join(__dirname, 'init.sql'), 'utf-8');
    db.run(initSql);
    saveDb();
  } else {
    runMigrations();
    // 每次启动都做一次运单表结构对账：
    // 库可能已被标成 v10 但表结构不对（如早期版本用 tracking_no 建的旧表）。
    ensureExpressSchema();
    saveDb();
  }

  return db;
}

/**
 * 发货运单表结构对账（缺表则建、旧结构则重建并搬数据）。
 * 依赖由本模块注入，避免与 express-schema.js 形成循环依赖。
 */
const ensureExpressSchema = createEnsureExpressSchema({
  getDb: () => db,
  query: (...args) => query(...args),
  run: (...args) => run(...args),
});

function columnExists(tableName, columnName) {
  const rows = query(`PRAGMA table_info(${tableName})`);
  return rows.some(r => r.name === columnName);
}

function runMigrations() {
  // Ensure db_version table exists (might be missing on very old DBs)
  db.run(`CREATE TABLE IF NOT EXISTS db_version (
    version INTEGER PRIMARY KEY,
    applied_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
  )`);

  const versions = query('SELECT MAX(version) as max_ver FROM db_version');
  const currentVersion = versions[0]?.max_ver || 0;

  if (currentVersion < 2) {
    if (!columnExists('outsource_items', 'remark')) {
      db.run('ALTER TABLE outsource_items ADD COLUMN remark TEXT');
    }
    if (!columnExists('outsource_orders', 'is_settled')) {
      db.run('ALTER TABLE outsource_orders ADD COLUMN is_settled INTEGER NOT NULL DEFAULT 0');
    }
    db.run('INSERT INTO db_version (version) VALUES (2)');
  }

  if (currentVersion < 3) {
    const v3cols = [
      'contract_no', 'client_name', 'signing_org',
      'delivery_address', 'contact_person', 'our_rep', 'project_overview',
    ];
    for (const col of v3cols) {
      if (!columnExists('contracts', col)) {
        db.run(`ALTER TABLE contracts ADD COLUMN ${col} TEXT`);
      }
    }
    db.run('INSERT INTO db_version (version) VALUES (3)');
  }

  if (currentVersion < 4) {
    db.run("UPDATE contract_items SET is_supplement = 2 WHERE is_supplement = 1");
    db.run('INSERT INTO db_version (version) VALUES (4)');
  }

  if (currentVersion < 5) {
    if (!columnExists('outsource_orders', 'installation_id')) {
      db.run('ALTER TABLE outsource_orders ADD COLUMN installation_id INTEGER REFERENCES installations(id) ON DELETE SET NULL');
    }
    db.run('CREATE UNIQUE INDEX IF NOT EXISTS idx_outsource_orders_installation ON outsource_orders(installation_id)');
    db.run('INSERT INTO db_version (version) VALUES (5)');
  }

  if (currentVersion < 6) {
    const tableCheck = query("SELECT name FROM sqlite_master WHERE type='table' AND name='credential_platforms'");
    if (tableCheck.length === 0) {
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
      db.run('CREATE INDEX IF NOT EXISTS idx_credential_platforms_contract ON credential_platforms(contract_id)');
      db.run('CREATE INDEX IF NOT EXISTS idx_credential_accounts_platform ON credential_accounts(platform_id)');
      db.run('CREATE UNIQUE INDEX IF NOT EXISTS idx_credential_account_uniq ON credential_accounts(platform_id, account)');
    }
    db.run('INSERT INTO db_version (version) VALUES (6)');
  }

  if (currentVersion < 7) {
    // 增加两列可选日期：设备材料到货日期、施工服务进场日期
    // 用于请购单导出按 label 扫描写入。
    if (!columnExists('shipments', 'delivery_date')) {
      db.run('ALTER TABLE shipments ADD COLUMN delivery_date TEXT');
    }
    if (!columnExists('shipments', 'service_entry_date')) {
      db.run('ALTER TABLE shipments ADD COLUMN service_entry_date TEXT');
    }
    db.run('INSERT INTO db_version (version) VALUES (7)');
  }

  if (currentVersion < 8) {
    // 修正合同金额：排除合同外项目（is_supplement = 1）。
    // 合同外项目本不在合同范围内，旧版公式误将其计入。
    // 这里重算所有合同的 contract_amount，确保历史数据与新公式一致。
    const allContracts = query('SELECT id FROM contracts');
    for (const c of allContracts) {
      const result = query(
        'SELECT SUM(total_price) AS total FROM contract_items WHERE contract_id = ? AND is_supplement != 1',
        [c.id]
      );
      db.run('UPDATE contracts SET contract_amount = ? WHERE id = ?', [result[0]?.total || 0, c.id]);
    }
    db.run('INSERT INTO db_version (version) VALUES (8)');
  }

  if (currentVersion < 9) {
    // 验收上传单：一张单关联多条同类型记录，附件挂在单上。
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

    // 存量确认附件收编：pdf / word 按 (source_type, source_id) 聚合成历史单据，
    // 附件行改指向新单。图片不迁移（现场照片留在记录上）。
    // 无附件但已确认的记录不生成单据，状态保持不变。
    const legacy = query(
      `SELECT a.id AS att_id, a.source_type, a.source_id, a.file_path,
              s.contract_id AS ship_cid, s.record_date AS ship_date,
              i.contract_id AS inst_cid, i.record_date AS inst_date,
              o.contract_id AS outs_cid, o.order_date AS outs_date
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
    for (const rows of groups.values()) {
      const first = rows[0];
      const contractId = first.ship_cid || first.inst_cid || first.outs_cid;
      if (!contractId) continue; // 找不到来源记录 → 跳过，附件原地保留
      const uploadDate = first.ship_date || first.inst_date || first.outs_date;
      const ins = run(
        'INSERT INTO acceptance_uploads (contract_id, source_type, upload_date, remark) VALUES (?, ?, ?, ?)',
        [contractId, first.source_type, uploadDate || '', '历史迁移']
      );
      const uploadId = ins.lastInsertRowid;
      run('INSERT INTO acceptance_upload_items (upload_id, source_id) VALUES (?, ?)', [uploadId, first.source_id]);
      for (const row of rows) {
        run("UPDATE attachments SET source_type = 'acceptance_upload', source_id = ? WHERE id = ?", [uploadId, row.att_id]);
      }
    }
    db.run('INSERT INTO db_version (version) VALUES (9)');
  }

  if (currentVersion < 10) {
    // 发货运单（快递单号）：一张发货单可挂多个运单，一个运单可对应多条货物明细。
    // ⚠️ shipment_express_items.item_id 指向 contract_items（清单项）而非 shipment_items：
    //    编辑发货单会删旧建新地重建 shipment_items 行，其 id 每次都变，指向它会让
    //    运单关联在用户改一次发货单后全部悬空。
    if (!columnExists('contracts', 'contact_phone')) {
      db.run('ALTER TABLE contracts ADD COLUMN contact_phone TEXT');
    }
    // 表结构对账（缺表则建、旧结构则重建并搬数据）——
    // 不能只用 CREATE TABLE IF NOT EXISTS：表已存在但列不同会被静默跳过。
    ensureExpressSchema();

    db.run('INSERT INTO db_version (version) VALUES (10)');
  }

  if (currentVersion < 11) {
    // 发货「单号」改名为「备注」：把存量 doc_no 复制进 remark。
    // ⚠️ 幂等：只在 remark 为空且 doc_no 非空时写，重复执行不会覆盖已有备注；
    //    doc_no 列保留不动（不再由表单写入，也不 DROP），历史数据不丢。
    if (columnExists('shipments', 'remark')) {
      db.run(`UPDATE shipments SET remark = doc_no
              WHERE (remark IS NULL OR remark = '')
                AND doc_no IS NOT NULL AND doc_no <> ''`);
    }
    db.run('INSERT INTO db_version (version) VALUES (11)');
  }

  if (currentVersion < 12) {
    // 项目文件管理：按项目上传的文件（记录只留「文件名称 + 日期」，文件本体在 data/files）。
    // ⚠️ CREATE TABLE IF NOT EXISTS 在表已存在时静默跳过 —— 本表是全新表，
    //    列结构后续若要改必须显式 ALTER。
    db.run(`CREATE TABLE IF NOT EXISTS project_files (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      contract_id INTEGER NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
      file_name TEXT NOT NULL,
      file_path TEXT NOT NULL,
      file_type TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    )`);
    db.run('CREATE INDEX IF NOT EXISTS idx_project_files_contract ON project_files(contract_id)');
    db.run('INSERT INTO db_version (version) VALUES (12)');
  }

  if (currentVersion < 13) {
    // 项目文件加「备注」列：列表多一列备注，新增弹窗每个文件可填备注。
    // ⚠️ project_files 表已发布（v12 建表），改列必须走 ALTER TABLE ADD COLUMN，
    //    不能改 v12 的建表语句（老库表已存在，CREATE TABLE IF NOT EXISTS 会静默跳过）。
    //    新库走 init.sql（已带 remark 列）→ 这里判到列存在就跳过，保证两边一致。
    if (!columnExists('project_files', 'remark')) {
      const hasTable = query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'project_files'");
      if (hasTable.length > 0) {
        db.run("ALTER TABLE project_files ADD COLUMN remark TEXT NOT NULL DEFAULT ''");
      }
    }
    db.run('INSERT INTO db_version (version) VALUES (13)');
  }

  if (currentVersion < 14) {
    // 验收上传单加两个手填金额：施工金额 / 采购金额。
    // 「实际结算金额」**不入库** —— 由这两个字段相加得出（避免第三个值与两个输入不一致）。
    // ⚠️ acceptance_uploads 已发布（v9 建表），改列只能走 ALTER TABLE ADD COLUMN，
    //    改 v9 的建表语句对老库无效（CREATE TABLE IF NOT EXISTS 在表已存在时静默跳过）。
    //    新库走 init.sql（已带两列）→ 迁移判到列存在就跳过，保证两边一致。
    //    幂等：重复跑迁移不重复加列、不重复写版本行。
    if (!columnExists('acceptance_uploads', 'construction_amount')) {
      db.run('ALTER TABLE acceptance_uploads ADD COLUMN construction_amount REAL NOT NULL DEFAULT 0');
    }
    if (!columnExists('acceptance_uploads', 'purchase_amount')) {
      db.run('ALTER TABLE acceptance_uploads ADD COLUMN purchase_amount REAL NOT NULL DEFAULT 0');
    }
    db.run('INSERT INTO db_version (version) VALUES (14)');
  }

  if (currentVersion < 15) {
    // 外协单关联多条安装记录：新增关联表 outsource_record_links。
    // ⚠️ 新表只进 init.sql 不够 —— 老库必须走这里建表（CREATE TABLE IF NOT EXISTS 幂等）。
    db.run(`CREATE TABLE IF NOT EXISTS outsource_record_links (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL REFERENCES outsource_orders(id) ON DELETE CASCADE,
      source_type TEXT NOT NULL DEFAULT 'installation',
      source_id INTEGER NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    )`);
    db.run('CREATE UNIQUE INDEX IF NOT EXISTS idx_outsource_record_links_uniq ON outsource_record_links(order_id, source_type, source_id)');
    db.run('CREATE UNIQUE INDEX IF NOT EXISTS idx_outsource_record_links_source ON outsource_record_links(source_type, source_id)');
    db.run('CREATE INDEX IF NOT EXISTS idx_outsource_record_links_order ON outsource_record_links(order_id)');
    // 回填：存量 outsource_orders.installation_id → 关联行（幂等，重复跑不重复插）
    // ⚠️ outsource_orders.installation_id 上本来就有唯一索引，存量数据不会撞唯一约束。
    db.run(`INSERT INTO outsource_record_links (order_id, source_type, source_id, sort_order)
            SELECT o.id, 'installation', o.installation_id, 0
            FROM outsource_orders o
            WHERE o.installation_id IS NOT NULL
              AND NOT EXISTS (SELECT 1 FROM outsource_record_links l
                              WHERE l.order_id = o.id AND l.source_type = 'installation'
                                AND l.source_id = o.installation_id)`);
    db.run('INSERT INTO db_version (version) VALUES (15)');
  }

  if (currentVersion < 16) {
    // 项目文件加「文件大小」列：导入时把字节数落库，列表不再每次 stat 磁盘。
    // ⚠️ project_files 表已发布（v12 建表），改列必须走 ALTER TABLE ADD COLUMN，
    //    不能改 v12 的建表语句（老库表已存在，CREATE TABLE IF NOT EXISTS 会静默跳过）。
    //    新库走 init.sql（已带 file_size 列）→ 这里判到列存在就跳过，保证两边一致。
    if (!columnExists('project_files', 'file_size')) {
      const hasTable = query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'project_files'");
      if (hasTable.length > 0) {
        db.run('ALTER TABLE project_files ADD COLUMN file_size INTEGER');
      }
    }
    // 收藏标记（0/1）：文件级星标。与 file_size 同一批迁移。
    if (!columnExists('project_files', 'is_favorite')) {
      const hasTable = query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'project_files'");
      if (hasTable.length > 0) {
        db.run('ALTER TABLE project_files ADD COLUMN is_favorite INTEGER NOT NULL DEFAULT 0');
      }
    }
    db.run('INSERT INTO db_version (version) VALUES (16)');
  }

  if (currentVersion < 17) {
    // 外协单位库（v17）：新表 outsource_units（全局表，不挂 contract_id）
    // + outsource_orders 加 unit_id / unit_contact / unit_phone 三列（名称快照沿用 outsourcer 列）。
    // ⚠️ 新表必须 init.sql 与这里双写：新库只吃 init.sql，老库只吃本迁移。
    db.run(`CREATE TABLE IF NOT EXISTS outsource_units (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      contact TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    )`);
    db.run('CREATE UNIQUE INDEX IF NOT EXISTS idx_outsource_units_name ON outsource_units(name)');
    // outsource_orders 加列：表已发布，必须走 ALTER TABLE ADD COLUMN + columnExists 幂等判定
    if (!columnExists('outsource_orders', 'unit_id')) {
      db.run('ALTER TABLE outsource_orders ADD COLUMN unit_id INTEGER');
    }
    if (!columnExists('outsource_orders', 'unit_contact')) {
      db.run("ALTER TABLE outsource_orders ADD COLUMN unit_contact TEXT NOT NULL DEFAULT ''");
    }
    if (!columnExists('outsource_orders', 'unit_phone')) {
      db.run("ALTER TABLE outsource_orders ADD COLUMN unit_phone TEXT NOT NULL DEFAULT ''");
    }
    // 历史自由文本单位名一次性去重导入（按名称完全一致、TRIM 归併；老记录 outsourcer 原文不改写）。
    // 放在迁移里 = 天然一次性且无需用户确认；INSERT OR IGNORE 撞唯一索引即跳过，幂等可重跑。
    db.run(`INSERT OR IGNORE INTO outsource_units (name)
            SELECT DISTINCT TRIM(o.outsourcer)
            FROM outsource_orders o
            WHERE COALESCE(TRIM(o.outsourcer), '') != ''`);
    db.run('INSERT INTO db_version (version) VALUES (17)');
  }

  if (currentVersion < 18) {
    // 新增项目弹窗批注（2026-12-30 用户拍板）：contracts 加「甲方负责人」列 client_rep。
    // ⚠️ contracts 表已发布（v3 建表），加列必须走 ALTER TABLE ADD COLUMN + columnExists 幂等判定；
    //    新库走 init.sql（已带该列）→ 判到列存在就跳过，保证两边一致。
    if (!columnExists('contracts', 'client_rep')) {
      db.run('ALTER TABLE contracts ADD COLUMN client_rep TEXT');
    }
    db.run('INSERT INTO db_version (version) VALUES (18)');
  }
}

function saveDb() {
  if (!db || inMemory) return;
  const data = db.export();
  const buffer = Buffer.from(data);
  const dbPath = getDbPath();
  fs.writeFileSync(dbPath, buffer);
}

function query(sql, params = []) {
  if (!db) throw new Error('Database not initialized');

  const stmt = db.prepare(sql);
  if (params.length > 0) stmt.bind(params);

  const rows = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject());
  }
  stmt.free();
  return rows;
}

function run(sql, params = []) {
  if (!db) throw new Error('Database not initialized');

  db.run(sql, params);
  // Capture last_insert_rowid AND changes BEFORE saveDb():
  // sql.js's db.export() (called inside saveDb) resets BOTH
  // last_insert_rowid() AND getRowsModified() to 0. Querying
  // afterwards returns 0, which caused the renderer to insert
  // shipment_items with shipment_id=0, producing orphan rows.
  const lastInsertRowid = exportLastInsertId();
  const changes = db.getRowsModified();
  saveDb();
  return { changes, lastInsertRowid };
}

// Like run() but WITHOUT calling saveDb(). Used inside transaction()
// callbacks — saveDb() is called once after COMMIT by transaction() itself.
// Calling saveDb() mid-transaction triggers sql.js's db.export() which
// resets the transaction state, causing "cannot commit - no transaction is active".
function runInTransaction(sql, params = []) {
  if (!db) throw new Error('Database not initialized');
  db.run(sql, params);
  const lastInsertRowid = exportLastInsertId();
  const changes = db.getRowsModified();
  return { changes, lastInsertRowid };
}

function exportLastInsertId() {
  const rows = query('SELECT last_insert_rowid() as id');
  return rows[0]?.id ?? null;
}

/**
 * 事务：BEGIN → fn() → COMMIT，出错 ROLLBACK。
 *
 * 回调可以是同步函数，也可以是 async 函数（业务函数统一 await DB 调用）。
 * async 情况下等它 settle 再 COMMIT/ROLLBACK，保证事务边界完整。
 *
 * 注意：sql.js 的 DB 调用本身是同步的，所以 async 回调里的 await 只跨微任务，
 * 不会让别的 IPC handler 插进这个事务里。
 */
function transaction(fn) {
  let result;
  try {
    db.exec('BEGIN');
    result = fn();
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch (_) { /* no active transaction */ }
    throw e;
  }

  if (result && typeof result.then === 'function') {
    return result.then(
      (value) => {
        db.exec('COMMIT');
        saveDb();
        return value;
      },
      (err) => {
        try { db.exec('ROLLBACK'); } catch (_) { /* no active transaction */ }
        throw err;
      }
    );
  }

  db.exec('COMMIT');
  saveDb();
  return result;
}

function close() {
  if (db) {
    saveDb();
    db.close();
    db = null;
    inMemory = false;
  }
}

module.exports = {
  ensureExpressSchema, initDatabase, initInMemory, query, run, runInTransaction, transaction, close, saveDb, setInitSqlPath, runMigrations, getDbPath };
