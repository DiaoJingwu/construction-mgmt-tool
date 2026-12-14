/**
 * acceptanceUploads service —— 一张上传单关联多条记录并驱动确认状态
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
const acceptanceUploads = require('../main/services/acceptanceUploads');
const shipments = require('../main/services/shipments');
const installations = require('../main/services/installations');
const outsource = require('../main/services/outsource');

const { query } = database;

let contractId;
let itemId;

beforeEach(async () => {
  db.resetImpl();
  await database.initInMemory();
  const c = database.run("INSERT INTO contracts (name, contract_amount) VALUES ('测试合同', 1000)");
  contractId = c.lastInsertRowid;
  const it = database.run(
    "INSERT INTO contract_items (contract_id, name, unit, quantity, unit_price, total_price) VALUES (?, '塔吊', '台', 10, 100, 1000)",
    [contractId]
  );
  itemId = it.lastInsertRowid;
});

afterEach(() => {
  database.close();
});

/** 造一条发货记录并挂一条明细。 */
function makeShipment(date, remark, qty) {
  const s = database.run(
    'INSERT INTO shipments (contract_id, record_date, remark) VALUES (?, ?, ?)',
    [contractId, date, remark]
  );
  const sid = s.lastInsertRowid;
  if (qty) {
    database.run('INSERT INTO shipment_items (shipment_id, item_id, quantity) VALUES (?, ?, ?)', [sid, itemId, qty]);
  }
  return sid;
}

/** 造一条外协记录。 */
function makeOutsource(date, outsourcer, amount) {
  const o = database.run(
    'INSERT INTO outsource_orders (contract_id, outsourcer, order_date, total_amount) VALUES (?, ?, ?, ?)',
    [contractId, outsourcer, date, amount]
  );
  return o.lastInsertRowid;
}

const oneFile = (name = '确认单.pdf') => [{ filePath: 'files/x.pdf', fileType: 'pdf', originalName: name }];

describe('acceptanceUploads · 建单与状态', () => {
  test('建单后关联记录状态被置 1，附件挂在单上', async () => {
    const s1 = makeShipment('2026-12-01', 'A', 1);
    const s2 = makeShipment('2026-12-02', 'B', 1);
    const res = await acceptanceUploads.create({
      contractId,
      sourceType: 'shipment',
      uploadDate: '2026-12-08',
      remark: '测试',
      recordIds: [s1, s2],
      files: oneFile(),
    });

    expect(res.id).toBeGreaterThan(0);
    const rows = query('SELECT customer_confirmed FROM shipments ORDER BY id');
    expect(rows).toHaveLength(2);
    expect(rows.every(r => r.customer_confirmed === 1)).toBe(true);

    const atts = query("SELECT * FROM attachments WHERE source_type='acceptance_upload'");
    expect(atts).toHaveLength(1);
    expect(atts[0].source_id).toBe(res.id);
    expect(atts[0].file_type).toBe('pdf');
  });

  test('一条记录不能被两张单关联', async () => {
    const s1 = makeShipment('2026-12-01', 'A', 1);
    await acceptanceUploads.create({
      contractId, sourceType: 'shipment', uploadDate: '2026-12-08', remark: '',
      recordIds: [s1], files: oneFile(),
    });
    await expect(acceptanceUploads.create({
      contractId, sourceType: 'shipment', uploadDate: '2026-12-09', remark: '',
      recordIds: [s1], files: oneFile('b.pdf'),
    })).rejects.toThrow(/已被/);
  });

  test('删单后关联记录状态回退为 0，关联行清空', async () => {
    const s1 = makeShipment('2026-12-01', 'A', 1);
    const res = await acceptanceUploads.create({
      contractId, sourceType: 'shipment', uploadDate: '2026-12-08', remark: '',
      recordIds: [s1], files: oneFile(),
    });
    await acceptanceUploads.remove(res.id);

    const s = query('SELECT customer_confirmed FROM shipments WHERE id = ?', [s1])[0];
    expect(s.customer_confirmed).toBe(0);
    expect(query('SELECT * FROM acceptance_upload_items')).toHaveLength(0);
    expect(query('SELECT * FROM acceptance_uploads')).toHaveLength(0);
    expect(query("SELECT * FROM attachments WHERE source_type='acceptance_upload'")).toHaveLength(0);
  });

  test('外协单建单置 is_settled = 1，删单回退为 0', async () => {
    const o1 = makeOutsource('2026-12-03', '华润安装', 5000);
    const res = await acceptanceUploads.create({
      contractId, sourceType: 'outsource', uploadDate: '2026-12-08', remark: '',
      recordIds: [o1], files: oneFile(),
    });
    expect(query('SELECT is_settled FROM outsource_orders WHERE id = ?', [o1])[0].is_settled).toBe(1);
    await acceptanceUploads.remove(res.id);
    expect(query('SELECT is_settled FROM outsource_orders WHERE id = ?', [o1])[0].is_settled).toBe(0);
  });

  test('安装单建单置 customer_confirmed = 1', async () => {
    const i = database.run(
      'INSERT INTO installations (contract_id, record_date) VALUES (?, ?)',
      [contractId, '2026-12-04']
    );
    const iid = i.lastInsertRowid;
    database.run('INSERT INTO installation_items (installation_id, item_id, quantity) VALUES (?, ?, ?)', [iid, itemId, 2]);
    await acceptanceUploads.create({
      contractId, sourceType: 'installation', uploadDate: '2026-12-08', remark: '',
      recordIds: [iid], files: oneFile(),
    });
    expect(query('SELECT customer_confirmed FROM installations WHERE id = ?', [iid])[0].customer_confirmed).toBe(1);
  });
});

