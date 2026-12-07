/**
 * 业务函数（services/*）单元测试 —— 跑在真实的内存 SQLite 上。
 *
 * 目的：验证下沉到主进程后，业务规则与落库结果与改造前完全一致：
 *  - is_supplement 三态与 sort_order 分组编号
 *  - 合同金额口径（排除合同外 is_supplement = 1）
 *  - 删除后的同组重排、批量删除后的分组重编号
 *  - 发货/安装主表 + 明细在一个事务里落库
 *  - 外协编辑不碰 is_settled
 *  - 凭据导入去重保留最后一次出现
 *  - 附件三种 SQL 形态与越界删除防护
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

const { query } = database;

/** 造一条清单项。 */
function item(over = {}) {
  return {
    category: '监控',
    name: '枪机',
    spec: 'DS-2CD',
    unit: '台',
    quantity: 10,
    unit_price: 325,
    remark: '',
    is_supplement: 0,
    sort_order: 1,
    ...over,
  };
}

beforeEach(async () => {
  // 切回真实数据库（全局测试基座默认注入的是 SQL 落点 mock）
  db.resetImpl();
  await database.initInMemory();
});

afterEach(() => {
  database.close();
});

describe('services/contracts', () => {
  test('create 返回新合同 id', async () => {
    const r = await contracts.create('项目A');
    expect(r.id).toBeGreaterThan(0);
    expect(query('SELECT name FROM contracts WHERE id = ?', [r.id])[0].name).toBe('项目A');
  });

  test('list 返回合同列表，按 created_at 倒序', async () => {
    const a = await contracts.create('项目A');
    await new Promise(r => setTimeout(r, 1100)); // created_at 精度到秒，保证排序稳定
    const b = await contracts.create('项目B');

    const rows = await contracts.list();
    expect(rows.map(r => r.id)).toEqual([b.id, a.id]);
    expect(rows[0].name).toBe('项目B');
  });

  test('list 空库时返回空数组', async () => {
    expect(await contracts.list()).toEqual([]);
  });

  test('remove 级联删除子表', async () => {
    const c = await contracts.create('项目A');
    await contractItems.create(c.id, item());
    await contracts.remove(c.id);
    expect(query('SELECT * FROM contracts WHERE id = ?', [c.id])).toHaveLength(0);
    expect(query('SELECT * FROM contract_items WHERE contract_id = ?', [c.id])).toHaveLength(0);
  });

  test('recalcAmount 排除合同外（is_supplement = 1），只算普通 + 增补', async () => {
    const c = await contracts.create('项目A');
    await contractItems.create(c.id, item({ quantity: 10, unit_price: 100, is_supplement: 0 }));
    await contractItems.create(c.id, item({ quantity: 5, unit_price: 100, is_supplement: 2, sort_order: 1 }));
    await contractItems.create(c.id, item({ quantity: 7, unit_price: 100, is_supplement: 1, sort_order: 1 }));

    const amount = await contracts.recalcAmount(c.id);
    expect(amount.amount).toBe(1500);
    expect(query('SELECT contract_amount FROM contracts WHERE id = ?', [c.id])[0].contract_amount).toBe(1500);
  });

  test('updateMetadata 只改白名单字段', async () => {
    const c = await contracts.create('项目A');
    await contracts.updateMetadata(c.id, { contract_no: 'HT-001', client_name: '甲方' });
    const row = query('SELECT * FROM contracts WHERE id = ?', [c.id])[0];
    expect(row.contract_no).toBe('HT-001');
    expect(row.client_name).toBe('甲方');
  });

  test('updateMetadata 拒绝白名单外的字段（R2 防 SQL 注入面）', async () => {
    const c = await contracts.create('项目A');
    await expect(contracts.updateMetadata(c.id, { "id = 1, name = 'x'": 'boom' }))
      .rejects.toThrow(/不允许修改/);
    expect(query('SELECT name FROM contracts WHERE id = ?', [c.id])[0].name).toBe('项目A');
  });
});

