/**
 * 项目归档状态 —— service 层只读闸门
 *
 * 跑在真实的内存 SQLite 上（与 acceptance-uploads.service.test.js 同一套路）。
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
const installations = require('../main/services/installations');
const outsource = require('../main/services/outsource');
const credentials = require('../main/services/credentials');
const attachments = require('../main/services/attachments');
const acceptanceUploads = require('../main/services/acceptanceUploads');

let contractId;

beforeEach(async () => {
  db.resetImpl();
  await database.initInMemory();
  const c = database.run("INSERT INTO contracts (name, contract_amount) VALUES ('测试合同', 1000)");
  contractId = c.lastInsertRowid;
});

afterEach(() => {
  database.close();
});

/** 把当前合同置为归档。 */
function archiveCurrent() {
  database.run('UPDATE contracts SET status = ? WHERE id = ?', ['归档', contractId]);
}

/** 一个字段齐全的清单项（service 直接绑值，缺字段会报 sql.js 绑定错误）。 */
function makeItem(overrides = {}) {
  return {
    category: '', name: '塔吊', spec: '', unit: '台',
    quantity: 1, unit_price: 100, remark: '', is_supplement: 0, sort_order: 1,
    ...overrides,
  };
}

describe('归档项目只读闸门', () => {
  test('setStatus 双向切换生效', async () => {
    const r1 = await contracts.setStatus(contractId, '归档');
    expect(r1.changes).toBe(1);
    const rows = database.query('SELECT status FROM contracts WHERE id = ?', [contractId]);
    expect(rows[0].status).toBe('归档');

    await contracts.setStatus(contractId, '进行中');
    const rows2 = database.query('SELECT status FROM contracts WHERE id = ?', [contractId]);
    expect(rows2[0].status).toBe('进行中');
  });

  test('setStatus 拒绝非法状态', async () => {
    await expect(contracts.setStatus(contractId, '作废')).rejects.toThrow('非法的项目状态');
  });

  test('归档后合同元数据不可改、不可删', async () => {
    archiveCurrent();
    await expect(contracts.updateMetadata(contractId, { name: '改名' })).rejects.toThrow('项目已归档，不可修改');
    await expect(contracts.remove(contractId)).rejects.toThrow('项目已归档，不可修改');
  });

  test('归档后清单项不可增删改', async () => {
    archiveCurrent();
    await expect(contractItems.create(contractId, makeItem())).rejects.toThrow('项目已归档，不可修改');
    await expect(contractItems.bulkImport(contractId, [makeItem()])).rejects.toThrow('项目已归档，不可修改');
  });

  test('归档后发货 / 安装 / 外协不可写', async () => {
    archiveCurrent();
    await expect(shipments.create(contractId, { record_date: '2026-12-01' }, [])).rejects.toThrow('项目已归档，不可修改');
    await expect(installations.create(contractId, { record_date: '2026-12-01' }, [])).rejects.toThrow('项目已归档，不可修改');
    await expect(outsource.create(contractId, { outsourcer: '甲', order_date: '2026-12-01' }, [])).rejects.toThrow('项目已归档，不可修改');
  });

  test('归档后凭据平台不可写', async () => {
    archiveCurrent();
    await expect(credentials.createPlatform(contractId, { name: '平台' }, [])).rejects.toThrow('项目已归档，不可修改');
  });

  test('归档后附件不可挂', async () => {
    const s = database.run(
      'INSERT INTO shipments (contract_id, record_date, doc_no) VALUES (?, ?, ?)',
      [contractId, '2026-12-01', 'A']
    );
    archiveCurrent();
    await expect(
      attachments.create('shipment', s.lastInsertRowid, 'image', 'files/a.png', 'a.png')
    ).rejects.toThrow('项目已归档，不可修改');
  });

  test('归档后发货记录按记录 id 写也被拒（update / remove 不带 contractId）', async () => {
    const s = database.run(
      'INSERT INTO shipments (contract_id, record_date, doc_no) VALUES (?, ?, ?)',
      [contractId, '2026-12-01', 'A']
    );
    const sid = s.lastInsertRowid;
    archiveCurrent();
    await expect(shipments.update(sid, { record_date: '2026-12-02' }, [])).rejects.toThrow('项目已归档，不可修改');
    await expect(shipments.remove(sid)).rejects.toThrow('项目已归档，不可修改');
  });

  test('归档后验收上传单不可建', async () => {
    archiveCurrent();
    await expect(acceptanceUploads.create({
      contractId, sourceType: 'shipment', uploadDate: '2026-12-01', remark: '', recordIds: [], files: [],
    })).rejects.toThrow('项目已归档，不可修改');
  });

  test('归档后凭据账号不可删', async () => {
    const p = database.run(
      'INSERT INTO credential_platforms (contract_id, name) VALUES (?, ?)',
      [contractId, '平台']
    );
    const a = database.run(
      'INSERT INTO credential_accounts (platform_id, account, password) VALUES (?, ?, ?)',
      [p.lastInsertRowid, 'admin', 'x']
    );
    archiveCurrent();
    await expect(credentials.removeAccount(a.lastInsertRowid)).rejects.toThrow('项目已归档，不可修改');
  });

  test('进行中的项目一切照常', async () => {
    const res = await contractItems.create(contractId, makeItem());
    expect(res.id).toBeGreaterThan(0);
    await expect(contracts.updateMetadata(contractId, { name: '改名' })).resolves.toBeTruthy();
  });

  test('历史遗留状态值（如「已完成」）仍视为进行中，可写', async () => {
    database.run('UPDATE contracts SET status = ? WHERE id = ?', ['已完成', contractId]);
    const res = await contractItems.create(contractId, makeItem());
    expect(res.id).toBeGreaterThan(0);
  });
});