describe('acceptanceUploads · 汇总口径', () => {
  test('关联金额 = Σ(明细数量 × 单价)，含合同外项', async () => {
    const outside = database.run(
      'INSERT INTO contract_items (contract_id, name, unit, quantity, unit_price, total_price, is_supplement) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [contractId, '合同外项', '台', 5, 1000, 5000, 1]
    );
    const s1 = makeShipment('2026-12-01', 'A', 2);
    const s2 = makeShipment('2026-12-05', 'B', 3);
    database.run('INSERT INTO shipment_items (shipment_id, item_id, quantity) VALUES (?, ?, 1)', [s1, outside.lastInsertRowid]);

    await acceptanceUploads.create({
      contractId, sourceType: 'shipment', uploadDate: '2026-12-08', remark: '',
      recordIds: [s1, s2], files: oneFile(),
    });

    const list = await acceptanceUploads.list(contractId, 'shipment');
    expect(list).toHaveLength(1);
    // s1: 2×100 + 1×1000(合同外) = 1200；s2: 3×100 = 300 → 合计 1500（含合同外项）
    expect(list[0].total_amount).toBe(1500);
  });

  test('关联日期跨天显示 min ~ max，同日则单值', async () => {
    const s1 = makeShipment('2026-12-01', 'A', 1);
    const s2 = makeShipment('2026-12-05', 'B', 1);
    await acceptanceUploads.create({
      contractId, sourceType: 'shipment', uploadDate: '2026-12-08', remark: '',
      recordIds: [s1, s2], files: oneFile(),
    });
    const list = await acceptanceUploads.list(contractId, 'shipment');
    expect(list[0].date_from).toBe('2026-12-01');
    expect(list[0].date_to).toBe('2026-12-05');

    const s3 = makeShipment('2026-12-09', 'C', 1);
    await acceptanceUploads.create({
      contractId, sourceType: 'shipment', uploadDate: '2026-12-10', remark: '',
      recordIds: [s3], files: oneFile('c.pdf'),
    });
    const list2 = await acceptanceUploads.list(contractId, 'shipment');
    const single = list2.find(u => u.date_from === '2026-12-09');
    expect(single.date_from).toBe('2026-12-09');
    expect(single.date_to).toBe('2026-12-09');
  });

  test('外协金额取 total_amount', async () => {
    const o1 = makeOutsource('2026-12-03', '华润安装', 5000);
    const o2 = makeOutsource('2026-12-04', '中劲建工', 3200);
    await acceptanceUploads.create({
      contractId, sourceType: 'outsource', uploadDate: '2026-12-08', remark: '',
      recordIds: [o1, o2], files: oneFile(),
    });
    const list = await acceptanceUploads.list(contractId, 'outsource');
    expect(list[0].total_amount).toBe(8200);
    expect(list[0].date_from).toBe('2026-12-03');
    expect(list[0].date_to).toBe('2026-12-04');
  });

  test('list 返回附件与关联的记录 id', async () => {
    const s1 = makeShipment('2026-12-01', 'A', 1);
    await acceptanceUploads.create({
      contractId, sourceType: 'shipment', uploadDate: '2026-12-08', remark: '备注A',
      recordIds: [s1], files: oneFile(),
    });
    const list = await acceptanceUploads.list(contractId, 'shipment');
    expect(list[0].remark).toBe('备注A');
    expect(list[0].attachments).toHaveLength(1);
    expect(list[0].attachments[0].original_name).toBe('确认单.pdf');
    expect(list[0].record_ids).toEqual([s1]);
  });
});

