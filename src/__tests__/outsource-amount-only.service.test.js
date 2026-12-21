/**
 * 外协明细「只有金额」的行（数量 / 单价为空）能落库（service 层，真实内存 SQLite）
 *
 * 背景：设计稿要求「名称 金额」这种行数量/单价为空、金额取该数并落表，
 * 而 outsource_items.total_price 原本恒等于 quantity * unit_price。
 * → 数量为 0 时按显式 amount 写 total_price，数据库结构不变、不需要迁移。
 */

jest.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: jest.fn(() => global.__TEST_APP_DIR__),
    getPath: jest.fn(() => 'C:\\fake\\app.exe'),
  },
}));

const fs = require('fs');
const os = require('os');
const path = require('path');

const db = require('../main/services/db');
const database = require('../main/database');
const outsource = require('../main/services/outsource');

const { query } = database;

let appDir;
let contractId;

beforeAll(() => {
  appDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cmt-outsource-amount-'));
  global.__TEST_APP_DIR__ = appDir;
});

afterAll(() => {
  try { fs.rmSync(appDir, { recursive: true, force: true }); } catch (_) { /* ignore */ }
});

beforeEach(async () => {
  db.resetImpl();
  await database.initInMemory();
  const c = database.run("INSERT INTO contracts (name, contract_amount) VALUES ('项目A', 10000)");
  contractId = c.lastInsertRowid;
});

afterEach(() => {
  database.close();
});

const HEADER = {
  outsourcer: '华润安装',
  orderDate: '2026-12-01',
  remark: '',
  totalAmount: 750,
  linkedRecordIds: [],
};

describe('外协明细 · 只有金额的行', () => {
  test('数量为 0、只给 amount 的行按 amount 写 total_price', async () => {
    const res = await outsource.create(contractId, HEADER, [
      { category: '设备安装费', name: '球机安装', spec: '', unit: '台', quantity: 2, unit_price: 300, amount: 600, remark: '' },
      { category: '安装辅材费', name: '网线', spec: '', unit: '', quantity: 0, unit_price: 0, amount: 150, remark: '含税' },
    ]);

    const rows = query('SELECT * FROM outsource_items WHERE order_id = ? ORDER BY id', [res.id]);
    expect(rows).toHaveLength(2);
    expect(rows[0].quantity).toBe(2);
    expect(rows[0].total_price).toBe(600);
    expect(rows[1].quantity).toBe(0);
    expect(rows[1].unit_price).toBe(0);
    expect(rows[1].total_price).toBe(150);
    expect(rows[1].remark).toBe('含税');
  });

  test('不传 amount 的旧调用不受影响（total_price 仍是数量 × 单价）', async () => {
    const res = await outsource.create(contractId, HEADER, [
      { category: '设备安装费', name: '枪机', spec: '', unit: '台', quantity: 1, unit_price: 100, remark: '' },
    ]);
    const rows = query('SELECT * FROM outsource_items WHERE order_id = ?', [res.id]);
    expect(rows[0].total_price).toBe(100);
  });
});
