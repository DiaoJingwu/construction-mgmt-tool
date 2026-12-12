/**
 * UAT · v1.3.0 · 真实落盘路径回归（FK 级联失效场景）
 *
 * ⚠️ 为什么必须走真实落盘路径（initDatabase → saveDb → db.export）：
 *    内存库（initInMemory）不执行 saveDb()，PRAGMA foreign_keys 始终为 ON，
 *    ON DELETE CASCADE 会替我们把子表删掉 —— 缺陷被完全掩盖（假绿）。
 *    真实 App 里 export() 会把 foreign_keys 重置为 0，级联不生效，
 *    「父删子应随之消失」必须由 service 层显式清理。
 *
 * ⚠️ 断言一律用 id 作用域（initDatabase 复用同一个落盘库，跨用例会累计数据）。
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
  ipcMain: { handle: jest.fn(), on: jest.fn() },
  dialog: { showOpenDialog: jest.fn(), showSaveDialog: jest.fn() },
  shell: { openPath: jest.fn(), openExternal: jest.fn() },
  clipboard: { writeText: jest.fn() },
}));

const APPDATA_BACKUP = process.env.APPDATA;

let tempDir;
let database;
let db;
let contracts;
let contractItems;
let shipments;
let installations;
let outsource;
let credentials;
let acceptanceUploads;
let expressService;

beforeAll(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cmt-uat-'));
  process.env.APPDATA = tempDir;
  jest.resetModules();
  require('electron').app.getAppPath.mockReturnValue(tempDir);
  database = require('../main/database');
  db = require('../main/services/db');
  contracts = require('../main/services/contracts');
  contractItems = require('../main/services/contractItems');
  shipments = require('../main/services/shipments');
  installations = require('../main/services/installations');
  outsource = require('../main/services/outsource');
  credentials = require('../main/services/credentials');
  acceptanceUploads = require('../main/services/acceptanceUploads');
  expressService = require('../main/services/express');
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

const ITEM = {
  category: '监控', name: '枪机', spec: '', unit: '台',
  quantity: 10, unit_price: 325, remark: '', is_supplement: 0, sort_order: 1,
};

/** 造一个九张表都有数据的完整项目，返回全部 id 供 id 作用域断言。 */
async function seedFullProject() {
  const c = await contracts.create('落盘 UAT 项目');
  const cid = c.id;
  const it = await contractItems.create(cid, ITEM);
  const s = await shipments.create(cid, { recordDate: '2026-12-08', remark: 'SF-001' },
    [{ item_id: it.id, quantity: 3 }]);
  const ins = await installations.create(cid, { recordDate: '2026-12-08', remark: 'A区' },
    [{ item_id: it.id, quantity: 1 }]);
  const o = await outsource.create(cid,
    { outsourcer: '某公司', orderDate: '2026-12-08', remark: '', totalAmount: 50, installationId: null },
    [{ category: '安装费', name: '扶手', spec: '', unit: '米', quantity: 1, unit_price: 50, remark: '' }]);
  const plat = await credentials.createPlatform(cid, { name: '平台', url: '', remark: '' },
    [{ account: 'admin', password: 'p', remark: '' }], []);
  const ex = await expressService.create(cid, s.id, 'SF1234567890', '顺丰', '', [{ item_id: it.id, quantity: 3 }]);
  const up = await acceptanceUploads.create({
    contractId: cid, sourceType: 'shipment', uploadDate: '2026-12-08',
    remark: '到货确认', recordIds: [s.id], files: [],
  });
  return {
    cid, itemId: it.id, shipmentId: s.id, installationId: ins.id,
    orderId: o.id, platformId: plat.id, expressId: ex.id, uploadId: up.id,
  };
}

/** 计数（可带 where）。 */
function count(table, where = '', params = []) {
  const sql = 'SELECT COUNT(*) AS n FROM ' + table + (where ? ' WHERE ' + where : '');
  return database.query(sql, params)[0].n;
}

/** 全局悬挂行检测：子行的父行已不存在。 */
function danglingCount() {
  const checks = [
    ['shipment_items', 'shipments', 'shipment_id'],
    ['installation_items', 'installations', 'installation_id'],
    ['outsource_items', 'outsource_orders', 'order_id'],
    ['credential_accounts', 'credential_platforms', 'platform_id'],
    ['acceptance_upload_items', 'acceptance_uploads', 'upload_id'],
    ['shipment_express_items', 'shipment_express', 'express_id'],
  ];
  let total = 0;
  for (const [child, parent, key] of checks) {
    total += database.query(
      `SELECT COUNT(*) AS n FROM ${child} c LEFT JOIN ${parent} p ON p.id = c.${key} WHERE p.id IS NULL`
    )[0].n;
  }
  return total;
}

