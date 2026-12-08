/**
 * @jest-environment jsdom
 *
 * 场景 12.1 + 12.2：数据持久化 - 重启保留 / 客户确认状态重启保持（M-3）
 *
 * 场景 12.1：关闭应用（Cmd/Ctrl+Q 或点关闭），再重新启动
 *   - 合同、清单、发货、安装、外协记录全部存在
 *   - 客户确认状态保留（DB 中 customer_confirmed=1 的行重启后仍为 1）
 *
 * 场景 12.2：客户确认状态重启保持
 *   - 一张发货卡为「已确认」、一张安装卡为「已确认」
 *   - 关闭 → 重启
 *   - 两张卡片仍显示「已确认」
 *   - 状态字段持久化正确
 *
 * 模拟思路（贴近真实使用，混合测试）：
 *   1) 使用「真」sql.js 数据库（initInMemory）作为首次启动时的存储
 *   2) 在首次启动阶段，调用真正的 db.run 写入合同/清单/发货/安装/外协
 *   3) 模拟用户点击 ShipmentsTab/InstallationsTab 的「客户确认并上传PDF」按钮
 *      —— 走的是 window.api.db.run 桥，因此需要把 db.run 桥接到真 DB
 *   4) 首次会话结束后，导出整个 DB 状态（db.export() 返回的字节），
 *      然后 liveDb.close() —— 模拟「关闭应用」
 *   5) 「重启」时使用同一个 SQL.Database 构造函数把导出字节重新导入
 *      —— 完全模拟「重新启动后从磁盘加载」
 *   6) 重新挂接 window.api.db.* 到「重启后」的真 DB，渲染 ShipmentsTab/
 *      InstallationsTab，验证「已确认」标签仍然存在
 *
 * 这种「先真写盘 → 导出 → 关闭 → 重新加载 → 再查」的链路，
 * 正是 sql.js 在 Electron 主进程中的真实工作方式（db.export() + writeFile）。
 */

import React from 'react';
import path from 'path';
import fs from 'fs';
import { render, screen, waitFor, within, fireEvent } from '@testing-library/react';

import ShipmentsTab from '../../renderer/components/ShipmentsTab';
import InstallationsTab from '../../renderer/components/InstallationsTab';

// 启动前指定 init.sql 路径并预加载 sql.js 的 wasm 二进制
// （jsdom 环境无 fetch，必须显式传入 wasmBinary 才能编译）
beforeAll(async () => {
  // 找到 init.sql 路径
  const initSqlPath = path.join(__dirname, '..', 'main', 'init.sql');
  // 预加载 sql.js
  const initSqlJs = require('sql.js');
  const wasmPath = path.join(
    __dirname, '..', '..', 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm'
  );
  const wasmBinary = fs.readFileSync(wasmPath);
  const SQL = await initSqlJs({ wasmBinary });
  global.__SQL__ = SQL;
  global.__INIT_SQL__ = fs.readFileSync(initSqlPath, 'utf-8');
});

// ---------------------------------------------------------------------------
// 测试夹具：把 window.api.db 桥接到「真」sql.js 数据库
// ---------------------------------------------------------------------------
//
// window.api 是 jsdom 环境下的 global.window.api（jest-setup.js 已 mock）。
// 我们用 jest.fn() 替换实现，但实现内部走真正的 sql.js 数据库，
// 这样就能在「关闭窗口 → 重启」时把状态用 db.export() 序列化下来再 import 回去。

let liveDb = null; // 当前会话使用的真 DB
let exportedBuffer = null; // 「关闭」时的 db.export() 字节

function makeBridge() {
  window.api.db.query.mockImplementation(async (sql, params = []) => {
    return liveQuery(sql, params);
  });
  window.api.db.run.mockImplementation(async (sql, params = []) => {
    return liveRun(sql, params);
  });
}

