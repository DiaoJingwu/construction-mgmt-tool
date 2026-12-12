/**
 * services/express.js —— 发货运单（快递单号）业务规则单测（跑在真实内存 SQLite 上）
 *
 * 覆盖：
 *  - 一个运单对应多条货物明细（一对多）；一条明细拆到多个运单（多对多）
 *  - 同一发货单内重复录入同一单号 → 合并（不新增行）
 *  - 数量校验：单行超量 / 多运单合计超量 → 拒绝
 *  - 归档项目写入被拒；删除发货单/清单项/合同 → 级联清理
 *  - 查物流 URL 在主进程构造，单号经编码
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
const expressService = require('../main/services/express');

const { query } = database;

let contractId;
let itemA;
let itemB;
let shipmentId;

beforeEach(async () => {
  db.resetImpl();
  await database.initInMemory();

  const c = await contracts.create('运单测试项目');
  contractId = c.id;
  itemA = (await contractItems.create(contractId, {
    category: '', name: '塔式起重机', spec: 'QTZ80', unit: '台',
    quantity: 10, unit_price: 100, remark: '', is_supplement: 0, sort_order: 1,
  })).id;
  itemB = (await contractItems.create(contractId, {
    category: '', name: '混凝土输送泵', spec: 'HBT60', unit: '台',
    quantity: 10, unit_price: 100, remark: '', is_supplement: 0, sort_order: 2,
  })).id;
  const s = await shipments.create(contractId,
    { recordDate: '2026-12-08', remark: 'SF-001' },
    [{ item_id: itemA, quantity: 4 }, { item_id: itemB, quantity: 2 }]
  );
  shipmentId = s.id;
});

afterEach(() => {
  database.close();
});

describe('services/express', () => {

  test('新建运单：一个单号可对应多条货物明细', async () => {
    const r = await expressService.create(contractId, shipmentId, 'SF1234567890', '顺丰', '', [
      { item_id: itemA, quantity: 2 },
      { item_id: itemB, quantity: 1 },
    ]);
    expect(r.merged).toBe(false);
    const rows = query('SELECT * FROM shipment_express WHERE id = ?', [r.id]);
    expect(rows[0].express_no).toBe('SF1234567890');
    expect(rows[0].carrier).toBe('顺丰');
    const links = query('SELECT * FROM shipment_express_items WHERE express_id = ?', [r.id]);
    expect(links).toHaveLength(2);
  });

  test('一条明细可拆到多个运单（多对多）', async () => {
    await expressService.create(contractId, shipmentId, 'SF111', '', '', [{ item_id: itemA, quantity: 2 }]);
    await expressService.create(contractId, shipmentId, 'SF222', '', '', [{ item_id: itemA, quantity: 1 }]);
    const rows = query(
      `SELECT ei.express_id, ei.quantity FROM shipment_express_items ei
       JOIN shipment_express e ON e.id = ei.express_id
       WHERE ei.item_id = ? ORDER BY e.express_no`,
      [itemA]
    );
    expect(rows).toHaveLength(2);
    expect(Number(rows[0].quantity)).toBe(2);
    expect(Number(rows[1].quantity)).toBe(1);
  });

  test('同一发货单内重复录入同一单号 → 合并（不新增行）', async () => {
    const first = await expressService.create(contractId, shipmentId, 'SF999', '', '', [
      { item_id: itemA, quantity: 1 },
    ]);
    const second = await expressService.create(contractId, shipmentId, 'SF999', '中通', '', [
      { item_id: itemB, quantity: 1 },
    ]);
    expect(second.merged).toBe(true);
    expect(second.id).toBe(first.id);
    expect(query('SELECT * FROM shipment_express WHERE express_no = ?', ['SF999'])).toHaveLength(1);
    const links = query('SELECT * FROM shipment_express_items WHERE express_id = ?', [first.id]);
    expect(links).toHaveLength(2);
  });

  test('数量超过该行本次发货量 → 拒绝', async () => {
    await expect(
      expressService.create(contractId, shipmentId, 'SF888', '', '', [{ item_id: itemA, quantity: 99 }])
    ).rejects.toThrow(/超过本次发货量/);
  });

  test('多运单数量合计超过本次发货量 → 拒绝', async () => {
    // itemA 本次发货 4
    await expressService.create(contractId, shipmentId, 'SF1', '', '', [{ item_id: itemA, quantity: 3 }]);
    await expect(
      expressService.create(contractId, shipmentId, 'SF2', '', '', [{ item_id: itemA, quantity: 2 }])
    ).rejects.toThrow(/超过本次发货量/);
  });

  test('货物不在本次发货明细里 → 拒绝', async () => {
    const other = (await contractItems.create(contractId, {
      category: '', name: '未发货项', spec: '', unit: '台',
      quantity: 1, unit_price: 1, remark: '', is_supplement: 0, sort_order: 3,
    })).id;
    await expect(
      expressService.create(contractId, shipmentId, 'SF777', '', '', [{ item_id: other, quantity: 1 }])
    ).rejects.toThrow(/不在本次发货明细中/);
  });

  test('归档项目不可新增运单', async () => {
    await contracts.setStatus(contractId, '归档');
    await expect(
      expressService.create(contractId, shipmentId, 'SF666', '', '', [{ item_id: itemA, quantity: 1 }])
    ).rejects.toThrow(/项目已归档/);
  });

  test('删除发货单 → 运单与关联行级联清理', async () => {
    const r = await expressService.create(contractId, shipmentId, 'SF555', '', '', [{ item_id: itemA, quantity: 1 }]);
    await shipments.remove(shipmentId);
    expect(query('SELECT * FROM shipment_express WHERE id = ?', [r.id])).toHaveLength(0);
    expect(query('SELECT * FROM shipment_express_items WHERE express_id = ?', [r.id])).toHaveLength(0);
  });

  test('删除合同 → 该合同下全部运单被清理（不依赖 FK 级联）', async () => {
    const r = await expressService.create(contractId, shipmentId, 'SF556', '', '', [{ item_id: itemA, quantity: 1 }]);
    await contracts.remove(contractId);
    expect(query('SELECT * FROM shipment_express WHERE id = ?', [r.id])).toHaveLength(0);
    expect(query('SELECT * FROM shipment_express_items WHERE express_id = ?', [r.id])).toHaveLength(0);
  });

  test('删除清单项 → 该清单项在运单里的关联行被显式清理', async () => {
    const r = await expressService.create(contractId, shipmentId, 'SF557', '', '', [{ item_id: itemA, quantity: 1 }]);
    // 清单项被发货记录引用时本就不可删除（既有约束，见渲染层「已有发货记录，不能删除」），
    // 故此处直接验证显式清理函数本身 —— 真实 App 里 FK 级联不生效，必须靠它兜底。
    await expressService.removeItemLinks([itemA]);
    expect(query('SELECT * FROM shipment_express_items WHERE express_id = ?', [r.id])).toHaveLength(0);
    // 关联行被清空后，运单也随之删除（不留空运单）
    expect(query('SELECT * FROM shipment_express WHERE id = ?', [r.id])).toHaveLength(0);
  });

  test('清单项被发货记录引用时不可删除（service 层给中文提示，不再抛裸英文 FK 错误）', async () => {
    // UAT v1.3.0：旧行为是直接撞 DB 外键 → 用户看到 "FOREIGN KEY constraint failed"；
    // 真实 App 里 FK 被 export 重置为 OFF 时更糟 —— 删除"成功"却留下悬挂明细行。
    // 现改为 service 层显式拦截并给中文提示（口径与渲染层一致）。
    await expect(
      contractItems.remove(itemA, contractId, { is_supplement: 0, sort_order: 1 })
    ).rejects.toThrow(/已有发货记录，不能删除/);
    // 拒绝后不得留下半删状态
    expect(query('SELECT * FROM contract_items WHERE id = ?', [itemA])).toHaveLength(1);
    expect(query('SELECT * FROM shipment_items WHERE item_id = ?', [itemA])).toHaveLength(1);
  });

  test('编辑发货单移除某货物 → 该货物的运单关联被清理', async () => {
    // 一个运单覆盖两个货物
    const r = await expressService.create(contractId, shipmentId, 'SF444', '', '', [
      { item_id: itemA, quantity: 1 },
      { item_id: itemB, quantity: 1 },
    ]);
    // 把 itemA 从发货单明细里去掉（编辑发货单会删旧建新地重建 shipment_items）
    await shipments.update(shipmentId,
      { recordDate: '2026-12-08', remark: 'SF-001' },
      [{ item_id: itemB, quantity: 2 }]
    );
    // itemA 的关联被清掉，itemB 的关联保留 → 运单仍在
    const links = query('SELECT * FROM shipment_express_items WHERE express_id = ?', [r.id]);
    expect(links).toHaveLength(1);
    expect(links[0].item_id).toBe(itemB);
    expect(query('SELECT * FROM shipment_express WHERE id = ?', [r.id])).toHaveLength(1);
  });

  test('运单覆盖的货物被全部移出 → 空运单一并删除', async () => {
    const r = await expressService.create(contractId, shipmentId, 'SF443', '', '', [{ item_id: itemA, quantity: 1 }]);
    await shipments.update(shipmentId,
      { recordDate: '2026-12-08', remark: 'SF-001' },
      [{ item_id: itemB, quantity: 2 }]
    );
    expect(query('SELECT * FROM shipment_express_items WHERE express_id = ?', [r.id])).toHaveLength(0);
    // 一个货物都不剩的运单 → 一并删除，避免详情页出现「未关联货物」的空运单
    expect(query('SELECT * FROM shipment_express WHERE id = ?', [r.id])).toHaveLength(0);
  });

  test('发货单移除该货物后再删清单项 → 不残留悬空关联', async () => {
    const r = await expressService.create(contractId, shipmentId, 'SF442', '', '', [{ item_id: itemA, quantity: 1 }]);
    await shipments.update(shipmentId,
      { recordDate: '2026-12-08', remark: 'SF-001' },
      [{ item_id: itemB, quantity: 2 }]
    );
    await contractItems.remove(itemA, contractId, { is_supplement: 0, sort_order: 1 });
    expect(query('SELECT * FROM shipment_express_items WHERE express_id = ?', [r.id])).toHaveLength(0);
    expect(query('SELECT * FROM shipment_express WHERE id = ?', [r.id])).toHaveLength(0);
  });

  test('删除运单 → 关联行一并删除', async () => {
    const r = await expressService.create(contractId, shipmentId, 'SF333', '', '', [{ item_id: itemA, quantity: 1 }]);
    await expressService.remove(r.id);
    expect(query('SELECT * FROM shipment_express WHERE id = ?', [r.id])).toHaveLength(0);
    expect(query('SELECT * FROM shipment_express_items WHERE express_id = ?', [r.id])).toHaveLength(0);
  });

  test('编辑运单：单号与同发货单已有单号冲突 → 友好报错（不抛裸 UNIQUE 错误）', async () => {
    const a = await expressService.create(contractId, shipmentId, 'SF-C-A', '', '', [
      { item_id: itemA, quantity: 1 },
    ]);
    const b = await expressService.create(contractId, shipmentId, 'SF-C-B', '', '', [
      { item_id: itemB, quantity: 1 },
    ]);
    await expect(
      expressService.update(b.id, {
        expressNo: 'SF-C-A', carrier: '', remark: '',
        entries: [{ item_id: itemB, quantity: 1 }],
      })
    ).rejects.toThrow(/已存在/);
    // 原运单号不受影响
    expect(query('SELECT express_no FROM shipment_express WHERE id = ?', [a.id])[0].express_no).toBe('SF-C-A');
    // 事务回滚：被编辑运单的关联行完好无损（update 先删后插，中途报错必须整体回滚）
    expect(query('SELECT * FROM shipment_express_items WHERE express_id = ?', [b.id])).toHaveLength(1);
    expect(query('SELECT * FROM shipment_express WHERE id = ?', [b.id])).toHaveLength(1);
  });

  test('编辑运单：覆盖式替换关联货物', async () => {
    const r = await expressService.create(contractId, shipmentId, 'SF222', '顺丰', '备注', [
      { item_id: itemA, quantity: 1 },
      { item_id: itemB, quantity: 1 },
    ]);
    await expressService.update(r.id, {
      expressNo: 'SF222-NEW', carrier: '中通', remark: '新备注',
      entries: [{ item_id: itemA, quantity: 2 }],
    });
    const row = query('SELECT * FROM shipment_express WHERE id = ?', [r.id])[0];
    expect(row.express_no).toBe('SF222-NEW');
    expect(row.carrier).toBe('中通');
    const links = query('SELECT * FROM shipment_express_items WHERE express_id = ?', [r.id]);
    expect(links).toHaveLength(1);
    expect(links[0].item_id).toBe(itemA);
  });

  test('resolveTracking：取合同联系电话的后四位', async () => {
    await contracts.updateMetadata(contractId, { contact_phone: '13812345678' });
    const r = await expressService.create(contractId, shipmentId, 'SF111', '', '', [{ item_id: itemA, quantity: 1 }]);
    const info = await expressService.resolveTracking(r.id);
    expect(info.expressNo).toBe('SF111');
    expect(info.phoneTail).toBe('5678');
  });

  test('buildTrackingUrl：单号被编码，携带手机号后四位', () => {
    const url = expressService.buildTrackingUrl('SF123&evil=1', '5678');
    expect(url).toContain('nu=SF123%26evil%3D1');
    expect(url).toContain('phone=5678');
    expect(url).toContain('type=auto');
  });

});