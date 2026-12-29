/**
 * @jest-environment jsdom
 *
 * 测试场景 3.9 序号与排序 + 3.10 已发货/已安装列
 *
 * 来源：docs/测试场景与成功标准.md 222-232 行
 *
 * 场景 3.9:
 *   操作：连续新增 5 项，然后删除中间第 3 项
 *   预期：序号按当前行索引显示（sort_order || idx+1），删除中间项后剩余 4 项序号为 1/2/3/4
 *   成功判据：序号不重复；删除中间项后序号连续（S-2）
 *
 * 场景 3.10:
 *   操作：添加清单项，发货 30，安装 10
 *   预期：表格「已发货」列显示 30，「已安装」列显示 10（无则显示「-」）
 *   成功判据：数字正确，无数据显示「-」
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ContractDetail from '../../renderer/pages/ContractDetail';

function renderContractDetail(contractId = '1') {
  return render(
    <MemoryRouter initialEntries={[`/contract/${contractId}`]}>
      <Routes>
        <Route path="/contract/:id" element={<ContractDetail />} />
      </Routes>
    </MemoryRouter>
  );
}

const mockContract = { id: 1, name: '测试项目3.9+3.10', contract_amount: 5000, status: '进行中' };

// 场景 3.9 / 3.10 共用：5 个清单项
const initialFiveItems = [
  { id: 101, contract_id: 1, sort_order: 1, category: '暖通', name: '设备A', spec: 'A-1', unit: '台', quantity: 10, unit_price: 100, total_price: 1000, is_supplement: 0, remark: '' },
  { id: 102, contract_id: 1, sort_order: 2, category: '暖通', name: '设备B', spec: 'B-1', unit: '台', quantity: 10, unit_price: 100, total_price: 1000, is_supplement: 0, remark: '' },
  { id: 103, contract_id: 1, sort_order: 3, category: '暖通', name: '设备C', spec: 'C-1', unit: '台', quantity: 10, unit_price: 100, total_price: 1000, is_supplement: 0, remark: '' },
  { id: 104, contract_id: 1, sort_order: 4, category: '暖通', name: '设备D', spec: 'D-1', unit: '台', quantity: 10, unit_price: 100, total_price: 1000, is_supplement: 0, remark: '' },
  { id: 105, contract_id: 1, sort_order: 5, category: '暖通', name: '设备E', spec: 'E-1', unit: '台', quantity: 10, unit_price: 100, total_price: 1000, is_supplement: 0, remark: '' },
];

// 删除第 3 项（id=103）后，修复后剩余 4 项的 sort_order 应当被重排为 1,2,3,4（连续）
const itemsAfterDelete = [
  { id: 101, contract_id: 1, sort_order: 1, category: '暖通', name: '设备A', spec: 'A-1', unit: '台', quantity: 10, unit_price: 100, total_price: 1000, is_supplement: 0, remark: '' },
  { id: 102, contract_id: 1, sort_order: 2, category: '暖通', name: '设备B', spec: 'B-1', unit: '台', quantity: 10, unit_price: 100, total_price: 1000, is_supplement: 0, remark: '' },
  { id: 104, contract_id: 1, sort_order: 3, category: '暖通', name: '设备D', spec: 'D-1', unit: '台', quantity: 10, unit_price: 100, total_price: 1000, is_supplement: 0, remark: '' },
  { id: 105, contract_id: 1, sort_order: 4, category: '暖通', name: '设备E', spec: 'E-1', unit: '台', quantity: 10, unit_price: 100, total_price: 1000, is_supplement: 0, remark: '' },
];

// 场景 3.10 专用：单个清单项
const singleItem3_10 = [
  { id: 201, contract_id: 1, sort_order: 1, category: '电气', name: '配电箱', spec: 'PB-1', unit: '台', quantity: 50, unit_price: 200, total_price: 10000, is_supplement: 0, remark: '' },
];

// 场景 3.10 发货 30、安装 10
const shipped30 = [{ item_id: 201, total: 30 }];
const installed10 = [{ item_id: 201, total: 10 }];

describe('场景 3.9: 序号与排序', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('SELECT * FROM contracts')) return [mockContract];
      if (sql.includes('SELECT * FROM contract_items')) return initialFiveItems;
      if (sql.includes('shipment_items')) return [];
      if (sql.includes('installation_items')) return [];
      if (sql.includes('SUM(total_price)')) return [{ total: 5000 }];
      return [];
    });
  });

  test('连续新增 5 项后，5 个清单项的序号显示为 1/2/3/4/5（sort_order 1-5）', async () => {
    renderContractDetail();

    // 等待表格渲染
    expect(await screen.findByText('设备A')).toBeInTheDocument();
    expect(screen.getByText('设备B')).toBeInTheDocument();
    expect(screen.getByText('设备C')).toBeInTheDocument();
    expect(screen.getByText('设备D')).toBeInTheDocument();
    expect(screen.getByText('设备E')).toBeInTheDocument();

    // 找到表格，校验所有 <tr> 内的 序号 cell = item.sort_order
    const rows = screen.getAllByRole('row');
    // rows[0] = header, rows[1..5] = items
    const itemRows = rows.slice(1, 6);
    const expected = [
      { name: '设备A', sortOrder: 1 },
      { name: '设备B', sortOrder: 2 },
      { name: '设备C', sortOrder: 3 },
      { name: '设备D', sortOrder: 4 },
      { name: '设备E', sortOrder: 5 },
    ];
    itemRows.forEach((row, idx) => {
      const cells = within(row).getAllByRole('cell');
      // 序号 cell = cells[1]（cells[0] 为复选框列）
      expect(within(cells[1]).getByText(String(expected[idx].sortOrder))).toBeInTheDocument();
    });
  });

  test('删除中间第 3 项后，剩余 4 项序号连续显示为 1/2/3/4', async () => {
    // 让 SELECT contract_items 第一次返回 5 项，第二次（删除后再 loadData）返回 4 项
    let callCount = 0;
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('SELECT * FROM contracts')) return [mockContract];
      if (sql.includes('SELECT id FROM contract_items')) {
        // bulkDelete 删除后按分组重排 sort_order 用的剩余行查询
        return [{ id: 101 }, { id: 102 }, { id: 104 }, { id: 105 }];
      }
      if (sql.includes('SELECT * FROM contract_items')) {
        callCount += 1;
        return callCount === 1 ? initialFiveItems : itemsAfterDelete;
      }
      if (sql.includes('shipment_items')) return [];
      if (sql.includes('installation_items')) return [];
      if (sql.includes('SUM(total_price)')) return [{ total: 4000 }];
      return [];
    });

    renderContractDetail();
    // 等待初次加载完成
    expect(await screen.findByText('设备C')).toBeInTheDocument();

    // ⑦：行级「删除」下线 —— 勾选设备C 行 → 工具栏「批量删除」→ 应用内确认
    expect(screen.queryByRole('button', { name: '删除' })).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: '选择清单项 设备C' }));
    fireEvent.click(screen.getByRole('button', { name: /批量删除/ }));
    const confirmDel = await screen.findByRole('button', { name: /^确认删除/ });
    fireEvent.click(confirmDel);

    // 等待重新加载完成：loadData 再次查询
    await waitFor(() => {
      expect(screen.queryByText('设备C')).not.toBeInTheDocument();
    });

    // === Bug A 修复的关键断言（bulkDelete 机制）：删除后按分组把剩余行
    // sort_order 重排为连续 1..n（逐行 UPDATE contract_items SET sort_order = ? WHERE id = ?）
    // 被删项之后的 设备D=3、设备E=4 应各自获得前移后的连续序号
    const runCalls = window.api.db.run.mock.calls;
    const reseq = runCalls
      .filter(([sql]) => typeof sql === 'string'
        && sql.includes('UPDATE contract_items SET sort_order = ? WHERE id = ?'))
      .map(([, params]) => params);
    expect(reseq).toEqual(expect.arrayContaining([[3, 104], [4, 105]]));

    // 同时也要有 DELETE 调用
    const deleteCall = runCalls.find(([sql, params]) =>
      typeof sql === 'string' && sql.includes('DELETE FROM contract_items') && params[0] === 103
    );
    expect(deleteCall).toBeDefined();

    // 剩余 4 项：设备A / 设备B / 设备D / 设备E
    expect(screen.getByText('设备A')).toBeInTheDocument();
    expect(screen.getByText('设备B')).toBeInTheDocument();
    expect(screen.getByText('设备D')).toBeInTheDocument();
    expect(screen.getByText('设备E')).toBeInTheDocument();
    expect(screen.queryByText('设备C')).not.toBeInTheDocument();

    // 提取剩余 4 行（去掉 header）
    const rowsAfter = screen.getAllByRole('row');
    const itemRowsAfter = rowsAfter.slice(1, 5);
    expect(itemRowsAfter.length).toBe(4);

    // === 修复后行为：删除时 sort_order 已被重排 ===
    // DB 现状：sort_order 已被重排为 1,2,3,4（DELETE 之后跑了一次
    // `UPDATE contract_items SET sort_order = sort_order - 1
    //   WHERE contract_id = ? AND sort_order > ?`）
    // 渲染逻辑：{item.sort_order || idx + 1} 走 sort_order 分支
    // 期望：序号 cell 显示 1/2/3/4
    const actualOrders = itemRowsAfter.map((row) => {
      const cells = within(row).getAllByRole('cell');
      return cells[1].textContent.trim();
    });

    // 成功判据 S-1：序号不重复
    const uniqueSet = new Set(actualOrders);
    expect(uniqueSet.size).toBe(4);

    // 成功判据 S-2：连续 1/2/3/4
    expect(actualOrders).toEqual(['1', '2', '3', '4']);
  });

  test('场景 3.9 成功判据：序号不重复 + 连续 1/2/3/4', async () => {
    let callCount = 0;
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('SELECT * FROM contracts')) return [mockContract];
      if (sql.includes('SELECT id FROM contract_items')) {
        return [{ id: 101 }, { id: 102 }, { id: 104 }, { id: 105 }];
      }
      if (sql.includes('SELECT * FROM contract_items')) {
        callCount += 1;
        return callCount === 1 ? initialFiveItems : itemsAfterDelete;
      }
      if (sql.includes('shipment_items')) return [];
      if (sql.includes('installation_items')) return [];
      if (sql.includes('SUM(total_price)')) return [{ total: 4000 }];
      return [];
    });

    renderContractDetail();
    expect(await screen.findByText('设备C')).toBeInTheDocument();

    // ⑦：勾选设备C → 工具栏「批量删除」→ 应用内确认
    fireEvent.click(screen.getByRole('checkbox', { name: '选择清单项 设备C' }));
    fireEvent.click(screen.getByRole('button', { name: /批量删除/ }));
    const confirmDel = await screen.findByRole('button', { name: /^确认删除/ });
    fireEvent.click(confirmDel);

    await waitFor(() => {
      expect(screen.queryByText('设备C')).not.toBeInTheDocument();
    });

    const rowsAfter = screen.getAllByRole('row');
    const itemRowsAfter = rowsAfter.slice(1, 5);
    const actualOrders = itemRowsAfter.map((row) => {
      const cells = within(row).getAllByRole('cell');
      return cells[1].textContent.trim();
    });

    // 成功判据 #1：序号不重复
    const uniqueSet = new Set(actualOrders);
    expect(uniqueSet.size).toBe(actualOrders.length);

    // 成功判据 #2：连续 1/2/3/4
    expect(actualOrders).toEqual(['1', '2', '3', '4']);
  });
});

describe('场景 3.10: 已发货/已安装列', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('SELECT * FROM contracts')) return [mockContract];
      if (sql.includes('SELECT * FROM contract_items')) return singleItem3_10;
      if (sql.includes('shipment_items')) return shipped30;
      if (sql.includes('installation_items')) return installed10;
      if (sql.includes('SUM(total_price)')) return [{ total: 10000 }];
      return [];
    });
  });

  test('已发货 30 / 已安装 10 在表格中正确显示', async () => {
    renderContractDetail();

    expect(await screen.findByText('配电箱')).toBeInTheDocument();

    // 找到「配电箱」所在行
    const rows = screen.getAllByRole('row');
    let targetRow = null;
    rows.forEach((row) => {
      if (within(row).queryByText('配电箱')) targetRow = row;
    });
    expect(targetRow).not.toBeNull();

    const cells = within(targetRow).getAllByRole('cell');
    // cells 顺序: 复选框 | 序号 | 分类 | 名称 | 规格 | 单位 | 合同数量 | 单价 | 总价 | 已发货 | 已安装 | 操作
    // 已发货 = cells[9]，已安装 = cells[10]
    expect(within(cells[9]).getByText('30')).toBeInTheDocument();
    expect(within(cells[10]).getByText('10')).toBeInTheDocument();
  });

  test('无发货/无安装时，已发货/已安装列显示「-」', async () => {
    // 覆盖默认 mock：无任何发货/安装
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('SELECT * FROM contracts')) return [mockContract];
      if (sql.includes('SELECT * FROM contract_items')) return singleItem3_10;
      if (sql.includes('shipment_items')) return [];
      if (sql.includes('installation_items')) return [];
      if (sql.includes('SUM(total_price)')) return [{ total: 10000 }];
      return [];
    });

    renderContractDetail();
    expect(await screen.findByText('配电箱')).toBeInTheDocument();

    const rows = screen.getAllByRole('row');
    let targetRow = null;
    rows.forEach((row) => {
      if (within(row).queryByText('配电箱')) targetRow = row;
    });
    const cells = within(targetRow).getAllByRole('cell');
    // 无发货/无安装时，shippedMap/installedMap 中无该 item id，渲染为 '-'（来自 shipped || '-'）
    expect(within(cells[9]).getByText('-')).toBeInTheDocument();
    expect(within(cells[10]).getByText('-')).toBeInTheDocument();
  });

  test('混合场景：清单有 2 项，第 1 项发货 30 安装 10，第 2 项无任何数据', async () => {
    const twoItems = [
      ...singleItem3_10,
      { id: 202, contract_id: 1, sort_order: 2, category: '电气', name: '开关', spec: 'SW-1', unit: '个', quantity: 100, unit_price: 50, total_price: 5000, is_supplement: 0, remark: '' },
    ];
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('SELECT * FROM contracts')) return [mockContract];
      if (sql.includes('SELECT * FROM contract_items')) return twoItems;
      if (sql.includes('shipment_items')) return shipped30;     // 只 201
      if (sql.includes('installation_items')) return installed10; // 只 201
      if (sql.includes('SUM(total_price)')) return [{ total: 15000 }];
      return [];
    });

    renderContractDetail();
    expect(await screen.findByText('配电箱')).toBeInTheDocument();
    expect(screen.getByText('开关')).toBeInTheDocument();

    // 行 1：配电箱
    const rows = screen.getAllByRole('row');
    let rowA = null, rowB = null;
    rows.forEach((row) => {
      if (within(row).queryByText('配电箱')) rowA = row;
      if (within(row).queryByText('开关')) rowB = row;
    });
    const cellsA = within(rowA).getAllByRole('cell');
    expect(within(cellsA[9]).getByText('30')).toBeInTheDocument();
    expect(within(cellsA[10]).getByText('10')).toBeInTheDocument();

    const cellsB = within(rowB).getAllByRole('cell');
    expect(within(cellsB[9]).getByText('-')).toBeInTheDocument();
    expect(within(cellsB[10]).getByText('-')).toBeInTheDocument();
  });
});