function liveQuery(sql, params = []) {
  if (!liveDb) throw new Error('DB not open');
  const stmt = liveDb.prepare(sql);
  if (params && params.length > 0) stmt.bind(params);
  const rows = [];
  while (stmt.step()) rows.push(stmt.getAsObject());
  stmt.free();
  return rows;
}

function liveRun(sql, params = []) {
  if (!liveDb) throw new Error('DB not open');
  // 每次写操作前都重新启用外键（sql.js 的 export 似乎会重置 PRAGMA）
  // 用 exec 设置更可靠
  liveDb.exec('PRAGMA foreign_keys = ON;');
  // 先执行 SQL
  liveDb.run(sql, params);
  // 用 prepared statement 取出 last_insert_rowid（必须在 export 之前）
  const stmt = liveDb.prepare('SELECT last_insert_rowid() as id');
  let lastId = null;
  if (stmt.step()) {
    lastId = stmt.getAsObject().id;
  }
  stmt.free();
  const changes = liveDb.getRowsModified();
  // 持久化：把当前状态写回 exportedBuffer（模拟 saveDb()）
  exportedBuffer = Buffer.from(liveDb.export());
  return { changes, lastInsertRowid: lastId };
}

// 通用：把 fresh DB 装载到测试可用的 liveDb
async function startSession() {
  const SQL = global.__SQL__;
  liveDb = new SQL.Database();
  // 必须用 exec 设置 PRAGMA（db.run 在某些场景下不触发）
  liveDb.exec('PRAGMA foreign_keys = ON;');
  liveDb.run(global.__INIT_SQL__);
  exportedBuffer = Buffer.from(liveDb.export());
  makeBridge();
}

async function simulateClose() {
  // 模拟「关闭应用」：把 DB 关掉，保留 exportedBuffer
  if (liveDb) {
    liveDb.close();
    liveDb = null;
  }
}

async function simulateRestart() {
  // 模拟「重新启动」：从 exportedBuffer 重新装载 DB
  // 这是 sql.js 真实从磁盘加载 DB 文件的等价过程
  const SQL = global.__SQL__;
  liveDb = new SQL.Database(new Uint8Array(exportedBuffer));
  // 重启后必须重新启用外键（PRAGMA 是连接级的）
  liveDb.exec('PRAGMA foreign_keys = ON;');
  exportedBuffer = Buffer.from(liveDb.export()); // 维持最新的导出
  makeBridge();
}

afterEach(async () => {
  await simulateClose();
});

// ---------------------------------------------------------------------------
// 一些测试数据 helper
// ---------------------------------------------------------------------------
const itemA = { name: '枪机', spec: 'DS-2CD', unit: '台', quantity: 30, unit_price: 325, total_price: 9750 };
const itemB = { name: '支架', spec: 'DS-1212', unit: '个', quantity: 30, unit_price: 35, total_price: 1050 };

async function createContractWithItems() {
  const c = liveRun(
    'INSERT INTO contracts (name, contract_amount) VALUES (?, ?)',
    ['海怡英济项目', 10800]
  );
  const cid = c.lastInsertRowid;
  const a = liveRun(
    'INSERT INTO contract_items (contract_id, sort_order, category, name, spec, unit, quantity, unit_price, total_price) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [cid, 1, '监控', itemA.name, itemA.spec, itemA.unit, itemA.quantity, itemA.unit_price, itemA.total_price]
  );
  const b = liveRun(
    'INSERT INTO contract_items (contract_id, sort_order, category, name, spec, unit, quantity, unit_price, total_price) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [cid, 2, '监控', itemB.name, itemB.spec, itemB.unit, itemB.quantity, itemB.unit_price, itemB.total_price]
  );
  return { contractId: cid, itemIdA: a.lastInsertRowid, itemIdB: b.lastInsertRowid };
}