describe('acceptanceUploads · 编辑', () => {
  test('编辑时新增关联置 1、移除关联置 0', async () => {
    const s1 = makeShipment('2026-12-01', 'A', 1);
    const s2 = makeShipment('2026-12-02', 'B', 1);
    const res = await acceptanceUploads.create({
      contractId, sourceType: 'shipment', uploadDate: '2026-12-08', remark: '',
      recordIds: [s1], files: oneFile(),
    });

    await acceptanceUploads.update({
      uploadId: res.id, uploadDate: '2026-12-09', remark: '改',
      recordIds: [s2], keepAttachmentIds: [], addFiles: [],
    });

    const rows = query('SELECT id, customer_confirmed FROM shipments ORDER BY id');
    expect(rows[0].customer_confirmed).toBe(0); // s1 移除关联 → 回退
    expect(rows[1].customer_confirmed).toBe(1); // s2 加入 → 置位
    const up = query('SELECT * FROM acceptance_uploads WHERE id = ?', [res.id])[0];
    expect(up.upload_date).toBe('2026-12-09');
    expect(up.remark).toBe('改');
  });

  test('编辑时移除的附件行被删掉，保留的留下', async () => {
    const s1 = makeShipment('2026-12-01', 'A', 1);
    const res = await acceptanceUploads.create({
      contractId, sourceType: 'shipment', uploadDate: '2026-12-08', remark: '',
      recordIds: [s1],
      files: [
        { filePath: 'files/x.pdf', fileType: 'pdf', originalName: 'a.pdf' },
        { filePath: 'files/y.pdf', fileType: 'pdf', originalName: 'b.pdf' },
      ],
    });
    const atts = query("SELECT * FROM attachments WHERE source_type='acceptance_upload'");
    const keepId = atts[0].id;

    await acceptanceUploads.update({
      uploadId: res.id, uploadDate: '2026-12-08', remark: '',
      recordIds: [s1], keepAttachmentIds: [keepId], addFiles: [],
    });

    const after = query("SELECT * FROM attachments WHERE source_type='acceptance_upload'");
    expect(after).toHaveLength(1);
    expect(after[0].id).toBe(keepId);
  });

  test('编辑时不能关联被别的单占用的记录', async () => {
    const s1 = makeShipment('2026-12-01', 'A', 1);
    const s2 = makeShipment('2026-12-02', 'B', 1);
    const mine = await acceptanceUploads.create({
      contractId, sourceType: 'shipment', uploadDate: '2026-12-08', remark: '',
      recordIds: [s1], files: oneFile(),
    });
    await acceptanceUploads.create({
      contractId, sourceType: 'shipment', uploadDate: '2026-12-09', remark: '',
      recordIds: [s2], files: oneFile('b.pdf'),
    });

    await expect(acceptanceUploads.update({
      uploadId: mine.id, uploadDate: '2026-12-08', remark: '',
      recordIds: [s1, s2], keepAttachmentIds: [], addFiles: [],
    })).rejects.toThrow(/已被/);
  });
});

describe('acceptanceUploads · 候选记录', () => {
  test('candidates 排除已被其它单占用的记录', async () => {
    const s1 = makeShipment('2026-12-01', 'A', 1);
    const s2 = makeShipment('2026-12-02', 'B', 1);
    await acceptanceUploads.create({
      contractId, sourceType: 'shipment', uploadDate: '2026-12-08', remark: '',
      recordIds: [s1], files: oneFile(),
    });
    const cands = await acceptanceUploads.candidates(contractId, 'shipment');
    expect(cands.map(c => c.id)).toEqual([s2]);
  });

  test('编辑态 candidates 包含本单自己已关联的记录', async () => {
    const s1 = makeShipment('2026-12-01', 'A', 1);
    const s2 = makeShipment('2026-12-02', 'B', 1);
    const res = await acceptanceUploads.create({
      contractId, sourceType: 'shipment', uploadDate: '2026-12-08', remark: '',
      recordIds: [s1], files: oneFile(),
    });
    const cands = await acceptanceUploads.candidates(contractId, 'shipment', res.id);
    expect(cands.map(c => c.id).sort()).toEqual([s1, s2].sort());
  });

  test('candidates 不会把别的类型的同号记录误判为已占用', async () => {
    const s1 = makeShipment('2026-12-01', 'A', 1);
    // 造一条 id 相同的外协单（不同表，id 空间重叠）
    const o = database.run(
      'INSERT INTO outsource_orders (id, contract_id, outsourcer, order_date) VALUES (?, ?, ?, ?)',
      [s1, contractId, '华润安装', '2026-12-02']
    );
    expect(o.lastInsertRowid).toBe(s1);

    await acceptanceUploads.create({
      contractId, sourceType: 'shipment', uploadDate: '2026-12-08', remark: '',
      recordIds: [s1], files: oneFile(),
    });
    // 外协候选不应因为发货单占了同号 id 而被排除
    const cands = await acceptanceUploads.candidates(contractId, 'outsource');
    expect(cands.map(c => c.id)).toContain(s1);
  });
});

