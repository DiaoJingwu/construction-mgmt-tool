/**
 * @jest-environment jsdom
 *
 * 测试场景 11.1 + 11.2 + 11.4
 *  - 11.1 连续录入后立即刷新 - 子项渲染（F-6，M-12 补充）
 *  - 11.2 切 Tab 后回看 - 已发货列更新（F-6 / M-9 联动）
 *  - 11.4 列表内部切换联动（M-9）
 *
 * 三个场景共用同一份 mock 数据准备：合同下有清单项"批量A"，通过切 Tab 触发 onDataChange，
 * 验证"已发货"列在切回清单 Tab 后仍能正确显示累计数量；并验证 11.1 连续新增 3 条子项的最终一致性。
 */
import React from 'react';
import ModuleNav from '../../jest-module-nav';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ContractDetail from '../../renderer/pages/ContractDetail';

// ===========================================================================
// 通用 mock 工具
// ===========================================================================

// 数据库里"真实"状态 - 用 in-memory 对象模拟
// 模拟 sql.js 的简单表：contract_items, shipments, shipment_items
const dbState = {
  contracts: [
    { id: 1, name: '测试合同A', contract_amount: 0, status: '进行中', created_at: '2026-06-22' },
  ],
  contract_items: [],
  shipments: [],
  shipment_items: [],
};

// 序号生成器（自增 id）
let nextItemId = 100;
let nextShipmentId = 500;
let nextShipmentItemId = 900;

// 重置数据库到初始状态
function resetDbState() {
  dbState.contracts = [
    { id: 1, name: '测试合同A', contract_amount: 0, status: '进行中', created_at: '2026-06-22' },
  ];
  dbState.contract_items = [];
  dbState.shipments = [];
  dbState.shipment_items = [];
  nextItemId = 100;
  nextShipmentId = 500;
  nextShipmentItemId = 900;
}

// SQL 解析辅助：从"SELECT * FROM contracts WHERE id = ?"取出 ? 对应的实际参数
function paramToValue(p) {
  return Array.isArray(p) ? p[0] : p;
}

// 把 query handler 包装好
function makeQueryHandler() {
  return (sql, params) => {
    const p0 = paramToValue(params);

    if (/SELECT \* FROM contracts WHERE id = \?/i.test(sql)) {
      return dbState.contracts.filter(c => c.id === p0);
    }
    if (/SELECT \* FROM contract_items WHERE contract_id = \?/i.test(sql)) {
      return dbState.contract_items
        .filter(i => i.contract_id === p0)
        .sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0) || a.id - b.id);
    }
    if (/shipment_items si JOIN shipments s ON si\.shipment_id = s\.id/i.test(sql)
        && /GROUP BY si\.item_id/i.test(sql)) {
      // 聚合：每 item_id 求和
      const cid = p0;
      const result = {};
      dbState.shipment_items.forEach(si => {
        const ship = dbState.shipments.find(s => s.id === si.shipment_id);
        if (!ship || ship.contract_id !== cid) return;
        result[si.item_id] = (result[si.item_id] || 0) + si.quantity;
      });
      return Object.keys(result).map(k => ({ item_id: Number(k), total: result[k] }));
    }
    if (/installation_items ii JOIN installations/i.test(sql)) {
      return [];
    }
    if (/SELECT \* FROM shipments WHERE contract_id = \?/i.test(sql)) {
      const cid = p0;
      return dbState.shipments
        .filter(s => s.contract_id === cid)
        .sort((a, b) => (b.record_date || '').localeCompare(a.record_date || '')
                       || (b.created_at || '').localeCompare(a.created_at || ''));
    }
    if (/SELECT \* FROM shipment_items si\s*JOIN contract_items ci/i.test(sql)
        || /SELECT si\.\*, ci\.name, ci\.spec, ci\.unit FROM shipment_items/i.test(sql)
        || /FROM shipment_items si\s*JOIN shipments s ON si\.shipment_id = s\.id/i.test(sql)) {
      const sid = p0;
      return dbState.shipment_items
        .filter(si => si.shipment_id === sid)
        .map(si => {
          const ci = dbState.contract_items.find(c => c.id === si.item_id) || {};
          // 计算累计已发 (cumulative across all shipments for this contract)
          const cid = (dbState.shipments.find(s => s.id === sid) || {}).contract_id;
          const cumulative = dbState.shipment_items
            .filter(x => {
              const sh = dbState.shipments.find(s => s.id === x.shipment_id);
              return sh && sh.contract_id === cid && x.item_id === si.item_id;
            })
            .reduce((acc, x) => acc + (x.quantity || 0), 0);
          return { ...si, name: ci.name, spec: ci.spec, unit: ci.unit, contract_qty: ci.quantity, cumulative };
        });
    }
    if (/SUM\(total_price\) as total FROM contract_items/i.test(sql)) {
      const cid = p0;
      const sum = dbState.contract_items
        .filter(i => i.contract_id === cid)
        .reduce((acc, i) => acc + (i.total_price || 0), 0);
      return [{ total: sum }];
    }
    return [];
  };
}

