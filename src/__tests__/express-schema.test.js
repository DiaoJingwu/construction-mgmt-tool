/**
 * 发货运单表 · schema 对账单测
 *
 * 场景：库里有**旧结构**运单表（早期版本用 tracking_no、缺 contract_id），
 * 而版本号可能已被标成 10 —— 此时 CREATE TABLE IF NOT EXISTS 会静默跳过，
 * 运行时才炸「no such column: express_no」。对账必须把它重建并搬数据。
 */

jest.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: jest.fn(() => 'C:\\fake\\app'),
    getPath: jest.fn(() => 'C:\\fake\\exe\\app.exe'),
  },
}));

const database = require('../main/database');
const { query, run } = database;

beforeEach(async () => {
  await database.initInMemory();
});

afterEach(() => {
  database.close();
});

/** 造一张旧结构的运单表。 */
function createLegacyTables() {
  run('DROP TABLE IF EXISTS shipment_express_items');
  run('DROP TABLE IF EXISTS shipment_express');
  run(`CREATE TABLE shipment_express (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    shipment_id INTEGER NOT NULL,
    tracking_no TEXT,
    created_at TEXT,
    updated_at TEXT
  )`);
  run(`CREATE TABLE shipment_express_items (
    express_id INTEGER NOT NULL,
    item_id INTEGER NOT NULL
  )`);
}

describe('运单表 schema 对账', () => {

  test('旧结构表 → 重建为新结构，运单号沿用 tracking_no', async () => {
    // 造业务数据：合同 + 清单项 + 发货单
    const c = run("INSERT INTO contracts (name) VALUES ('旧结构项目')");
    const cid = c.lastInsertRowid;
    const it = run('INSERT INTO contract_items (contract_id, name, quantity) VALUES (?, ?, ?)', [cid, '塔机', 5]);
    const itemId = it.lastInsertRowid;
    const sh = run('INSERT INTO shipments (contract_id, record_date) VALUES (?, ?)', [cid, '2026-12-08']);
    const shipmentId = sh.lastInsertRowid;

    createLegacyTables();
    const ex = run('INSERT INTO shipment_express (shipment_id, tracking_no, created_at, updated_at) VALUES (?, ?, ?, ?)',
      [shipmentId, 'SF1234567890', '2026-12-08 10:00:00', '2026-12-08 10:00:00']);
    run('INSERT INTO shipment_express_items (express_id, item_id) VALUES (?, ?)', [ex.lastInsertRowid, itemId]);

    // 触发对账（模拟启动时执行）
    database.ensureExpressSchema();

    const cols = query('PRAGMA table_info(shipment_express)').map(r => r.name);
    expect(cols).toEqual(expect.arrayContaining(['id', 'contract_id', 'shipment_id', 'express_no', 'carrier', 'remark', 'created_at', 'updated_at']));

    const rows = query('SELECT * FROM shipment_express');
    expect(rows).toHaveLength(1);
    expect(rows[0].express_no).toBe('SF1234567890');
    expect(rows[0].contract_id).toBe(cid);
    expect(rows[0].shipment_id).toBe(shipmentId);

    // 关联行也搬过来了，且 express_id 指向新运单
    const links = query('SELECT * FROM shipment_express_items');
    expect(links).toHaveLength(1);
    expect(links[0].item_id).toBe(itemId);
    expect(links[0].express_id).toBe(rows[0].id);
  });

  test('对账是幂等的：重复执行不报错、不重复建表', async () => {
    database.ensureExpressSchema();
    database.ensureExpressSchema();
    database.ensureExpressSchema();
    const rows = query('SELECT * FROM shipment_express');
    expect(rows).toHaveLength(0);
    const cols = query('PRAGMA table_info(shipment_express)').map(r => r.name);
    expect(cols).toContain('express_no');
  });

  test('孤儿运单（发货单已不存在）被丢弃，不留悬空数据', async () => {
    createLegacyTables();
    run("INSERT INTO shipment_express (shipment_id, tracking_no) VALUES (?, ?)", [99999, 'SF-ORPHAN']);

    database.ensureExpressSchema();

    expect(query('SELECT * FROM shipment_express')).toHaveLength(0);
  });

});