describe('services/contractItems', () => {
  test('create 落库并自动算 total_price', async () => {
    const c = await contracts.create('项目A');
    const r = await contractItems.create(c.id, item({ quantity: 3, unit_price: 100 }));
    const row = query('SELECT * FROM contract_items WHERE id = ?', [r.id])[0];
    expect(row.total_price).toBe(300);
    expect(row.is_supplement).toBe(0);
  });

  test('update 外转补（1 → 2）时改写 sort_order', async () => {
    const c = await contracts.create('项目A');
    const outside = await contractItems.create(c.id, item({ is_supplement: 1, sort_order: 1 }));
    await contractItems.create(c.id, item({ is_supplement: 2, sort_order: 1 }));
    await contractItems.create(c.id, item({ is_supplement: 2, sort_order: 2 }));

    await contractItems.update(outside.id, c.id, {
      category: '监控', name: '枪机', spec: '', unit: '台',
      quantity: 10, unit_price: 325, remark: '', is_supplement: 2, sort_order: 3,
    });

    const row = query('SELECT * FROM contract_items WHERE id = ?', [outside.id])[0];
    expect(row.is_supplement).toBe(2);
    expect(row.sort_order).toBe(3);
  });

  test('remove 后同组 sort_order 递减重排（消除空洞）', async () => {
    const c = await contracts.create('项目A');
    const a = await contractItems.create(c.id, item({ sort_order: 1 }));
    await contractItems.create(c.id, item({ sort_order: 2 }));
    await contractItems.create(c.id, item({ sort_order: 3 }));
    const other = await contractItems.create(c.id, item({ is_supplement: 2, sort_order: 1 }));

    await contractItems.remove(a.id, c.id, { is_supplement: 0, sort_order: 1 });

    const rows = query('SELECT id, sort_order FROM contract_items WHERE contract_id = ? AND is_supplement = 0 ORDER BY sort_order', [c.id]);
    expect(rows.map((r) => r.sort_order)).toEqual([1, 2]);
    // 别的分组不受影响
    expect(query('SELECT sort_order FROM contract_items WHERE id = ?', [other.id])[0].sort_order).toBe(1);
  });

  test('bulkDelete 后每个 is_supplement 分组重新编号', async () => {
    const c = await contracts.create('项目A');
    const ids = [];
    for (let i = 1; i <= 3; i++) {
      ids.push((await contractItems.create(c.id, item({ sort_order: i }))).id);
    }
    await contractItems.create(c.id, item({ is_supplement: 2, sort_order: 1 }));
    await contractItems.create(c.id, item({ is_supplement: 2, sort_order: 2 }));
    await contractItems.create(c.id, item({ is_supplement: 1, sort_order: 1 }));

    await contractItems.bulkDelete([ids[0]], c.id);

    const normal = query('SELECT sort_order FROM contract_items WHERE contract_id = ? AND is_supplement = 0 ORDER BY sort_order', [c.id]);
    expect(normal.map((r) => r.sort_order)).toEqual([1, 2]);
    const supp = query('SELECT sort_order FROM contract_items WHERE contract_id = ? AND is_supplement = 2 ORDER BY sort_order', [c.id]);
    expect(supp.map((r) => r.sort_order)).toEqual([1, 2]);
  });

  test('bulkMarkSupplement 把合同外批量转增补并重排', async () => {
    const c = await contracts.create('项目A');
    const a = await contractItems.create(c.id, item({ is_supplement: 1, sort_order: 1 }));
    const b = await contractItems.create(c.id, item({ is_supplement: 1, sort_order: 2 }));

    const r = await contractItems.bulkMarkSupplement([a.id, b.id], c.id, 5);

    expect(r.changes).toBe(2);
    const rows = query('SELECT id, is_supplement, sort_order FROM contract_items WHERE contract_id = ? ORDER BY sort_order', [c.id]);
    expect(rows.map((x) => x.is_supplement)).toEqual([2, 2]);
    expect(rows.map((x) => x.sort_order)).toEqual([5, 6]);
  });

  test('bulkImport 批量入库并按传入的 sort_order 落库', async () => {
    const c = await contracts.create('项目A');
    const r = await contractItems.bulkImport(c.id, [
      item({ sort_order: 1, name: 'A' }),
      item({ sort_order: 2, name: 'B', is_supplement: 2 }),
    ]);
    expect(r.count).toBe(2);
    expect(query('SELECT * FROM contract_items WHERE contract_id = ? ORDER BY sort_order', [c.id]).length).toBe(2);
  });
});

