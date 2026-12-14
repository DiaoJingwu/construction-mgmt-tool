/**
 * 外协两个成本口径的合计（service 层，真实内存 SQLite）
 *
 *   · 外协总提出成本   = Σ outsource_orders.total_amount（外协记录页工具栏）
 *   · 外协总实际发生成本 = Σ(acceptance_uploads.construction_amount + purchase_amount)
 *                         且只算 source_type = 'outsource' 的验收上传单据
 *
 * 覆盖：施工 + 采购求和、发货 / 安装单据不计入、按项目隔离、随单据增删实时变化。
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

const { query } = database;

let contractA;
let contractB;

beforeEach(async () => {
  db.resetImpl();
  await database.initInMemory();
  const a = database.run("INSERT INTO contracts (name, contract_amount) VALUES ('项目A', 1000)");
  contractA = a.lastInsertRowid;
  const b = database.run("INSERT INTO contracts (name, contract_amount) VALUES ('项目B', 1000)");
  contractB = b.lastInsertRowid;
});

afterEach(() => {
  database.close();
});

/** 造一条外协记录，返回 id。 */
function makeOutsource(contractId, date, outsourcer, amount) {
  const o = database.run(
    'INSERT INTO outsource_orders (contract_id, outsourcer, order_date, total_amount) VALUES (?, ?, ?, ?)',
    [contractId, outsourcer, date, amount]
  );
  return o.lastInsertRowid;
}

/** 造一条发货记录，返回 id。 */
function makeShipment(contractId, date) {
  const s = database.run(
    'INSERT INTO shipments (contract_id, record_date) VALUES (?, ?)',
    [contractId, date]
  );
  return s.lastInsertRowid;
}

/** 造一条安装记录，返回 id。 */
function makeInstallation(contractId, date) {
  const i = database.run(
    'INSERT INTO installations (contract_id, record_date) VALUES (?, ?)',
    [contractId, date]
  );
  return i.lastInsertRowid;
}

/** 造一张外协结算上传单（施工金额 + 采购金额）。 */
async function makeOutsourceUpload(contractId, recordIds, construction, purchase, date = '2026-12-08') {
  return acceptanceUploads.create({
    contractId,
    sourceType: 'outsource',
    uploadDate: date,
    remark: '',
    constructionAmount: construction,
    purchaseAmount: purchase,
    recordIds,
    files: [],
  });
}

describe('actualCostTotal · 外协总实际发生成本', () => {
  test('按单据的「施工金额 + 采购金额」求和（实际结算金额）', async () => {
    const o1 = makeOutsource(contractA, '2026-12-01', '华润安装', 2700);
    const o2 = makeOutsource(contractA, '2026-12-02', '中劲建工', 1800);
    await makeOutsourceUpload(contractA, [o1], 1000, 500);
    await makeOutsourceUpload(contractA, [o2], 200, 300.25);

    const res = await acceptanceUploads.actualCostTotal(contractA, 'outsource');
    // 1500 + 500.25 = 2000.25
    expect(res.total).toBe(2000.25);
  });

  test('没有单据时为 0', async () => {
    const res = await acceptanceUploads.actualCostTotal(contractA, 'outsource');
    expect(res.total).toBe(0);
  });

  test('发货 / 安装验收上传单不计入外协口径', async () => {
    const s1 = makeShipment(contractA, '2026-12-01');
    const i1 = makeInstallation(contractA, '2026-12-02');
    const o1 = makeOutsource(contractA, '2026-12-03', '华润安装', 2700);

    await acceptanceUploads.create({
      contractId: contractA, sourceType: 'shipment', uploadDate: '2026-12-08', remark: '',
      constructionAmount: 9999, purchaseAmount: 9999, recordIds: [s1], files: [],
    });
    await acceptanceUploads.create({
      contractId: contractA, sourceType: 'installation', uploadDate: '2026-12-08', remark: '',
      constructionAmount: 8888, purchaseAmount: 8888, recordIds: [i1], files: [],
    });
    await makeOutsourceUpload(contractA, [o1], 1200, 300);

    expect((await acceptanceUploads.actualCostTotal(contractA, 'outsource')).total).toBe(1500);
    // 发货 / 安装口径各自只算自己的单据
    expect((await acceptanceUploads.actualCostTotal(contractA, 'shipment')).total).toBe(19998);
    expect((await acceptanceUploads.actualCostTotal(contractA, 'installation')).total).toBe(17776);
  });

  test('按项目隔离：另一个项目的单据不计入', async () => {
    const oa = makeOutsource(contractA, '2026-12-01', '华润安装', 2700);
    const ob = makeOutsource(contractB, '2026-12-01', '中劲建工', 4000);
    await makeOutsourceUpload(contractA, [oa], 100, 200);
    await makeOutsourceUpload(contractB, [ob], 1000, 2000);

    expect((await acceptanceUploads.actualCostTotal(contractA, 'outsource')).total).toBe(300);
    expect((await acceptanceUploads.actualCostTotal(contractB, 'outsource')).total).toBe(3000);
  });

  test('单据新增 / 修改 / 删除后合计实时变化（不写死）', async () => {
    const o1 = makeOutsource(contractA, '2026-12-01', '华润安装', 2700);
    const res = await makeOutsourceUpload(contractA, [o1], 100, 200);
    expect((await acceptanceUploads.actualCostTotal(contractA, 'outsource')).total).toBe(300);

    // 改金额
    await acceptanceUploads.update({
      uploadId: res.id, uploadDate: '2026-12-09', remark: '',
      constructionAmount: 500, purchaseAmount: 500,
      recordIds: [o1], keepAttachmentIds: [], addFiles: [],
    });
    expect((await acceptanceUploads.actualCostTotal(contractA, 'outsource')).total).toBe(1000);

    // 删单
    await acceptanceUploads.remove(res.id);
    expect((await acceptanceUploads.actualCostTotal(contractA, 'outsource')).total).toBe(0);
  });

  test('存量单据（没有施工 / 采购金额）按 0 计', async () => {
    const o1 = makeOutsource(contractA, '2026-12-01', '华润安装', 2700);
    await acceptanceUploads.create({
      contractId: contractA, sourceType: 'outsource', uploadDate: '2026-12-08', remark: '',
      recordIds: [o1], files: [],
    });
    const rows = query("SELECT construction_amount, purchase_amount FROM acceptance_uploads");
    expect(Number(rows[0].construction_amount)).toBe(0);
    expect((await acceptanceUploads.actualCostTotal(contractA, 'outsource')).total).toBe(0);
  });
});