// run handler：处理 INSERT/UPDATE/DELETE
function makeRunHandler() {
  return (sql, params) => {
    const p0 = paramToValue(params);

    if (/INSERT INTO contract_items/i.test(sql)) {
      // [contract_id, sort_order, category, name, spec, unit, quantity, unit_price, total_price, is_supplement, remark]
      const id = nextItemId++;
      const item = {
        id,
        contract_id: params[0],
        sort_order: params[1],
        category: params[2],
        name: params[3],
        spec: params[4],
        unit: params[5],
        quantity: params[6],
        unit_price: params[7],
        total_price: params[8],
        is_supplement: params[9],
        remark: params[10],
      };
      dbState.contract_items.push(item);
      return { changes: 1, lastInsertRowid: id };
    }
    if (/UPDATE contract_items/i.test(sql)) {
      const id = params[9];
      const idx = dbState.contract_items.findIndex(i => i.id === id);
      if (idx >= 0) {
        dbState.contract_items[idx] = {
          ...dbState.contract_items[idx],
          category: params[0],
          name: params[1],
          spec: params[2],
          unit: params[3],
          quantity: params[4],
          unit_price: params[5],
          total_price: params[6],
          remark: params[7],
          is_supplement: params[8],
        };
      }
      return { changes: 1, lastInsertRowid: id };
    }
    if (/DELETE FROM contract_items WHERE id = \?/i.test(sql)) {
      const id = p0;
      const before = dbState.contract_items.length;
      dbState.contract_items = dbState.contract_items.filter(i => i.id !== id);
      return { changes: before - dbState.contract_items.length, lastInsertRowid: id };
    }
    if (/UPDATE contracts SET contract_amount/i.test(sql)) {
      const cid = params[1];
      const total = params[0];
      const c = dbState.contracts.find(c => c.id === cid);
      if (c) c.contract_amount = total;
      return { changes: 1, lastInsertRowid: cid };
    }
    if (/INSERT INTO shipments/i.test(sql)) {
      const id = nextShipmentId++;
      dbState.shipments.push({
        id,
        contract_id: params[0],
        record_date: params[1],
        remark: params[2],
        customer_confirmed: 0,
      });
      return { changes: 1, lastInsertRowid: id };
    }
    if (/INSERT INTO shipment_items/i.test(sql)) {
      const id = nextShipmentItemId++;
      dbState.shipment_items.push({
        id,
        shipment_id: params[0],
        item_id: params[1],
        quantity: params[2],
      });
      return { changes: 1, lastInsertRowid: id };
    }
    if (/DELETE FROM shipments WHERE id = \?/i.test(sql)) {
      const id = p0;
      dbState.shipments = dbState.shipments.filter(s => s.id !== id);
      dbState.shipment_items = dbState.shipment_items.filter(si => si.shipment_id !== id);
      return { changes: 1, lastInsertRowid: id };
    }
    if (/UPDATE shipments SET customer_confirmed/i.test(sql)) {
      const id = p0;
      const s = dbState.shipments.find(s => s.id === id);
      if (s) s.customer_confirmed = 1;
      return { changes: 1, lastInsertRowid: id };
    }
    return { changes: 0, lastInsertRowid: 0 };
  };
}

