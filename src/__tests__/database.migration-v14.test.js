/**
 * Migration v14 — 验收上传单加两个手填金额列
 *
 * 迁移内容：acceptance_uploads.construction_amount（施工金额）+
 *           acceptance_uploads.purchase_amount（采购金额），
 *           均为 REAL NOT NULL DEFAULT 0。
 *  - 表已发布（v9 建表），改列只能走 ALTER —— 改 v9 的建表语句对老库无效
 *    （CREATE TABLE IF NOT EXISTS 在表已存在时静默跳过）
 *  - 新库走 init.sql（已带两列）→ 迁移判到列存在就跳过，两边结构一致
 *  - 幂等：重复跑迁移不重复加列、不重复写版本行
 *  - 「实际结算金额」**不入库**：由这两个字段相加得出（渲染层现算）
 */
const path = require('path');
const { initInMemory, query, run, close, setInitSqlPath, runMigrations } = require('../main/database');

beforeAll(() => {
  setInitSqlPath(path.join(__dirname, '..', 'main', 'init.sql'));
});

beforeEach(async () => {
  await initInMemory();
  run("INSERT INTO contracts (id, name) VALUES (1, '测试合同')");
});

afterEach(() => {
  close();
});

/** 造一个「已经是 v13」（acceptance_uploads 表存在但没有两个金额列）的状态，再跑迁移。 */
function simulateV13() {
  run('DELETE FROM db_version');
  run('INSERT INTO db_version (version) VALUES (13)');
  run('DROP TABLE acceptance_uploads');
  run(`CREATE TABLE acceptance_uploads (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    contract_id INTEGER NOT NULL,
    source_type TEXT NOT NULL,
    upload_date TEXT NOT NULL,
    remark TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
  )`);
  run("INSERT INTO acceptance_uploads (contract_id, source_type, upload_date, remark) VALUES (1, 'outsource', '2026-12-01', '存量单')");
}

describe('Migration v14 — 验收上传单金额列', () => {
  test('版本号升到最新版本（14）', () => {
    simulateV13();
    runMigrations();
    const versions = query('SELECT MAX(version) as max_ver FROM db_version');
    expect(versions[0].max_ver).toBe(14);
  });

  test('acceptance_uploads 多出 construction_amount 与 purchase_amount 两列', () => {
    simulateV13();
    runMigrations();
    const cols = query('PRAGMA table_info(acceptance_uploads)').map((c) => c.name);
    expect(cols).toContain('construction_amount');
    expect(cols).toContain('purchase_amount');
  });

  test('存量上传单升级后两个金额都是 0', () => {
    simulateV13();
    runMigrations();
    const row = query('SELECT * FROM acceptance_uploads WHERE remark = ?', ['存量单'])[0];
    expect(row.remark).toBe('存量单');
    expect(row.construction_amount).toBe(0);
    expect(row.purchase_amount).toBe(0);
  });

  test('升级后可以写入并读回两个金额', () => {
    simulateV13();
    runMigrations();
    run("UPDATE acceptance_uploads SET construction_amount = 1200.5, purchase_amount = 300 WHERE remark = '存量单'");
    const row = query("SELECT construction_amount, purchase_amount FROM acceptance_uploads WHERE remark = '存量单'")[0];
    expect(row.construction_amount).toBe(1200.5);
    expect(row.purchase_amount).toBe(300);
  });

  test('幂等：重复跑迁移不报错、不重复加列、不重复写版本行', () => {
    simulateV13();
    runMigrations();
    runMigrations();
    const cols = query('PRAGMA table_info(acceptance_uploads)').map((c) => c.name);
    expect(cols.filter((n) => n === 'construction_amount').length).toBe(1);
    expect(cols.filter((n) => n === 'purchase_amount').length).toBe(1);
    const row = query('SELECT COUNT(*) as c FROM db_version WHERE version = 14')[0];
    expect(row.c).toBe(1);
  });

  test('新库（init.sql 建表）本身已带两列，迁移不重复加列', () => {
    // 内存库跑的是 init.sql → acceptance_uploads 已含两列；此时版本为 0，迁移要全跑
    runMigrations();
    const cols = query('PRAGMA table_info(acceptance_uploads)').map((c) => c.name);
    expect(cols).toContain('construction_amount');
    expect(cols).toContain('purchase_amount');
    const versions = query('SELECT MAX(version) as max_ver FROM db_version');
    expect(versions[0].max_ver).toBe(14);
  });

  test('实际结算金额不入库：表里没有这个列', () => {
    runMigrations();
    const cols = query('PRAGMA table_info(acceptance_uploads)').map((c) => c.name);
    expect(cols).not.toContain('settled_amount');
  });
});
