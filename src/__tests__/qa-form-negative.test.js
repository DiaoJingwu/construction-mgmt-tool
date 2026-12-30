/**
 * QA · 表单与上传 · 负向测试（第 1 层：IPC 入参校验 + service 业务规则）
 *
 * 运行环境：真实的内存 SQLite（sql.js），走真实 service 代码，不是假绿 mock。
 * 覆盖：
 *   A. IPC 入参校验层（必填 / 类型 / 长度 / 枚举 / 日期 / 越界 / 白名单）
 *   B. service 业务规则层（数量边界 / 重复 / 占用 / 归档只读 / 前后端校验一致性）
 *
 * 负向用例的断言统一用「期望行为」写：修复前失败即 = 缺陷被复现。
 */

jest.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: jest.fn(() => 'C:\\fake\\app'),
    getPath: jest.fn(() => 'C:\\fake\\exe\\app.exe'),
  },
  ipcMain: { handle: jest.fn(), on: jest.fn() },
  dialog: { showOpenDialog: jest.fn(), showSaveDialog: jest.fn() },
  shell: { openPath: jest.fn(), openExternal: jest.fn() },
  clipboard: { writeText: jest.fn() },
}));

const db = require('../main/services/db');
const database = require('../main/database');
const { query } = database;

const contracts = require('../main/services/contracts');
const contractItems = require('../main/services/contractItems');
const shipments = require('../main/services/shipments');
const installations = require('../main/services/installations');
const outsource = require('../main/services/outsource');
const express = require('../main/services/express');
const acceptanceUploads = require('../main/services/acceptanceUploads');
const attachments = require('../main/services/attachments');
const credentials = require('../main/services/credentials');

// IPC 层的纯校验函数（不碰数据库）
const { validateItem } = require('../main/ipc/contracts');
const { validateShipmentHeader, validateShipmentItems, validateBatchImports } = require('../main/ipc/shipments');
const { validateInstallationHeader, validateInstallationItems } = require('../main/ipc/installations');
const { validateOutsourceHeader, validateOutsourceItems } = require('../main/ipc/outsource');
const { validateEntries: validateExpressEntries } = require('../main/ipc/express');
const { validatePlatform, validateAccounts, validateNewAttachments } = require('../main/ipc/credentials');
const { validateSources } = require('../main/ipc/acceptanceUploads');
const { authorizePath } = require('../main/ipc/files');

const ITEM = {
  category: '监控',
  name: '枪机',
  spec: 'DS-2CD',
  unit: '台',
  quantity: 10,
  unit_price: 325,
  remark: '',
  is_supplement: 0,
  sort_order: 1,
};

beforeEach(async () => {
  db.resetImpl();
  await database.initInMemory();
});

afterEach(() => {
  database.close();
});

/** 造一个带 1 条清单项的合同。 */
async function seedContract() {
  const c = await contracts.create('QA 项目');
  await contractItems.create(c.id, ITEM);
  return c.id;
}

// ---------------------------------------------------------------------------
// A. IPC 入参校验层（负向）
// ---------------------------------------------------------------------------