async function createShipment(contractId, itemId, qty, docNo = 'SH-001') {
  const s = liveRun(
    'INSERT INTO shipments (contract_id, record_date, doc_no, customer_confirmed, remark) VALUES (?, ?, ?, ?, ?)',
    [contractId, '2026-06-10', docNo, 0, '']
  );
  liveRun(
    'INSERT INTO shipment_items (shipment_id, item_id, quantity) VALUES (?, ?, ?)',
    [s.lastInsertRowid, itemId, qty]
  );
  return s.lastInsertRowid;
}

async function createInstallation(contractId, itemId, qty) {
  const i = liveRun(
    'INSERT INTO installations (contract_id, record_date, customer_confirmed, remark) VALUES (?, ?, ?, ?)',
    [contractId, '2026-06-12', 0, '']
  );
  liveRun(
    'INSERT INTO installation_items (installation_id, item_id, quantity, remark) VALUES (?, ?, ?, ?)',
    [i.lastInsertRowid, itemId, qty, '1号楼3层']
  );
  return i.lastInsertRowid;
}

async function createOutsourceOrder(contractId) {
  const o = liveRun(
    'INSERT INTO outsource_orders (contract_id, outsourcer, order_date, remark, total_amount) VALUES (?, ?, ?, ?, ?)',
    [contractId, '华润安装', '2026-06-15', '', 8500]
  );
  const oid = o.lastInsertRowid;
  liveRun(
    'INSERT INTO outsource_items (order_id, category, name, spec, unit, quantity, unit_price, total_price) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [oid, '设备安装费', '枪机安装调试', '', '台', 20, 400, 8000]
  );
  liveRun(
    'INSERT INTO outsource_items (order_id, category, name, spec, unit, quantity, unit_price, total_price) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [oid, '安装耗材费', '电源线', 'RVV2*1.5', '米', 100, 5, 500]
  );
  return oid;
}

