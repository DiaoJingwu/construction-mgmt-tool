/**
 * QA · 表单与上传 · 正向测试（正确提交 → 落库 → 提示 → 重新进入后仍正确）
 *
 * 运行环境：真实的内存 SQLite，走真实 service 代码。
 * 覆盖：合同 → 清单项 → 发货 → 安装 → 运单回写 → 验收上传 → 凭据 → 外协 全链路，
 *       以及「重新查询（模拟刷新/重进页面）后数据仍正确」「归档只读」「删除级联」。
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

const ITEM = {
  category: '监控', name: '枪机', spec: 'DS-2CD', unit: '台',
  quantity: 10, unit_price: 325, remark: '首批', is_supplement: 0, sort_order: 1,
};

beforeEach(async () => {
  db.resetImpl();
  await database.initInMemory();
});

afterEach(() => {
  database.close();
});

describe('C · 正确提交与持久化', () => {
  test('C01 新建合同 → 元数据补全 → 落库并可重新查出', async () => {
    const c = await contracts.create('智慧工地A项目');
    await contracts.updateMetadata(c.id, {
      contract_no: 'HT-2026-001',
      client_name: '甲方单位',
      signing_org: '乙方单位',
      contact_person: '张三',
      contact_phone: '13812345678',
    });
    const row = query('SELECT * FROM contracts WHERE id = ?', [c.id])[0];
    expect(row.name).toBe('智慧工地A项目');
    expect(row.contract_no).toBe('HT-2026-001');
    expect(row.contact_phone).toBe('13812345678');
  });

  test('C02 新增清单项 → 合同金额自动重算 → 金额与明细一致', async () => {
    const c = await contracts.create('项目A');
    await contractItems.create(c.id, ITEM);
    await contracts.recalcAmount(c.id);
    const amount = query('SELECT contract_amount FROM contracts WHERE id = ?', [c.id])[0].contract_amount;
    expect(amount).toBe(3250);
    const it = query('SELECT * FROM contract_items WHERE contract_id = ?', [c.id])[0];
    expect(it.total_price).toBe(3250);
  });

  test('C03 增补项计入合同金额，合同外项不计入', async () => {
    const c = await contracts.create('项目A');
    await contractItems.create(c.id, ITEM);                                   // 普通 3250
    await contractItems.create(c.id, { ...ITEM, name: '增补件', quantity: 1, unit_price: 100, is_supplement: 2, sort_order: 1 });
    await contractItems.create(c.id, { ...ITEM, name: '合同外件', quantity: 1, unit_price: 50, is_supplement: 1, sort_order: 1 });
    await contracts.recalcAmount(c.id);
    const amount = query('SELECT contract_amount FROM contracts WHERE id = ?', [c.id])[0].contract_amount;
    expect(amount).toBe(3350); // 3250 + 100，is_supplement=1 不计
  });

  test('C04 发货提交 → 主表 + 明细落库 → 重新查询仍正确', async () => {
    const c = await contracts.create('项目A');
    const it = await contractItems.create(c.id, ITEM);
    const s = await shipments.create(c.id, {
      recordDate: '2026-12-08', remark: 'SF-2026-1208',
      deliveryDate: '2026-12-10', serviceEntryDate: '2026-12-12',
    }, [{ item_id: it.id, quantity: 4 }]);
    const head = query('SELECT * FROM shipments WHERE id = ?', [s.id])[0];
    expect(head.record_date).toBe('2026-12-08');
    expect(head.remark).toBe('SF-2026-1208');
    expect(head.delivery_date).toBe('2026-12-10');
    expect(head.service_entry_date).toBe('2026-12-12');
    expect(head.customer_confirmed).toBe(0);
    const lines = query('SELECT * FROM shipment_items WHERE shipment_id = ?', [s.id]);
    expect(lines).toHaveLength(1);
    expect(lines[0].quantity).toBe(4);
  });

  test('C05 安装提交 → 明细含安装位置 → 重新查询仍正确', async () => {
    const c = await contracts.create('项目A');
    const it = await contractItems.create(c.id, ITEM);
    await shipments.create(c.id, { recordDate: '2026-12-08', remark: '' }, [{ item_id: it.id, quantity: 5 }]);
    const ins = await installations.create(c.id, {
      recordDate: '2026-12-09', remark: 'A区',
    }, [{ item_id: it.id, quantity: 2, position: 'A区1号楼' }]);
    const lines = query('SELECT * FROM installation_items WHERE installation_id = ?', [ins.id]);
    expect(lines).toHaveLength(1);
    expect(lines[0].quantity).toBe(2);
    expect(lines[0].remark).toBe('A区1号楼');
  });

  test('C06 外协提交 → 明细金额按数量×单价自动算出', async () => {
    const c = await contracts.create('项目A');
    const o = await outsource.create(c.id, {
      outsourcer: '某安装公司', orderDate: '2026-12-09', remark: '', totalAmount: 600, installationId: null,
    }, [{ category: '设备安装费', name: '扶手安装', spec: '', unit: '米', quantity: 20, unit_price: 30, remark: '' }]);
    const head = query('SELECT * FROM outsource_orders WHERE id = ?', [o.id])[0];
    expect(head.outsourcer).toBe('某安装公司');
    expect(head.total_amount).toBe(600);
    const line = query('SELECT * FROM outsource_items WHERE order_id = ?', [o.id])[0];
    expect(line.total_price).toBe(600);
  });

  test('C07 快递单回写成功 → 运单 + 关联行落库 → 重新查询仍正确', async () => {
    const c = await contracts.create('项目A');
    const it = await contractItems.create(c.id, ITEM);
    const s = await shipments.create(c.id, { recordDate: '2026-12-08', remark: '' }, [{ item_id: it.id, quantity: 5 }]);
    const ex = await express.create(c.id, s.id, 'SF1234567890', '顺丰', '加急', [{ item_id: it.id, quantity: 5 }]);
    const row = query('SELECT * FROM shipment_express WHERE id = ?', [ex.id])[0];
    expect(row.express_no).toBe('SF1234567890');
    expect(row.carrier).toBe('顺丰');
    expect(row.remark).toBe('加急');
    const link = query('SELECT * FROM shipment_express_items WHERE express_id = ?', [ex.id])[0];
    expect(link.item_id).toBe(it.id);
    expect(link.quantity).toBe(5);
  });

  test('C08 查快递：URL 由主进程构造 + 手机号后四位从项目联系电话取出', async () => {
    const c = await contracts.create('项目A');
    await contracts.updateMetadata(c.id, { contact_phone: '13812345678' });
    const it = await contractItems.create(c.id, ITEM);
    const s = await shipments.create(c.id, { recordDate: '2026-12-08', remark: '' }, [{ item_id: it.id, quantity: 1 }]);
    const ex = await express.create(c.id, s.id, 'SF1234567890', '', '', [{ item_id: it.id, quantity: 1 }]);
    const info = await express.resolveTracking(ex.id);
    expect(info.expressNo).toBe('SF1234567890');
    expect(info.phoneTail).toBe('5678');
    const url = express.buildTrackingUrl(info.expressNo, info.phoneTail);
    expect(url).toContain('nu=SF1234567890');
    expect(url).toContain('phone=5678');
    // 单号里的特殊字符必须被编码，不能拼进 URL
    const safe = express.buildTrackingUrl('SF"&<>', '');
    expect(safe).toContain('nu=SF%22%26%3C%3E');
  });

  test('C09 验收上传成功 → 上传单 + 关联 + 附件行落库，且关联记录被置为已确认', async () => {
    const c = await contracts.create('项目A');
    const it = await contractItems.create(c.id, ITEM);
    const s = await shipments.create(c.id, { recordDate: '2026-12-08', remark: '' }, [{ item_id: it.id, quantity: 3 }]);
    await acceptanceUploads.create({
      contractId: c.id, sourceType: 'shipment', uploadDate: '2026-12-08', remark: '到货确认',
      recordIds: [s.id],
      files: [{ filePath: 'files/a.pdf', fileType: 'pdf', originalName: '到货确认单.pdf' }],
    });
    const upload = query('SELECT * FROM acceptance_uploads WHERE contract_id = ?', [c.id])[0];
    expect(upload.upload_date).toBe('2026-12-08');
    expect(upload.remark).toBe('到货确认');
    const link = query('SELECT * FROM acceptance_upload_items WHERE upload_id = ?', [upload.id]);
    expect(link).toHaveLength(1);
    expect(link[0].source_id).toBe(s.id);
    expect(query('SELECT customer_confirmed FROM shipments WHERE id = ?', [s.id])[0].customer_confirmed).toBe(1);
    const att = query("SELECT * FROM attachments WHERE source_type = 'acceptance_upload' AND source_id = ?", [upload.id]);
    expect(att).toHaveLength(1);
    expect(att[0].file_type).toBe('pdf');
  });

  test('C10 验收上传列表 → 汇总金额与日期区间正确（刷新页面看到的就是它）', async () => {
    const c = await contracts.create('项目A');
    const it = await contractItems.create(c.id, ITEM);
    const s1 = await shipments.create(c.id, { recordDate: '2026-12-01', remark: 'A' }, [{ item_id: it.id, quantity: 2 }]);
    const s2 = await shipments.create(c.id, { recordDate: '2026-12-05', remark: 'B' }, [{ item_id: it.id, quantity: 3 }]);
    await acceptanceUploads.create({
      contractId: c.id, sourceType: 'shipment', uploadDate: '2026-12-05', remark: '两批',
      recordIds: [s1.id, s2.id], files: [],
    });
    const list = await acceptanceUploads.list(c.id, 'shipment');
    expect(list).toHaveLength(1);
    expect(list[0].total_amount).toBe(5 * 325);
    expect(list[0].date_from).toBe('2026-12-01');
    expect(list[0].date_to).toBe('2026-12-05');
    expect(list[0].record_ids.sort()).toEqual([s1.id, s2.id].sort());
  });

  test('C11 编辑验收上传单：移除关联记录 → 该记录确认状态回退为未确认', async () => {
    const c = await contracts.create('项目A');
    const it = await contractItems.create(c.id, ITEM);
    const s1 = await shipments.create(c.id, { recordDate: '2026-12-01', remark: 'A' }, [{ item_id: it.id, quantity: 1 }]);
    const s2 = await shipments.create(c.id, { recordDate: '2026-12-02', remark: 'B' }, [{ item_id: it.id, quantity: 1 }]);
    const up = await acceptanceUploads.create({
      contractId: c.id, sourceType: 'shipment', uploadDate: '2026-12-02', remark: '',
      recordIds: [s1.id, s2.id], files: [],
    });
    await acceptanceUploads.update({
      uploadId: up.id, uploadDate: '2026-12-02', remark: '', recordIds: [s1.id],
      keepAttachmentIds: [], addFiles: [],
    });
    expect(query('SELECT customer_confirmed FROM shipments WHERE id = ?', [s1.id])[0].customer_confirmed).toBe(1);
    expect(query('SELECT customer_confirmed FROM shipments WHERE id = ?', [s2.id])[0].customer_confirmed).toBe(0);
  });

  test('C12 凭据平台 + 账号 + 附件一次提交 → 全部落库', async () => {
    const c = await contracts.create('项目A');
    const p = await credentials.createPlatform(c.id,
      { name: '云平台', url: 'https://example.com', remark: '生产' },
      [{ account: 'admin', password: 'pwd', remark: '' }],
      [{ file_type: 'pdf', file_path: 'files/cred.pdf', original_name: '凭据.pdf' }]);
    const plat = query('SELECT * FROM credential_platforms WHERE id = ?', [p.id])[0];
    expect(plat.name).toBe('云平台');
    expect(plat.url).toBe('https://example.com');
    const acc = query('SELECT * FROM credential_accounts WHERE platform_id = ?', [p.id]);
    expect(acc).toHaveLength(1);
    expect(acc[0].account).toBe('admin');
    const att = query("SELECT * FROM attachments WHERE source_type = 'credential_platform' AND source_id = ?", [p.id]);
    expect(att).toHaveLength(1);
  });

  test('C13 图片附件上传 → 列表按来源查出 → 删除后物理行消失', async () => {
    const c = await contracts.create('项目A');
    const it = await contractItems.create(c.id, ITEM);
    const s = await shipments.create(c.id, { recordDate: '2026-12-08', remark: '' }, [{ item_id: it.id, quantity: 1 }]);
    const a = await attachments.create('shipment', s.id, 'image', 'files/p1.png', '现场照片.png');
    expect(await attachments.listBySource('shipment', s.id)).toHaveLength(1);
    await attachments.remove(a.id);
    expect(await attachments.listBySource('shipment', s.id)).toHaveLength(0);
  });

  test('C14 编辑发货单 → 明细替换（删旧建新）且金额随之更新', async () => {
    const c = await contracts.create('项目A');
    const it = await contractItems.create(c.id, ITEM);
    const s = await shipments.create(c.id, { recordDate: '2026-12-08', remark: '' }, [{ item_id: it.id, quantity: 4 }]);
    await shipments.update(s.id, { recordDate: '2026-12-09', remark: '改' }, [{ item_id: it.id, quantity: 6 }]);
    const lines = query('SELECT * FROM shipment_items WHERE shipment_id = ?', [s.id]);
    expect(lines).toHaveLength(1);
    expect(lines[0].quantity).toBe(6);
    expect(query('SELECT remark FROM shipments WHERE id = ?', [s.id])[0].remark).toBe('改');
  });

  test('C15 删除发货单 → 明细与运单关联一并清理（不留悬挂行）', async () => {
    const c = await contracts.create('项目A');
    const it = await contractItems.create(c.id, ITEM);
    const s = await shipments.create(c.id, { recordDate: '2026-12-08', remark: '' }, [{ item_id: it.id, quantity: 4 }]);
    await express.create(c.id, s.id, 'SF1', '顺丰', '', [{ item_id: it.id, quantity: 4 }]);
    await shipments.remove(s.id);
    expect(query('SELECT * FROM shipments WHERE id = ?', [s.id])).toHaveLength(0);
    expect(query('SELECT * FROM shipment_items WHERE shipment_id = ?', [s.id])).toHaveLength(0);
    expect(query('SELECT * FROM shipment_express WHERE shipment_id = ?', [s.id])).toHaveLength(0);
    expect(query('SELECT * FROM shipment_express_items')).toHaveLength(0);
  });

  test('C16 归档项目 → 只读闸门生效；恢复为进行中 → 又可写', async () => {
    const c = await contracts.create('项目A');
    const it = await contractItems.create(c.id, ITEM);
    await contracts.setStatus(c.id, '归档');
    await expect(shipments.create(c.id, { recordDate: '2026-12-08', remark: '' }, [{ item_id: it.id, quantity: 1 }]))
      .rejects.toThrow(/已归档/);
    await contracts.setStatus(c.id, '进行中');
    const s = await shipments.create(c.id, { recordDate: '2026-12-08', remark: '' }, [{ item_id: it.id, quantity: 1 }]);
    expect(s.id).toBeGreaterThan(0);
  });

  test('C17 重复提交同一份发货（两次提交）→ 产生两条独立记录（当前语义：不静默去重）', async () => {
    const c = await contracts.create('项目A');
    const it = await contractItems.create(c.id, ITEM);
    const a = await shipments.create(c.id, { recordDate: '2026-12-08', remark: '双击' }, [{ item_id: it.id, quantity: 1 }]);
    const b = await shipments.create(c.id, { recordDate: '2026-12-08', remark: '双击' }, [{ item_id: it.id, quantity: 1 }]);
    expect(a.id).not.toBe(b.id);
    expect(query('SELECT * FROM shipments WHERE contract_id = ?', [c.id])).toHaveLength(2);
  });
});