// ===========================================================================
// 渲染辅助
// ===========================================================================

function renderContractDetail(contractId = '1') {
  return render(
    <MemoryRouter initialEntries={[`/contract/${contractId}`]}>
      <ModuleNav />
      <Routes>
        <Route path="/contract/:id" element={<ContractDetail />} />
      </Routes>
    </MemoryRouter>
  );
}

// ===========================================================================
// 11.1 连续录入后立即刷新 - 子项渲染
// ===========================================================================
describe('场景 11.1：连续录入后立即刷新 - 子项渲染', () => {
  beforeEach(() => {
    resetDbState();
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
    window.api.db.query.mockImplementation(makeQueryHandler());
    window.api.db.run.mockImplementation(makeRunHandler());
    window.confirm = jest.fn(() => true);
    window.alert = jest.fn();
  });

  afterEach(() => cleanup());

  test('11.1.1 连续点 3 次「新增清单项」后, DB 终有 3 条记录, UI 显示 3 行', async () => {
    renderContractDetail('1');

    // 等待合同加载完
    expect(await screen.findByText('新增清单项')).toBeInTheDocument();

    // 空状态文案
    expect(await screen.findByText(/暂无清单项/)).toBeInTheDocument();

    // 模拟连续 3 次"打开弹窗 → 填名称 → 保存"
    const itemNames = ['批量A', '批量B', '批量C'];
    for (const name of itemNames) {
      // 1) 点 "新增清单项" 打开弹窗（取第一个匹配）
      const addBtns = await screen.findAllByText(/^新增清单项$/);
      fireEvent.click(addBtns[0]);

      // 2) 设备名称输入框
      const nameInput = await screen.findByPlaceholderText(/请输入设备名称/);
      fireEvent.change(nameInput, { target: { value: name } });

      // 3) 数量 + 单价 默认就是 1/1（form 初始值 0/0 的话需要改；handleSaveItem 用 form.quantity * form.unit_price）
      //    我们强制设为 1 / 1
      const inputs = document.querySelectorAll('.modal-content input[type="number"]');
      // inputs: [quantity, unit_price, total_price(disabled)]
      fireEvent.change(inputs[0], { target: { value: '1' } });
      fireEvent.change(inputs[1], { target: { value: '1' } });

      // 4) 点 "保存"
      fireEvent.click(screen.getByRole('button', { name: /^保存$/ }));

      // 5) 等待弹窗消失
      await waitFor(() => {
        expect(screen.queryByPlaceholderText(/请输入设备名称/)).not.toBeInTheDocument();
      });
    }

    // 验证 1：DB 中确有 3 条记录
    expect(dbState.contract_items.length).toBe(3);
    expect(dbState.contract_items.map(i => i.name).sort()).toEqual(['批量A', '批量B', '批量C']);
    expect(dbState.contract_items.every(i => i.quantity === 1 && i.unit_price === 1 && i.total_price === 1)).toBe(true);

    // 验证 2：合同金额 = 3
    expect(dbState.contracts[0].contract_amount).toBe(3);

    // 验证 3：UI 列表最终显示 3 行
    await waitFor(() => {
      expect(screen.getByText('批量A')).toBeInTheDocument();
      expect(screen.getByText('批量B')).toBeInTheDocument();
      expect(screen.getByText('批量C')).toBeInTheDocument();
    });

    // 验证 4：表格中有 3 个"批量*"行（用 sort_order 列定位）
    const rows = document.querySelectorAll('tbody tr');
    // 列表中可能有 1 个表头行在 thead 中，tbody 应恰好 3 行
    expect(rows.length).toBe(3);

    // 验证 5：合计行合同金额 = 3（formatCurrency(3) = '3'）
    //      表格 tfoot 中"总价"列显示 contract.contract_amount
    const tfoot = document.querySelector('tfoot');
    expect(tfoot).toBeTruthy();
    // 期望 tfoot 中能找到 3（既可能是"3"也可能是"1+1+1"——我们 mock 单价 1 数量 1 故 total_price 都是 1，合计 3）
    // 关键：没有 0 / NaN / undefined
    expect(tfoot.textContent).not.toMatch(/NaN/);
    expect(tfoot.textContent).toMatch(/3/);
  });

  test('11.1.2 模拟"重启"后 reload, 三条记录依然存在', async () => {
    // 第一阶段：连续录入 3 条
    const { unmount } = renderContractDetail('1');
    expect(await screen.findByText('新增清单项')).toBeInTheDocument();

    for (const name of ['批量A', '批量B', '批量C']) {
      const addBtns = await screen.findAllByText(/^新增清单项$/);
      fireEvent.click(addBtns[0]);
      const nameInput = await screen.findByPlaceholderText(/请输入设备名称/);
      fireEvent.change(nameInput, { target: { value: name } });
      const inputs = document.querySelectorAll('.modal-content input[type="number"]');
      fireEvent.change(inputs[0], { target: { value: '1' } });
      fireEvent.change(inputs[1], { target: { value: '1' } });
      fireEvent.click(screen.getByRole('button', { name: /^保存$/ }));
      await waitFor(() => {
        expect(screen.queryByPlaceholderText(/请输入设备名称/)).not.toBeInTheDocument();
      });
    }

    expect(dbState.contract_items.length).toBe(3);

    // 模拟"关闭应用"：卸载组件
    unmount();

    // 模拟"重启 + 进入该合同清单 Tab"
    //    DB 状态在 dbState 中保留（jsdom 不重启就一直在），直接重新渲染即可
    renderContractDetail('1');

    // 等待合同加载
    expect(await screen.findByText('新增清单项')).toBeInTheDocument();

    // 重新加载后应看到 3 条记录
    await waitFor(() => {
      expect(screen.getByText('批量A')).toBeInTheDocument();
      expect(screen.getByText('批量B')).toBeInTheDocument();
      expect(screen.getByText('批量C')).toBeInTheDocument();
    });

    const rows = document.querySelectorAll('tbody tr');
    expect(rows.length).toBe(3);

    // 合同金额仍为 3（持久化）
    expect(dbState.contracts[0].contract_amount).toBe(3);
  });
});

