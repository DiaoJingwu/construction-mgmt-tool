/**
 * Migration v17 — outsource_units 新表 + orders 快照列 + 历史单位名去重导入
 *
 * 口径（用户 2026-12-29 拍板）：首次进入单位库前（升级即）自动直接去重导入，
 * 按名称完全一致、去首尾空格归併；老记录原文不改写；无需用户确认。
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

/** 造一个「停在 v16」的状态，再跑迁移。 */
function simulateV16() {
  run('DELETE FROM db_version');
  run('INSERT INTO db_version (version) VALUES (16)');
}

describe('Migration v17 — 外协单位库', () => {
  test('新库（init.sql）已带 outsource_units 表 + 唯一索引 + orders 三列', () => {
    const tables = query("SELECT name FROM sqlite_master WHERE type='table'").map((r) => r.name);
    expect(tables).toContain('outsource_units');
    const idx = query("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_outsource_units_name'");
    expect(idx).toHaveLength(1);
    const cols = query('PRAGMA table_info(outsource_orders)').map((r) => r.name);
    expect(cols).toEqual(expect.arrayContaining(['unit_id', 'unit_contact', 'unit_phone']));
  });

  test('全库表数 18 → 19（含 db_version）', () => {
    const names = query("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").map((r) => r.name);
    expect(names).toHaveLength(19); // 18 → 19：新增 outsource_units
  });

  test('v16 → v17：版本号升到 17', () => {
    simulateV16();
    runMigrations();
    expect(query('SELECT MAX(version) AS v FROM db_version')[0].v).toBe(18);
  });

  test('历史自由文本单位名一次性 TRIM 去重导入；老记录原文不改写', () => {
    run("INSERT INTO contracts (id, name) VALUES (1, '测试合同')");
    run("INSERT INTO outsource_orders (id, contract_id, outsourcer, order_date) VALUES (11, 1, ' 华润安装 ', '2026-11-01')");
    run("INSERT INTO outsource_orders (id, contract_id, outsourcer, order_date) VALUES (12, 1, '华润安装', '2026-11-02')");
    run("INSERT INTO outsource_orders (id, contract_id, outsourcer, order_date) VALUES (13, 1, '中劲建工', '2026-11-03')");
    run("INSERT INTO outsource_orders (id, contract_id, outsourcer, order_date) VALUES (14, 1, '', '2026-11-04')");
    run("INSERT INTO outsource_orders (id, contract_id, outsourcer, order_date) VALUES (15, 1, '   ', '2026-11-05')");

    simulateV16();
    runMigrations();

    // 「 华润安装 」与「华润安装」TRIM 归併为一条；空 / 纯空白名不导入
    const names = query('SELECT name FROM outsource_units ORDER BY name').map((r) => r.name);
    expect(names).toEqual(['中劲建工', '华润安装']);
    // 默认启用 + 联系人/电话留空（待补录）
    const rows = query('SELECT * FROM outsource_units');
    expect(rows.every((r) => r.is_active === 1 && r.contact === '' && r.phone === '')).toBe(true);
    // 老记录原文一字不动（导入不回写 outsourcer）
    expect(query('SELECT outsourcer FROM outsource_orders WHERE id = 11')[0].outsourcer).toBe(' 华润安装 ');
  });

  test('导入后引用关系可查：unit_id 命中才算被引用', async () => {
    run("INSERT INTO contracts (id, name) VALUES (1, '测试合同')");
    run("INSERT INTO outsource_orders (id, contract_id, outsourcer, order_date) VALUES (21, 1, '甲队', '2026-11-01')");
    simulateV16();
    runMigrations();
    const unit = query("SELECT id FROM outsource_units WHERE name = '甲队'")[0];
    run('UPDATE outsource_orders SET unit_id = ? WHERE id = 21', [unit.id]);
    const dbSeam = require('../main/services/db');
    dbSeam.resetImpl();
    const unitsService = require('../main/services/outsourceUnits');
    const rows = await unitsService.list();
    expect(rows[0].referenced).toBe(true);
  });
});