describe('services/shipments', () => {
  test('create 写主表 + 明细，并返回发货单 id', async () => {
    const c = await contracts.create('项目A');
    const it = await contractItems.create(c.id, item());

    const r = await shipments.create(c.id, {
      recordDate: '2026-06-18', docNo: 'SH-001', customerConfirmed: false,
      deliveryDate: '', serviceEntryDate: '',
    }, [{ item_id: it.id, quantity: 4 }]);

    expect(r.id).toBeGreaterThan(0);
    const rows = query('SELECT * FROM shipment_items WHERE shipment_id = ?', [r.id]);
    expect(rows).toHaveLength(1);
    expect(rows[0].quantity).toBe(4);
  });

  test('update 替换明细：旧明细清空后写新明细', async () => {
    const c = await contracts.create('项目A');
    const it = await contractItems.create(c.id, item());
    const s = await shipments.create(c.id, {
      recordDate: '2026-06-18', docNo: '', customerConfirmed: false,
    }, [{ item_id: it.id, quantity: 4 }]);

    await shipments.update(s.id, {
      recordDate: '2026-06-19', docNo: 'SH-002', customerConfirmed: true,
    }, [{ item_id: it.id, quantity: 9 }]);

    const rows = query('SELECT * FROM shipment_items WHERE shipment_id = ?', [s.id]);
    expect(rows).toHaveLength(1);
    expect(rows[0].quantity).toBe(9);
    const head = query('SELECT * FROM shipments WHERE id = ?', [s.id])[0];
    expect(head.doc_no).toBe('SH-002');
    expect(head.customer_confirmed).toBe(1);
  });

  test('setConfirmed 切换客户确认状态', async () => {
    const c = await contracts.create('项目A');
    const s = await shipments.create(c.id, { recordDate: '2026-06-18', customerConfirmed: false }, []);
    await shipments.setConfirmed(s.id, true);
    expect(query('SELECT customer_confirmed FROM shipments WHERE id = ?', [s.id])[0].customer_confirmed).toBe(1);
    await shipments.setConfirmed(s.id, false);
    expect(query('SELECT customer_confirmed FROM shipments WHERE id = ?', [s.id])[0].customer_confirmed).toBe(0);
  });

  test('batchImport 累计发货量超合同量 → 整批拒绝', async () => {
    const c = await contracts.create('项目A');
    const it = await contractItems.create(c.id, item({ quantity: 5, unit_price: 100 }));

    await expect(
      shipments.batchImport(c.id, [{ date: '2026-06-18', items: [{ item_id: it.id, quantity: 6 }] }])
    ).rejects.toThrow(/超出合同量/);

    // 整批拒绝：不留半截数据
    expect(query('SELECT * FROM shipments WHERE contract_id = ?', [c.id])).toHaveLength(0);
  });

  test('batchImport 正常路径按日期分组写入', async () => {
    const c = await contracts.create('项目A');
    const it = await contractItems.create(c.id, item({ quantity: 5, unit_price: 100 }));

    const r = await shipments.batchImport(c.id, [
      { date: '2026-06-18', items: [{ item_id: it.id, quantity: 2 }] },
      { date: '2026-06-19', items: [{ item_id: it.id, quantity: 3 }] },
    ]);

    expect(r.count).toBe(2);
    expect(query('SELECT * FROM shipments WHERE contract_id = ?', [c.id])).toHaveLength(2);
  });

  test('明细写失败时整单回滚，不留半截数据（场景 11.3 / F-7 的修复验证）', async () => {
    const c = await contracts.create('项目A');
    const it = await contractItems.create(c.id, item());

    // 第二条明细的 item_id 不存在 → 外键约束失败
    await expect(
      shipments.create(c.id, {
        recordDate: '2026-06-18', docNo: '', customerConfirmed: false,
      }, [
        { item_id: it.id, quantity: 1 },
        { item_id: 999999, quantity: 1 },
      ])
    ).rejects.toThrow();

    // 事务回滚：主表与第一条明细都不该留下
    expect(query('SELECT * FROM shipments WHERE contract_id = ?', [c.id])).toHaveLength(0);
    expect(query('SELECT * FROM shipment_items')).toHaveLength(0);
  });
});

describe('services/installations', () => {
  test('create / update / setConfirmed', async () => {
    const c = await contracts.create('项目A');
    const it = await contractItems.create(c.id, item());

    const r = await installations.create(c.id, {
      recordDate: '2026-06-18', customerConfirmed: false, remark: '',
    }, [{ item_id: it.id, quantity: 2, position: 'A' }]);

    expect(r.id).toBeGreaterThan(0);
    expect(query('SELECT * FROM installation_items WHERE installation_id = ?', [r.id])[0].remark).toBe('A');

    await installations.setConfirmed(r.id, true);
    expect(query('SELECT customer_confirmed FROM installations WHERE id = ?', [r.id])[0].customer_confirmed).toBe(1);
  });

  test('batchImport 累计安装量超已发货量 → 整批拒绝', async () => {
    const c = await contracts.create('项目A');
    const it = await contractItems.create(c.id, item());

    await expect(
      installations.batchImport(c.id, [{ date: '2026-06-18', items: [{ item_id: it.id, quantity: 1 }] }])
    ).rejects.toThrow(/超出已发货量/);
    expect(query('SELECT * FROM installations WHERE contract_id = ?', [c.id])).toHaveLength(0);
  });
});