// ===========================================================================
// 11.2 切 Tab 后回看 - 已发货列更新
// ===========================================================================
describe('场景 11.2：切 Tab 后回看 - 已发货列更新', () => {
  beforeEach(() => {
    resetDbState();
    // 预先存在一个清单项"设备A"
    dbState.contract_items.push({
      id: 200, contract_id: 1, sort_order: 1, category: '监控', name: '设备A',
      spec: 'DS-X1', unit: '台', quantity: 50, unit_price: 100, total_price: 5000,
      is_supplement: 0, remark: '',
    });
    dbState.contracts[0].contract_amount = 5000;

    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
    window.api.db.query.mockImplementation(makeQueryHandler());
    window.api.db.run.mockImplementation(makeRunHandler());
    window.confirm = jest.fn(() => true);
    window.alert = jest.fn();
  });

  afterEach(() => cleanup());

  test('11.2.1 发货后切回"合同清单"Tab, 设备A 已发货列显示 10', async () => {
    renderContractDetail('1');

    // 等待合同加载完且清单 Tab 上能看见"设备A"
    expect(await screen.findByText('设备A')).toBeInTheDocument();

    // 切到"发货记录"Tab
    fireEvent.click(screen.getByText('发货记录'));

    // 等待发货 Tab 加载
    await waitFor(() => {
      expect(screen.getByText(/暂无发货记录/)).toBeInTheDocument();
    });

    // 点 "记录发货" 打开模态框
    fireEvent.click(screen.getByRole('button', { name: /记录发货/ }));

    // 等待模态框（发货录入）
    expect(await screen.findByText('发货录入')).toBeInTheDocument();

    // 点 "从合同清单选择" 把设备A 加进 formLines
    fireEvent.click(screen.getByText('从合同清单选择'));

    // 弹"选择合同清单项"模态框 → 点确定（回到发货录入，且 formLines 中有设备A）
    await waitFor(() => {
      expect(screen.getByText('选择合同清单项')).toBeInTheDocument();
    });
    // 默认未勾选：手动勾选设备A
    const selectorModal = screen.getByText('选择合同清单项').closest('.modal-content');
    const sels = selectorModal.querySelectorAll('input[type="checkbox"]');
    if (sels.length > 0) fireEvent.click(sels[0]);
    fireEvent.click(screen.getByRole('button', { name: /^确定$/ }));

    // 此时回到发货录入模态框，formLines 应当有"设备A"
    // 在发货录入模态框中找到 数量 输入框 (type=number)
    await waitFor(() => {
      const modalContents = document.querySelectorAll('.modal-content');
      // 找到含"设备A"的模态框（发货录入）
      const shipModal = Array.from(modalContents).find(m => m.textContent.includes('设备A'));
      expect(shipModal).toBeTruthy();
    });
    // 找到 数量 输入框（最后一个 modal-content 内的 number input）
    const modalContents = document.querySelectorAll('.modal-content');
    const shipModal = Array.from(modalContents).find(m => m.textContent.includes('设备A'));
    const qtyInput = shipModal.querySelector('input[type="number"]');
    fireEvent.change(qtyInput, { target: { value: '10' } });

    // 点 "保存"（发货录入模态框的保存）
    const saveBtns = shipModal.querySelectorAll('button');
    const saveBtn = Array.from(saveBtns).find(b => b.textContent.trim() === '保存');
    fireEvent.click(saveBtn);

    // 等待发货保存完成：DB 中应有 1 条 shipment + 1 条 shipment_item
    await waitFor(() => {
      expect(dbState.shipments.length).toBe(1);
      expect(dbState.shipment_items.length).toBe(1);
      expect(dbState.shipment_items[0].quantity).toBe(10);
    });

    // 切到"合同清单"Tab
    fireEvent.click(screen.getByText('合同清单'));

    // 等待清单渲染
    await waitFor(() => {
      expect(screen.getByText('设备A')).toBeInTheDocument();
    });

    // 设备A 的"已发货"列应显示 10
    //   在"设备A"行中，已发货单元格是第 10 个 <td>（复选框,序号,分类,设备名,规格,单位,合同数量,单价,总价,已发货,已安装,操作）
    //   简化做法：找到行后读 <td>[9]
    const rows = document.querySelectorAll('tbody tr');
    const rowA = Array.from(rows).find(r => r.textContent.includes('设备A'));
    expect(rowA).toBeTruthy();
    const tds = rowA.querySelectorAll('td');
    // index 9 = 已发货
    const shippedCell = tds[9];
    expect(shippedCell).toBeTruthy();
    expect(shippedCell.textContent.trim()).toBe('10');
  });

  test('11.2.2 多次往返切 Tab, "已发货"始终显示 10（不出现 0 或 NaN）', async () => {
    renderContractDetail('1');
    expect(await screen.findByText('设备A')).toBeInTheDocument();

    // 1) 切到发货 Tab
    fireEvent.click(screen.getByText('发货记录'));
    await waitFor(() => expect(screen.getByText(/暂无发货记录/)).toBeInTheDocument());

    // 2) 录入发货 10
    fireEvent.click(screen.getByRole('button', { name: /记录发货/ }));
    expect(await screen.findByText('发货录入')).toBeInTheDocument();
    fireEvent.click(screen.getByText('从合同清单选择'));
    await waitFor(() => expect(screen.getByText('选择合同清单项')).toBeInTheDocument());
    // 默认未勾选：手动勾选第一个（设备A）
    const selectorModal = screen.getByText('选择合同清单项').closest('.modal-content');
    const sels = selectorModal.querySelectorAll('input[type="checkbox"]');
    if (sels.length > 0) fireEvent.click(sels[0]);
    fireEvent.click(screen.getByRole('button', { name: /^确定$/ }));

    await waitFor(() => {
      const m = Array.from(document.querySelectorAll('.modal-content')).find(m => m.textContent.includes('设备A'));
      expect(m).toBeTruthy();
    });
    const m = Array.from(document.querySelectorAll('.modal-content')).find(m => m.textContent.includes('设备A'));
    const qtyInput = m.querySelector('input[type="number"]');
    fireEvent.change(qtyInput, { target: { value: '10' } });
    const saveBtn = Array.from(m.querySelectorAll('button')).find(b => b.textContent.trim() === '保存');
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(dbState.shipment_items.length).toBe(1);
    });

    // 3) 第一次往返：合同清单 → 发货记录 → 合同清单
    fireEvent.click(screen.getByText('合同清单'));
    await waitFor(() => expect(screen.getByText('设备A')).toBeInTheDocument());
    let rowA = Array.from(document.querySelectorAll('tbody tr')).find(r => r.textContent.includes('设备A'));
    expect(rowA.querySelectorAll('td')[9].textContent.trim()).toBe('10');

    fireEvent.click(screen.getByText('发货记录'));
    await waitFor(() => expect(screen.getByText(/2026/)).toBeInTheDocument()); // 发货卡片显示日期

    fireEvent.click(screen.getByText('合同清单'));
    await waitFor(() => expect(screen.getByText('设备A')).toBeInTheDocument());
    rowA = Array.from(document.querySelectorAll('tbody tr')).find(r => r.textContent.includes('设备A'));
    const cell1 = rowA.querySelectorAll('td')[9].textContent.trim();
    expect(cell1).toBe('10');
    expect(cell1).not.toMatch(/NaN/);
    expect(cell1).not.toBe('0');
    expect(cell1).not.toBe('-');

    // 4) 第二次往返
    fireEvent.click(screen.getByText('发货记录'));
    await waitFor(() => expect(screen.getByText(/2026/)).toBeInTheDocument());

    fireEvent.click(screen.getByText('合同清单'));
    await waitFor(() => expect(screen.getByText('设备A')).toBeInTheDocument());
    rowA = Array.from(document.querySelectorAll('tbody tr')).find(r => r.textContent.includes('设备A'));
    const cell2 = rowA.querySelectorAll('td')[9].textContent.trim();
    expect(cell2).toBe('10');
    expect(cell2).not.toMatch(/NaN/);
  });
});

