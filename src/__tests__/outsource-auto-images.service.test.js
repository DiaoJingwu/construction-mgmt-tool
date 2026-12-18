/**
 * 外协记录「图片自动取自关联记录」（service 层，真实内存 SQLite + 真实文件目录）
 *
 * 覆盖：
 *   · 关联记录写入 outsource_record_links，installation_id 写第一条（兼容旧口径）；
 *   · 关联记录下的图片被复制成外协单自己的附件（attachments，source_type='outsource'）；
 *   · 多条关联记录的图片合并去重（同一 file_path 只复制一份）；
 *   · 取消关联后自动副本被清理，手动上传的历史图片不受影响；
 *   · 同一条安装记录不能被两个外协单占用；
 *   · 归档项目只读（写入被 service 层拦截）；
 *   · v15 迁移幂等（建表 + 回填 installation_id）。
 */

jest.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: jest.fn(() => global.__TEST_APP_DIR__),
    getPath: jest.fn(() => 'C:\\fake\\app.exe'),
  },
}));

const fs = require('fs');
const os = require('os');
const path = require('path');

const db = require('../main/services/db');
const database = require('../main/database');
const outsource = require('../main/services/outsource');
const outsourceLinks = require('../main/services/outsourceLinks');

const { query } = database;

let appDir;
let filesDir;
let contractId;

beforeAll(() => {
  appDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cmt-outsource-'));
  global.__TEST_APP_DIR__ = appDir;
  filesDir = path.join(appDir, 'data', 'files');
  fs.mkdirSync(filesDir, { recursive: true });
});

afterAll(() => {
  try { fs.rmSync(appDir, { recursive: true, force: true }); } catch (_) { /* ignore */ }
});

beforeEach(async () => {
  db.resetImpl();
  await database.initInMemory();
  const c = database.run("INSERT INTO contracts (name, contract_amount) VALUES ('项目A', 10000)");
  contractId = c.lastInsertRowid;
});

afterEach(() => {
  database.close();
});

/** 造一条安装记录。 */
function makeInstallation(date) {
  const i = database.run(
    'INSERT INTO installations (contract_id, record_date) VALUES (?, ?)',
    [contractId, date]
  );
  return i.lastInsertRowid;
}

