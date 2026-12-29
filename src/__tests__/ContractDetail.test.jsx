/**
 * @jest-environment jsdom
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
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

const mockContract = { id: 1, name: '海怡英济项目', contract_amount: 9425, status: '进行中' };
const mockItems = [
  { id: 1, contract_id: 1, sort_order: 1, category: '监控', name: '200万POE枪机', spec: 'DS-2CD2T47', unit: '台', quantity: 10, unit_price: 325, total_price: 3250, is_supplement: 0, remark: '' },
  { id: 2, contract_id: 1, sort_order: 2, category: '监控', name: '枪机支架', spec: 'DS-1212ZJ', unit: '个', quantity: 10, unit_price: 35, total_price: 350, is_supplement: 0, remark: '' },
  { id: 3, contract_id: 1, sort_order: 3, category: '线缆', name: '电源线2*1.5', spec: 'RVV2*1.5', unit: '米', quantity: 1000, unit_price: 2.9, total_price: 2900, is_supplement: 0, remark: '' },
];

const mockShipped = [{ item_id: 1, total: 10 }];
const mockInstalled = [{ item_id: 1, total: 8 }];

function setupDefaultMocks() {
  window.api.db.query.mockReset();
  window.api.db.run.mockReset();
  window.api.db.query.mockImplementation((sql, params) => {
    if (sql.includes('SELECT * FROM contracts')) return [mockContract];
    if (sql.includes('SELECT * FROM contract_items')) return mockItems;
    if (sql.includes('is_supplement = 1')) return [];
    if (sql.includes('shipment_items') && sql.includes('GROUP BY')) return [
      { item_id: 1, total: 8 }, { item_id: 2, total: 5 }, { item_id: 3, total: 800 }
    ];
    if (sql.includes('shipment_items')) return [];
    if (sql.includes('installation_items') && sql.includes('GROUP BY')) return [
      { item_id: 1, total: 8 }, { item_id: 2, total: 3 }
    ];
    if (sql.includes('installation_items')) return [];
    if (sql.includes('shipments ORDER BY')) return [];
    if (sql.includes('installations ORDER BY')) return [];
    if (sql.includes('outsource_orders')) return [];
    return [];
  });
}

describe('ContractDetail - layout', () => {
  beforeEach(setupDefaultMocks);

  test('页眉已移除：直接渲染清单 Tab 内容（项目名不再作为页面标题出现）', async () => {
    renderContractDetail();
    expect(await screen.findByText('200万POE枪机')).toBeInTheDocument();
    expect(document.querySelector('.page-header')).toBeNull();
  });

  test('页内 Tab 条与「返回总览」已移除：模块切换由左侧导航接管', async () => {
    renderContractDetail();
    await screen.findByText('200万POE枪机');
    expect(document.querySelector('.tab-bar')).toBeNull();
    expect(screen.queryByText(/返回总览/)).not.toBeInTheDocument();
  });

  test('重复入口已移除：详情页不再有「编辑项目信息」「删除项目」', async () => {
    renderContractDetail();
    await screen.findByText('200万POE枪机');
    expect(screen.queryByText('编辑项目信息')).not.toBeInTheDocument();
    expect(screen.queryByText('删除项目')).not.toBeInTheDocument();
  });

  test('工具栏不再有「增补设备」按钮', async () => {
    renderContractDetail();
    await screen.findByText('200万POE枪机');
    expect(screen.queryByRole('button', { name: '增补设备' })).toBeNull();
  });
});

describe('Contract items tab - table', () => {
  beforeEach(setupDefaultMocks);

  test('shows contract items in table', async () => {
    renderContractDetail();
    expect(await screen.findByText('200万POE枪机')).toBeInTheDocument();
    expect(screen.getByText('枪机支架')).toBeInTheDocument();
    expect(screen.getByText('电源线2*1.5')).toBeInTheDocument();
  });

  test('shows shipped and installed quantities', async () => {
    renderContractDetail();
    const eights = await screen.findAllByText('8');
    expect(eights.length).toBe(2); // shipped=8 and installed=8 for item 1
  });
});

describe('Contract items tab - add item（⑦ 行内录入）', () => {
  beforeEach(setupDefaultMocks);

  test('add new item opens an inline editing row (no modal)', async () => {
    renderContractDetail();
    const btns = await screen.findAllByText(/新增清单项/);
    fireEvent.click(btns[0]);
    await waitFor(() => expect(document.querySelector('tr.editing')).toBeTruthy());
    expect(document.querySelector('.modal-overlay')).toBeNull();
    expect(document.querySelector('tr.editing [data-cell-input="name"]')).toBeTruthy();
  });

  test('saves a new item', async () => {
    window.api.db.run.mockReturnValue({ changes: 1, lastInsertRowid: 5 });
    renderContractDetail();
    const buttons = await screen.findAllByText(/新增清单项/);
    fireEvent.click(buttons[0]);
    await waitFor(() => expect(document.querySelector('tr.editing')).toBeTruthy());
    fireEvent.change(document.querySelector('tr.editing [data-cell-input="name"]'), { target: { value: '新设备' } });
    fireEvent.click(screen.getByText(/保存/));
    await waitFor(() => {
      expect(window.api.db.run).toHaveBeenCalled();
    });
  });
});

describe('Contract items tab - export Excel', () => {
  beforeEach(setupDefaultMocks);

  test('export button calls generateWorkbook', async () => {
    renderContractDetail();
    await screen.findByText('200万POE枪机');
    const btn = screen.getByText('导出');
    fireEvent.click(btn);
    await waitFor(() => {
      expect(window.api.excel.generateWorkbook).toHaveBeenCalledWith(
        expect.objectContaining({ defaultName: expect.stringContaining('合同清单') })
      );
    });
  });

  test('export 包含「增补」列在第 11 位', async () => {
    // arrange: contract with at least 1 regular item; the import mock already
    // returns 3 mockItems with is_supplement: 0
    window.api.excel.generateWorkbook.mockClear();
    renderContractDetail();
    await screen.findByText('200万POE枪机');

    fireEvent.click(screen.getByRole('button', { name: '导出' }));

    await waitFor(() => {
      expect(window.api.excel.generateWorkbook).toHaveBeenCalled();
    });

    const callArgs = window.api.excel.generateWorkbook.mock.calls[0][0];
    const header = callArgs.sheets[0].rows[0];
    expect(header).toContain('标记(0普通/1合同外/2增补)');
    expect(header.indexOf('标记(0普通/1合同外/2增补)')).toBe(10); // 0-indexed: position 11
    expect(header.indexOf('备注')).toBe(11);
    // Verify NO "补:" prefix in 系统分类 column for any item
    const dataRow = callArgs.sheets[0].rows[1];
    expect(dataRow[1]).not.toMatch(/^补:/);
  });
});

describe('Contract items tab - import Excel', () => {
  beforeEach(setupDefaultMocks);

  test('import button opens file dialog and parses workbook', async () => {
    window.api.dialog.selectExcel.mockResolvedValue('C:\\test\\import.xlsx');
    window.api.excel.parseWorkbook.mockResolvedValue([
      ['系统分类', '设备名称', '规格型号', '单位', '数量', '单价', '备注'],
      ['监控', '新摄像头', 'DS-2CD', '台', '5', '350', ''],
    ]);
    renderContractDetail();
    await screen.findByText('200万POE枪机');
    const btn = screen.getByText('导入');
    fireEvent.click(btn);
    await waitFor(() => {
      expect(window.api.dialog.selectExcel).toHaveBeenCalled();
      expect(window.api.excel.parseWorkbook).toHaveBeenCalledWith('C:\\test\\import.xlsx');
      expect(window.api.db.run).toHaveBeenCalled();
    });
  });

  test('导入 Excel 时 row[10]="是" 识别为增补设备', async () => {
    window.api.dialog.selectExcel.mockReset();
    window.api.excel.parseWorkbook.mockReset();
    window.api.db.run.mockReset();
    window.api.dialog.selectExcel.mockResolvedValue('C:/test.xlsx');
    window.api.excel.parseWorkbook.mockResolvedValue([
      ['序号', '系统分类', '设备名称', '规格型号', '单位', '合同数量', '单价', '总价', '已发货', '已安装', '增补', '备注'],
      ['1', '暖通', '风机盘管', 'FP-204', '台', '10', '800', '8000', '0', '0', '是', '补单'],
      ['2', '监控', '枪机', 'DS-2CD', '台', '5', '300', '1500', '0', '0', '', ''],
    ]);

    renderContractDetail();
    await screen.findByText('200万POE枪机');

    fireEvent.click(screen.getByRole('button', { name: '导入' }));

    await waitFor(() => {
      const inserts = window.api.db.run.mock.calls.filter(([sql]) =>
        sql.includes('INSERT INTO contract_items')
      );
      expect(inserts.length).toBe(2);
    });

    const inserts = window.api.db.run.mock.calls.filter(([sql]) =>
      sql.includes('INSERT INTO contract_items')
    );
    expect(inserts[0][1][9]).toBe(2);   // 第一个 item 是增补 (is_supplement = params[9]), '是' → 2
    expect(inserts[1][1][9]).toBe(0);   // 第二个 item 不是增补
  });
});

describe('Contract items tab - empty state', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('SELECT * FROM contracts')) return [mockContract];
      if (sql.includes('SELECT * FROM contract_items')) return [];
      return [];
    });
  });

  test('shows empty state message', async () => {
    renderContractDetail();
    expect(await screen.findByText(/暂无清单项/)).toBeInTheDocument();
  });
});

describe('Contract items tab - 批量标记弹窗（外→补）失败/成功反馈', () => {
  // 一套含「合同外」项的清单 —— 工具栏才会出现「批量更改标记」按钮
  const markerItems = [
    { id: 1, contract_id: 1, sort_order: 1, category: '监控', name: '普通摄像机', spec: 'DS-2CD', unit: '台', quantity: 2, unit_price: 300, total_price: 600, is_supplement: 0, remark: '' },
    { id: 2, contract_id: 1, sort_order: 1, category: '线缆', name: '合同外光缆', spec: 'GYTA-12B1', unit: '米', quantity: 500, unit_price: 8, total_price: 4000, is_supplement: 1, remark: '' },
    { id: 3, contract_id: 1, sort_order: 2, category: '线缆', name: '合同外接头盒', spec: 'NS-12', unit: '个', quantity: 4, unit_price: 120, total_price: 480, is_supplement: 1, remark: '' },
  ];

  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('SELECT * FROM contracts')) return [mockContract];
      if (sql.includes('SELECT * FROM contract_items')) return markerItems;
      return [];
    });
    window.api.contractItems.bulkMarkSupplement.mockReset();
    window.api.contract.recalcAmount.mockReset();
    window.api.contract.recalcAmount.mockResolvedValue({ amount: 600 });
    window.alert = jest.fn();
  });

  async function openBatchMarkerWithSelection() {
    renderContractDetail();
    await screen.findByText('普通摄像机');
    fireEvent.click(screen.getByRole('button', { name: '批量更改标记' }));
    await screen.findByText('批量更改标记 — 合同外 → 增补');
    const title = screen.getByText('批量更改标记 — 合同外 → 增补');
    const overlay = title.closest('.modal-overlay');
    const boxes = overlay.querySelectorAll('tbody input[type="checkbox"]');
    fireEvent.click(boxes[0]);
    fireEvent.click(boxes[1]);
    return { overlay, title };
  }

  test('保存失败：弹窗顶部 .modal-alert-slot 出现 danger 提示，文案带失败原因；alert 不调用；弹窗保持打开', async () => {
    const { overlay } = await openBatchMarkerWithSelection();
    window.api.contractItems.bulkMarkSupplement.mockRejectedValueOnce(
      new Error('项目已归档，不可修改')
    );

    const confirmBtn = Array.from(overlay.querySelectorAll('button')).find(b => b.textContent === '确认');
    fireEvent.click(confirmBtn);

    // 弹窗打开期间提示不再被隐藏：主视图提示条虽被 !showBatchMarkerModal 门控，
    // 但弹窗内部挂载点必须渲染出这一条，且全文档只有这一处 alert
    const err = await screen.findByRole('alert');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(err.textContent).toContain('批量标记失败: ');
    expect(err.textContent).toContain('项目已归档，不可修改'); // 失败原因不丢
    // 位置钉死：弹窗顶部固定提示框 .modal-alert-slot，挂在弹窗 .modal-header 内（非主视图、非表单中部）
    const slot = err.closest('.modal-alert-slot');
    expect(slot).not.toBeNull();
    expect(slot.parentElement).toHaveClass('modal-header');
    expect(err.closest('.modal-overlay')).toBe(overlay);
    // 形态与全站一致：danger + 可手动关闭
    expect(err).toHaveClass('alert-block', 'alert-block-dismissible', 'alert-block-danger');
    // 阻塞式 alert 一次都不调
    expect(window.alert).not.toHaveBeenCalled();
    // 失败后弹窗保持打开、勾选保留，可直接重试
    expect(screen.getByText('批量更改标记 — 合同外 → 增补')).toBeInTheDocument();
    expect(overlay.querySelectorAll('tbody input[type="checkbox"]')[0]).toBeChecked();
    // 点「关闭提示」即收起
    fireEvent.click(screen.getByRole('button', { name: '关闭提示' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  test('重算合同金额失败同样给出带原因的 danger 提示', async () => {
    const { overlay } = await openBatchMarkerWithSelection();
    window.api.contractItems.bulkMarkSupplement.mockResolvedValue({ changes: 2 });
    window.api.contract.recalcAmount.mockRejectedValueOnce(new Error('模拟重算失败'));

    const confirmBtn = Array.from(overlay.querySelectorAll('button')).find(b => b.textContent === '确认');
    fireEvent.click(confirmBtn);

    const err = await screen.findByRole('alert');
    expect(err.textContent).toContain('批量标记失败: 模拟重算失败');
    expect(err.closest('.modal-alert-slot')).not.toBeNull();
    expect(window.alert).not.toHaveBeenCalled();
    // 标记已落库但金额未重算 —— 不静默关掉弹窗假装成功
    expect(screen.getByText('批量更改标记 — 合同外 → 增补')).toBeInTheDocument();
  });

  test('成功路径：弹窗关闭并刷新列表，不额外新增提示（既有可见反馈已足够）', async () => {
    const { overlay } = await openBatchMarkerWithSelection();
    window.api.contractItems.bulkMarkSupplement.mockResolvedValue({ changes: 2 });
    const queryCallsBefore = window.api.db.query.mock.calls.length;

    const confirmBtn = Array.from(overlay.querySelectorAll('button')).find(b => b.textContent === '确认');
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(screen.queryByText('批量更改标记 — 合同外 → 增补')).toBeNull();
    });
    expect(window.api.contractItems.bulkMarkSupplement).toHaveBeenCalledWith(
      expect.objectContaining({ contractId: 1, ids: [2, 3] })
    );
    // 成功 = 弹窗关闭 + loadData 重查列表（可见反馈），不叠加 info 提示条
    await waitFor(() => {
      expect(window.api.db.query.mock.calls.length).toBeGreaterThan(queryCallsBefore);
    });
    expect(screen.queryByRole('alert')).toBeNull();
    // 只查共用提示条形态（astryx 组件自带 aria-live=status 区域，不能按 role 一刀切）
    expect(document.querySelector('.alert-block-info')).toBeNull();
    expect(window.alert).not.toHaveBeenCalled();
  });
});