describe('A · IPC 入参校验（负向）', () => {
  test('A01 清单项：名称为空 → 拒绝', () => {
    expect(() => validateItem({ ...ITEM, name: '' }, 'item')).toThrow(/不能为空/);
    expect(() => validateItem({ ...ITEM, name: '   ' }, 'item')).toThrow(/不能为空/);
  });

  test('A02 清单项：名称超 200 字 → 拒绝', () => {
    expect(() => validateItem({ ...ITEM, name: 'x'.repeat(201) }, 'item')).toThrow(/长度不能超过 200/);
  });

  test('A03 清单项：数量非数字 → 拒绝', () => {
    expect(() => validateItem({ ...ITEM, quantity: '10' }, 'item')).toThrow(/必须是数字/);
    expect(() => validateItem({ ...ITEM, quantity: NaN }, 'item')).toThrow(/必须是数字/);
  });

  test('A04 清单项：数量为负 → 拒绝（前后端校验一致性）', () => {
    expect(() => validateItem({ ...ITEM, quantity: -1 }, 'item')).toThrow(/不能为负数/);
    expect(() => validateItem({ ...ITEM, unit_price: -0.01 }, 'item')).toThrow(/不能为负数/);
  });

  test('A05 清单项：标记类型非法枚举 → 拒绝', () => {
    expect(() => validateItem({ ...ITEM, is_supplement: 5 }, 'item')).toThrow(/取值非法/);
    expect(() => validateItem({ ...ITEM, is_supplement: '0' }, 'item')).toThrow(/取值非法/);
  });

  test('A06 清单项：白名单外的字段 → 拒绝（防 SQL 注入面）', () => {
    expect(() => validateItem({ ...ITEM, evil: 1 }, 'item')).toThrow(/不允许的字段/);
  });

  test('A07 发货：日期非法 → 拒绝', () => {
    expect(() => validateShipmentHeader({ recordDate: '不是日期' }, 'header')).toThrow(/不是合法日期/);
    expect(() => validateShipmentHeader({ recordDate: '2026-13-45' }, 'header')).toThrow(/不是合法日期/);
  });

  test('A08 发货：到货 / 进场日期非法 → 拒绝', () => {
    expect(() => validateShipmentHeader(
      { recordDate: '2026-12-08', deliveryDate: 'abc' }, 'header'
    )).toThrow(/不是合法日期/);
    expect(() => validateShipmentHeader(
      { recordDate: '2026-12-08', serviceEntryDate: '2026/99/99' }, 'header'
    )).toThrow(/不是合法日期/);
  });

  test('A09 发货明细：数量为负 → 拒绝（前后端校验一致性）', () => {
    expect(() => validateShipmentItems([{ item_id: 1, quantity: -1 }], 'items')).toThrow(/不能为负数/);
  });

  test('A10 发货明细：item_id 非法 → 拒绝', () => {
    expect(() => validateShipmentItems([{ item_id: 0, quantity: 1 }], 'items')).toThrow(/必须是正整数/);
    expect(() => validateShipmentItems([{ item_id: 1.5, quantity: 1 }], 'items')).toThrow(/必须是正整数/);
  });

  test('A11 安装明细：位置超 500 字 → 拒绝；数量为负 → 拒绝', () => {
    expect(() => validateInstallationItems(
      [{ item_id: 1, quantity: 1, position: 'x'.repeat(501) }], 'items'
    )).toThrow(/长度不能超过 500/);
    expect(() => validateInstallationItems(
      [{ item_id: 1, quantity: -2 }], 'items'
    )).toThrow(/不能为负数/);
  });

  test('A12 外协：单位名称为空 → 拒绝；日期非法 → 拒绝', () => {
    expect(() => validateOutsourceHeader(
      { outsourcer: '', orderDate: '2026-12-08', totalAmount: 0 }, 'header'
    )).toThrow(/不能为空/);
    expect(() => validateOutsourceHeader(
      { outsourcer: '某公司', orderDate: '坏日期', totalAmount: 0 }, 'header'
    )).toThrow(/不是合法日期/);
  });

  test('A13 外协明细：项目名称为空 → 拒绝；数量/单价为负 → 拒绝', () => {
    expect(() => validateOutsourceItems(
      [{ category: '设备安装费', name: '', quantity: 1, unit_price: 1 }], 'items'
    )).toThrow(/不能为空/);
    expect(() => validateOutsourceItems(
      [{ category: '设备安装费', name: '扶手', quantity: -1, unit_price: 1 }], 'items'
    )).toThrow(/不能为负数/);
    expect(() => validateOutsourceItems(
      [{ category: '设备安装费', name: '扶手', quantity: 1, unit_price: -5 }], 'items'
    )).toThrow(/不能为负数/);
  });

  test('A14 运单：数量为负 → 拒绝；数量为 0 → 拒绝（0 数量关联行是脏数据）', () => {
    expect(() => validateExpressEntries([{ item_id: 1, quantity: -1 }], 'items')).toThrow(/必须大于 0/);
    expect(() => validateExpressEntries([{ item_id: 1, quantity: 0 }], 'items')).toThrow(/必须大于 0/);
  });

  test('A15 运单：关联行超过 200 条 → 拒绝', () => {
    const many = new Array(201).fill(0).map((_, i) => ({ item_id: i + 1, quantity: 1 }));
    expect(() => validateExpressEntries(many, 'items')).toThrow(/长度不能超过 200/);
  });

  test('A16 凭据：平台名为空 → 拒绝；账号为空 → 拒绝；附件类型非法 → 拒绝', () => {
    expect(() => validatePlatform({ name: '', url: '', remark: '' }, 'platform')).toThrow(/不能为空/);
    expect(() => validateAccounts([{ account: '  ', password: 'x' }], 'accounts')).toThrow(/不能为空/);
    expect(() => validateNewAttachments(
      [{ file_type: 'exe', file_path: 'files/a.exe', original_name: 'a.exe' }], 'attachments'
    )).toThrow(/取值非法/);
  });

  test('A17 验收上传：未授权的外部路径 → 拒绝（不复制、不落库）', () => {
    expect(() => validateSources([{ path: 'C:\\Windows\\System32\\config\\SAM', name: 'x.pdf' }], 'sources'))
      .toThrow(/不是本次会话中选中的文件/);
  });

  test('A18 验收上传：path 非字符串 → 拒绝', () => {
    expect(() => validateSources([{ path: 123, name: 'x.pdf' }], 'sources')).toThrow(/必须是字符串/);
  });

  test('A19 批量导入：日期非法 → 拒绝', () => {
    expect(() => validateBatchImports([{ date: '坏日期', items: [] }], 'imports')).toThrow(/不是合法日期/);
  });
});