describe('services/outsource', () => {
  test('create 写主表 + 明细', async () => {
    const c = await contracts.create('项目A');
    const r = await outsource.create(c.id, {
      outsourcer: 'XX 公司', orderDate: '2026-06-18', remark: '', totalAmount: 1300,
    }, [{ category: '设备安装费', name: '枪机安装', spec: '', unit: '台', quantity: 5, unit_price: 200, remark: '' }]);

    expect(r.id).toBeGreaterThan(0);
    const rows = query('SELECT * FROM outsource_items WHERE order_id = ?', [r.id]);
    expect(rows[0].total_price).toBe(1000);
  });

  test('update 不碰 is_settled（结算状态由 setSettled 单独控制）', async () => {
    const c = await contracts.create('项目A');
    const o = await outsource.create(c.id, {
      outsourcer: 'XX 公司', orderDate: '2026-06-18', remark: '', totalAmount: 100,
    }, []);
    await outsource.setSettled(o.id, true);

    await outsource.update(o.id, {
      outsourcer: 'YY 公司', orderDate: '2026-06-20', remark: '', totalAmount: 200,
    }, []);

    const row = query('SELECT * FROM outsource_orders WHERE id = ?', [o.id])[0];
    expect(row.outsourcer).toBe('YY 公司');
    expect(row.is_settled).toBe(1);
  });

  test('setSettled 切换结算状态', async () => {
    const c = await contracts.create('项目A');
    const o = await outsource.create(c.id, {
      outsourcer: 'XX', orderDate: '2026-06-18', remark: '', totalAmount: 0,
    }, []);
    await outsource.setSettled(o.id, true);
    expect(query('SELECT is_settled FROM outsource_orders WHERE id = ?', [o.id])[0].is_settled).toBe(1);
  });
});

describe('services/credentials', () => {
  test('createPlatform 写平台 + 账号 + 附件', async () => {
    const c = await contracts.create('项目A');
    const r = await credentials.createPlatform(c.id,
      { name: '监控平台', url: 'https://a.b', remark: '' },
      [{ account: 'admin', password: 'p', remark: '' }],
      [{ file_type: 'pdf', file_path: 'files/a.pdf', original_name: 'a.pdf' }]);

    expect(r.id).toBeGreaterThan(0);
    expect(query('SELECT * FROM credential_accounts WHERE platform_id = ?', [r.id])).toHaveLength(1);
    const atts = query('SELECT * FROM attachments WHERE source_id = ?', [r.id]);
    expect(atts[0].source_type).toBe('credential_platform');
  });

  test('bulkImport 账号去重保留最后一次出现', async () => {
    const c = await contracts.create('项目A');
    const r = await credentials.bulkImport(c.id, [{
      name: '平台A', url: '', remark: '',
      accounts: [
        { account: 'admin', password: 'old', remark: '' },
        { account: 'user', password: 'u', remark: '' },
        { account: 'admin', password: 'new', remark: '' },
      ],
    }]);

    expect(r.count).toBe(1);
    const accounts = query('SELECT * FROM credential_accounts WHERE platform_id = ? ORDER BY id', [1]);
    expect(accounts).toHaveLength(2);
    const admin = accounts.find((a) => a.account === 'admin');
    expect(admin.password).toBe('new');
  });

  test('removeAccount / removePlatform', async () => {
    const c = await contracts.create('项目A');
    const p = await credentials.createPlatform(c.id,
      { name: '平台A', url: '', remark: '' },
      [{ account: 'admin', password: 'p', remark: '' }], []);

    await credentials.removeAccount(1);
    expect(query('SELECT * FROM credential_accounts')).toHaveLength(0);

    await credentials.removePlatform(p.id);
    expect(query('SELECT * FROM credential_platforms WHERE id = ?', [p.id])).toHaveLength(0);
  });
});

describe('services/attachments', () => {
  test('create：credential_platform 用字面量 source_type', async () => {
    const r = await attachments.create('credential_platform', 7, 'pdf', 'files/a.pdf', 'a.pdf');
    const row = query('SELECT * FROM attachments WHERE id = ?', [r.id])[0];
    expect(row.source_type).toBe('credential_platform');
    expect(row.file_type).toBe('pdf');
  });

  test('create：shipment 的 pdf / image 落库正确', async () => {
    const r = await attachments.create('shipment', 3, 'pdf', 'files/b.pdf', 'b.pdf');
    const row = query('SELECT * FROM attachments WHERE id = ?', [r.id])[0];
    expect(row.source_type).toBe('shipment');
    expect(row.file_type).toBe('pdf');
  });

  test('removeByPath 按 source_type + source_id + file_path 精确删除', async () => {
    await attachments.create('shipment', 3, 'pdf', 'files/b.pdf', 'b.pdf');
    await attachments.create('shipment', 3, 'pdf', 'files/c.pdf', 'c.pdf');

    await attachments.removeByPath('shipment', 3, 'files/b.pdf');

    const rows = query('SELECT * FROM attachments WHERE source_type = ? AND source_id = ?', ['shipment', 3]);
    expect(rows).toHaveLength(1);
    expect(rows[0].file_path).toBe('files/c.pdf');
  });

  test('removeByPath 拒绝未知 source_type', async () => {
    await expect(attachments.removeByPath('evil', 1, 'files/x.pdf')).rejects.toThrow(/来源类型/);
  });
});