// ===========================================================================
// 11.4 列表内部切换联动
// ===========================================================================
describe('场景 11.4：列表内部切换联动', () => {
  beforeEach(() => {
    resetDbState();
    dbState.contract_items.push({
      id: 300, contract_id: 1, sort_order: 1, category: '监控', name: '枪机X',
      spec: 'DS-2CD', unit: '台', quantity: 20, unit_price: 200, total_price: 4000,
      is_supplement: 0, remark: '',
    });
    dbState.contracts[0].contract_amount = 4000;

    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
    window.api.db.query.mockImplementation(makeQueryHandler());
    window.api.db.run.mockImplementation(makeRunHandler());
    window.confirm = jest.fn(() => true);
    window.alert = jest.fn();
  });

  afterEach(() => cleanup());

  test('11.4.1 发货录入后, 切回清单 Tab → 切回发货 Tab → 再切回清单 Tab, 数量一致', async () => {
    renderContractDetail('1');
    expect(await screen.findByText('枪机X')).toBeInTheDocument();

    // 1) 录入发货 5
    fireEvent.click(screen.getByText('发货记录'));
    await waitFor(() => expect(screen.getByText(/暂无发货记录/)).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /记录发货/ }));
    expect(await screen.findByText('发货录入')).toBeInTheDocument();
    fireEvent.click(screen.getByText('从合同清单选择'));
    await waitFor(() => expect(screen.getByText('选择合同清单项')).toBeInTheDocument());
    // 默认未勾选：手动勾选第一个（设备A）
    const selectorModal = screen.getByText('选择合同清单项').closest('.modal-content');
    const sels = selectorModal.querySelectorAll('input[type="checkbox"]');
    if (sels.length > 0) fireEvent.click(sels[0]);
    fireEvent.click(screen.getByRole('button', { name: /^确定$/ }));

    await waitFor(() => {
      const m = Array.from(document.querySelectorAll('.modal-content')).find(m => m.textContent.includes('枪机X'));
      expect(m).toBeTruthy();
    });
    let m = Array.from(document.querySelectorAll('.modal-content')).find(m => m.textContent.includes('枪机X'));
    fireEvent.change(m.querySelector('input[type="number"]'), { target: { value: '5' } });
    const saveBtn = Array.from(m.querySelectorAll('button')).find(b => b.textContent.trim() === '保存');
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(dbState.shipment_items.length).toBe(1);
      expect(dbState.shipment_items[0].quantity).toBe(5);
    });

    // 2) 切到清单 Tab → 验证"已发货"= 5
    fireEvent.click(screen.getByText('合同清单'));
    await waitFor(() => expect(screen.getByText('枪机X')).toBeInTheDocument());
    let rowX = Array.from(document.querySelectorAll('tbody tr')).find(r => r.textContent.includes('枪机X'));
    expect(rowX.querySelectorAll('td')[9].textContent.trim()).toBe('5');

    // 3) 切回发货 Tab → 摘要卡片渲染，显示 "N 项 · 共 M 件"
    fireEvent.click(screen.getByText('发货记录'));
    await waitFor(() => {
      // 卡片内容里含"枪机X"和"5"（以表格形式展示）
      const card = document.querySelector('.record-table tbody tr');
      expect(card).toBeTruthy();
      // 卡片显示设备名称和数量
      expect(card.textContent).toMatch(/枪机X/);
      expect(card.textContent).toMatch(/×5/);
    });

    // 验证：点击卡片可打开模态框，内嵌 5 列表格显示发货明细
    const card = document.querySelector('.record-table tbody tr');
    fireEvent.click(card);
    await screen.findByText(/发货详情/);
    // 模态框内的明细表包含"枪机X"和"5"
    await waitFor(() => {
      const modalContent = document.querySelector('.modal-content');
      expect(modalContent).toBeTruthy();
      expect(modalContent.textContent).toContain('枪机X');
      expect(modalContent.textContent).toContain('累计已发');
      expect(modalContent.textContent).toContain('5');
    });
    // 关闭模态框以避免影响后续断言（遮罩点击不再生效，改用 ✕ 关闭按钮）
    const modalCloseBtn = document.querySelector('.modal-close');
    if (modalCloseBtn) fireEvent.click(modalCloseBtn);

    // 4) 再切回清单 Tab → 仍显示 5
    fireEvent.click(screen.getByText('合同清单'));
    await waitFor(() => expect(screen.getByText('枪机X')).toBeInTheDocument());
    rowX = Array.from(document.querySelectorAll('tbody tr')).find(r => r.textContent.includes('枪机X'));
    expect(rowX.querySelectorAll('td')[9].textContent.trim()).toBe('5');
  });
});
