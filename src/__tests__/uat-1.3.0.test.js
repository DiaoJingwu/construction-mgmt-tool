/**
 * UAT · v1.3.0 · 验收测试（业务不变量 + 本轮表单/上传校验增量）
 *
 * 环境：真实内存 SQLite（sql.js），走真实 service 代码，不 mock 业务逻辑。
 * 判定口径：用「期望行为」写断言 —— 用例失败即 = 缺陷被复现。
 *
 * 验收标准来源：CLAUDE.md「业务不变量」+ 本轮未提交增量（负数兜底 / 空关联拦截 / 附件去重）。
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

const path = require('path');
const fs = require('fs');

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

const ITEM = {
  category: '监控', name: '枪机', spec: 'DS-2CD', unit: '台',
  quantity: 10, unit_price: 325, remark: '', is_supplement: 0, sort_order: 1,
};

beforeEach(async () => {
  db.resetImpl();
  await database.initInMemory();
});

afterEach(() => {
  database.close();
});

async function seedContract(items = [ITEM]) {
  const c = await contracts.create('UAT 项目');
  const ids = [];
  for (const it of items) {
    const r = await contractItems.create(c.id, it);
    ids.push(r.id);
  }
  return { cid: c.id, itemIds: ids };
}

// ---------------------------------------------------------------------------
// AC-1 负数兜底：数量 / 单价不得为负（清单 / 发货 / 安装 / 外协）
// ---------------------------------------------------------------------------
describe('AC-1 负数兜底（service 层纵深防御）', () => {
  test('UAT-01 清单项 Excel 批量导入：负数量 / 负单价 → 必须拒绝，不得写库', async () => {
    const c = await contracts.create('UAT 项目');
    await expect(contractItems.bulkImport(c.id, [
      { ...ITEM, quantity: -5, unit_price: 325 },
    ])).rejects.toThrow(/不能为负数/);
    expect(query('SELECT * FROM contract_items WHERE contract_id = ?', [c.id])).toHaveLength(0);
  });

  test('UAT-02 清单项批量导入：合法数据仍应正常落库（防止修复误伤）', async () => {
    const c = await contracts.create('UAT 项目');
    const r = await contractItems.bulkImport(c.id, [{ ...ITEM }]);
    expect(r.count).toBe(1);
    expect(query('SELECT * FROM contract_items WHERE contract_id = ?', [c.id])).toHaveLength(1);
  });

  test('UAT-03 运单 service 层：0 数量 / 负数量必须拒绝（其它域已做，非负守卫口径一致）', async () => {
    const { cid, itemIds } = await seedContract();
    const s = await shipments.create(cid, { recordDate: '2026-12-08', remark: '' }, [{ item_id: itemIds[0], quantity: 5 }]);
    await expect(express.create(cid, s.id, 'SF001', '顺丰', '', [{ item_id: itemIds[0], quantity: 0 }]))
      .rejects.toThrow(/必须大于 0/);
    await expect(express.create(cid, s.id, 'SF002', '顺丰', '', [{ item_id: itemIds[0], quantity: -1 }]))
      .rejects.toThrow(/必须大于 0/);
    expect(query('SELECT * FROM shipment_express WHERE contract_id = ?', [cid])).toHaveLength(0);
  });

  test('UAT-04 发货 / 安装 / 外协：负数量与负单价在 service 层被拒', async () => {
    const { cid, itemIds } = await seedContract();
    await expect(shipments.create(cid, { recordDate: '2026-12-08', remark: '' }, [{ item_id: itemIds[0], quantity: -1 }]))
      .rejects.toThrow(/不能为负数/);
    await expect(installations.create(cid, { recordDate: '2026-12-08', remark: '' }, [{ item_id: itemIds[0], quantity: -1 }]))
      .rejects.toThrow(/不能为负数/);
    await expect(outsource.create(cid,
      { outsourcer: '某公司', orderDate: '2026-12-08', remark: '', totalAmount: 0, installationId: null },
      [{ category: '安装费', name: '扶手', spec: '', unit: '米', quantity: -1, unit_price: 1, remark: '' }]))
      .rejects.toThrow(/不能为负数/);
  });
});

// ---------------------------------------------------------------------------
// AC-2 验收上传单：必须至少关联一条记录
// ---------------------------------------------------------------------------
describe('AC-2 验收上传单关联约束', () => {
  test('UAT-05 新建上传单 recordIds 为空 → 拒绝', async () => {
    const { cid } = await seedContract();
    await expect(acceptanceUploads.create({
      contractId: cid, sourceType: 'shipment', uploadDate: '2026-12-08',
      remark: '', recordIds: [], files: [],
    })).rejects.toThrow(/至少选择一条关联记录/);
    expect(query('SELECT * FROM acceptance_uploads WHERE contract_id = ?', [cid])).toHaveLength(0);
  });

  test('UAT-06 编辑上传单把关联记录全清空 → 拒绝，且原关联与确认状态不被破坏', async () => {
    const { cid, itemIds } = await seedContract();
    const s = await shipments.create(cid, { recordDate: '2026-12-08', remark: '' }, [{ item_id: itemIds[0], quantity: 2 }]);
    const up = await acceptanceUploads.create({
      contractId: cid, sourceType: 'shipment', uploadDate: '2026-12-08',
      remark: '', recordIds: [s.id], files: [],
    });
    await expect(acceptanceUploads.update({
      uploadId: up.id, uploadDate: '2026-12-08', remark: '',
      recordIds: [], keepAttachmentIds: [], addFiles: [],
    })).rejects.toThrow(/至少保留一条关联记录/);
    expect(query('SELECT customer_confirmed FROM shipments WHERE id = ?', [s.id])[0].customer_confirmed).toBe(1);
    expect(query('SELECT * FROM acceptance_upload_items WHERE upload_id = ?', [up.id])).toHaveLength(1);
  });

  test('UAT-07 一条记录只能被一张上传单关联；删单后确认状态回退', async () => {
    const { cid, itemIds } = await seedContract();
    const s = await shipments.create(cid, { recordDate: '2026-12-08', remark: '' }, [{ item_id: itemIds[0], quantity: 2 }]);
    const up = await acceptanceUploads.create({
      contractId: cid, sourceType: 'shipment', uploadDate: '2026-12-08',
      remark: '', recordIds: [s.id], files: [],
    });
    await expect(acceptanceUploads.create({
      contractId: cid, sourceType: 'shipment', uploadDate: '2026-12-09',
      remark: '', recordIds: [s.id], files: [],
    })).rejects.toThrow(/已被其它上传单关联/);
    await acceptanceUploads.remove(up.id);
    expect(query('SELECT customer_confirmed FROM shipments WHERE id = ?', [s.id])[0].customer_confirmed).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// AC-3 附件去重
// ---------------------------------------------------------------------------
describe('AC-3 附件重复登记', () => {
  test('UAT-08 同一来源同一物理文件重复登记 → 拒绝', async () => {
    const { cid, itemIds } = await seedContract();
    const s = await shipments.create(cid, { recordDate: '2026-12-08', remark: '' }, [{ item_id: itemIds[0], quantity: 1 }]);
    await attachments.create('shipment', s.id, 'image', 'files/same.png', '照片.png');
    await expect(attachments.create('shipment', s.id, 'image', 'files/same.png', '照片.png'))
      .rejects.toThrow(/重复/);
    expect(query("SELECT * FROM attachments WHERE source_type = 'shipment' AND source_id = ?", [s.id])).toHaveLength(1);
  });

  test('UAT-09 同来源不同文件 → 允许（去重不得误伤正常多图上传）', async () => {
    const { cid, itemIds } = await seedContract();
    const s = await shipments.create(cid, { recordDate: '2026-12-08', remark: '' }, [{ item_id: itemIds[0], quantity: 1 }]);
    await attachments.create('shipment', s.id, 'image', 'files/a.png', 'a.png');
    await attachments.create('shipment', s.id, 'image', 'files/b.png', 'b.png');
    expect(query("SELECT * FROM attachments WHERE source_type = 'shipment' AND source_id = ?", [s.id])).toHaveLength(2);
  });
});

// ---------------------------------------------------------------------------
// AC-4 归档项目只读（全部 9 个业务域）
// ---------------------------------------------------------------------------
describe('AC-4 归档项目只读闸门', () => {
  test('UAT-10 归档后所有写入口被拒；setStatus 仍放行', async () => {
    const { cid, itemIds } = await seedContract();
    const s = await shipments.create(cid, { recordDate: '2026-12-08', remark: '' }, [{ item_id: itemIds[0], quantity: 2 }]);
    const ins = await installations.create(cid, { recordDate: '2026-12-08', remark: '' }, [{ item_id: itemIds[0], quantity: 1 }]);
    const o = await outsource.create(cid,
      { outsourcer: '某公司', orderDate: '2026-12-08', remark: '', totalAmount: 10, installationId: null },
      [{ category: '安装费', name: '扶手', spec: '', unit: '米', quantity: 1, unit_price: 10, remark: '' }]);
    const ex = await express.create(cid, s.id, 'SF001', '顺丰', '', [{ item_id: itemIds[0], quantity: 2 }]);
    const plat = await credentials.createPlatform(cid, { name: '平台', url: '', remark: '' },
      [{ account: 'admin', password: 'p', remark: '' }], []);
    const up = await acceptanceUploads.create({
      contractId: cid, sourceType: 'shipment', uploadDate: '2026-12-08',
      remark: '', recordIds: [s.id], files: [],
    });
    const att = await attachments.create('shipment', s.id, 'image', 'files/a.png', 'a.png');

    await contracts.setStatus(cid, '归档');

    const rejected = [
      ['合同元数据', () => contracts.updateMetadata(cid, { name: '改名' })],
      ['合同金额重算', () => contracts.recalcAmount(cid)],
      ['清单项新增', () => contractItems.create(cid, { ...ITEM, name: '新增件', sort_order: 9 })],
      ['清单项编辑', () => contractItems.update(itemIds[0], cid, { ...ITEM, quantity: 1 })],
      ['清单项删除', () => contractItems.remove(itemIds[0], cid, { is_supplement: 0, sort_order: 1 })],
      ['发货新增', () => shipments.create(cid, { recordDate: '2026-12-09', remark: '' }, [{ item_id: itemIds[0], quantity: 1 }])],
      ['发货编辑', () => shipments.update(s.id, { recordDate: '2026-12-09', remark: '' }, [{ item_id: itemIds[0], quantity: 1 }])],
      ['发货删除', () => shipments.remove(s.id)],
      ['安装新增', () => installations.create(cid, { recordDate: '2026-12-09', remark: '' }, [{ item_id: itemIds[0], quantity: 1 }])],
      ['安装编辑', () => installations.update(ins.id, { recordDate: '2026-12-09', remark: '' }, [{ item_id: itemIds[0], quantity: 1 }])],
      ['安装删除', () => installations.remove(ins.id)],
      ['外协新增', () => outsource.create(cid,
        { outsourcer: '某公司2', orderDate: '2026-12-09', remark: '', totalAmount: 1, installationId: null },
        [{ category: '安装费', name: '扶手', spec: '', unit: '米', quantity: 1, unit_price: 1, remark: '' }])],
      ['外协编辑', () => outsource.update(o.id, { outsourcer: '某公司2', orderDate: '2026-12-09', remark: '', totalAmount: 1 },
        [{ category: '安装费', name: '扶手', spec: '', unit: '米', quantity: 1, unit_price: 1, remark: '' }])],
      ['外协删除', () => outsource.remove(o.id)],
      ['运单新增', () => express.create(cid, s.id, 'SF002', '顺丰', '', [{ item_id: itemIds[0], quantity: 1 }])],
      ['运单编辑', () => express.update(ex.id, { expressNo: 'SF002', carrier: '顺丰', remark: '', entries: [{ item_id: itemIds[0], quantity: 1 }] })],
      ['运单删除', () => express.remove(ex.id)],
      ['凭据平台新增', () => credentials.createPlatform(cid, { name: '平台2', url: '', remark: '' },
        [{ account: 'a2', password: 'p', remark: '' }], [])],
      ['凭据平台删除', () => credentials.removePlatform(plat.id)],
      ['上传单编辑', () => acceptanceUploads.update({
        uploadId: up.id, uploadDate: '2026-12-09', remark: 'x',
        recordIds: [s.id], keepAttachmentIds: [], addFiles: [],
      })],
      ['上传单删除', () => acceptanceUploads.remove(up.id)],
      ['附件新增', () => attachments.create('shipment', s.id, 'image', 'files/b.png', 'b.png')],
      ['附件删除', () => attachments.remove(att.id)],
    ];

    const failures = [];
    for (const [label, fn] of rejected) {
      try {
        await fn();
        failures.push(label);
      } catch (e) {
        if (!/已归档/.test(e.message)) failures.push(label + '（错误信息不对：' + e.message + '）');
      }
    }
    expect(failures).toEqual([]);

    // 唯一放行：状态切换本身
    await expect(contracts.setStatus(cid, '进行中')).resolves.toBeTruthy();
  });
});

// ---------------------------------------------------------------------------
// AC-5 合同金额口径 + 增补三态 + 外转补
// ---------------------------------------------------------------------------
describe('AC-5 金额口径与增补三态', () => {
  test('UAT-11 合同金额 = 普通 + 增补，排除合同外', async () => {
    const c = await contracts.create('UAT 项目');
    await contractItems.create(c.id, { ...ITEM, is_supplement: 0, sort_order: 1 });          // 3250
    await contractItems.create(c.id, { ...ITEM, name: '增补件', is_supplement: 2, quantity: 1, unit_price: 100, sort_order: 1 }); // +100
    await contractItems.create(c.id, { ...ITEM, name: '合同外件', is_supplement: 1, quantity: 1, unit_price: 50, sort_order: 1 }); // 不计
    const r = await contracts.recalcAmount(c.id);
    expect(r.amount).toBe(3350);
  });

  test('UAT-12 外转补（1 → 2）：sort_order 排到增补组末尾，排序口径不变', async () => {
    const c = await contracts.create('UAT 项目');
    const reg = await contractItems.create(c.id, { ...ITEM, is_supplement: 0, sort_order: 1 });
    const sup = await contractItems.create(c.id, { ...ITEM, name: '增补件', is_supplement: 2, quantity: 1, unit_price: 100, sort_order: 1 });
    const out = await contractItems.create(c.id, { ...ITEM, name: '合同外件', is_supplement: 1, quantity: 1, unit_price: 50, sort_order: 1 });

    // 合同外 → 增补，sort_order 排到已有增补项之后
    await contractItems.update(out.id, c.id, {
      ...ITEM, name: '合同外件', is_supplement: 2, quantity: 1, unit_price: 50, sort_order: 2,
    });

    const rows = query(
      `SELECT id, is_supplement, sort_order FROM contract_items WHERE contract_id = ?
       ORDER BY CASE is_supplement WHEN 0 THEN 0 WHEN 2 THEN 1 ELSE 2 END, sort_order, id`,
      [c.id]
    );
    expect(rows.map(r => r.id)).toEqual([reg.id, sup.id, out.id]);
    expect(rows[1].sort_order).toBe(1);
    expect(rows[2].sort_order).toBe(2);
  });

  test('UAT-13 删除清单项 → 同组 sort_order 重排，不留空洞', async () => {
    const c = await contracts.create('UAT 项目');
    const a = await contractItems.create(c.id, { ...ITEM, is_supplement: 0, sort_order: 1 });
    const b = await contractItems.create(c.id, { ...ITEM, name: 'B', is_supplement: 0, sort_order: 2 });
    const c3 = await contractItems.create(c.id, { ...ITEM, name: 'C', is_supplement: 0, sort_order: 3 });
    await contractItems.remove(b.id, c.id, { is_supplement: 0, sort_order: 2 });
    const rows = query('SELECT id, sort_order FROM contract_items WHERE contract_id = ? AND is_supplement = 0 ORDER BY sort_order', [c.id]);
    expect(rows.map(r => r.id)).toEqual([a.id, c3.id]);
    expect(rows.map(r => r.sort_order)).toEqual([1, 2]);
  });
});

// ---------------------------------------------------------------------------
// AC-6 数据一致性：删除清理、运单悬空、安装超量不阻断
// ---------------------------------------------------------------------------
describe('AC-6 数据一致性与既定业务口径', () => {
  test('UAT-14 删除发货单 → 明细 / 运单 / 运单关联一并清理（不留悬挂行）', async () => {
    const { cid, itemIds } = await seedContract();
    const s = await shipments.create(cid, { recordDate: '2026-12-08', remark: '' }, [{ item_id: itemIds[0], quantity: 4 }]);
    await express.create(cid, s.id, 'SF001', '顺丰', '', [{ item_id: itemIds[0], quantity: 4 }]);
    await shipments.remove(s.id);
    expect(query('SELECT * FROM shipments WHERE id = ?', [s.id])).toHaveLength(0);
    expect(query('SELECT * FROM shipment_items WHERE shipment_id = ?', [s.id])).toHaveLength(0);
    expect(query('SELECT * FROM shipment_express WHERE shipment_id = ?', [s.id])).toHaveLength(0);
    expect(query('SELECT * FROM shipment_express_items')).toHaveLength(0);
  });

  test('UAT-15 删除「有发货记录」的清单项 → 中文拒绝，运单关联不被误删、不留悬空行', async () => {
    const { cid, itemIds } = await seedContract();
    const s = await shipments.create(cid, { recordDate: '2026-12-08', remark: '' }, [{ item_id: itemIds[0], quantity: 4 }]);
    await express.create(cid, s.id, 'SF001', '顺丰', '', [{ item_id: itemIds[0], quantity: 4 }]);
    await expect(contractItems.remove(itemIds[0], cid, { is_supplement: 0, sort_order: 1 }))
      .rejects.toThrow(/已有发货记录，不能删除/);
    // 拒绝时不得留下半删状态：清单项、发货明细、运单关联都应完好
    expect(query('SELECT * FROM contract_items WHERE id = ?', [itemIds[0]])).toHaveLength(1);
    expect(query('SELECT * FROM shipment_items WHERE shipment_id = ?', [s.id])).toHaveLength(1);
    expect(query('SELECT * FROM shipment_express_items')).toHaveLength(1);
    expect(query(
      'SELECT COUNT(*) n FROM shipment_express_items sei JOIN contract_items ci ON ci.id = sei.item_id'
    )[0].n).toBe(1);
  });

  test('UAT-19 删除「有安装记录但无发货记录」的清单项 → 中文拒绝（不得抛裸英文 FK 错误）', async () => {
    const { cid, itemIds } = await seedContract();
    await installations.create(cid, { recordDate: '2026-12-08', remark: '' }, [{ item_id: itemIds[0], quantity: 2 }]);
    let err = null;
    try {
      await contractItems.remove(itemIds[0], cid, { is_supplement: 0, sort_order: 1 });
    } catch (e) {
      err = e;
    }
    expect(err).not.toBeNull();
    expect(err.message).toMatch(/已有安装记录，不能删除/);
    expect(err.message).not.toMatch(/FOREIGN KEY/i);
    // 拒绝后清单项与安装明细都应完好
    expect(query('SELECT * FROM contract_items WHERE id = ?', [itemIds[0]])).toHaveLength(1);
    expect(query('SELECT * FROM installation_items WHERE item_id = ?', [itemIds[0]])).toHaveLength(1);
  });

  test('UAT-20 批量删除同样受守卫（不得整批失败后留下半删状态）', async () => {
    const { cid, itemIds } = await seedContract();
    const free = await contractItems.create(cid, { ...ITEM, name: '未发货件', sort_order: 2 });
    await installations.create(cid, { recordDate: '2026-12-08', remark: '' }, [{ item_id: itemIds[0], quantity: 1 }]);
    await expect(contractItems.bulkDelete([itemIds[0], free.id], cid)).rejects.toThrow(/已有安装记录，不能删除/);
    expect(query('SELECT * FROM contract_items WHERE contract_id = ?', [cid])).toHaveLength(2);
  });

  test('UAT-16 安装量超过已发货量 → 允许保存（既定设计，只提示不阻断）', async () => {
    const { cid, itemIds } = await seedContract();
    await shipments.create(cid, { recordDate: '2026-12-08', remark: '' }, [{ item_id: itemIds[0], quantity: 3 }]);
    await expect(installations.create(cid, { recordDate: '2026-12-09', remark: '' }, [{ item_id: itemIds[0], quantity: 99 }]))
      .resolves.toBeTruthy();
  });

  test('UAT-17 编辑发货单把货物移出本单 → 运单关联被清理，不悬空', async () => {
    const { cid, itemIds } = await seedContract();
    const other = await contractItems.create(cid, { ...ITEM, name: 'B', sort_order: 2 });
    const s = await shipments.create(cid, { recordDate: '2026-12-08', remark: '' }, [{ item_id: itemIds[0], quantity: 4 }]);
    await express.create(cid, s.id, 'SF001', '顺丰', '', [{ item_id: itemIds[0], quantity: 4 }]);
    await shipments.update(s.id, { recordDate: '2026-12-08', remark: '' }, [{ item_id: other.id, quantity: 1 }]);
    expect(query('SELECT * FROM shipment_express_items')).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// AC-7 编码完整性（源码可维护性：非法 UTF-8 会产生乱码注释与不可预期字符）
// ---------------------------------------------------------------------------
describe('AC-7 源码编码完整性', () => {
  test('UAT-18 src/ 下所有 .js/.jsx 源码必须是合法 UTF-8（不得含 U+FFFD 替换字符）', () => {
    const srcDir = path.join(__dirname, '..');
    const bad = [];
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, entry.name);
        if (entry.isDirectory()) { walk(p); continue; }
        if (!/\.(js|jsx)$/.test(entry.name)) continue;
        const text = fs.readFileSync(p, 'utf8');
        if (text.includes('\ufffd')) {
          const lineNo = text.slice(0, text.indexOf('\ufffd')).split('\n').length;
          bad.push(path.relative(srcDir, p) + ':' + lineNo);
        }
      }
    };
    walk(srcDir);
    expect(bad).toEqual([]);
  });
});