// ===========================================================================
// 场景 12.1 — 数据持久化 - 重启保留
// ===========================================================================
describe('场景 12.1 - 数据持久化：重启后所有数据完整保留', () => {
  test('首次会话：合同+清单+发货+安装+外协全部写入', async () => {
    await startSession();
    const { contractId } = await createContractWithItems();
    await createShipment(contractId, 1, 30);
    await createInstallation(contractId, 1, 10);
    await createOutsourceOrder(contractId);

    // 立即查询首启会话语义下的 5 张表
    expect(liveQuery('SELECT * FROM contracts').length).toBe(1);
    expect(liveQuery('SELECT * FROM contract_items').length).toBe(2);
    expect(liveQuery('SELECT * FROM shipments').length).toBe(1);
    expect(liveQuery('SELECT * FROM shipment_items').length).toBe(1);
    expect(liveQuery('SELECT * FROM installations').length).toBe(1);
    expect(liveQuery('SELECT * FROM installation_items').length).toBe(1);
    expect(liveQuery('SELECT * FROM outsource_orders').length).toBe(1);
    expect(liveQuery('SELECT * FROM outsource_items').length).toBe(2);
  });

  test('「关闭 → 重启」后所有 9 张表的行数一致', async () => {
    await startSession();
    const { contractId } = await createContractWithItems();
    await createShipment(contractId, 1, 30);
    await createInstallation(contractId, 1, 10);
    await createOutsourceOrder(contractId);

    // 抓首启会话的快照
    const firstSnapshot = {
      contracts: liveQuery('SELECT * FROM contracts').length,
      contract_items: liveQuery('SELECT * FROM contract_items').length,
      shipments: liveQuery('SELECT * FROM shipments').length,
      shipment_items: liveQuery('SELECT * FROM shipment_items').length,
      installations: liveQuery('SELECT * FROM installations').length,
      installation_items: liveQuery('SELECT * FROM installation_items').length,
      outsource_orders: liveQuery('SELECT * FROM outsource_orders').length,
      outsource_items: liveQuery('SELECT * FROM outsource_items').length,
      db_version: liveQuery('SELECT * FROM db_version').length,
    };

    // 「关闭应用」
    await simulateClose();
    expect(liveDb).toBeNull();
    expect(exportedBuffer).toBeTruthy();
    expect(exportedBuffer.length).toBeGreaterThan(0);

    // 「重新启动 npm run start」
    await simulateRestart();
    expect(liveDb).toBeTruthy();

    // 重启后再次查询：行数必须一致
    const restartedSnapshot = {
      contracts: liveQuery('SELECT * FROM contracts').length,
      contract_items: liveQuery('SELECT * FROM contract_items').length,
      shipments: liveQuery('SELECT * FROM shipments').length,
      shipment_items: liveQuery('SELECT * FROM shipment_items').length,
      installations: liveQuery('SELECT * FROM installations').length,
      installation_items: liveQuery('SELECT * FROM installation_items').length,
      outsource_orders: liveQuery('SELECT * FROM outsource_orders').length,
      outsource_items: liveQuery('SELECT * FROM outsource_items').length,
      db_version: liveQuery('SELECT * FROM db_version').length,
    };

    expect(restartedSnapshot).toEqual(firstSnapshot);

    // 关键字段也必须完全一致
    const contracts = liveQuery('SELECT * FROM contracts');
    expect(contracts[0].name).toBe('海怡英济项目');
    expect(contracts[0].contract_amount).toBe(10800);

    const items = liveQuery('SELECT * FROM contract_items ORDER BY sort_order');
    expect(items[0].name).toBe('枪机');
    expect(items[0].total_price).toBe(9750);
    expect(items[1].name).toBe('支架');
    expect(items[1].total_price).toBe(1050);

    const shipments = liveQuery('SELECT * FROM shipments');
    expect(shipments[0].doc_no).toBe('SH-001');
    expect(shipments[0].record_date).toBe('2026-06-10');

    const install = liveQuery('SELECT * FROM installations');
    expect(install[0].record_date).toBe('2026-06-12');

    const outsource = liveQuery('SELECT * FROM outsource_orders');
    expect(outsource[0].outsourcer).toBe('华润安装');
    expect(outsource[0].total_amount).toBe(8500);
  });

  test('重启后 FK 级联仍然生效（cascade 关系保留）', async () => {
    await startSession();
    const { contractId, itemIdA } = await createContractWithItems();
    const shipId = await createShipment(contractId, itemIdA, 20);
    const instId = await createInstallation(contractId, itemIdA, 5);
    const outId = await createOutsourceOrder(contractId);

    // 关闭 → 重启
    await simulateClose();
    await simulateRestart();

    // 重启后删除合同，应级联删除所有子记录
    liveRun('DELETE FROM contracts WHERE id = ?', [contractId]);
    expect(liveQuery('SELECT * FROM contract_items').length).toBe(0);
    expect(liveQuery('SELECT * FROM shipments').length).toBe(0);
    expect(liveQuery('SELECT * FROM shipment_items').length).toBe(0);
    expect(liveQuery('SELECT * FROM installations').length).toBe(0);
    expect(liveQuery('SELECT * FROM installation_items').length).toBe(0);
    expect(liveQuery('SELECT * FROM outsource_orders').length).toBe(0);
    expect(liveQuery('SELECT * FROM outsource_items').length).toBe(0);

    // 引用校验
    expect(shipId).toBeGreaterThan(0);
    expect(instId).toBeGreaterThan(0);
    expect(outId).toBeGreaterThan(0);
  });
});

