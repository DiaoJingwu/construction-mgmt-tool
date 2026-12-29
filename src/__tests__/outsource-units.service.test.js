/**
 * 外协单位库 service（v17，真实内存 SQLite）
 *
 * 口径：全局表（无 contract_id）；名称唯一；停用恒可用；
 * 删除仅未被 unit_id 引用时放行；单位库改动不回写历史单快照。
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
const units = require('../main/services/outsourceUnits');

const { query, run } = database;

let contractId;

beforeEach(async () => {
  db.resetImpl();
  await database.initInMemory();
  const c = run("INSERT INTO contracts (name, contract_amount) VALUES ('项目A', 1000)");
  contractId = c.lastInsertRowid;
});

afterEach(() => {
  database.close();
});

/** 造一条外协单（unitId 可为 NULL = 历史自由文本单）。 */
function makeOrder(unitId, outsourcer) {
  return run(
    'INSERT INTO outsource_orders (contract_id, outsourcer, order_date, total_amount, unit_id) VALUES (?, ?, ?, ?, ?)',
    [contractId, outsourcer, '2026-12-01', 100, unitId]
  ).lastInsertRowid;
}

describe('outsourceUnits · 新增 / 查重', () => {
  test('create 落库并返回 id；名称去首尾空格', async () => {
    const r = await units.create({ name: ' 华润安装 ', contact: ' 张三 ', phone: ' 139 ' });
    const row = query('SELECT * FROM outsource_units WHERE id = ?', [r.id])[0];
    expect(row.name).toBe('华润安装');
    expect(row.contact).toBe('张三');
    expect(row.phone).toBe('139');
    expect(row.is_active).toBe(1);
  });

  test('空名 / 重名 → 拒绝（重名含停用单位）', async () => {
    await units.create({ name: '甲队' });
    await expect(units.create({ name: '   ' })).rejects.toThrow('请输入单位名称');
    await expect(units.create({ name: '甲队' })).rejects.toThrow('单位名称已存在');
    await units.setStatus(1, false);
    await expect(units.create({ name: '甲队' })).rejects.toThrow('单位名称已存在');
  });
});

describe('outsourceUnits · list', () => {
  test('含停用行；referenced 只按 unit_id 引用计，历史自由文本单不算引用', async () => {
    const a = (await units.create({ name: 'A 公司' })).id;
    const b = (await units.create({ name: 'B 公司' })).id;
    await units.setStatus(b, false);
    makeOrder(a, 'A 公司');
    makeOrder(null, 'B 公司'); // 历史自由文本单（迁移前形态）
    const rows = await units.list();
    expect(rows.map((r) => [r.name, !!r.referenced, r.is_active]))
      .toEqual([['A 公司', true, 1], ['B 公司', false, 0]]);
  });
});

describe('outsourceUnits · 编辑不回写快照', () => {
  test('改名 / 改联系方式后，历史单据的 outsourcer / unit_contact / unit_phone 原样不动', async () => {
    const id = (await units.create({ name: '华润安装', contact: '老李', phone: '111' })).id;
    const orderId = makeOrder(id, '华润安装');
    await units.update({ id, name: '华润安装（更名）', contact: '老王', phone: '222' });
    const order = query('SELECT * FROM outsource_orders WHERE id = ?', [orderId])[0];
    expect(order.outsourcer).toBe('华润安装');
    expect(order.unit_contact).toBe('');
    expect(order.unit_phone).toBe('');
    const unit = query('SELECT * FROM outsource_units WHERE id = ?', [id])[0];
    expect(unit.name).toBe('华润安装（更名）');
  });

  test('重名（撞其它单位）拒绝；改回自己的名字放行', async () => {
    const a = (await units.create({ name: '甲' })).id;
    await units.create({ name: '乙' });
    await expect(units.update({ id: a, name: '乙' })).rejects.toThrow('单位名称已存在');
    await expect(units.update({ id: a, name: '甲' })).resolves.toBeTruthy();
  });
});

describe('outsourceUnits · 删除与停用解耦', () => {
  test('被 unit_id 引用 → 禁删；未引用 → 可删；历史自由文本单不拦删（删后其文本快照原样保留）', async () => {
    const used = (await units.create({ name: '被引用队' })).id;
    const free = (await units.create({ name: '仅历史同名片' })).id;
    const never = (await units.create({ name: '没人用' })).id;
    makeOrder(used, '被引用队');
    const textOrderId = makeOrder(null, '仅历史同名片');
    await expect(units.remove(used)).rejects.toThrow(/引用/);
    await expect(units.remove(free)).resolves.toBeTruthy();
    await expect(units.remove(never)).resolves.toBeTruthy();
    // 老记录原文不改写：同名片段被删出单位库后，历史单 outsourcer 照旧
    expect(query('SELECT outsourcer FROM outsource_orders WHERE id = ?', [textOrderId])[0].outsourcer)
      .toBe('仅历史同名片');
  });

  test('停用不影响既有单据；删除不存在的单位报错', async () => {
    const id = (await units.create({ name: '甲' })).id;
    await expect(units.setStatus(id, false)).resolves.toEqual({ changes: 1 });
    await expect(units.setStatus(999, true)).rejects.toThrow('单位不存在');
    await expect(units.remove(999)).rejects.toThrow('单位不存在');
  });
});