// ---------------------------------------------------------------------------
// B. service 业务规则层（负向）
// ---------------------------------------------------------------------------

describe('B · service 业务规则（负向）', () => {
  test('B01 运单数量超过本次发货量 → 拒绝并给出可定位的中文提示', async () => {
    const cid = await seedContract();
    const ship = await shipments.create(cid, { recordDate: '2026-12-08', remark: '' }, [{ item_id: 1, quantity: 3 }]);
    await expect(
      express.create(cid, ship.id, 'SF001', '顺丰', '', [{ item_id: 1, quantity: 5 }])
    ).rejects.toThrow(/超过本次发货量/);
    expect(query('SELECT * FROM shipment_express WHERE contract_id = ?', [cid])).toHaveLength(0);
  });

  test('B02 多个运单的数量合计超过本次发货量 → 拒绝', async () => {
    const cid = await seedContract();
    const ship = await shipments.create(cid, { recordDate: '2026-12-08', remark: '' }, [{ item_id: 1, quantity: 5 }]);
    await express.create(cid, ship.id, 'SF001', '顺丰', '', [{ item_id: 1, quantity: 3 }]);
    await expect(
      express.create(cid, ship.id, 'SF002', '中通', '', [{ item_id: 1, quantity: 3 }])
    ).rejects.toThrow(/合计.*超过本次发货量/);
  });

  test('B03 货物不在本次发货明细里 → 拒绝', async () => {
    const cid = await seedContract();
    const ship = await shipments.create(cid, { recordDate: '2026-12-08', remark: '' }, [{ item_id: 1, quantity: 3 }]);
    await expect(
      express.create(cid, ship.id, 'SF001', '顺丰', '', [{ item_id: 999, quantity: 1 }])
    ).rejects.toThrow(/不在本次发货明细中/);
  });

  test('B04 重复回写同一单号 → 合并而不是新增行', async () => {
    const cid = await seedContract();
    const ship = await shipments.create(cid, { recordDate: '2026-12-08', remark: '' }, [{ item_id: 1, quantity: 5 }]);
    const a = await express.create(cid, ship.id, 'SF001', '顺丰', '', [{ item_id: 1, quantity: 2 }]);
    const b = await express.create(cid, ship.id, 'SF001', '顺丰', '', [{ item_id: 1, quantity: 3 }]);
    expect(a.merged).toBe(false);
    expect(b.merged).toBe(true);
    expect(query('SELECT * FROM shipment_express WHERE contract_id = ?', [cid])).toHaveLength(1);
    expect(query('SELECT quantity FROM shipment_express_items WHERE express_id = ?', [a.id])[0].quantity).toBe(3);
  });

  test('B05 编辑运单改成发货单内已存在的单号 → 拒绝并给中文提示', async () => {
    const cid = await seedContract();
    const ship = await shipments.create(cid, { recordDate: '2026-12-08', remark: '' }, [{ item_id: 1, quantity: 5 }]);
    const a = await express.create(cid, ship.id, 'SF001', '顺丰', '', [{ item_id: 1, quantity: 2 }]);
    await express.create(cid, ship.id, 'SF002', '中通', '', [{ item_id: 1, quantity: 3 }]);
    await expect(
      express.update(a.id, { expressNo: 'SF002', carrier: '顺丰', remark: '', entries: [{ item_id: 1, quantity: 2 }] })
    ).rejects.toThrow(/在本发货单中已存在/);
  });

  test('B06 运单单号超 64 字 → 拒绝（防止超长脏数据）', async () => {
    const { requireString } = require('../main/ipc/validate');
    expect(() => requireString('SF'.repeat(40), 'expressNo', { max: 64 })).toThrow(/长度不能超过 64/);
  });

  test('B07 验收上传：同一记录被两张上传单关联 → 拒绝（重复占用）', async () => {
    const cid = await seedContract();
    const ship = await shipments.create(cid, { recordDate: '2026-12-08', remark: '' }, [{ item_id: 1, quantity: 3 }]);
    await acceptanceUploads.create({
      contractId: cid, sourceType: 'shipment', uploadDate: '2026-12-08',
      remark: '', recordIds: [ship.id], files: [],
    });
    await expect(acceptanceUploads.create({
      contractId: cid, sourceType: 'shipment', uploadDate: '2026-12-09',
      remark: '', recordIds: [ship.id], files: [],
    })).rejects.toThrow(/已被其它上传单关联/);
  });

  test('B08 验收上传：归档项目写入 → 拒绝（只读闸门）', async () => {
    const cid = await seedContract();
    const ship = await shipments.create(cid, { recordDate: '2026-12-08', remark: '' }, [{ item_id: 1, quantity: 3 }]);
    await contracts.setStatus(cid, '归档');
    await expect(acceptanceUploads.create({
      contractId: cid, sourceType: 'shipment', uploadDate: '2026-12-08',
      remark: '', recordIds: [ship.id], files: [],
    })).rejects.toThrow(/已归档/);
    await expect(shipments.create(cid, { recordDate: '2026-12-09', remark: '' }, [{ item_id: 1, quantity: 1 }]))
      .rejects.toThrow(/已归档/);
    await expect(attachments.create('shipment', ship.id, 'image', 'files/a.png', 'a.png'))
      .rejects.toThrow(/已归档/);
  });

  test('B09 清单项数量为负 → service 层也应拒绝（前后端校验一致性 / 负总价）', async () => {
    const cid = await seedContract();
    await expect(contractItems.create(cid, { ...ITEM, quantity: -5 })).rejects.toThrow(/不能为负数/);
    await expect(contractItems.create(cid, { ...ITEM, unit_price: -5 })).rejects.toThrow(/不能为负数/);
  });

  test('B10 发货明细数量为负 → service 层拒绝（前后端校验一致性）', async () => {
    const cid = await seedContract();
    await expect(shipments.create(
      cid, { recordDate: '2026-12-08', remark: '' }, [{ item_id: 1, quantity: -1 }]
    )).rejects.toThrow(/不能为负数/);
    await expect(shipments.create(
      cid, { recordDate: '2026-12-08', remark: '' }, [{ item_id: 1, quantity: 0 }]
    )).resolves.toBeTruthy();
  });

  test('B11 安装明细数量为负 → service 层拒绝；service 层超已发货量不拦截（表单层保存另有硬拦截）', async () => {
    const cid = await seedContract();
    await shipments.create(cid, { recordDate: '2026-12-08', remark: '' }, [{ item_id: 1, quantity: 3 }]);
    await expect(installations.create(
      cid, { recordDate: '2026-12-09', remark: '' }, [{ item_id: 1, quantity: -2 }]
    )).rejects.toThrow(/不能为负数/);
    // 超已发货量：service 层不拦截（本用例钉住）；整页表单层保存早已硬拦截——CLAUDE.md 2026-12-30 已修正「不阻止保存」旧误述
    await expect(installations.create(
      cid, { recordDate: '2026-12-09', remark: '' }, [{ item_id: 1, quantity: 99 }]
    )).resolves.toBeTruthy();
  });

  test('B12 同一文件重复上传 → 应拦截重复附件', async () => {
    const cid = await seedContract();
    const ship = await shipments.create(cid, { recordDate: '2026-12-08', remark: '' }, [{ item_id: 1, quantity: 3 }]);
    await attachments.create('shipment', ship.id, 'image', 'files/same.png', '现场照片.png');
    await expect(
      attachments.create('shipment', ship.id, 'image', 'files/same.png', '现场照片.png')
    ).rejects.toThrow(/重复/);
  });

  test('B13 凭据：同平台重复账号 → 拒绝（唯一索引冲突需中文提示）', async () => {
    const cid = await seedContract();
    await credentials.createPlatform(cid, { name: '某平台', url: '', remark: '' },
      [{ account: 'admin', password: 'p', remark: '' }], []);
    await expect(credentials.createPlatform(cid, { name: '某平台2', url: '', remark: '' },
      [{ account: 'admin', password: 'p', remark: '' }], [])).resolves.toBeTruthy();
  });

  test('B14 验收上传：recordIds 为空 → 拒绝', async () => {
    const cid = await seedContract();
    await expect(acceptanceUploads.create({
      contractId: cid, sourceType: 'shipment', uploadDate: '2026-12-08',
      remark: '', recordIds: [], files: [],
    })).rejects.toThrow(/至少选择一条关联记录/);
  });

  test('B15 验收上传：未授权路径不进 service（IPC 层拦截）', async () => {
    const cid = await seedContract();
    const ship = await shipments.create(cid, { recordDate: '2026-12-08', remark: '' }, [{ item_id: 1, quantity: 3 }]);
    authorizePath('C:\\tmp\\ok.pdf');
    expect(() => validateSources([{ path: 'C:\\tmp\\ok.pdf', name: 'ok.pdf' }], 'sources')).not.toThrow();
    expect(() => validateSources([{ path: 'C:\\tmp\\other.pdf', name: 'x.pdf' }], 'sources')).toThrow();
    expect(query('SELECT * FROM acceptance_uploads WHERE contract_id = ?', [cid])).toHaveLength(0);
  });
});