describe('acceptanceUploads · 记录删除后的关联清理', () => {
  test('删除发货记录会清掉指向它的关联行', async () => {
    const s1 = makeShipment('2026-12-01', 'A', 1);
    await acceptanceUploads.create({
      contractId, sourceType: 'shipment', uploadDate: '2026-12-08', remark: '',
      recordIds: [s1], files: oneFile(),
    });
    await shipments.remove(s1);
    expect(query('SELECT * FROM acceptance_upload_items')).toHaveLength(0);
    // 上传单本身保留，只是少了一条关联
    expect(query('SELECT * FROM acceptance_uploads')).toHaveLength(1);
  });

  test('删除安装 / 外协记录同样清理关联', async () => {
    const i = database.run('INSERT INTO installations (contract_id, record_date) VALUES (?, ?)', [contractId, '2026-12-04']);
    await acceptanceUploads.create({
      contractId, sourceType: 'installation', uploadDate: '2026-12-08', remark: '',
      recordIds: [i.lastInsertRowid], files: oneFile(),
    });
    await installations.remove(i.lastInsertRowid);
    expect(query('SELECT * FROM acceptance_upload_items')).toHaveLength(0);

    const o = makeOutsource('2026-12-05', '华润安装', 100);
    await acceptanceUploads.create({
      contractId, sourceType: 'outsource', uploadDate: '2026-12-09', remark: '',
      recordIds: [o], files: oneFile('b.pdf'),
    });
    await outsource.remove(o);
    expect(query('SELECT * FROM acceptance_upload_items')).toHaveLength(0);
  });
});

describe('既有 service · 状态字段归属', () => {
  test('编辑发货记录不再写 customer_confirmed（不会被重置为 0）', async () => {
    const s1 = makeShipment('2026-12-01', 'A', 1);
    await acceptanceUploads.create({
      contractId, sourceType: 'shipment', uploadDate: '2026-12-08', remark: '',
      recordIds: [s1], files: oneFile(),
    });
    expect(query('SELECT customer_confirmed FROM shipments WHERE id = ?', [s1])[0].customer_confirmed).toBe(1);

    // 表单不再带 customerConfirmed
    await shipments.update(s1, { recordDate: '2026-12-02', remark: 'A2' }, [
      { item_id: itemId, quantity: 1 },
    ]);
    expect(query('SELECT customer_confirmed FROM shipments WHERE id = ?', [s1])[0].customer_confirmed).toBe(1);
  });

  test('新建发货 / 安装记录一律从「未确认」开始', async () => {
    const s = await shipments.create(contractId, { recordDate: '2026-12-01', remark: 'N' }, [
      { item_id: itemId, quantity: 1 },
    ]);
    expect(query('SELECT customer_confirmed FROM shipments WHERE id = ?', [s.id])[0].customer_confirmed).toBe(0);
  });
});


