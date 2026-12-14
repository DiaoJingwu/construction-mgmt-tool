/**
 * Migration v11 — 发货「发货单号」改名为「备注」
 *
 * 迁移内容：把存量 shipments.doc_no 复制到 shipments.remark。
 *  - 只在 remark 为空（NULL / ''）且 doc_no 非空时写
 *  - doc_no 列保留不删、不再由表单写入
 *  - 幂等：重复执行不覆盖已有 remark，也不重复写版本行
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

/** 造一个「已经是 v10」的状态，再跑迁移。 */
function simulateV10() {
  run('DELETE FROM db_version');
  run('INSERT INTO db_version (version) VALUES (10)');
}

describe('Migration v11 — 发货单号 → 备注', () => {
  test('版本号升到最新版本（12）', () => {
    simulateV10();
    runMigrations();
    const versions = query('SELECT MAX(version) as max_ver FROM db_version');
    expect(versions[0].max_ver).toBe(12);
  });

  test('remark 为空且 doc_no 非空 → doc_no 被复制进 remark', () => {
    run("INSERT INTO shipments (id, contract_id, record_date, doc_no, remark) VALUES (1, 1, '2026-12-01', '12312412', NULL)");
    run("INSERT INTO shipments (id, contract_id, record_date, doc_no, remark) VALUES (2, 1, '2026-12-02', 'FH-002', '')");

    simulateV10();
    runMigrations();

    const rows = query('SELECT id, doc_no, remark FROM shipments ORDER BY id');
    expect(rows[0].remark).toBe('12312412');
    expect(rows[1].remark).toBe('FH-002');
  });

  test('doc_no 列保留不动（不 DROP、不清空）', () => {
    run("INSERT INTO shipments (id, contract_id, record_date, doc_no) VALUES (1, 1, '2026-12-01', '12312412')");

    simulateV10();
    runMigrations();

    const row = query('SELECT * FROM shipments WHERE id = 1')[0];
    expect(row.doc_no).toBe('12312412');
    expect(row.remark).toBe('12312412');
    // 列仍在 schema 里
    const cols = query('PRAGMA table_info(shipments)').map(c => c.name);
    expect(cols).toContain('doc_no');
    expect(cols).toContain('remark');
  });

  test('remark 已非空 → 不被 doc_no 覆盖', () => {
    run("INSERT INTO shipments (id, contract_id, record_date, doc_no, remark) VALUES (1, 1, '2026-12-01', '旧单号', '已填备注')");

    simulateV10();
    runMigrations();

    expect(query('SELECT remark FROM shipments WHERE id = 1')[0].remark).toBe('已填备注');
  });

  test('doc_no 为空 → remark 不被写空值', () => {
    run("INSERT INTO shipments (id, contract_id, record_date, doc_no, remark) VALUES (1, 1, '2026-12-01', NULL, NULL)");

    simulateV10();
    runMigrations();

    const row = query('SELECT remark FROM shipments WHERE id = 1')[0];
    expect(row.remark === null || row.remark === '').toBe(true);
  });

  test('幂等：重复跑迁移不覆盖已有 remark，版本行不重复', () => {
    run("INSERT INTO shipments (id, contract_id, record_date, doc_no, remark) VALUES (1, 1, '2026-12-01', '12312412', '人工填的备注')");

    // 第一次：把版本拨回 v10 再跑迁移
    simulateV10();
    runMigrations();
    expect(query('SELECT remark FROM shipments WHERE id = 1')[0].remark).toBe('人工填的备注');

    // 第二次：同一状态再跑一次
    simulateV10();
    runMigrations();
    expect(query('SELECT remark FROM shipments WHERE id = 1')[0].remark).toBe('人工填的备注');

    const v11Rows = query('SELECT COUNT(*) as c FROM db_version WHERE version = 11');
    expect(v11Rows[0].c).toBe(1);
  });
});