/** 造一张真的图片文件 + 一条安装记录的附件行，返回 { attachmentId, filePath }。 */
function makeInstallImage(installationId, filename) {
  const fileName = filename || (installationId + '-' + Math.random().toString(36).slice(2) + '.jpg');
  const abs = path.join(filesDir, fileName);
  fs.writeFileSync(abs, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
  const rel = 'files/' + fileName;
  const a = database.run(
    "INSERT INTO attachments (source_type, source_id, file_type, file_path, original_name) VALUES ('installation', ?, 'image', ?, ?)",
    [installationId, rel, fileName]
  );
  return { attachmentId: a.lastInsertRowid, filePath: rel, abs, fileName };
}

/** 外协单头 + 明细。 */
function header(linkedRecordIds) {
  return {
    outsourcer: '华润安装',
    orderDate: '2026-12-01',
    remark: '',
    totalAmount: 100,
    linkedRecordIds: linkedRecordIds || [],
  };
}
const ITEMS = [{ category: '设备安装费', name: '枪机', spec: '', unit: '台', quantity: 1, unit_price: 100, remark: '' }];

describe('外协记录 · 关联记录与图片自动同步', () => {
  test('新建时写入关联行，installation_id 写第一条（兼容旧口径）', async () => {
    const i1 = makeInstallation('2026-12-01');
    const i2 = makeInstallation('2026-12-02');

    const res = await outsource.create(contractId, header([i1, i2]), ITEMS);

    const links = query('SELECT * FROM outsource_record_links WHERE order_id = ? ORDER BY sort_order', [res.id]);
    expect(links.map((l) => l.source_id)).toEqual([i1, i2]);
    expect(links[0].source_type).toBe('installation');

    const order = query('SELECT installation_id FROM outsource_orders WHERE id = ?', [res.id])[0];
    expect(Number(order.installation_id)).toBe(i1);
  });

  test('关联记录的图片被复制成外协单自己的附件（物理文件独立）', async () => {
    const i1 = makeInstallation('2026-12-01');
    const img = makeInstallImage(i1, 'photo-1.jpg');

    const res = await outsource.create(contractId, header([i1]), ITEMS);

    const atts = query("SELECT * FROM attachments WHERE source_type = 'outsource' AND source_id = ?", [res.id]);
    expect(atts.length).toBe(1);
    expect(atts[0].file_type).toBe('image');
    // 文件名是确定性的：outsource_<orderId>_<来源附件id>.jpg
    expect(atts[0].file_path).toBe(`files/outsource_${res.id}_${img.attachmentId}.jpg`);
    // 物理文件确实复制了一份（不是共用源文件）
    const copiedAbs = path.join(filesDir, `outsource_${res.id}_${img.attachmentId}.jpg`);
    expect(fs.existsSync(copiedAbs)).toBe(true);
    expect(fs.existsSync(img.abs)).toBe(true);
  });

  test('多条关联记录的图片合并展示（同一文件只复制一份）', async () => {
    const i1 = makeInstallation('2026-12-01');
    const i2 = makeInstallation('2026-12-02');
    const img1 = makeInstallImage(i1, 'a.jpg');
    const img2 = makeInstallImage(i2, 'b.jpg');
    // 第二条记录复用第一张图（同一 file_path）→ 应去重
    const shared = database.run(
      "INSERT INTO attachments (source_type, source_id, file_type, file_path, original_name) VALUES ('installation', ?, 'image', ?, ?)",
      [i2, img1.filePath, 'a.jpg']
    );
    void shared;

    const res = await outsource.create(contractId, header([i1, i2]), ITEMS);

    const atts = query("SELECT * FROM attachments WHERE source_type = 'outsource' AND source_id = ? ORDER BY id", [res.id]);
    // a.jpg（去重后只一份）+ b.jpg
    expect(atts.map((a) => a.original_name).sort()).toEqual(['a.jpg', 'b.jpg']);
  });

  test('重复保存不会重复复制（幂等）', async () => {
    const i1 = makeInstallation('2026-12-01');
    makeInstallImage(i1, 'a.jpg');

    const res = await outsource.create(contractId, header([i1]), ITEMS);
    const first = query("SELECT * FROM attachments WHERE source_type = 'outsource' AND source_id = ?", [res.id]);
    expect(first.length).toBe(1);

    await outsource.update(res.id, header([i1]), ITEMS);
    const second = query("SELECT * FROM attachments WHERE source_type = 'outsource' AND source_id = ?", [res.id]);
    expect(second.length).toBe(1);
  });

  test('取消关联 → 自动副本被清理；手动上传的历史图片保留', async () => {
    const i1 = makeInstallation('2026-12-01');
    makeInstallImage(i1, 'a.jpg');

    const res = await outsource.create(contractId, header([i1]), ITEMS);
    // 手动上传一张（历史图片）
    const manualAbs = path.join(filesDir, 'manual.jpg');
    fs.writeFileSync(manualAbs, Buffer.from([0xff, 0xd8]));
    database.run(
      "INSERT INTO attachments (source_type, source_id, file_type, file_path, original_name) VALUES ('outsource', ?, 'image', ?, ?)",
      [res.id, 'files/manual.jpg', 'manual.jpg']
    );

    // 取消关联并保存
    await outsource.update(res.id, header([]), ITEMS);

    const atts = query("SELECT * FROM attachments WHERE source_type = 'outsource' AND source_id = ? ORDER BY id", [res.id]);
    expect(atts.map((a) => a.original_name)).toEqual(['manual.jpg']);
    // 自动副本的物理文件也被删掉
    const copiedAbs = path.join(filesDir, `outsource_${res.id}_1.jpg`);
    expect(fs.existsSync(copiedAbs)).toBe(false);
  });

  test('同一条安装记录不能被两个外协单占用', async () => {
    const i1 = makeInstallation('2026-12-01');
    await outsource.create(contractId, header([i1]), ITEMS);
    await expect(outsource.create(contractId, header([i1]), ITEMS)).rejects.toThrow(/已被其它外协单关联/);
  });

  test('归档项目只读：写入被 service 层拦截', async () => {
    const i1 = makeInstallation('2026-12-01');
    database.run("UPDATE contracts SET status = '归档' WHERE id = ?", [contractId]);
    await expect(outsource.create(contractId, header([i1]), ITEMS)).rejects.toThrow(/归档/);
  });

  test('删除外协单 → 关联行一并清除（级联不生效，靠显式删）', async () => {
    const i1 = makeInstallation('2026-12-01');
    const res = await outsource.create(contractId, header([i1]), ITEMS);
    await outsource.remove(res.id);
    expect(query('SELECT * FROM outsource_record_links WHERE order_id = ?', [res.id]).length).toBe(0);
  });
});

describe('v15 迁移', () => {
  test('幂等：建表 + 回填 installation_id，重复执行不重复插', async () => {
    const i1 = makeInstallation('2026-12-01');
    const o = database.run(
      'INSERT INTO outsource_orders (contract_id, outsourcer, order_date, total_amount, installation_id) VALUES (?, ?, ?, ?, ?)',
      [contractId, '华润安装', '2026-12-01', 100, i1]
    );
    // 模拟老库：没有关联表
    database.run('DROP TABLE outsource_record_links');
    database.run('DELETE FROM db_version');
    database.run('INSERT INTO db_version (version) VALUES (14)');

    database.runMigrations();
    let links = query('SELECT * FROM outsource_record_links');
    expect(links.length).toBe(1);
    expect(Number(links[0].source_id)).toBe(i1);
    expect(Number(links[0].order_id)).toBe(Number(o.lastInsertRowid));

    // 再跑一次：不应重复插
    database.runMigrations();
    links = query('SELECT * FROM outsource_record_links');
    expect(links.length).toBe(1);
  });
});
