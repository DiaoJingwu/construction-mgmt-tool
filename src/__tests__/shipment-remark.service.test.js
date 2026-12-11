/**
 * 发货「发货单号」→「备注」：service 层落库与下游读取。
 *
 * 跑在真实的内存 SQLite 上（与 services-business.test.js 同一套路）。
 */
jest.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: jest.fn(() => 'C:\\fake\\app'),
    getPath: jest.fn(() => 'C:\\fake\\exe\\app.exe'),
  },
}));

const db = require('../main/services/db');
const database = require('../main/database');
const contracts = require('../main/services/contracts');
const contractItems = require('../main/services/contractItems');
const shipments = require('../main/services/shipments');
const acceptanceUploads = require('../main/services/acceptanceUploads');

const { query } = database;

let contractId;
let itemId;

beforeEach(async () => {
  db.resetImpl();
  await database.initInMemory();
  const c = await contracts.create('测试合同');
  contractId = c.id;
  const it = await contractItems.create(contractId, {
    category: '监控', name: '枪机', spec: 'DS-2CD', unit: '台',
    quantity: 10, unit_price: 325, total_price: 3250, remark: '', is_supplement: 0, sort_order: 1,
  });
  itemId = it.id;
});

afterEach(() => {
  database.close();
});

describe('services/shipments · 备注字段', () => {
  test('create 把备注写进 remark，doc_no 不再由表单写入', async () => {
    const s = await shipments.create(contractId, {
      recordDate: '2026-12-01', remark: '首批到货说明',
    }, [{ item_id: itemId, quantity: 4 }]);

    const head = query('SELECT * FROM shipments WHERE id = ?', [s.id])[0];
    expect(head.remark).toBe('首批到货说明');
    expect(head.doc_no || '').toBe('');
  });

  test('update 把备注写进 remark（不再写 doc_no）', async () => {
    const s = await shipments.create(contractId, {
      recordDate: '2026-12-01', remark: '',
    }, [{ item_id: itemId, quantity: 4 }]);

    await shipments.update(s.id, { recordDate: '2026-12-02', remark: '改过的备注' }, [
      { item_id: itemId, quantity: 9 },
    ]);

    const head = query('SELECT * FROM shipments WHERE id = ?', [s.id])[0];
    expect(head.remark).toBe('改过的备注');
    expect(head.doc_no || '').toBe('');
  });

  test('验收候选的 label 取自发货的 remark（与安装模块同一口径）', async () => {
    await shipments.create(contractId, {
      recordDate: '2026-12-01', remark: '候选备注',
    }, [{ item_id: itemId, quantity: 1 }]);

    const cands = await acceptanceUploads.candidates(contractId, 'shipment');
    expect(cands).toHaveLength(1);
    expect(cands[0].label).toBe('候选备注');
  });
});
