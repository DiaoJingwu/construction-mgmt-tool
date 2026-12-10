/**
 * Migration v9 — acceptance_uploads / acceptance_upload_items 两张表
 *               + 存量确认附件收编为历史上传单
 */
const path = require('path');
const { initInMemory, query, run, close, setInitSqlPath, runMigrations } = require('../main/database');

beforeAll(() => {
  setInitSqlPath(path.join(__dirname, '..', 'main', 'init.sql'));
});

beforeEach(async () => {
  await initInMemory();
});

afterEach(() => {
  close();
});

/** 造一个「已经是 v8」的状态，再跑迁移。 */
function simulateV8() {
  run('DELETE FROM db_version');
  run('INSERT INTO db_version (version) VALUES (8)');
}

describe('Migration v9 — 验收上传单', () => {
  test('两张新表已创建', () => {
    const tables = query(
      "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
    ).map(r => r.name);
    expect(tables).toContain('acceptance_uploads');
    expect(tables).toContain('acceptance_upload_items');
  });

  test('版本号升到 10', () => {
    simulateV8();
    runMigrations();
    const versions = query('SELECT MAX(version) as max_ver FROM db_version');
    expect(versions[0].max_ver).toBe(10);
  });

  test('老 PDF 确认附件被收编为历史上传单，附件行改指向新单', () => {
    run('INSERT INTO contracts (id, name) VALUES (1, ?)', ['测试合同']);
    run("INSERT INTO shipments (id, contract_id, record_date, doc_no) VALUES (10, 1, '2026-11-01', 'SH-001')");
    run("INSERT INTO attachments (source_type, source_id, file_type, file_path, original_name) VALUES ('shipment', 10, 'pdf', 'files/a.pdf', '到货确认单.pdf')");

    simulateV8();
    runMigrations();

    const uploads = query('SELECT * FROM acceptance_uploads');
    expect(uploads).toHaveLength(1);
    expect(uploads[0].source_type).toBe('shipment');
    expect(uploads[0].contract_id).toBe(1);
    expect(uploads[0].upload_date).toBe('2026-11-01');
    expect(uploads[0].remark).toBe('历史迁移');

    const items = query('SELECT * FROM acceptance_upload_items');
    expect(items).toHaveLength(1);
    expect(items[0].source_id).toBe(10);
    expect(items[0].upload_id).toBe(uploads[0].id);

    const atts = query("SELECT * FROM attachments WHERE source_type='acceptance_upload'");
    expect(atts).toHaveLength(1);
    expect(atts[0].source_id).toBe(uploads[0].id);
    expect(atts[0].file_path).toBe('files/a.pdf');
  });

  test('同一来源记录的多个确认附件合并到同一张历史单', () => {
    run("INSERT INTO contracts (id, name) VALUES (1, '测试合同')");
    run("INSERT INTO installations (id, contract_id, record_date) VALUES (20, 1, '2026-11-02')");
    run("INSERT INTO attachments (source_type, source_id, file_type, file_path, original_name) VALUES ('installation', 20, 'pdf', 'files/b.pdf', '验收单.pdf')");
    run("INSERT INTO attachments (source_type, source_id, file_type, file_path, original_name) VALUES ('installation', 20, 'word', 'files/c.docx', '验收单扫描.docx')");

    simulateV8();
    runMigrations();

    const uploads = query('SELECT * FROM acceptance_uploads');
    expect(uploads).toHaveLength(1);
    expect(uploads[0].source_type).toBe('installation');
    expect(uploads[0].upload_date).toBe('2026-11-02');

    const items = query('SELECT * FROM acceptance_upload_items');
    expect(items).toHaveLength(1);

    const atts = query("SELECT * FROM attachments WHERE source_type='acceptance_upload'");
    expect(atts).toHaveLength(2);
    expect(atts.every(a => a.source_id === uploads[0].id)).toBe(true);
  });

  test('图片附件不被迁移（现场照片留在记录上）', () => {
    run("INSERT INTO contracts (id, name) VALUES (1, '测试合同')");
    run("INSERT INTO shipments (id, contract_id, record_date) VALUES (10, 1, '2026-11-01')");
    run("INSERT INTO attachments (source_type, source_id, file_type, file_path, original_name) VALUES ('shipment', 10, 'image', 'files/d.jpg', '现场.jpg')");

    simulateV8();
    runMigrations();

    expect(query('SELECT * FROM acceptance_uploads')).toHaveLength(0);
    const atts = query("SELECT * FROM attachments WHERE source_type='shipment'");
    expect(atts).toHaveLength(1);
    expect(atts[0].file_type).toBe('image');
  });

  test('无附件但已确认的记录不生成单据，状态保持不变', () => {
    run("INSERT INTO contracts (id, name) VALUES (1, '测试合同')");
    run("INSERT INTO shipments (id, contract_id, record_date, customer_confirmed) VALUES (10, 1, '2026-11-01', 1)");

    simulateV8();
    runMigrations();

    expect(query('SELECT * FROM acceptance_uploads')).toHaveLength(0);
    const s = query('SELECT customer_confirmed FROM shipments WHERE id = 10')[0];
    expect(s.customer_confirmed).toBe(1);
  });

  test('外协确认附件也收编，日期取 order_date', () => {
    run("INSERT INTO contracts (id, name) VALUES (1, '测试合同')");
    run("INSERT INTO outsource_orders (id, contract_id, outsourcer, order_date) VALUES (30, 1, '华润安装', '2026-11-03')");
    run("INSERT INTO attachments (source_type, source_id, file_type, file_path, original_name) VALUES ('outsource', 30, 'pdf', 'files/e.pdf', '结算确认单.pdf')");

    simulateV8();
    runMigrations();

    const uploads = query('SELECT * FROM acceptance_uploads');
    expect(uploads).toHaveLength(1);
    expect(uploads[0].source_type).toBe('outsource');
    expect(uploads[0].upload_date).toBe('2026-11-03');
  });

  test('迁移是幂等的 —— 跑两次不会重复收编', () => {
    run("INSERT INTO contracts (id, name) VALUES (1, '测试合同')");
    run("INSERT INTO shipments (id, contract_id, record_date) VALUES (10, 1, '2026-11-01')");
    run("INSERT INTO attachments (source_type, source_id, file_type, file_path, original_name) VALUES ('shipment', 10, 'pdf', 'files/a.pdf', '到货确认单.pdf')");

    simulateV8();
    runMigrations();
    runMigrations();

    expect(query('SELECT * FROM acceptance_uploads')).toHaveLength(1);
    expect(query('SELECT * FROM acceptance_upload_items')).toHaveLength(1);
    expect(query("SELECT * FROM attachments WHERE source_type='acceptance_upload'")).toHaveLength(1);
  });
});