describe('acceptanceUploads · 施工金额 / 采购金额', () => {
  test('建单写入两个金额，list 能读回', async () => {
    const s1 = makeShipment('2026-12-01', 'A', 1);
    await acceptanceUploads.create({
      contractId, sourceType: 'shipment', uploadDate: '2026-12-08', remark: '',
      recordIds: [s1], files: oneFile(),
      constructionAmount: 1200.5, purchaseAmount: 300,
    });
    const list = await acceptanceUploads.list(contractId, 'shipment');
    expect(list[0].construction_amount).toBe(1200.5);
    expect(list[0].purchase_amount).toBe(300);
  });

  test('不传金额时按 0 处理（存量单兼容）', async () => {
    const s1 = makeShipment('2026-12-01', 'A', 1);
    await acceptanceUploads.create({
      contractId, sourceType: 'shipment', uploadDate: '2026-12-08', remark: '',
      recordIds: [s1], files: oneFile(),
    });
    const list = await acceptanceUploads.list(contractId, 'shipment');
    expect(list[0].construction_amount).toBe(0);
    expect(list[0].purchase_amount).toBe(0);
  });

  test('建单时施工金额为负数 → 拒绝', async () => {
    const s1 = makeShipment('2026-12-01', 'A', 1);
    await expect(acceptanceUploads.create({
      contractId, sourceType: 'shipment', uploadDate: '2026-12-08', remark: '',
      recordIds: [s1], files: oneFile(), constructionAmount: -1,
    })).rejects.toThrow(/不能为负数/);
  });

  test('建单时采购金额为负数 → 拒绝', async () => {
    const s1 = makeShipment('2026-12-01', 'A', 1);
    await expect(acceptanceUploads.create({
      contractId, sourceType: 'shipment', uploadDate: '2026-12-08', remark: '',
      recordIds: [s1], files: oneFile(), purchaseAmount: -0.01,
    })).rejects.toThrow(/不能为负数/);
  });

  test('建单时金额不是数字 → 拒绝', async () => {
    const s1 = makeShipment('2026-12-01', 'A', 1);
    await expect(acceptanceUploads.create({
      contractId, sourceType: 'shipment', uploadDate: '2026-12-08', remark: '',
      recordIds: [s1], files: oneFile(), constructionAmount: '一千',
    })).rejects.toThrow(/必须是数字/);
  });

  test('编辑时能改两个金额', async () => {
    const s1 = makeShipment('2026-12-01', 'A', 1);
    const res = await acceptanceUploads.create({
      contractId, sourceType: 'shipment', uploadDate: '2026-12-08', remark: '',
      recordIds: [s1], files: oneFile(), constructionAmount: 100, purchaseAmount: 50,
    });
    await acceptanceUploads.update({
      uploadId: res.id, uploadDate: '2026-12-09', remark: '',
      recordIds: [s1], keepAttachmentIds: [], addFiles: [],
      constructionAmount: 888.88, purchaseAmount: 111.12,
    });
    const list = await acceptanceUploads.list(contractId, 'shipment');
    expect(list[0].construction_amount).toBe(888.88);
    expect(list[0].purchase_amount).toBe(111.12);
  });

  test('编辑时金额为负数 → 拒绝', async () => {
    const s1 = makeShipment('2026-12-01', 'A', 1);
    const res = await acceptanceUploads.create({
      contractId, sourceType: 'shipment', uploadDate: '2026-12-08', remark: '',
      recordIds: [s1], files: oneFile(),
    });
    await expect(acceptanceUploads.update({
      uploadId: res.id, uploadDate: '2026-12-09', remark: '',
      recordIds: [s1], keepAttachmentIds: [], addFiles: [], constructionAmount: -5,
    })).rejects.toThrow(/不能为负数/);
  });

  test('编辑时金额不是数字 → 拒绝', async () => {
    const s1 = makeShipment('2026-12-01', 'A', 1);
    const res = await acceptanceUploads.create({
      contractId, sourceType: 'shipment', uploadDate: '2026-12-08', remark: '',
      recordIds: [s1], files: oneFile(),
    });
    await expect(acceptanceUploads.update({
      uploadId: res.id, uploadDate: '2026-12-09', remark: '',
      recordIds: [s1], keepAttachmentIds: [], addFiles: [], purchaseAmount: NaN,
    })).rejects.toThrow(/必须是数字/);
  });
});

describe('acceptanceUploads · 候选记录带外协单位与金额', () => {
  test('外协候选记录带 outsourcer 与该单金额', async () => {
    makeOutsource('2026-12-03', '华润安装', 5000);
    const cands = await acceptanceUploads.candidates(contractId, 'outsource', 0);
    expect(cands).toHaveLength(1);
    expect(cands[0].outsourcer).toBe('华润安装');
    expect(cands[0].amount).toBe(5000);
  });

  test('发货候选记录没有外协单位，金额按明细合计', async () => {
    makeShipment('2026-12-01', 'A', 2);
    const cands = await acceptanceUploads.candidates(contractId, 'shipment', 0);
    expect(cands[0].outsourcer).toBe('');
    expect(cands[0].amount).toBe(200); // 2 × 100
  });
});
