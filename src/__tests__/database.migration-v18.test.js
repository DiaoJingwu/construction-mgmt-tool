/**
 * Migration v18 — contracts 加「甲方负责人」列 client_rep
 *
 * 口径（2026-12-30 用户拍板）：新增项目弹窗第四行「甲方负责人＋乙方负责人」并排，
 * 甲方负责人**入库**（不是仅前端展示）：新库走 init.sql 双写，老库走本迁移 ALTER TABLE。
 */

const path = require('path');
const { initInMemory, query, run, close, setInitSqlPath, runMigrations } = require('../main/database');

beforeAll(() => {
  setInitSqlPath(path.join(__dirname, '..', 'main', 'init.sql'));
});

beforeEach(async () => {
  await initInMemory();
});

afterEach(() => {
  close();
});

/** 造一个「停在 v17 且尚未加列」的老库状态。 */
function simulateV17Old() {
  run('DELETE FROM db_version');
  run('INSERT INTO db_version (version) VALUES (17)');
  run('ALTER TABLE contracts DROP COLUMN client_rep');
}

describe('Migration v18 — 甲方负责人 client_rep', () => {
  test('新库（init.sql）已带 contracts.client_rep 列', () => {
    const cols = query('PRAGMA table_info(contracts)').map((r) => r.name);
    expect(cols).toContain('client_rep');
    // 新库不跑迁移也应可用：列可空、无默认值约束
    run("INSERT INTO contracts (id, name) VALUES (1, '甲')");
    expect(query('SELECT client_rep FROM contracts WHERE id = 1')[0].client_rep).toBeNull();
  });

  test('v17 老库 → 迁移后版本升到 18 且列补上', () => {
    run("INSERT INTO contracts (id, name, our_rep) VALUES (1, '老项目', '乙方老张')");
    simulateV17Old();
    runMigrations();
    expect(query('SELECT MAX(version) AS v FROM db_version')[0].v).toBe(18);
    const cols = query('PRAGMA table_info(contracts)').map((r) => r.name);
    expect(cols).toContain('client_rep');
    // 存量行新列为 NULL，其余数据不动
    const row = query('SELECT * FROM contracts WHERE id = 1')[0];
    expect(row.client_rep).toBeNull();
    expect(row.our_rep).toBe('乙方老张');
  });

  test('幂等：重复跑迁移不报错、版本行不重复', () => {
    simulateV17Old();
    runMigrations();
    runMigrations();
    expect(query('SELECT version FROM db_version WHERE version = 18')).toHaveLength(1);
  });

  test('updateMetadata 能写入甲方负责人，list 回读（service 白名单 + 列打通）', async () => {
    const dbSeam = require('../main/services/db');
    dbSeam.resetImpl();
    const contracts = require('../main/services/contracts');
    const c = await contracts.create('测试项目v18');
    await contracts.updateMetadata(c.id, { client_rep: '王甲方', our_rep: '李乙方' });
    const rows = await contracts.list();
    const row = rows.find((r) => r.id === c.id);
    expect(row.client_rep).toBe('王甲方');
    expect(row.our_rep).toBe('李乙方');
  });

  test('白名单同步：CONTRACT_METADATA_FIELDS 含 client_rep', () => {
    const { CONTRACT_METADATA_FIELDS } = require('../main/services/contracts');
    expect(CONTRACT_METADATA_FIELDS).toContain('client_rep');
    expect(CONTRACT_METADATA_FIELDS).toHaveLength(10);
  });
});