// ===========================================================================
// 场景 12.2 — 客户确认状态重启保持
// ===========================================================================
describe('场景 12.2 - 客户确认状态：重启后「已确认」标签仍在', () => {
  test('重启后 DB 中 customer_confirmed=1 的行仍为 1（0 不变 1）', async () => {
    await startSession();
    const { contractId, itemIdA, itemIdB } = await createContractWithItems();

    // 创建两张发货：1 张待确认、1 张已确认
    const sPending = await createShipment(contractId, itemIdA, 10, 'SH-001'); // customer_confirmed=0
    const sConfirmed = await createShipment(contractId, itemIdB, 20, 'SH-002'); // customer_confirmed=0
    liveRun('UPDATE shipments SET customer_confirmed = 1 WHERE id = ?', [sConfirmed]);

    // 创建两张安装：1 张待确认、1 张已确认
    const iPending = await createInstallation(contractId, itemIdA, 5); // customer_confirmed=0
    const iConfirmed = await createInstallation(contractId, itemIdB, 8); // customer_confirmed=0
    liveRun('UPDATE installations SET customer_confirmed = 1 WHERE id = ?', [iConfirmed]);

    // 关闭 → 重启
    await simulateClose();
    await simulateRestart();

    // 重启后状态字段必须一致
    const ships = liveQuery('SELECT * FROM shipments ORDER BY id');
    expect(ships.find(s => s.id === sPending).customer_confirmed).toBe(0);
    expect(ships.find(s => s.id === sConfirmed).customer_confirmed).toBe(1);

    const insts = liveQuery('SELECT * FROM installations ORDER BY id');
    expect(insts.find(i => i.id === iPending).customer_confirmed).toBe(0);
    expect(insts.find(i => i.id === iConfirmed).customer_confirmed).toBe(1);
  });

  test('重启后发货/安装 Tab 卡片仍显示「已确认」标签', async () => {
    // ---- 首次会话 ----
    await startSession();
    const { contractId, itemIdA, itemIdB } = await createContractWithItems();
    const sConfirmed = await createShipment(contractId, itemIdA, 10, 'SH-001');
    const sPending = await createShipment(contractId, itemIdB, 5, 'SH-002');
    liveRun('UPDATE shipments SET customer_confirmed = 1 WHERE id = ?', [sConfirmed]);

    const iConfirmed = await createInstallation(contractId, itemIdA, 6);
    const iPending = await createInstallation(contractId, itemIdB, 2);
    liveRun('UPDATE installations SET customer_confirmed = 1 WHERE id = ?', [iConfirmed]);

    // 关闭 → 重启
    await simulateClose();
    await simulateRestart();

    // ---- 重启后渲染 ShipmentsTab ----
    const items = liveQuery('SELECT * FROM contract_items');
    const { unmount } = render(
      <ShipmentsTab contractId={contractId} items={items} onDataChange={() => {}} />
    );

    // 等到两张发货卡都渲染
    await screen.findByText('SH-001');
    await screen.findByText('SH-002');

    // Task 7 后：卡片为摘要样式，PDF 上传按钮已移到 ShipmentDetailModal
    // 卡片本身只显示「已确认 / 待确认」tag
    const card1 = screen.getByText('SH-001').closest('.card');
    expect(card1).toBeTruthy();
    expect(within(card1).getByText('已确认')).toBeInTheDocument();
    expect(within(card1).queryByText('待确认')).toBeNull();
    // 卡片内不再有「上传 PDF 确认」按钮（移到模态框）
    expect(within(card1).queryByText(/上传 PDF 确认/)).toBeNull();

    const card2 = screen.getByText('SH-002').closest('.card');
    expect(card2).toBeTruthy();
    expect(within(card2).getByText('待确认')).toBeInTheDocument();
    // 卡片内也不再有按钮（移到模态框）
    expect(within(card2).queryByText(/上传 PDF 确认/)).toBeNull();

    // 点击待确认卡片 → 打开模态框 → 模态框内不再有「📋 上传 PDF 确认」按钮
    // （确认单上传已收敛到「发货验收上传」工作台）
    fireEvent.click(card2);
    await screen.findByText(/发货详情/);
    const modalContent = document.querySelector('.modal-content');
    expect(modalContent).toBeTruthy();
    expect(within(modalContent).queryByText(/上传 PDF 确认/)).toBeNull();
    // 关闭模态框（仅 ✕ 可关闭）
    fireEvent.click(within(modalContent).getByRole('button', { name: '✕' }));

    // 点击已确认卡片 → 打开模态框 → 关键断言：模态框能正常打开，
    // 「已确认」标签仍存在 —— 由前面 card1 断言保证
    fireEvent.click(card1);
    await screen.findByText(/发货详情/);
    const modalContent1 = document.querySelector('.modal-content');
    expect(modalContent1).toBeTruthy();
    expect(within(modalContent1).queryByText(/上传 PDF 确认/)).toBeNull();
    // 模态框标题含有正确的日期+单号
    expect(modalContent1.textContent).toContain('SH-001');
    fireEvent.click(within(modalContent1).getByRole('button', { name: '✕' }));

    unmount();

    // ---- 重启后渲染 InstallationsTab ----
    const { unmount: unmount2 } = render(
      <InstallationsTab contractId={contractId} items={items} onDataChange={() => {}} />
    );

    // 等待加载完成
    await waitFor(() => {
      const allConfirmed = screen.getAllByText('已确认');
      const allPending = screen.getAllByText('待确认');
      expect(allConfirmed.length).toBeGreaterThanOrEqual(1);
      expect(allPending.length).toBeGreaterThanOrEqual(1);
    });

    // InstallationsTab 现已对齐 ShipmentsTab：卡片只显示摘要+tag，操作按钮在详情弹窗
    // 卡片上不再有「客户确认并上传PDF」按钮
    const allConfirmed = screen.getAllByText('已确认');
    let foundConfirmedCard = false;
    allConfirmed.forEach((tag) => {
      const card = tag.closest('.card');
      if (card) {
        if (!within(card).queryByText(/客户确认并上传PDF/)) {
          foundConfirmedCard = true;
        }
      }
    });
    expect(foundConfirmedCard).toBe(true);

    const allPending = screen.getAllByText('待确认');
    let pendingCardEl = null;
    allPending.forEach((tag) => {
      const card = tag.closest('.card');
      if (card) {
        if (!within(card).queryByText(/客户确认并上传PDF/)) {
          pendingCardEl = card;
        }
      }
    });
    expect(pendingCardEl).toBeTruthy();

    // 点击待确认卡片 → 打开详情弹窗 → 弹窗内不再有「📋 上传 PDF 确认」按钮
    // （确认单上传已收敛到「安装验收上传」工作台；重启后状态标签仍在，已由上面的断言保证）
    fireEvent.click(pendingCardEl);
    await screen.findByText(/安装详情/);
    const instModalContent = document.querySelector('.modal-content');
    expect(instModalContent).toBeTruthy();
    expect(within(instModalContent).queryByText(/上传 PDF 确认/)).toBeNull();
    expect(within(instModalContent).getByText(/图片库/)).toBeInTheDocument();

    unmount2();
  });

  test('重启后调用 UPDATE customer_confirmed = 1 仍然能正常工作（写路径未坏）', async () => {
    await startSession();
    const { contractId, itemIdA } = await createContractWithItems();
    const sPending = await createShipment(contractId, itemIdA, 12); // 待确认

    await simulateClose();
    await simulateRestart();

    // 重启后做一次确认
    liveRun('UPDATE shipments SET customer_confirmed = 1 WHERE id = ?', [sPending]);
    const s = liveQuery('SELECT * FROM shipments WHERE id = ?', [sPending]);
    expect(s[0].customer_confirmed).toBe(1);

    // 再关一次 → 再重启 → 仍然为 1
    await simulateClose();
    await simulateRestart();
    const s2 = liveQuery('SELECT * FROM shipments WHERE id = ?', [sPending]);
    expect(s2[0].customer_confirmed).toBe(1);
  });
});