describe('落盘路径 · 删合同的显式级联清理', () => {
  test('前提：落盘路径下 FK 级联确实不生效（否则本组用例是假绿）', async () => {
    const p = await seedFullProject();
    await contracts.updateMetadata(p.cid, { our_rep: '触发一次 export' });
    expect(database.query('PRAGMA foreign_keys')[0].foreign_keys).toBe(0);
  });

  test('UAT-21 删合同 → 该项目的全部子表业务数据清零（不残留悬挂行）', async () => {
    const p = await seedFullProject();
    await contracts.updateMetadata(p.cid, { our_rep: '触发一次 export' });
    const before = {
      items: count('contract_items', 'contract_id = ?', [p.cid]),
      ships: count('shipments', 'contract_id = ?', [p.cid]),
      shipLines: count('shipment_items', 'shipment_id = ?', [p.shipmentId]),
      ins: count('installations', 'contract_id = ?', [p.cid]),
      insLines: count('installation_items', 'installation_id = ?', [p.installationId]),
      orders: count('outsource_orders', 'contract_id = ?', [p.cid]),
      orderLines: count('outsource_items', 'order_id = ?', [p.orderId]),
      plats: count('credential_platforms', 'contract_id = ?', [p.cid]),
      accs: count('credential_accounts', 'platform_id = ?', [p.platformId]),
      uploads: count('acceptance_uploads', 'contract_id = ?', [p.cid]),
      uploadLinks: count('acceptance_upload_items', 'upload_id = ?', [p.uploadId]),
      expresses: count('shipment_express', 'contract_id = ?', [p.cid]),
      expressLinks: count('shipment_express_items', 'express_id = ?', [p.expressId]),
    };
    // 前置：数据确实都在
    Object.values(before).forEach((n) => expect(n).toBe(1));

    await contracts.remove(p.cid);

    expect(count('contracts', 'id = ?', [p.cid])).toBe(0);
    expect(count('contract_items', 'contract_id = ?', [p.cid])).toBe(0);
    expect(count('shipments', 'contract_id = ?', [p.cid])).toBe(0);
    expect(count('shipment_items', 'shipment_id = ?', [p.shipmentId])).toBe(0);
    expect(count('installations', 'contract_id = ?', [p.cid])).toBe(0);
    expect(count('installation_items', 'installation_id = ?', [p.installationId])).toBe(0);
    expect(count('outsource_orders', 'contract_id = ?', [p.cid])).toBe(0);
    expect(count('outsource_items', 'order_id = ?', [p.orderId])).toBe(0);
    expect(count('credential_platforms', 'contract_id = ?', [p.cid])).toBe(0);
    expect(count('credential_accounts', 'platform_id = ?', [p.platformId])).toBe(0);
    expect(count('acceptance_uploads', 'contract_id = ?', [p.cid])).toBe(0);
    expect(count('acceptance_upload_items', 'upload_id = ?', [p.uploadId])).toBe(0);
    expect(count('shipment_express', 'contract_id = ?', [p.cid])).toBe(0);
    expect(count('shipment_express_items', 'express_id = ?', [p.expressId])).toBe(0);
    expect(danglingCount()).toBe(0);
  });

  test('UAT-22 删合同不影响其它项目的数据（不得越界删除）', async () => {
    const a = await seedFullProject();
    const b = await seedFullProject();
    await contracts.updateMetadata(a.cid, { our_rep: '触发一次 export' });

    await contracts.remove(a.cid);

    expect(count('contracts', 'id = ?', [a.cid])).toBe(0);
    expect(count('contracts', 'id = ?', [b.cid])).toBe(1);
    expect(count('contract_items', 'contract_id = ?', [b.cid])).toBe(1);
    expect(count('shipments', 'contract_id = ?', [b.cid])).toBe(1);
    expect(count('shipment_items', 'shipment_id = ?', [b.shipmentId])).toBe(1);
    expect(count('credential_platforms', 'contract_id = ?', [b.cid])).toBe(1);
    expect(count('credential_accounts', 'platform_id = ?', [b.platformId])).toBe(1);
    expect(count('installations', 'contract_id = ?', [b.cid])).toBe(1);
    expect(danglingCount()).toBe(0);
  });

  test('UAT-24 删合同 → 附件物理文件一并清理（不留磁盘垃圾）', async () => {
    const p = await seedFullProject();
    const paths = require('../main/paths');
    const fsmod = require('fs');
    const pathmod = require('path');

    // 造一个真实的附件文件（模拟上传后的物理文件）
    const filesDir = paths.getFilesDir();
    if (!fsmod.existsSync(filesDir)) fsmod.mkdirSync(filesDir, { recursive: true });
    const relPath = 'files/uat-cleanup.png';
    const abs = pathmod.join(filesDir, 'uat-cleanup.png');
    fsmod.writeFileSync(abs, 'fake-image-bytes');
    const attachments = require('../main/services/attachments');
    await attachments.create('shipment', p.shipmentId, 'image', relPath, '现场照片.png');
    expect(fsmod.existsSync(abs)).toBe(true);

    await contracts.updateMetadata(p.cid, { our_rep: '触发一次 export' });
    await contracts.remove(p.cid);

    expect(count('attachments', 'file_path = ?', [relPath])).toBe(0);
    expect(fsmod.existsSync(abs)).toBe(false);
  });

  test('UAT-23 删清单项（有安装记录、无发货记录）→ 中文拒绝，不留悬挂明细', async () => {
    const p = await seedFullProject();
    // 单独造一个「只被安装记录引用」的清单项：有发货记录的项应命中另一个分支
    const onlyInstalled = await contractItems.create(p.cid, { ...ITEM, name: '仅安装件', sort_order: 2 });
    await installations.create(p.cid, { recordDate: '2026-12-09', remark: '' },
      [{ item_id: onlyInstalled.id, quantity: 1 }]);
    await contracts.updateMetadata(p.cid, { our_rep: '触发一次 export' });

    await expect(contractItems.remove(onlyInstalled.id, p.cid, { is_supplement: 0, sort_order: 2 }))
      .rejects.toThrow(/已有安装记录，不能删除/);
    expect(count('contract_items', 'id = ?', [onlyInstalled.id])).toBe(1);
    expect(count('installation_items', 'item_id = ?', [onlyInstalled.id])).toBe(1);
    expect(danglingCount()).toBe(0);
  });
});
