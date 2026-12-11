/**
 * 回归测试：真实落盘路径下，删除运单/发货单/合同不得留下孤儿关联行。
 *
 * 为什么不能用内存库测：内存库（initInMemory）不执行 saveDb()，
 * PRAGMA foreign_keys 始终为 ON → ON DELETE CASCADE 会替我们把关联行删掉，
 * 测试永远绿，缺陷被掩盖。
 *
 * 真实 App 里 saveDb() → db.export() 会把 PRAGMA foreign_keys 重置为 OFF，
 * 级联不生效。本测试用临时 dataDir 走 initDatabase()（真实落盘路径），
 * 并显式断言删完后 shipment_express_items 里没有悬空行。
 */
const path = require('path');
const fs = require('fs');
const os = require('os');

jest.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: jest.fn(),
    getPath: jest.fn(),
  },
}));

const APPDATA_BACKUP = process.env.APPDATA;

let tempDir;
let database;
let db;
let expressService;
let contracts;
let contractItems;
let shipments;

beforeAll(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cmt-express-'));
  process.env.APPDATA = tempDir;
  jest.resetModules();
  require('electron').app.getAppPath.mockReturnValue(tempDir);
  database = require('../main/database');
  db = require('../main/services/db');
  expressService = require('../main/services/express');
  contracts = require('../main/services/contracts');
  contractItems = require('../main/services/contractItems');
  shipments = require('../main/services/shipments');
});

afterAll(() => {
  process.env.APPDATA = APPDATA_BACKUP;
  if (tempDir && fs.existsSync(tempDir)) {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

beforeEach(async () => {
  db.resetImpl();
  await database.initDatabase();
});

afterEach(() => {
  database.close();
});

/** 造一份完整业务数据，返回 id 们。 */
async function seed() {
  const c = await contracts.create('落盘测试项目');
  const cid = c.id;
  const a = await contractItems.create(cid, {
    category: '塔机', name: '塔式起重机', spec: 'QTZ80', unit: '台',
    quantity: 10, unit_price: 100, remark: '', is_supplement: 0, sort_order: 1,
  });
  const b = await contractItems.create(cid, {
    category: '泵', name: '混凝土输送泵', spec: 'HBT60', unit: '台',
    quantity: 10, unit_price: 100, remark: '', is_supplement: 0, sort_order: 2,
  });
  const s = await shipments.create(cid,
    { recordDate: '2026-12-08', remark: 'SF-001' },
    [{ item_id: a.id, quantity: 5 }, { item_id: b.id, quantity: 5 }]
  );
  const e = await expressService.create(cid, s.id, 'SF1234567890', '顺丰', '', [
    { item_id: a.id, quantity: 2 },
    { item_id: b.id, quantity: 1 },
  ]);
  return { cid, itemA: a.id, itemB: b.id, shipmentId: s.id, expressId: e.id };
}

/** 统计悬空的关联行（父行已不存在）。 */
function orphanLinkCount() {
  const rows = database.query(
    'SELECT COUNT(*) AS n FROM shipment_express_items ei' +
    ' LEFT JOIN shipment_express e ON e.id = ei.express_id' +
    ' WHERE e.id IS NULL'
  );
  return rows[0].n;
}

describe('运单关联行 · 真实落盘路径（FK 级联失效场景）', () => {

  test('前提：落盘路径下 FK 级联确实不生效（否则本组用例是假绿）', async () => {
    const s = await seed();
    // 触发一次写库 → saveDb → export → pragma 被重置
    await contracts.updateMetadata(s.cid, { our_rep: '触发一次 export' });
    const fk = database.query('PRAGMA foreign_keys')[0].foreign_keys;
    expect(fk).toBe(0);
  });

  test('删除运单 → 关联行一并删除（无悬空行）', async () => {
    const s = await seed();
    await contracts.updateMetadata(s.cid, { our_rep: '触发一次 export' });

    await expressService.remove(s.expressId);

    expect(orphanLinkCount()).toBe(0);
    expect(database.query('SELECT * FROM shipment_express_items WHERE express_id = ?', [s.expressId])).toHaveLength(0);
  });

  test('删除发货单 → 其运单与关联行一并删除（无悬空行）', async () => {
    const s = await seed();
    await contracts.updateMetadata(s.cid, { our_rep: '触发一次 export' });

    await shipments.remove(s.shipmentId);

    expect(orphanLinkCount()).toBe(0);
    expect(database.query('SELECT * FROM shipment_express WHERE shipment_id = ?', [s.shipmentId])).toHaveLength(0);
  });

  test('删除合同 → 其运单与关联行一并删除（无悬空行）', async () => {
    const s = await seed();
    await contracts.updateMetadata(s.cid, { our_rep: '触发一次 export' });

    await contracts.remove(s.cid);

    expect(orphanLinkCount()).toBe(0);
    expect(database.query('SELECT * FROM shipment_express WHERE contract_id = ?', [s.cid])).toHaveLength(0);
  });

});